import type { SessionRecord } from "../../src/harness/record.ts";
import { speechMarks } from "../../src/harness/stats.ts";
import { carryGoal, coach, comparable, group, source } from "./coach.ts";
import { buildReport } from "./report-model.ts";
import { topics } from "./motions.ts";
import type { StoredRound } from "./rounds.ts";

export function answerFacts(text: string) {
  const marks = speechMarks(text);
  return {
    marked: marks.length,
    phrases: [...new Set(marks.map((m) => m.phrase))],
    questions: text.match(/\?/g)?.length ?? 0,
    numbers: text.match(/\b\d+(?:[.,]\d+)?%?/g) ?? [],
    examples: text.match(/\b(?:for example|for instance|such as)\b/gi)?.length ?? 0,
  };
}

/** Only a public library topic may be placed in the setup link. */
export function phrasePractice(original: string) {
  const index = topics.findIndex((t) => t.motion === original);
  const others = topics.filter((t) => t.area !== topics[index]?.area);
  const topic = others[Math.max(0, index) % others.length]!.motion;
  return { topic, href: "/round?mode=Conversation&goal=Precision&topic=" + encodeURIComponent(topic) };
}

export function phrasebook(list: readonly StoredRound[]) {
  const found = new Map<
    string,
    {
      phrase: string;
      reason: string;
      revision?: string;
      id: string;
      turn: number;
      question: string;
      topic: string;
      answer: string;
      rounds: number;
    }
  >();
  for (const item of list) {
    const seen = new Set<string>();
    const { rows, edits } = coach(item.record);
    for (const t of rows) {
      const answer = t.userText!;
      const add = (phrase: string, reason: string, revision?: string) => {
        const key = phrase.toLowerCase().trim();
        if (!key || seen.has(key)) return;
        seen.add(key);
        found.set(key, {
          phrase: key,
          reason,
          ...(revision ? { revision } : {}),
          id: item.id,
          turn: t.turn,
          question: item.record.log[t.turn - 1]!.final,
          topic: item.record.motion,
          answer,
          rounds: (found.get(key)?.rounds ?? 0) + 1,
        });
      };
      for (const e of edits.filter((e) => e.turn === t.turn)) add(e.phrase, e.reason, e.revision);
      for (const m of speechMarks(answer))
        add(
          m.phrase,
          m.kind === "hedge"
            ? "Is this uncertainty intentional? Try stating your view first."
            : m.kind === "vague"
              ? "Which result or amount would make this clearer?"
              : "Read it aloud with and without the phrase. Does the meaning change?",
        );
      if (/\bit depends\b/i.test(answer)) add("it depends", "Name the condition that changes your answer.");
      if (/\bit(?: is|['’]s) important\b/i.test(answer)) add("it's important", "Describe what would happen without it.");
    }
  }
  return [...found.values()].reverse().sort((a, b) => b.rounds - a.rounds);
}

export function duePractice(list: readonly StoredRound[], now: number, server: "live" | "demo") {
  const day = 86400000;
  return list
    .flatMap((item) => {
      const r = item.record;
      if (source(r) !== server || r.ended !== "closed") return [];
      const history = item.recalls ?? [];
      const stage = ([1, 3, 7, 30] as const)[history.length];
      if (!stage) return [];
      const last = history.at(-1);
      const due = Math.max(Date.parse(r.endedAt) + stage * day, last ? Date.parse(last.at) + day : 0);
      if (due > now) return [];
      const review = buildReport(r).review;
      const turn = last?.turn ?? item.again?.turn ?? review.evidence?.turn;
      if (!turn || !coach(r).rows.some((row) => row.turn === turn)) return [];
      const options = topics.filter((t) => t.motion !== r.motion && !list.slice(-10).some((s) => s.record.motion === t.motion));
      const next = options[Math.floor(Date.parse(r.endedAt) / day) % options.length] ?? options[0]!;
      return [
        {
          id: item.id,
          stage,
          due,
          turn,
          cue: carryGoal(review),
          topic: stage === 3 ? next.motion : r.motion,
          question: stage === 3 ? "Apply the same skill to this new topic. What would you say?" : r.log[turn - 1]!.final,
        },
      ];
    })
    .sort((a, b) => a.due - b.due);
}

/** Compare only like-for-like opening answers. Demo comparisons are for reading, never scoring. */
export function matchRounds(list: readonly StoredRound[]) {
  const first = new Map<string, StoredRound>();
  const pairs = new Map<string, { before: StoredRound; after: StoredRound }>();
  for (const item of [...list].sort((a, b) => Date.parse(a.record.startedAt) - Date.parse(b.record.startedAt))) {
    const r = item.record;
    if (!r.ledger.training || r.ended !== "closed" || !coach(r).rows.some((t) => t.turn === 1)) continue;
    if (source(r) === "live" && !comparable(r)) continue;
    const key = JSON.stringify([source(r), group(r), r.ledger.training.audience, r.motion, r.log[0]?.final]);
    const before = first.get(key);
    if (before) pairs.set(key, { before, after: item });
    else first.set(key, item);
  }
  return [...pairs.values()].reverse();
}

/** Count internal quiet runs of two seconds or more. One RMS observation per 100 ms. */
export function quietGaps(levels: readonly number[]) {
  let started = false,
    quiet = 0,
    gaps = 0;
  for (const level of levels) {
    if (level < 0.015) {
      if (started) quiet++;
    } else {
      if (quiet >= 20) gaps++;
      quiet = 0;
      started = true;
    }
  }
  return gaps;
}

export function voiceSummary(record: SessionRecord) {
  const { rows, wpm } = coach(record);
  const timed = rows.filter((t) => t.signals?.input === "voice" && (t.signals.speechMs ?? 0) > 0);
  const seconds = timed.reduce((n, t) => n + t.signals.speechMs!, 0) / 1000;
  const observed = comparable(record) ? rows.filter((t) => t.observation && !t.observerFailed) : [];
  return {
    seconds: seconds || null,
    wpm: seconds ? wpm : null,
    direct: observed.filter((t) => t.observation!.addresses_question === "yes").length,
    observed: observed.length,
    evidence: observed.find((t) => t.observation!.support === "concrete")?.turn,
    claim: observed.find((t) => t.observation!.stance === "states")?.turn,
  };
}
