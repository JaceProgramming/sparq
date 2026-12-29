"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { matchRounds, phrasebook, phrasePractice, voiceSummary } from "../lib/practice-cycle.ts";
import { countAnswer } from "../lib/report-model.ts";
import { group, modeOf, source, coach } from "../lib/coach.ts";
import type { StoredRound } from "../lib/rounds.ts";
import { Answer } from "./again.tsx";
import { Row, LocalTime } from "./parts.tsx";
import { SavedClip } from "./local-clip.tsx";
import { RehearsalAudio } from "./practice-rehearsal.tsx";

function WordingDrill({ entry }: { entry: ReturnType<typeof phrasebook>[number] }) {
  const [draft, setDraft] = useState("");
  const target = phrasePractice(entry.topic);
  return (
    <div className="practice-stack">
      <p className="noted">{entry.question}</p>
      <Answer label={"Turn " + entry.turn} answer={countAnswer(entry.answer)} />
      <p>{entry.reason}</p>
      {entry.revision ? (
        <details className="picker">
          <summary>Possible wording</summary>
          <p className="noted">{entry.revision}</p>
        </details>
      ) : null}
      <label className="label">
        Try another version
        <textarea rows={2} className="field" value={draft} maxLength={3000} onChange={(e) => setDraft(e.target.value)} />
      </label>
      {draft.trim() ? <Answer label="Your draft" answer={countAnswer(draft)} /> : null}
      <p className="taken">This draft disappears when you leave.</p>
      <Transfer topic={target.topic} goal={"Reconsider “" + entry.phrase + "” in a new context."} />
      <div className="study-split">
        <Link className="study-link" href={"/report?id=" + entry.id + "#turn-" + entry.turn}>
          Read the exchange
        </Link>
        <Link className="btn" href={target.href}>
          Try this topic in a round
        </Link>
      </div>
    </div>
  );
}

export function StudyProgress({ list, server }: { list: readonly StoredRound[]; server: "demo" | "live" }) {
  const [query, setQuery] = useState("");
  const [choice, select] = useState("");
  const phrases = useMemo(() => phrasebook(list), [list]);
  const pairs = useMemo(() => matchRounds(list), [list]);
  const matched = phrases.filter((p) => p.phrase.includes(query.trim().toLowerCase()));
  const pair = pairs.find((p) => p.after.id === choice) ?? pairs[0];
  const repeat = [...list]
    .reverse()
    .find((r) => r.record.ended === "closed" && source(r.record) === server && coach(r.record).rows.some((t) => t.turn === 1));
  const recordings = list
    .flatMap((r) => {
      const turns = new Set(coach(r.record).rows.map((t) => t.turn));
      return Object.entries(r.clips ?? {})
        .filter(([slot]) => slot.startsWith("turn-") && turns.has(Number(slot.slice(5))))
        .map(([, clip]) => clip);
    })
    .filter((clip) => clip.seconds !== null && clip.gaps !== null);
  const recalls = list.reduce((n, r) => n + (r.recalls?.filter((a) => coach(r.record).rows.some((t) => t.turn === a.turn)).length ?? 0), 0);
  return (
    <>
      <Row ruled>
        <div className="study-split">
          <h2 className="part">Your phrasebook</h2>
          <span className="label">All saved rounds</span>
        </div>
        <p className="taken">Check the context. A repeated phrase can be intentional.</p>
        {phrases.length ? (
          <>
            <input
              className="field field--plain"
              type="search"
              aria-label="Find a phrase"
              placeholder="Find a phrase"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {matched.length === 0 ? <p role="status">No matching phrases. Clear the search to see all.</p> : null}
            {matched.map((entry) => (
              <details
                key={entry.phrase}
                className="picker border-b border-rule"
                onToggle={(e) => {
                  if (!e.currentTarget.open) for (const nested of e.currentTarget.querySelectorAll("details")) nested.open = false;
                }}
              >
                <summary>
                  {entry.phrase} · {entry.rounds} {entry.rounds === 1 ? "round" : "rounds"}
                </summary>
                <WordingDrill key={entry.id + "-" + entry.turn} entry={entry} />
              </details>
            ))}
          </>
        ) : (
          <p className="noted pt-2">No wording matches in your saved replies.</p>
        )}
      </Row>
      <Row ruled>
        <h2 className="part">Then and now</h2>
        {recordings.length ? (
          <p className="noted pt-2">
            {recordings.length} saved turn recordings · {Math.round(recordings.reduce((n, c) => n + c.seconds!, 0))} s recorded ·{" "}
            {recordings.reduce((n, c) => n + c.gaps!, 0)} estimated quiet gaps of 2 s or more
          </p>
        ) : null}
        <p className="taken">
          {recalls} follow-up attempts · Days 1, 3, 7 and 30. Shorter storage periods can remove a round before its next review.
        </p>
        {pair ? (
          <>
            <label className="label block pt-3">
              Same opening question
              <select className="field field--plain" value={pair.after.id} onChange={(e) => select(e.target.value)}>
                {pairs.map((p) => (
                  <option key={p.after.id} value={p.after.id}>
                    {p.after.record.motion} · {modeOf(p.after.record)} · {p.after.record.ledger.training?.difficulty} ·{" "}
                    {source(p.after.record)}
                  </option>
                ))}
              </select>
            </label>
            <p className="taken">
              {group(pair.after.record)} · {source(pair.after.record) === "demo" ? "Demo self-review" : "Live"}
            </p>
            <p className="noted pt-3">{pair.after.record.log[0]!.final}</p>
            <div className="review-columns pt-3">
              {[pair.before, pair.after].map((r, i) => (
                <div key={r.id}>
                  <LocalTime iso={r.record.startedAt} />
                  <Answer id={r.id} slot="turn-1" label={i ? "Latest" : "First"} answer={countAnswer(r.record.log[1]!.userText!)} />
                  <Link href={"/report?id=" + r.id} className="study-link">
                    Open report
                  </Link>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="noted pt-3">Repeat a topic with the same settings to compare the two opening answers here.</p>
        )}
        {repeat ? (
          <Link
            className="btn study-go"
            href={"/round?repeat=" + (pair && source(pair.after.record) === server ? pair.after.id : repeat.id)}
          >
            Repeat a topic
          </Link>
        ) : null}
      </Row>
    </>
  );
}

export function RoundMeasures({ item }: { item: StoredRound }) {
  const facts = voiceSummary(item.record);
  return (
    <div className="practice-stack">
      <Link className="study-link" href={"/report?id=" + item.id}>
        <LocalTime iso={item.record.startedAt} />
      </Link>
      <p>
        {facts.seconds === null ? "No timed speech" : Math.round(facts.seconds) + " s of timed speech"} ·{" "}
        {facts.wpm === null ? "Rate unavailable" : facts.wpm + " words/min"}
      </p>
      <p className="taken">
        {facts.direct} of {facts.observed} read as direct answers · First position {facts.claim ? "in turn " + facts.claim : "not observed"}{" "}
        · First concrete support {facts.evidence ? "in turn " + facts.evidence : "not observed"}
      </p>
    </div>
  );
}

export function ReviewHistory({ item }: { item: StoredRound }) {
  const clips = Object.keys(item.clips ?? {}).filter((key) => key.startsWith("turn-"));
  const tries = item.recalls ?? [];
  if (!clips.length && !tries.length && !item.again) return null;
  return (
    <Row ruled>
      {clips.length ? (
        <details className="picker">
          <summary>Saved turn recordings · {clips.length}</summary>
          {clips.map((slot) => (
            <SavedClip key={slot} slot={slot} id={item.id} label={"Turn " + slot.slice(5)} />
          ))}
        </details>
      ) : null}
      {item.record.ended === "closed" ? (
        <p className="taken">Return home to practise from memory on days 1, 3, 7 and 30 while this round is stored.</p>
      ) : null}
      {tries.length ? (
        <details className="picker">
          <summary>Follow-up attempts · {tries.length}</summary>
          {tries.map((a) => (
            <div key={a.stage}>
              <LocalTime iso={a.at} />
              <p className="noted">{a.topic}</p>
              <Answer
                id={item.id}
                slot={"recall-" + a.stage}
                label={"Day " + a.stage + " · From turn " + a.turn}
                answer={countAnswer(a.text)}
              />
            </div>
          ))}
        </details>
      ) : null}
    </Row>
  );
}

export function Transfer({ topic, goal }: { topic: string; goal: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <details className="picker" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Apply it in 2 minutes</summary>
      <p className="noted">{goal}</p>
      <p className="taken">Try the new topic aloud, then listen once. This draft and recording disappear when you leave.</p>
      <label className="label block pt-2">
        {topic}
        <textarea className="field" rows={2} maxLength={3000} />
      </label>
      <p className="taken" id={id}>
        Local playback only.
      </p>
      {open ? <RehearsalAudio privacyId={id} /> : null}
    </details>
  );
}
