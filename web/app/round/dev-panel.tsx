"use client";

import { useReducer } from "react";
import type { TurnLog } from "../../../src/harness/engine.ts";
import { TurnLogTable } from "../../components/turn-log.tsx";
import { DEFAULT_DELAY_MS, type Reading, type StandInPlan } from "../../lib/standin-brain.ts";

const READINGS: [Reading, string][] = [
  ["auto", "By the word rules"],
  ["answer", "As an answer"],
  ["evidence", "As an answer with specific evidence"],
  ["not_an_answer", "As not an answer to the question"],
  ["asks_view", "As asking for the examiner's view"],
  ["claim_again", "As the claim again"],
  ["conflicts", "As in conflict with an earlier claim"],
];

const SLOW_MS = 4000;

/**
 * Development only: decide how the stand-in reads the next turn, make a turn
 * fail, and see the turn log. It changes what the stand-in reports, never what
 * the harness does with the report.
 */
export function DevPanel({ plan, log }: { plan: StandInPlan; log: TurnLog[] }) {
  // The plan is changed in place, by this panel and by the stand-in when it uses it up.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const set = (change: (plan: StandInPlan) => void) => {
    change(plan);
    redraw();
  };
  return (
    <section aria-label="Development tools" className="text-sm">
      <h2 className="label">Development tools. Not part of a build for learners.</h2>
      <label className="label block pt-2" htmlFor="dev-reading">
        Read the next turn
      </label>
      <select className="field field--plain max-w-measure" id="dev-reading" value={plan.reading} onChange={(event) => set((p) => (p.reading = event.target.value as Reading))}>
        {READINGS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <label className="choice">
        <input type="checkbox" checked={plan.failOnce} onChange={(event) => set((p) => (p.failOnce = event.target.checked))} />
        <span>Drop the next turn once</span>
      </label>
      <label className="choice">
        <input type="checkbox" checked={plan.unavailable} onChange={(event) => set((p) => (p.unavailable = event.target.checked))} />
        <span>Make the examiner unavailable</span>
      </label>
      <label className="choice">
        <input type="checkbox" checked={plan.delayMs >= SLOW_MS} onChange={(event) => set((p) => (p.delayMs = event.target.checked ? SLOW_MS : DEFAULT_DELAY_MS))} />
        <span>{`Take ${SLOW_MS / 1000} seconds over each turn`}</span>
      </label>
      <TurnLogTable log={log} />
    </section>
  );
}
