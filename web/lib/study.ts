import { goals, scenarios } from "./goals.ts";
import type { Training } from "../../src/harness/types.ts";
import { speechStats } from "../../src/harness/stats.ts";
import { carryGoal, coach, comparable, group, modeOf, source } from "./coach.ts";
import { motionProblem, topics, TURN_CHOICES } from "./motions.ts";
import { buildReport } from "./report-model.ts";
import type { StoredRound } from "./rounds.ts";

type Source = Training["source"];
type Mode = Training["mode"];
export interface Plan {
  motion: string;
  turns: number;
  input: "voice" | "text";
  training: Training;
}

// A URL alone cannot open a microphone, call a model or replay a previous start.
let pending: { token: string; plan: Plan; at: number } | null = null;
export function armStart(plan: Plan, at: number) {
  const token = crypto.randomUUID();
  pending = { token, plan, at };
  return token;
}
export function takeStart(token: string | null, now: number) {
  if (!pending || pending.token !== token) return null;
  const { at, plan } = pending;
  pending = null;
  return now >= at && now - at < 30000 ? plan : null;
}

export function repeatPlan(item: StoredRound, server: Source, voiceAvailable: boolean): Plan | null {
  const r = item.record;
  const training = r.ledger.training;
  if (
    !training ||
    training.source !== server ||
    motionProblem(r.motion) ||
    !TURN_CHOICES.includes(r.settings.maxTurns) ||
    (r.input === "voice" && !voiceAvailable)
  )
    return null;
  const { mode, difficulty, minutes, audience } = training;
  return {
    motion: r.motion,
    turns: r.settings.maxTurns,
    input: r.input,
    training: {
      mode,
      difficulty,
      minutes,
      source: server,
      ...(audience ? { audience: audience.slice(0, 70) } : {}),
    },
  };
}

export function suggestedDifficulty(list: readonly StoredRound[]): Training["difficulty"] | null {
  const last = list.at(-1)?.record;
  if (!last || !comparable(last) || modeOf(last) === "Level Test") return null;
  const recent = list.filter(({ record }) => comparable(record) && group(record) === group(last)).slice(-2);
  if (recent.length < 2) return null;
  const evidence = recent.map(({ record }) => coach(record).rows);
  if (evidence.some((rows) => rows.length < 3)) return null;
  const level = last.ledger.training?.difficulty;
  if (
    level !== "Challenge" &&
    evidence.every(
      (rows) => rows.every((t) => t.observation?.addresses_question === "yes") && rows.some((t) => t.observation?.support === "concrete"),
    )
  )
    return level === "Guided" ? "Standard" : "Challenge";
  if (
    level !== "Guided" &&
    evidence.every((rows) => rows.filter((t) => t.observation?.addresses_question === "no").length > rows.length / 2)
  )
    return level === "Challenge" ? "Standard" : "Guided";
  return null;
}

const dayMs = 86400000;
export function nextPractice(list: readonly StoredRound[], now: number, server: Source) {
  const same = list.filter(({ record }) => source(record) === server);
  const last = same.findLast(({ record }) => coach(record).rows.length > 0);
  const previous = last?.record.ledger.training;
  const reviewData = last ? buildReport(last.record, last).review : null;
  const recent = new Set(same.slice(-10).map((r) => r.record.motion));
  const available = topics.filter((t) => !recent.has(t.motion));
  const next = available[(Math.floor(now / dayMs) + same.length) % available.length]!;
  const task = reviewData?.evidence?.turn;
  const mode =
    previous?.mode === "Level Test"
      ? task === 5 || task === 6
        ? "Speech"
        : task === 3 || task === 4
          ? "Debate"
          : "Conversation"
      : (previous?.mode ?? "Conversation");
  const sourceGoal = reviewData?.evidence ? carryGoal(reviewData) : null;
  const suggested = last && last === same.at(-1) ? suggestedDifficulty(same) : null;
  const plan: Plan = {
    motion: next.motion,
    turns: 3,
    input: server === "live" ? (last?.record.input ?? "voice") : "text",
    training: {
      mode,
      source: server,
      difficulty: suggested ?? previous?.difficulty ?? "Standard",
      minutes: mode === "Speech" ? 1 : 0,
      ...(mode === "Simulation" || mode === "Speech" ? { audience: next.role } : {}),
      ...(sourceGoal ? { focus: sourceGoal } : {}),
    },
  };
  const review =
    last && !last.again && reviewData?.evidence && last.record.ended === "closed"
      ? {
          id: last.id,
          headline: reviewData.headline,
          excerpt: reviewData.evidence.quote,
          turn: reviewData.evidence.turn,
        }
      : null;
  return { plan, review, suggested, area: next.area };
}

/** Reuse the selected report's goal, even when it predates the last round on Home. */
export function followOn(list: readonly StoredRound[], item: StoredRound, now: number, server: Source): Plan | null {
  const { record } = item;
  if (
    server !== "demo" ||
    record.ledger.training?.source !== "demo" ||
    record.ended !== "closed" ||
    modeOf(record) === "Level Test" ||
    !coach(record).rows.length
  )
    return null;
  return nextPractice([...list.filter((r) => r.id !== item.id), item], now, server).plan;
}

export function findRounds(
  list: readonly StoredRound[],
  query: string,
  mode: Mode | "",
  filter: "all" | "open" | "reviewed" | "stopped" | "comparable",
) {
  const text = query.trim().toLowerCase();
  return list
    .filter(
      ({ record: r, again, recalls }) =>
        (!mode || modeOf(r) === mode) &&
        (!text ||
          r.motion.toLowerCase().includes(text) ||
          r.log.some((t) => t.userText?.toLowerCase().includes(text)) ||
          again?.text.toLowerCase().includes(text) ||
          recalls?.some((a) => a.text.toLowerCase().includes(text) || a.topic?.toLowerCase().includes(text))) &&
        (filter === "all" ||
          (filter === "stopped" && r.ended === "stopped") ||
          (filter === "comparable" && comparable(r)) ||
          (filter === "reviewed" && !!again) ||
          (filter === "open" && !again && r.ended === "closed" && coach(r).rows.length > 0)),
    )
    .reverse();
}

export function studyWeek(list: readonly StoredRound[], now: number) {
  const since = new Date(now);
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - 6);
  const checks = new Map<string, { phrase: string; reason: string; revision: string; id: string; turn: number; rounds: number }>();
  const waits: number[] = [];
  let rounds = 0,
    words = 0,
    graded = 0,
    again = 0,
    reviewable = 0,
    reviewed = 0;
  for (const { id, record, voiceTimings, again: revision } of list) {
    const end = Date.parse(record.endedAt);
    if (!Number.isFinite(end) || end < since.getTime() || end > now) continue;
    const profile = coach(record);
    if (!profile.rows.length) continue;
    rounds++;
    if (comparable(record)) graded++;
    const retried = revision?.turn && profile.rows.some((t) => t.turn === revision.turn);
    if (retried) again++;
    if (record.ended === "closed" && (!revision || revision.turn)) {
      reviewable++;
      if (retried) reviewed++;
    }
    words += speechStats(profile.rows.map((t) => t.userText!)).words;
    const seen = new Set<string>();
    for (const edit of profile.edits) {
      const key = edit.phrase.toLowerCase().trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      checks.set(key, {
        phrase: edit.phrase,
        reason: edit.reason,
        revision: edit.revision,
        id,
        turn: edit.turn,
        rounds: (checks.get(key)?.rounds ?? 0) + 1,
      });
    }
    if (source(record) === "live" && record.input === "voice") {
      for (const row of voiceTimings ?? []) {
        if (row.lineNo > 1 && row.status === "playback-started" && row.waitMs !== null && Number.isFinite(row.waitMs) && row.waitMs >= 0)
          waits.push(row.waitMs);
      }
    }
  }
  waits.sort((a, b) => a - b);
  const n = waits.length;
  const wait = n
    ? { n, median: (waits[Math.floor((n - 1) / 2)]! + waits[Math.floor(n / 2)]!) / 2, p95: waits[Math.ceil(0.95 * n) - 1]! }
    : null;
  return {
    rounds,
    words,
    graded,
    again,
    reviewable,
    reviewed,
    wait,
    checks: [...checks.values()].reverse().sort((a, b) => b.rounds - a.rounds),
  };
}

/** A user-initiated weekly rotation. An explicit choice always takes priority. */
export function dailyPlan(list: readonly StoredRound[], now: number, server: Source): Plan {
  const { plan } = nextPractice(list, now, server);
  const day = now ? new Date(now).getDay() : 0;
  const mode = (["Conversation", "Conversation", "Debate", "Simulation", "Speech", "Debate", "Conversation"] as const)[day]!;
  const recent = list.filter((r) => source(r.record) === server);
  if (day === 0) {
    const earlier = recent.find(
      (r) =>
        r.record.ended === "closed" &&
        Date.parse(r.record.endedAt) <= now - 7 * 86400000 &&
        modeOf(r.record) !== "Level Test" &&
        r.record.input === plan.input &&
        repeatPlan(r, server, server === "live"),
    );
    if (earlier) return repeatPlan(earlier, server, server === "live")!;
  }
  const scene =
    mode === "Simulation" ? scenarios[recent.filter((r) => modeOf(r.record) === "Simulation").length % scenarios.length]! : null;
  const goal = goals[[0, 4, 3, 4, 5, 3, 1][day]!]!;
  return {
    ...plan,
    turns: mode === "Speech" ? 3 : 6,
    motion: scene?.motion ?? plan.motion,
    training: {
      mode,
      source: server,
      minutes: mode === "Speech" ? 1 : 0,
      difficulty: plan.training.difficulty,
      focus: goal.cue,
      ...(scene
        ? { audience: scene.role }
        : mode === "Speech"
          ? { audience: topics.find((t) => t.motion === plan.motion)?.role ?? "a colleague" }
          : {}),
    },
  };
}
