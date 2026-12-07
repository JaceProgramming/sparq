"use client";

import Link from "next/link";
import { useRounds, useSettings } from "../../components/hooks.ts";
import { LocalTime, Row } from "../../components/parts.tsx";
import { DEV_TOOLS } from "../../lib/build.ts";
import { leftOpenCount, noRoundsYet, turnsCount } from "../../lib/copy.ts";
import { summarize } from "../../lib/report-model.ts";
import type { StoredRound } from "../../lib/rounds.ts";
import { SAMPLES } from "../../lib/samples.ts";

function RoundList({ rounds }: { rounds: readonly StoredRound[] }) {
  return (
    <ul>
      {rounds.map(({ id, record }) => {
        const round = summarize(record);
        return (
          <li key={id}>
            <Link href={`/report?id=${id}`} className="rowlink">
              <span className="noted block font-medium">{round.motion}</span>
              <span className="taken block">
                <LocalTime iso={round.startedAt} />
                {`. ${turnsCount(round.turns)}. ${leftOpenCount(round.open)}.`}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export default function HistoryPage() {
  const rounds = useRounds();
  const { turns } = useSettings();
  // Newest first.
  const newest = [...rounds].reverse();
  return (
    <>
      <Row>
        <h1 className="part">History</h1>
        <p className="lede">Rounds are kept in this tab only, until it is closed or reloaded.</p>
      </Row>
      <Row ruled>
        {newest.length > 0 ? (
          <RoundList rounds={newest} />
        ) : (
          <>
            <p className="noted">{noRoundsYet(turns)}</p>
            <p className="pt-6">
              <Link href="/round" className="btn btn--primary">
                New round
              </Link>
            </p>
          </>
        )}
      </Row>
      {DEV_TOOLS ? (
        <Row ruled>
          <h2 className="label">Sample rounds. Development only; every line in them is invented.</h2>
          <RoundList rounds={SAMPLES} />
        </Row>
      ) : null}
    </>
  );
}
