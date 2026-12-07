"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { defaultConfig } from "../../../src/harness/config.ts";
import { SparSession } from "../../../src/harness/engine.ts";
import { type SessionRecord, sessionRecord } from "../../../src/harness/record.ts";
import { SLOW_AFTER_MS } from "../../lib/build.ts";
import { type Effect, type Phase, type RoundEvent, type RoundView, initialView, transition } from "../../lib/round-machine.ts";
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
  return error instanceof StandInFailure && error.retryable;
}

/**
 * One round in this tab: a SparSession on the stand-in brain, driven by the
 * round machine. The machine says what to send; this hook sends it and feeds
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
      case "open":
        dispatch({ type: "line_ready", line: session.open().final, closed: false });
        return;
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
    const { held } = viewRef.current;
    if (!session || held === null || held.trim() === "") return null;
    // The turn may have been taken after the round left the state that would have shown its line.
    return session.log.length > sentAtRef.current ? null : held;
  }, []);

  const start = useCallback(
    (motion: string, turns: number) => {
      const cfg = defaultConfig({ maxTurns: turns, resilient: true });
      sessionRef.current = new SparSession(new StandInBrain(planRef.current, cfg.maxWords), cfg, motion);
      startedAtRef.current = new Date().toISOString();
      dispatch({ type: "start" });
    },
    [dispatch],
  );

  /** The round so far as a record. Null before a round has started. */
  const record = useCallback((): SessionRecord | null => {
    const session = sessionRef.current;
    if (!session) return null;
    return sessionRecord(session, { input: viewRef.current.input, startedAt: startedAtRef.current, endedAt: new Date().toISOString() });
  }, []);

  const session = sessionRef.current;
  const stated = session?.ledger.thesisHistory.at(-1)?.from === "learner";
  const facts: RoundFacts | null = session
    ? {
        motion: session.ledger.topic,
        turn: Math.min(session.ledger.counters.turn + 1, session.cfg.maxTurns),
        maxTurns: session.cfg.maxTurns,
        claim: stated ? session.ledger.thesis : null,
        slow,
      }
    : null;

  return { view, facts, dispatch, start, record, phase, unsent, plan: planRef.current, log: session?.log ?? [] };
}
