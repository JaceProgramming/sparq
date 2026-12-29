"use client";

import Link from "next/link";
import { useState } from "react";
import { findRounds } from "../../lib/study.ts";
import { useRounds, useSettings } from "../../components/hooks.ts";
import { LocalTime, Row } from "../../components/parts.tsx";
import { DEV_TOOLS } from "../../lib/build.ts";
import { KEPT_HERE, leftOpenCount, noRoundsYet, turnsCount } from "../../lib/copy.ts";
import { comparisonReason, modeOf, modes, source } from "../../lib/coach.ts";
import { summarize } from "../../lib/report-model.ts";
import type { StoredRound } from "../../lib/rounds.ts";
import { SAMPLES } from "../../lib/samples.ts";

function RoundList({ rounds }: { rounds: readonly StoredRound[] }) {
  return (
    <ul>
      {rounds.map(({ id, record, again, recalls }) => {
        const round = summarize(record);
        return (
          <li key={id}>
            <Link href={`/report?id=${encodeURIComponent(id)}`} className="rowlink">
              <span className="label">
                {modeOf(record)} · {source(record) === "demo" ? "Demo" : record.input}
                {record.ended === "stopped" ? " · Ended early" : again ? " · Second answer saved" : ""}
                {recalls?.length ? " · "+recalls.length+" follow-up attempts":null}
              </span>
              <span className="noted block font-medium">{round.motion}</span>
              <span className="taken block">
                <LocalTime iso={round.startedAt} />
                {`. ${turnsCount(round.turns)}. ${leftOpenCount(round.open)}.`}
              </span>
              {record.ledger.training && source(record) === "live" ? (
                <span className="taken block">{comparisonReason(record) ?? "Included in Progress"}</span>
              ) : null}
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
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<Parameters<typeof findRounds>[2]>("");
  const [filter, setFilter] = useState<Parameters<typeof findRounds>[3]>("all");
  const newest = findRounds(rounds, query, mode, filter);
  return (
    <>
      <Row>
        <h1 className="part">History</h1>
        <p className="lede">{KEPT_HERE}</p>
        {rounds.length ? (
          <div className="pt-4">
            <input
              type="search"
              className="field field--plain"
              aria-label="Search your topics and replies"
              placeholder="Search topics and replies"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="study-pair pt-2">
              <select aria-label="Training mode" className="study-select" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
                <option value="">All modes</option>
                {modes.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
              <select
                aria-label="Review status"
                className="study-select"
                value={filter}
                onChange={(e) => setFilter(e.target.value as typeof filter)}
              >
                <option value="all">All rounds</option>
                <option value="open">To practise</option>
                <option value="reviewed">Reviewed</option>
                <option value="stopped">Ended early</option>
                <option value="comparable">Comparable</option>
              </select>
            </div>
          </div>
        ) : null}
      </Row>
      <Row ruled>
        {newest.length > 0 ? (
          <RoundList rounds={newest} />
        ) : rounds.length ? (
          <p role="status">No matching rounds. Try a different word or filter.</p>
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
