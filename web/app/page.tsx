"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useRounds, useSettings } from "../components/hooks.ts";
import { Mark, Row } from "../components/parts.tsx";
import { noRoundsYet } from "../lib/copy.ts";
import { buildReport } from "../lib/report-model.ts";

export default function HomePage() {
  const rounds = useRounds();
  const { turns } = useSettings();
  const last = rounds.at(-1);
  const report = useMemo(() => (last ? buildReport(last.record, last.unsent) : null), [last]);

  return (
    <>
      <Row>
        <h1 className="part">Home</h1>
        {last ? null : <p className="noted pt-4">{noRoundsYet(turns)}</p>}
        <p className="pt-6">
          <Link href="/round" className="btn btn--primary">
            New round
          </Link>
        </p>
      </Row>

      {last && report ? (
        <>
          <Row ruled>
            <h2 className="part">From your last round</h2>
            <p className="label pt-4">Motion</p>
            <p className="noted">{report.motion}</p>
            {report.next ? (
              <>
                <p className="label pt-4">One thing for next time</p>
                <p className="noted font-medium">{report.next.item.label}</p>
                <p className="taken">{`Turn ${report.next.item.turn}`}</p>
              </>
            ) : (
              <p className="noted pt-4">Nothing was left open when the round ended.</p>
            )}
          </Row>
          {report.next ? (
            <Row mark={<Mark speaker="examiner" />}>
              <p className="said">{report.next.question}</p>
            </Row>
          ) : null}
          <Row>
            <Link href={`/report?id=${last.id}`} className="btn">
              Open report
            </Link>
          </Row>
        </>
      ) : null}
    </>
  );
}
