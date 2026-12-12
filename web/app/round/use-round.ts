"use client";

import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { Training } from "../../../src/harness/types.ts";
import { defaultConfig } from "../../../src/harness/config.ts";
import { SparSession } from "../../../src/harness/engine.ts";
import { type SessionRecord, sessionRecord } from "../../../src/harness/record.ts";
import { turnNow } from "../../lib/copy.ts";
import { type Effect, type InputMode, type Phase, type RoundEvent, type RoundView, initialView, transition } from "../../lib/round-machine.ts";
import { RemoteBrain } from "../../lib/remote-brain.ts";
import { runEffect } from "../../lib/round-driver.ts";
import { unsentWords } from "../../lib/rounds.ts";
import { StandInBrain, type StandInPlan, standInPlan } from "../../lib/standin-brain.ts";
import { type NoteVoiceTiming, type VoiceProcessingStage, type VoiceTiming, patchVoiceTiming } from "../../lib/voice-diagnostics.ts";
import { CONNECT_MS } from "../../lib/voice-standin.ts";
import type { VoiceDriver } from "./voice.ts";

/** What the live screen shows that comes from the session and not from the round machine. */
export interface RoundFacts {
  motion: string;
  /** The turn the learner is on, counted from 1 and never past the last. */
  turn: number;
  maxTurns: number;
  /** The claim as the ledger has it, once the learner has stated one. Null while the motion stands in. */
  claim: string | null;
}

/**
 * One round in this tab: a SparSession on the stand-in brain, or on the model
 * through the server when the server was started for it, driven by the round
 * machine. The machine says what to send; the round driver (web/lib/round-driver.ts)
 * sends it and feeds the result back as an event. The examiner's line is passed on as it comes.
 *
 * In a voice round with a voice (`voice.current`, on the live server), the
 * microphone is asked for before the opening line, and each line is read aloud
 * before it is put on screen, so the words and the voice arrive together. The
 * text read aloud is the line the session gave (docs/DECISIONS.md D-005).
 */
export function useRound(voice?: RefObject<VoiceDriver | null>) {
  const [view, setView] = useState<RoundView>(() => initialView("text"));
  const [processing, setProcessing] = useState<VoiceProcessingStage | null>(null);
  const [timings, setTimings] = useState<VoiceTiming[]>([]);
  const viewRef = useRef(view);
  const timingRef = useRef(timings);
  const sessionRef = useRef<SparSession | null>(null);
  const startedAtRef = useRef("");
  const planRef = useRef<StandInPlan>(standInPlan());
  /** How long the session's log was when the last turn went out. A longer log means the harness took that turn. */
  const sentAtRef = useRef(0);
  /** True once a voice round has its microphone: its turns are spoken, and its record says so. */
  const cancelVoice = useRef(new AbortController());
  const spokenRef = useRef(false);

  /** The voice for this round, if it has one. The stand-in's voice rounds have none: they are typed. */
  const voiceFor = (view: RoundView): VoiceDriver | null => (view.input === "voice" ? (voice?.current ?? null) : null);

  const noteVoiceTiming = useCallback<NoteVoiceTiming>((lineNo, update) => {
    if (viewRef.current.phase === "report" || !aliveRef.current) return;
    timingRef.current = patchVoiceTiming(timingRef.current, lineNo, update);
    setTimings(timingRef.current);
  }, []);
  // Exits (including pagehide) save a snapshot before any pending callbacks can change it.
  const voiceTimings = useCallback(() => timingRef.current, []);

  const dispatch = useCallback(
    (event: RoundEvent) => {
      const before = viewRef.current;
      if (event.type === "tap_done" || event.type === "long_pause") {
        event = { ...event, signals: { ...event.signals, input: before.input, assisted: before.assisted } };
      }
      const step = transition(before, event);
      if (step.view.input === "text" || step.view.phase === "report") cancelVoice.current.abort();
      viewRef.current = step.view;
      setView(step.view);
      if (step.view.lineNo > before.lineNo && timingRef.current.some((row) => row.lineNo === step.view.lineNo)) {
        noteVoiceTiming(step.view.lineNo, { status: "shown" });
      }
      // The learner asked for the microphone again and has it: the round's turns are spoken from here.
      if (before.phase === "mic_blocked" && step.view.phase !== "mic_blocked" && event.type === "mic_back" && voiceFor(step.view) !== null)
        spokenRef.current = true;
      const session = sessionRef.current;
      const effect: Effect | null = step.effect;
      if (!effect || !session) return;
      const nextLine = before.lineNo + 1;
      const hasVoice = voiceFor(before) !== null;
      const openingWithVoice = effect.type === "open" && hasVoice;
      const questionAt = effect.type === "respond" && hasVoice ? performance.now() : null;
      if (openingWithVoice) noteVoiceTiming(nextLine, { status: "waiting-for-microphone" });
      if (questionAt !== null) {
        noteVoiceTiming(nextLine, { status: "waiting-for-question", thinkingMs: null });
        setProcessing("preparing-question");
      }
      let audioAt: number | null = null;
      const gone = () => sessionRef.current !== session || !aliveRef.current || viewRef.current.phase === "report";
      const questionTime = (at: number) => (questionAt === null ? null : Math.round(at - questionAt));
      void runEffect(effect, {
        session,
        cancelVoice: cancelVoice.current.signal,
        voiceNow: () => voiceFor(viewRef.current),
        phaseNow: () => viewRef.current.phase,
        // A round that ended or was left meanwhile is not opened afterwards, and a session that is no longer this hook's takes no more lines.
        gone,
        dispatch: (result) => {
          if (gone()) return;
          if (result.type === "line_ready" || result.type === "turn_failed" || result.type === "give_up") {
            setProcessing(null);
            if (questionAt !== null && audioAt === null) {
              noteVoiceTiming(nextLine, {
                status: result.type === "line_ready" ? "ready" : "question-unavailable",
                thinkingMs: questionTime(performance.now()),
              });
            }
            if (openingWithVoice && audioAt === null && result.type === "line_ready") noteVoiceTiming(nextLine, { status: "ready" });
          }
          dispatch(result);
        },
        ahead: (on) => {
          if (gone()) return;
          const at = performance.now();
          if (on) {
            audioAt = at;
            noteVoiceTiming(nextLine, { status: "preparing-audio", thinkingMs: questionTime(at) });
            setProcessing("preparing-audio");
          } else if (audioAt !== null) {
            noteVoiceTiming(nextLine, { status: "ready", audioMs: Math.round(at - audioAt) });
          }
        },
        spoken: (on) => {
          spokenRef.current = on;
        },
        sentAt: (length) => {
          sentAtRef.current = length;
        },
        later: (then) => setTimeout(then, CONNECT_MS),
      });
      // voiceFor reads refs only.
    },
    [noteVoiceTiming],
  );

  // False once the screen has gone, so nothing that was waiting on a timer acts on a round nobody is in.
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // Text has no voice to wait for: a line is "spoken" as soon as it is on screen.
  useEffect(() => {
    if (view.phase === "examiner_speaking" && view.input === "text") dispatch({ type: "line_spoken" });
  }, [view.phase, view.input, dispatch]);

  /** Where the round is now, for code that runs outside a render. */
  const phase = useCallback((): Phase => viewRef.current.phase, []);

  /**
   * Words the learner sent that the harness has not taken: the turn failed, or is still on its way.
   * The record does not hold them, so whoever keeps the round keeps them beside it.
   */
  const unsent = useCallback((): string | null => {
    const session = sessionRef.current;
    return session ? unsentWords(viewRef.current.held, sentAtRef.current, session.log.length) : null;
  }, []);

  const start = useCallback(
    (motion: string, turns: number, input: InputMode = "text", live = false, stuckSilenceMs?: number, training?: Training) => {
      cancelVoice.current = new AbortController();
      const cfg = defaultConfig({ maxTurns: turns, resilient: true, ...(stuckSilenceMs === undefined ? {} : { stuckSilenceMs }) });
      const brain = live ? new RemoteBrain() : new StandInBrain(planRef.current, cfg.maxWords);
      sessionRef.current = new SparSession(brain, cfg, motion, training);
      startedAtRef.current = new Date().toISOString();
      spokenRef.current = false;
      timingRef.current = [];
      setTimings(timingRef.current);
      setProcessing(null);
      const first = initialView(input, training?.mode);
      viewRef.current = first;
      setView(first);
      dispatch({ type: "start" });
    },
    [dispatch],
  );

  /** The round so far as a record. Null before a round has started. */
  const record = useCallback((): SessionRecord | null => {
    const session = sessionRef.current;
    if (!session) return null;
    // A voice round is "voice" once it has its microphone. The voice stand-in's rounds are typed, so they are "text".
    return sessionRecord(session, {
      input: spokenRef.current ? "voice" : "text",
      startedAt: startedAtRef.current,
      endedAt: new Date().toISOString(),
    });
  }, []);

  /** A committed question can outlive its delivery, including when the round ends while it is being prepared. */
  const unseen = useCallback((): boolean => (sessionRef.current?.log.length ?? 0) > viewRef.current.lineNo, []);

  const session = sessionRef.current;
  const stated = session?.ledger.thesisHistory.at(-1)?.from === "learner";
  const fresh: RoundFacts | null = session
    ? {
        motion: session.ledger.topic,
        turn: turnNow(session.ledger.counters.turn, session.cfg.maxTurns),
        maxTurns: session.cfg.maxTurns,
        claim: stated && session.ledger.training?.mode === "Debate" ? session.ledger.thesis : null,
      }
    : null;
  // While a line waits with a held round, or is being read aloud, the session is a turn ahead of the screen. The
  // turn number and the claim stay as they were with the question that is still shown, and move on together with it.
  // This leans on one thing: the session takes a turn and either `line_ready` is dispatched or `aheadRef` is set in
  // the same run of microtasks (the `then` above), so no render sees the session ahead with neither.
  const shownRef = useRef(fresh);
  const behind = (session?.log.length ?? 0) > view.lineNo;
  if (!behind) shownRef.current = fresh;
  const shown = behind ? (shownRef.current ?? fresh) : fresh;
  const facts: RoundFacts | null = shown;

  return {
    view,
    facts,
    dispatch,
    start,
    record,
    phase,
    unsent,
    unseen,
    processing,
    timings,
    voiceTimings,
    noteVoiceTiming,
    plan: planRef.current,
    log: session?.log ?? [],
    switchedInput: spokenRef.current && view.input === "text",
    silenceMs: view.manualOnly ? 0 : (session?.cfg.stuckSilenceMs ?? 0),
  };
}
