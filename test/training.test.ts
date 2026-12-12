import assert from "node:assert/strict";
import test from "node:test";
import { SparSession } from "../src/harness/engine.ts";
import { defaultConfig } from "../src/harness/config.ts";
import { check } from "../src/harness/guards.ts";
import { sessionRecord } from "../src/harness/record.ts";
import { StandInBrain, standInPlan } from "../web/lib/standin-brain.ts";
import { motionProblem, topics } from "../web/lib/motions.ts";
import { coach, comparable, carryGoal, goalReview } from "../web/lib/coach.ts";
import { failureReply } from "../web/lib/brain-wire.ts";
import { transition, initialView } from "../web/lib/round-machine.ts";
import { Budget, limited } from "../web/lib/budget.ts";
import { runEffect } from "../web/lib/round-driver.ts";
import {
  parseRounds,
  setShelf,
  addRound,
  getRounds,
  temporaryRound,
  removeAllRounds,
  removeRound,
  ROUNDS_KEY,
  keepFor,
  retention,
} from "../web/lib/rounds.ts";
import { verifiedSuggestion } from "../src/harness/brain.ts";
import { buildReport } from "../web/lib/report-model.ts";

function round(mode: "Conversation" | "Simulation" | "Speech" | "Level Test" | "Debate", maxTurns = 6) {
  const session = new SparSession(
    new StandInBrain({ ...standInPlan(), delayMs: 0 }, 25),
    defaultConfig({ maxTurns }),
    "Schools should offer free transport.",
    { mode, difficulty: "Standard", minutes: 1, source: "demo" },
  );
  session.open();
  return session;
}
const record = (s: SparSession) => sessionRecord(s, { input: "text", startedAt: "2026-12-12", endedAt: "2026-12-12" });
test("every training path has an opening, guarded replies and an end", async () => {
  for (const mode of ["Conversation", "Simulation", "Speech", "Level Test", "Debate"] as const) {
    const n = mode === "Speech" ? 3 : 6;
    const s = round(mode, n);
    if (mode !== "Debate") assert.doesNotMatch(s.log[0]!.final, /Where do you stand/);
    for (let i = 0; i < n; i++) await s.respond("Parents need a shorter commute because their children change buses twice.");
    assert.ok(s.done);
    for (const line of s.log) assert.ok(check(line.final, line.move, 25).ok, line.final);
    if (mode !== "Debate") assert.equal(s.log.filter((l) => l.move.kind === "follow_up").length, n - 1);
    assert.equal(comparable(record(s)), false);
  }
});
test("a clarification preserves the question without an evasion", async () => {
  const s = round("Debate");
  const t = await s.respond("Could you rephrase the question?");
  assert.equal(t.move.kind, "simplify");
  assert.equal(s.ledger.counters.evasionStreak, 0);
  assert.equal(t.kind, "clarifying");
});
test("topic library and the completed opening are bounded", () => {
  assert.equal(new Set(topics.map((t) => t.area)).size, 12);
  assert.ok(new Set(topics.map((t) => t.motion)).size >= 120);
  for (const t of topics) assert.equal(motionProblem(t.motion), null, t.motion);
  assert.equal(motionProblem("U.S. cities should restrict traffic."), null);
  for (const t of ["Should we switch？", "Text.Second sentence.", "word ".repeat(18), "x".repeat(300)]) assert.ok(motionProblem(t));
});
test("demo reports do not diagnose proficiency and exclude withheld replies", async () => {
  const s = round("Speech", 3);
  await s.respond("He don't know about the proposal.");
  const r = record(s);
  assert.match(coach(r).edits[0]!.revision, /doesn.t/);
  assert.equal(coach(r).level, null);
  r.log[1]!.excluded = true;
  assert.equal(coach(r).edits.length, 0);
});
test("replaying audio does not use a turn", () => {
  const v = { ...initialView("voice"), phase: "listening" as const, line: "Why?", lineNo: 2 };
  const next = transition(v, { type: "replay" });
  assert.equal(next.view.phase, "examiner_speaking");
  assert.equal(next.view.lineNo, 2);
});
test("failure details stay private and call limits recover", () => {
  assert.doesNotMatch(JSON.stringify(failureReply(new Error("sensitive utterance"))), /sensitive/);
  const b = new Budget(2, 1, 1000);
  const release = b.take(0)!;
  assert.equal(b.take(0), null);
  release();
  b.take(1)!();
  assert.equal(b.take(2), null);
  assert.ok(b.take(1000));
});

test("a diagnostic clarification repeats the voice task without advancing", () => {
  const v = { ...initialView("voice"), phase: "learner_speaking" as const, line: "Why?", lineNo: 3 };
  const step = transition(v, { type: "repeat_task" });
  assert.equal(step.effect, null);
  assert.equal(step.view.phase, "examiner_speaking");
  assert.equal(step.view.input, "voice");
  assert.equal(step.view.lineNo, 3);
  const hidden = transition(v, { type: "background" }).view;
  assert.equal(hidden.phase, "paused");
  assert.equal(transition(hidden, { type: "tap_resume" }).view.phase, v.phase);
});

test("switching to text opens once even if the microphone never responds", async () => {
  const session = new SparSession(new StandInBrain(standInPlan(), 25), defaultConfig(), "A test.");
  const signal = new AbortController();
  const voice = { connect: () => new Promise<boolean>(() => {}), prepare: async () => assert.fail("no sound"), stop: () => {} };
  const events: string[] = [];
  const opening = runEffect(
    { type: "open" },
    {
      session,
      cancelVoice: signal.signal,
      voiceNow: () => (signal.signal.aborted ? null : voice),
      phaseNow: () => "thinking",
      gone: () => false,
      dispatch: (e) => events.push(e.type),
      ahead: () => {},
      spoken: () => {},
      sentAt: () => {},
      later: (f) => f(),
    },
  );
  signal.abort();
  await opening;
  assert.deepEqual(events, ["line_ready"]);
  assert.equal(session.log.length, 1);
});

test("report-only, retention, stale writes and deletion do not duplicate transcripts", () => {
  const items = new Map<string, string>();
  setShelf({ getItem: (key) => items.get(key) ?? null, setItem: (k, v) => items.set(k, v), removeItem: (k) => items.delete(k) });
  const data = record(round("Conversation"));
  const id = addRound(data, { temporary: true });
  assert.equal(temporaryRound()?.id, id);
  assert.equal(items.has(ROUNDS_KEY), false);
  const saved = addRound(data);
  const old = JSON.parse(items.get(ROUNDS_KEY)!);
  old.rounds.push({ id: "bad" });
  items.set(ROUNDS_KEY, JSON.stringify(old));
  removeRound(saved);
  assert.ok(![...items.values()].join("").includes(data.motion));
  addRound({ ...data, endedAt: "2020-01-01" });
  keepFor("7");
  assert.equal(retention(), "7");
  assert.equal(getRounds().length, 0);
  removeAllRounds();
  assert.equal(temporaryRound(), undefined);
  setShelf(null);
});

test("streamed oversized requests are rejected before dispatch", async () => {
  const request = new Request("http://localhost", { method: "POST", body: "123456" });
  assert.equal((await limited(request, 5, async () => assert.fail("should not call"))).status, 413);
});

test("long conversations and role plays have distinct questions, even offline", async () => {
  for (const mode of ["Conversation", "Simulation"] as const) {
    const s = round(mode, 16);
    for (let i = 0; i < 16; i++) await s.respond(i === 0 ? "What is your budget?" : "We can arrange a second meeting.");
    if (mode === "Simulation") assert.match(s.log[1]!.final, /budget|spend|cost/i);
    assert.equal(new Set(s.log.map((t) => t.final)).size, 17);
    for (const t of s.log) assert.ok(check(t.final, t.move, 25).ok, t.final);
  }
});
test("six synthetic observations give an explainable structure band only when eligible", async () => {
  const s = round("Level Test", 6);
  for (let i = 0; i < 6; i++)
    await s.respond("My team changed the meeting because several people needed a later train to the airport that morning.");
  const r = record(s);
  r.ledger.training!.source = "live";
  for (const t of r.log)
    if (t.observation) {
      t.observation.addresses_question = "yes";
      t.observation.support = "concrete";
    }
  assert.match(coach(r).level ?? "", /^3/);
  r.log[1]!.signals.assisted = true;
  assert.equal(coach(r).level, null);
  r.log[1]!.signals.assisted = false;
  r.log[3]!.observerFailed = true;
  assert.equal(coach(r).level, null);
  assert.equal(comparable(r), false);
});

test("damaged logs are isolated and a tab cannot resurrect a removed round", () => {
  const items = new Map<string, string>();
  setShelf({ getItem: (key) => items.get(key) ?? null, setItem: (key, val) => items.set(key, val), removeItem: (key) => items.delete(key) });
  const data = record(round("Simulation"));
  const gone = addRound(data);
  const { rounds } = JSON.parse(items.get(ROUNDS_KEY)!);
  const broken = { ...rounds[0], record: { ...data, log: [null] } };
  assert.equal(parseRounds(JSON.stringify({ rounds: [broken] })).length, 0);
  items.set(ROUNDS_KEY, JSON.stringify({ rounds: [{ ...rounds[0], id: "elsewhere" }] }));
  const newest = addRound(data);
  assert.deepEqual(
    getRounds().map((r) => r.id),
    ["elsewhere", newest],
  );
  assert.ok(!getRounds().some((r) => r.id === gone));
  setShelf(null);
});

test("a model wording suggestion must quote the learner and avoid approval", () => {
  const s = { original: "it work", revision: "it works", reason: "Match the subject and verb." };
  assert.deepEqual(verifiedSuggestion(s, "Usually it work."), s);
  assert.equal(verifiedSuggestion(s, "The service is slow."), undefined);
  assert.equal(verifiedSuggestion({ ...s, reason: "Great job." }, "it work"), undefined);
});

test("the next topic carries a fixed exercise and detects recurrence without carrying the original quote", async () => {
  const s = round("Speech", 3);
  await s.respond("He don't take the bus at dawn.");
  const r = record(s);
  const cue = carryGoal(buildReport(r).review);
  assert.doesNotMatch(cue, /bus/);
  r.ledger.training!.focus = cue;
  assert.match(goalReview(r) ?? "", /turn 1/);
});
