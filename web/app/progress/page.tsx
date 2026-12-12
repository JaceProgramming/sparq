"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { useInBrowser, useRounds } from "../../components/hooks.ts";
import { LineChart } from "../../components/line-chart.tsx";
import { LocalTime, Row } from "../../components/parts.tsx";
import { DEV_TOOLS } from "../../lib/build.ts";
import { ofTurns } from "../../lib/copy.ts";
import { studyWeek } from "../../lib/study.ts";
import { thisServersExaminer } from "../../lib/examiner.ts";
import { coach, comparable, group } from "../../lib/coach.ts";
import { progressPoints } from "../../lib/progress-model.ts";
import { SAMPLES } from "../../lib/samples.ts";

const one = (value: number) => (Math.round(value * 10) / 10).toFixed(1);
const whole = (value: number) => String(Math.round(value));
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

function Progress() {
  const kept = useRounds();
  const week = useMemo(() => studyWeek(kept, Date.now()), [kept]);
  const demo = thisServersExaminer() !== "live";
  const inBrowser = useInBrowser();
  const asked = useSearchParams().get("samples") !== null;
  const samples = DEV_TOOLS && asked;
  const [choice, select] = useState("");
  const eligible = kept.filter((r) => comparable(r.record));
  const groups = [...new Set([...eligible].reverse().map((r) => group(r.record)))];
  const current = groups.includes(choice) ? choice : groups[0];
  const rounds = samples ? SAMPLES : eligible.filter((r) => group(r.record) === current);
  const points = useMemo(() => progressPoints(rounds), [rounds]);
  const when = points.map((point) => DAY.format(new Date(point.startedAt)));

  // Rounds live in the browser, so the server and the first paint cannot know them.
  if (!inBrowser) return <Row>{null}</Row>;
  return (
    <>
      <Row>
        <h1 className="part">Progress</h1>
        {!samples && (
          <>
            <h2 className="label pt-4">Last 7 days · Practice in this browser</h2>
            <dl className="study-summary">
              <div>
                <dt>Rounds</dt>
                <dd>{week.rounds}</dd>
              </div>
              <div>
                <dt>Words</dt>
                <dd>{week.words}</dd>
              </div>
              <div>
                <dt>Second answers</dt>
                <dd>{week.again}</dd>
              </div>
              <div>
                <dt>Comparable live rounds</dt>
                <dd>{week.graded}</dd>
              </div>
            </dl>
            <p className="taken">Includes saved practice with at least one reply. Skipped, excluded and uncertain replies are left out.</p>
            {week.reviewable ? (
              <p className="noted pt-2">
                You practised a second answer in {week.reviewed} of {week.reviewable} completed {week.reviewable === 1 ? "round" : "rounds"}.
              </p>
            ) : null}
            {week.checks.length ? (
              <section className="pt-4">
                <h2 className="part">Your phrasebook</h2>
                <p className="taken">Wording to revisit, grouped by expression. Check the original before changing it.</p>
                {week.checks.slice(0, 8).map((check, i) => (
                  <details className="picker border-b border-rule" key={check.phrase} open={i === 0}>
                    <summary>
                      {check.phrase} · {check.rounds} {check.rounds === 1 ? "round" : "rounds"}
                    </summary>
                    <p className="noted">{check.reason}</p>
                    <p className="taken">Possible wording · {check.revision}</p>
                    <Link className="study-link" href={"/report?id=" + encodeURIComponent(check.id) + "#turn-" + check.turn}>
                      Review turn {check.turn}
                    </Link>
                  </details>
                ))}
              </section>
            ) : null}
            {week.wait ? (
              <details className="picker pt-3">
                <summary>Voice response time · {week.wait.n} samples</summary>
                <p className="taken">
                  Done to playback, excluding openings. Median {(week.wait.median / 1000).toFixed(2)} s · 95th percentile{" "}
                  {(week.wait.p95 / 1000).toFixed(2)} s.
                </p>
              </details>
            ) : null}
          </>
        )}
      </Row>
      <Row ruled>
        <h2 className="part">Live comparisons</h2>
        <p className="taken">
          Completed, unassisted live rounds with the same mode, input, difficulty and length. See History for individual reports.
        </p>
        {!samples && groups.length ? (
          <label className="label block pt-3">
            Mode · input · difficulty · turns · talk minutes
            <select value={current} className="field field--plain" onChange={(e) => select(e.target.value)}>
              {groups.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </label>
        ) : null}
        {rounds.length > 0 && !samples && rounds[0]?.record.ledger.training?.mode === "Level Test" ? (
          <div className="pt-4">
            <h2 className="label">Response structure · last five attempts</h2>
            {rounds
              .slice(-5)
              .reverse()
              .map((r) => (
                <Link className="rowlink" key={r.id} href={"/report?id=" + r.id}>
                  {DAY.format(new Date(r.record.startedAt))} · {coach(r.record).level ?? "Insufficient evidence"}
                </Link>
              ))}
          </div>
        ) : null}
        {rounds.length && !samples ? (
          <p className="taken">
            {rounds.filter((r) => r.again).length} second answers saved · {rounds.filter((r) => r.record.ledger.training?.focus).length} rounds
            with a carried goal
          </p>
        ) : null}
        {samples ? <p className="lede">Sample rounds. Development only; every line in them is invented.</p> : null}
      </Row>

      {points.length === 0 ? (
        <Row ruled>
          <p className="noted">{demo ? "Demo practice has no live assessment." : "No comparable rounds yet."}</p>
          <p className="pt-4">
            <Link href={kept.length ? "/history" : "/"} className="btn">
              {kept.length ? "Review your answers" : "Start practising"}
            </Link>
          </p>
        </Row>
      ) : (
        <>
          {points.length > 1 ? (
            <>
              <Row ruled>
                <h2 className="label">Words per turn</h2>
                <LineChart name="Words per turn" values={points.map((point) => point.wordsPerTurn)} format={whole} when={when} />
              </Row>
              <Row ruled>
                <h2 className="label">Flagged per 100 words</h2>
                <LineChart name="Flagged per 100 words" values={points.map((point) => point.flaggedPer100)} format={one} when={when} />
              </Row>
              <Row ruled>
                <h2 className="label">Turns taken as an answer, of every 100</h2>
                <LineChart
                  name="Turns taken as an answer, of every 100"
                  values={points.map((point) => (point.answered / point.turns) * 100)}
                  format={whole}
                  when={when}
                />
              </Row>
            </>
          ) : (
            <Row ruled>
              <p className="noted">One round so far. The charts start with the second.</p>
            </Row>
          )}

          {!samples && rounds.length && !demo ? (
            <Row ruled>
              <Link className="btn" href={"/round?repeat=" + encodeURIComponent(rounds.at(-1)!.id)}>
                Repeat with the same settings
              </Link>
            </Row>
          ) : null}
          <Row ruled>
            <h2 className="label">Every round</h2>
            <div className="tablewrap" tabIndex={0} role="group" aria-label="Every round, as a table">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col" className="right">
                      Round
                    </th>
                    <th scope="col">Started</th>
                    <th scope="col" className="right">
                      Words per turn
                    </th>
                    <th scope="col" className="right">
                      Flagged per 100 words
                    </th>
                    <th scope="col" className="right">
                      Taken as an answer
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {points.map((point, index) => (
                    <tr key={point.id}>
                      <td className="num">{index + 1}</td>
                      <td>
                        <Link href={`/report?id=${point.id}`} className="link inline-flex min-h-12 items-center">
                          <LocalTime iso={point.startedAt} />
                          {coach(rounds.find((r) => r.id === point.id)!.record).level}
                        </Link>
                      </td>
                      <td className={point.wordsPerTurn === null ? "right" : "num"}>
                        {point.wordsPerTurn === null ? "No words" : whole(point.wordsPerTurn)}
                      </td>
                      <td className={point.flaggedPer100 === null ? "right" : "num"}>
                        {point.flaggedPer100 === null ? "No words" : one(point.flaggedPer100)}
                      </td>
                      <td className="right">{ofTurns(point.answered, point.turns)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="lede">
              Word lists do the counting, so some flagged words are not habits. How a turn was taken is the examiner&apos;s reading of it.
            </p>
          </Row>
        </>
      )}

      {DEV_TOOLS && !samples ? (
        <Row ruled>
          <Link href="/progress?samples" className="link inline-flex min-h-12 items-center text-sm">
            Show the sample rounds (development only)
          </Link>
        </Row>
      ) : null}
    </>
  );
}

export default function ProgressPage() {
  return (
    <Suspense fallback={<Row>{null}</Row>}>
      <Progress />
    </Suspense>
  );
}
