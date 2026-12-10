"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { defaultConfig } from "../../../src/harness/config.ts";
import { SparSession } from "../../../src/harness/engine.ts";
import { type SessionRecord, sessionRecord } from "../../../src/harness/record.ts";
import { SLOW_AFTER_MS } from "../../lib/build.ts";
import { turnNow } from "../../lib/copy.ts";
import { type Effect, type InputMode, type Phase, type RoundEvent, type RoundView, initialView, transition } from "../../lib/round-machine.ts";
import { unsentWords } from "../../lib/rounds.ts";
import { CONNECT_MS } from "../../lib/voice-standin.ts";
import { BrainCallFailure, RemoteBrain } from "../../lib/remote-brain.ts";
import { StandInBrain, StandInFailure, type StandInPlan, standInPlan } from "../../lib/standin-brain.ts";

/** What the live screen shows that comes from the session and not from the round machine. */
export interface RoundFacts {
  motion: string;
  /** The turn the learner is on, counted from 1 and never past the last. */
  turn: number;
  maxTurns: number;
  /** The claim as the ledger has it, once the learner has stated one. Null while the motion stands in. */
  claim: string | null;
  /** True when the harness has been working on a turn for longer than SLOW_AFTER_MS. */
  slow: boolean;
}

/** Only a failure that passes is worth sending again. Anything else stops the round with its record kept. */
function passes(error: unknown): boolean {
  return (error instanceof StandInFailure || error instanceof BrainCallFailure) && error.retryable;
}

/**
 * One round in this tab: a SparSession on the stand-in brain, or on the model
 * through the server when the server was started for it, driven by the round machine. The machine says what to send; this hook sends it and feeds
 * the result back as an event. The examiner's line is passed on as it comes.
 */
export function useRound() {
  const [view, setView] = useState<RoundView>(() => initialView("text"));
  const [slow, setSlow] = useState(false);
  const viewRef = useRef(view);
  const sessionRef = useRef<SparSession | null>(null);
  const startedAtRef = useRef("");
  const planRef = useRef<StandInPlan>(standInPlan());
  /** How long the session's log was when the last turn went out. A longer log means the harness took that turn. */
  const sentAtRef = useRef(0);

  const dispatch = useCallback((event: RoundEvent) => {
    const step = transition(viewRef.current, event);
    viewRef.current = step.view;
    setView(step.view);
    const session = sessionRef.current;
    const effect: Effect | null = step.effect;
    if (!effect || !session) return;
    switch (effect.type) {
      case "open": {
        const opened = () => {
          // A round that ended or was left while it was "connecting" is not opened afterwards.
          if (sessionRef.current !== session || !aliveRef.current || viewRef.current.phase === "report") return;
          dispatch({ type: "line_ready", line: session.open().final, closed: false });
        };
        // The voice stand-in takes a moment to "connect", so that state can be seen. Text has nothing to connect.
        if (step.view.input === "voice") setTimeout(opened, CONNECT_MS);
        else opened();
        return;
      }
      case "respond":
        sentAtRef.current = session.log.length;
        session.respond(effect.text).then(
          (entry) => {
            // A session that is no longer this hook's takes no more lines.
            if (sessionRef.current === session) dispatch({ type: "line_ready", line: entry.final, closed: session.done });
          },
          (error: unknown) => {
            if (sessionRef.current === session) dispatch({ type: passes(error) ? "turn_failed" : "give_up" });
          },
        );
        return;
      case "stop_voice":
        // Nothing speaks yet. A voice transport stops its audio here.
        return;
    }
  }, []);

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

  useEffect(() => {
    setSlow(false);
    if (view.phase !== "thinking") return;
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [view.phase]);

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
    (motion: string, turns: number, input: InputMode = "text", live = false) => {
      const cfg = defaultConfig({ maxTurns: turns, resilient: true });
      const brain = live ? new RemoteBrain() : new StandInBrain(planRef.current, cfg.maxWords);
      sessionRef.current = new SparSession(brain, cfg, motion);
      startedAtRef.current = new Date().toISOString();
      const first = initialView(input);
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
    // Every turn so far has been typed, in the voice stand-in too: no round has been spoken yet.
    return sessionRecord(session, { input: "text", startedAt: startedAtRef.current, endedAt: new Date().toISOString() });
  }, []);

  /** True when the harness's last line is waiting with a held round and has not been shown. */
  const unseen = useCallback((): boolean => viewRef.current.arrived !== null, []);

  const session = sessionRef.current;
  const stated = session?.ledger.thesisHistory.at(-1)?.from === "learner";
  const fresh: Omit<RoundFacts, "slow"> | null = session
    ? {
        motion: session.ledger.topic,
        turn: turnNow(session.ledger.counters.turn, session.cfg.maxTurns),
        maxTurns: session.cfg.maxTurns,
        claim: stated ? session.ledger.thesis : null,
      }
    : null;
  // While a line waits with a held round, the session is a turn ahead of the screen. The turn number and the
  // claim stay as they were with the question that is still shown, and move on together with it.
  // This leans on one thing: the session takes a turn and `line_ready` is dispatched in the same run of
  // microtasks (the `then` above), so no render sees the session ahead while `arrived` is still null.
  const shownRef = useRef(fresh);
  if (view.arrived === null) shownRef.current = fresh;
  const shown = view.arrived === null ? fresh : (shownRef.current ?? fresh);
  const facts: RoundFacts | null = shown ? { ...shown, slow } : null;

  return { view, facts, dispatch, start, record, phase, unsent, unseen, plan: planRef.current, log: session?.log ?? [], silenceMs: session?.cfg.stuckSilenceMs ?? 0 };
}
