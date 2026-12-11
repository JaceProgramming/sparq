"use client";

import { useReducer } from "react";
import type { TurnLog } from "../../../src/harness/engine.ts";
import { TurnLogTable } from "../../components/turn-log.tsx";
import type { RoundEvent, RoundView } from "../../lib/round-machine.ts";
import { DEFAULT_DELAY_MS, type Reading, type StandInPlan } from "../../lib/standin-brain.ts";
import type { VoiceTiming } from "../../lib/voice-diagnostics.ts";

/**
 * Development only: what the voice measured of each examiner line, for the
 * owner's first live rounds (docs/ROADMAP.md, stage 5): the wait from the end
 * of the learner's turn to the first sound, the reading on the server, and the
 * seconds spoken and heard that the two voice models charge for.
 */
function VoiceTimings({ timings }: { timings: VoiceTiming[] }) {
  return (
    <div className="pt-4">
      <p className="label">Voice, per line. Timing is kept with the round in this browser.</p>
      <div className="tablewrap">
      <table className="table">
        <thead>
          <tr>
            <th scope="col" className="right">Line</th>
            <th scope="col" className="right">End of turn to first sound</th>
            <th scope="col" className="right">Reading, first sound / all</th>
            <th scope="col" className="right">Spoken</th>
            <th scope="col" className="right">Heard before it</th>
          </tr>
        </thead>
        <tbody>
          {timings.map((timing, index) => (
            <tr key={index}>
              <td className="num">{timing.lineNo}</td>
              <td className="num">{timing.waitMs === null ? "" : `${timing.waitMs} ms`}</td>
            <td className="num">{timing.firstAudioMs === null || timing.readingMs === null ? "" : `${timing.firstAudioMs} / ${timing.readingMs} ms`}</td>
            <td className="num">{timing.spokenS === null ? "" : `${timing.spokenS} s`}</td>
              <td className="num">{timing.heardS === null ? "" : `${timing.heardS} s`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}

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
 * the harness does with the report. With the live examiner there is no plan:
 * only the voice stand-in and the turn log are drawn.
 */
export function DevPanel({
  plan,
  log,
  view,
  dispatch,
  heard,
  silenceMs,
  standIn,
  timings,
}: {
  plan: StandInPlan | null;
  log: TurnLog[];
  view: RoundView;
  dispatch: (event: RoundEvent) => void;
  heard: string;
  silenceMs: number;
  /** True where a voice round is the stand-in's. On the live server the voice is real and only its timings are shown. */
  standIn: boolean;
  timings: VoiceTiming[];
}) {
  // The plan is changed in place, by this panel and by the stand-in when it uses it up.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const set = (change: (plan: StandInPlan) => void) => {
    if (!plan) return;
    change(plan);
    redraw();
  };
  return (
    <section aria-label="Development tools" className="text-sm">
      <h2 className="label">Development tools. Not part of a build for learners.</h2>
      {plan ? (
        <>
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
        </>
      ) : null}
      {timings.length > 0 ? <VoiceTimings timings={timings} /> : null}
      {view.input === "voice" && standIn ? (
        <>
          <p className="label pt-4">{`Voice stand-in. What you type is taken as speech and Enter ends the turn. ${silenceMs / 1000} seconds with no key, with the microphone on, is taken as silence. A button that has focus still takes Space and Enter for itself.`}</p>
          <p className="label">Heard so far</p>
          <p className="record">{heard === "" ? "(nothing)" : heard}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            <button className="btn" type="button" onClick={() => dispatch({ type: "mic_denied" })}>
              Refuse the microphone
            </button>
            <button className="btn" type="button" onClick={() => dispatch({ type: view.phase === "reconnecting" ? "connection_back" : "connection_lost" })}>
              {view.phase === "reconnecting" ? "Bring the connection back" : "Drop the connection"}
            </button>
          </div>
        </>
      ) : null}
      <TurnLogTable log={log} />
    </section>
  );
}
