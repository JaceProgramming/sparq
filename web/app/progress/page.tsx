"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";
import { useInBrowser, useRounds, useSettings } from "../../components/hooks.ts";
import { LineChart } from "../../components/line-chart.tsx";
import { LocalTime, Row } from "../../components/parts.tsx";
import { DEV_TOOLS } from "../../lib/build.ts";
import { noRoundsYet, ofTurns } from "../../lib/copy.ts";
import { progressPoints } from "../../lib/progress-model.ts";
import { SAMPLES } from "../../lib/samples.ts";

const one = (value: number) => (Math.round(value * 10) / 10).toFixed(1);
const whole = (value: number) => String(Math.round(value));
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

function Progress() {
  const kept = useRounds();
  const { turns } = useSettings();
  const inBrowser = useInBrowser();
  const asked = useSearchParams().get("samples") !== null;
  const samples = DEV_TOOLS && asked;
  const rounds = samples ? SAMPLES : kept;
  const points = useMemo(() => progressPoints(rounds), [rounds]);
  const when = points.map((point) => DAY.format(new Date(point.startedAt)));

  // Rounds live in the browser, so the server and the first paint cannot know them.
  if (!inBrowser) return <Row>{null}</Row>;
  return (
    <>
      <Row>
        <h1 className="part">Progress</h1>
        <p className="lede">Counts from your rounds, oldest first. A round with no turns is left out.</p>
        {samples ? <p className="lede">Sample rounds. Development only; every line in them is invented.</p> : null}
      </Row>

      {points.length === 0 ? (
        <Row ruled>
          <p className="noted">{rounds.length === 0 ? noRoundsYet(turns) : "None of your rounds has a turn in it."}</p>
          <p className="pt-6">
            <Link href="/round" className="btn btn--primary">
              New round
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
                <LineChart name="Turns taken as an answer, of every 100" values={points.map((point) => (point.answered / point.turns) * 100)} format={whole} when={when} />
              </Row>
            </>
          ) : (
            <Row ruled>
              <p className="noted">One round so far. The charts start with the second.</p>
            </Row>
          )}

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
                        </Link>
                      </td>
                      <td className={point.wordsPerTurn === null ? "right" : "num"}>{point.wordsPerTurn === null ? "No words" : whole(point.wordsPerTurn)}</td>
                      <td className={point.flaggedPer100 === null ? "right" : "num"}>{point.flaggedPer100 === null ? "No words" : one(point.flaggedPer100)}</td>
                      <td className="right">{ofTurns(point.answered, point.turns)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="lede">Word lists do the counting, so some flagged words are not habits. How a turn was taken is the examiner&apos;s reading of it.</p>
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
