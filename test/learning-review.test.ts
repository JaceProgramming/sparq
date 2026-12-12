import assert from "node:assert/strict";
import test from "node:test";
import { defaultConfig } from "../src/harness/config.ts";
import { SparSession } from "../src/harness/engine.ts";
import { sessionRecord, type SessionRecord } from "../src/harness/record.ts";
import type { Training } from "../src/harness/types.ts";
import { StandInBrain, standInPlan } from "../web/lib/standin-brain.ts";
import * as coach from "../web/lib/coach.ts";
import * as reports from "../web/lib/report-model.ts";
import * as store from "../web/lib/rounds.ts";
import { reportProgress } from "../web/lib/progress-model.ts";

async function record(mode: Training["mode"] = "Conversation", answers = ["It was very good.", "The bus leaves at seven.", "I usually read."]) {
  const s = new SparSession(
    new StandInBrain({ ...standInPlan(), delayMs: 0 }, 25),
    defaultConfig({ maxTurns: answers.length }),
    "Schools should offer free transport.",
    { mode, difficulty: "Standard", minutes: mode === "Speech" ? 1 : 0, source: "demo" },
  );
  s.open();
  for (const answer of answers) await s.respond(answer);
  return sessionRecord(s, { input: "text", startedAt: "2026-12-13", endedAt: "2026-12-13" });
}

function memory() {
  const data = new Map<string, string>();
  const shelf = {
    data,
    full: false,
    getItem: (key: string) => data.get(key) ?? null,
    setItem(key: string, text: string) {
      if (this.full) throw new Error("Quota exceeded");
      data.set(key, text);
    },
    removeItem: (key: string) => data.delete(key),
  };
  store.setShelf(shelf);
  return shelf;
}

test("grammar cues abstain in questions, embedded clauses, quotations and ambiguous quantities", async () => {
  for (const text of [
    "Does he have a car?",
    "When did she have time?",
    "I insist that he have a map.",
    "They asked, “Why did he have to go?”",
    "We should discuss about five proposals.",
    "Can she have a receipt",
  ])
    assert.deepEqual(coach.wording(text), [], text);
  assert.equal(coach.wording("He have time.")[0]?.revision, "He has time.");
  assert.equal(coach.wording("He don't know.")[0]?.revision, "He doesn't know.");
  const r = await record("Conversation", ["Does he have a car?", "No.", "Perhaps."]);
  assert.doesNotMatch(JSON.stringify(reports.buildReport(r).review), /he has a car/);
});

test("comparisons use full replies and keep a fixed original turn after an exclusion", async () => {
  const s = memory();
  const speech = await record("Speech", [Array(50).fill("I work at a public school.").join(" "), "Start early.", "We need a bus."]);
  const report = reports.buildReport(speech);
  assert.equal(report.comparison?.first?.words, 300);
  assert.equal(report.comparison?.turn, 1);
  const r = await record();
  const id = store.addRound(r);
  store.setAgain(id, { text: "It saved 20 minutes.", at: "2026-12-13", turn: 1 });
  store.setExcluded(id, 1, true);
  store.setShelf(s);
  const stored = store.getRounds()[0]!;
  const updated = reports.buildReport(stored.record);
  assert.equal(updated.review.evidence?.turn, 2);
  const pair = reports.comparisonFor(stored.record, stored.again!.turn!);
  assert.equal(pair?.turn, 1);
  assert.equal(pair?.first?.words, 4);
  assert.equal(pair?.question, r.log[0]!.final);
  assert.equal(reports.comparisonFor(r, 0), null);
  assert.equal(reports.comparisonFor(r, 99), null);
});

test("uncertain and excluded answers stay in the transcript but not the exercise, assessments or counts", async () => {
  const r = await record();
  r.ledger.training!.source = "live";
  r.log[1]!.signals.transcriptUncertain = true;
  r.log[2]!.excluded = true;
  r.ledger.weakPoints.push({ turn: 2, kind: "no_support", question: null, term: null, note: "", resolvedTurn: null });
  const report = reports.buildReport(r);
  assert.equal(report.record[0]?.learner?.segments.map((s) => s.text).join(""), "It was very good.");
  assert.equal(report.counts.words, 3);
  assert.equal(
    report.counts.tallies.reduce((n, t) => n + t.total, 0),
    0,
  );
  assert.deepEqual(
    report.review.turns.map((t) => t.turn),
    [3],
  );
  assert.equal(
    report.distribution.reduce((n, d) => n + d.count, 0),
    1,
  );
  assert.equal(reports.summarize(r).open, 0);
  assert.equal(coach.coach(r).edits.length, 0);
  assert.equal(report.assessment[0]?.level, null);
  assert.match(coach.comparisonReason(r)!, /transcript/i);
  assert.equal(coach.comparable(r), false);
  assert.equal(r.stats.words, 12);
});

test("demo, assisted, incomplete, unread and mixed rounds explain their own omissions", async () => {
  const r = await record("Level Test", Array(6).fill("I took the bus because the trip was shorter and I could work during the ride."));
  assert.match(coach.comparisonReason(r)!, /demo/i);
  assert.doesNotMatch(coach.coach(r).nextStep, /complete all six/i);
  assert.equal(coach.coach(r).level, null);
  r.ledger.training!.source = "live";
  assert.equal(coach.comparisonReason(r), null);
  r.log[2]!.signals.assisted = true;
  assert.match(coach.comparisonReason(r)!, /2.*(help|pause|replay)/i);
  r.log[2]!.signals = { input: "voice" };
  assert.match(coach.comparisonReason(r)!, /input/i);
  r.log[2]!.signals = {};
  r.log[3]!.observerFailed = true;
  assert.match(coach.comparisonReason(r)!, /3.*read/i);
  assert.equal(coach.coach(r).level, null);
  r.ended = "stopped";
  assert.match(coach.comparisonReason(r)!, /ended|stopped/i);
});

test("replacing a deleted background copy keeps the final round in this tab only", async () => {
  for (const refreshed of [false, true]) {
    const s = memory();
    const r = await record();
    const id = store.addRound({ ...r, ended: "stopped" }, { left: true });
    if (refreshed) store.removeAllRounds();
    else s.data.delete(store.ROUNDS_KEY);
    const final = store.addRound(r, { replace: id });
    assert.equal(store.getRounds().length, 0);
    assert.equal(store.temporaryRound()?.id, final);
    assert.ok(!s.getItem(store.ROUNDS_KEY)?.includes("bus"));
    assert.equal(store.leftRound(), null);
  }
});

test("import validates every row, skips duplicates and expired records, and rolls back a refused write", async () => {
  const s = memory();
  const r = await record();
  const now = new Date().toISOString();
  const recent = { ...r, endedAt: now, startedAt: now };
  store.addRound({ ...r, endedAt: "2020-01-01", startedAt: "2020-01-01" });
  store.addRound(recent);
  const [old, fresh] = store.getRounds();
  const text = store.exportRounds([old!, fresh!, fresh!], now);
  store.removeAllRounds();
  store.keepFor("7");
  assert.equal(store.importRounds(text), 1);
  assert.equal(store.importRounds(text), 0);
  assert.equal(store.getRounds()[0]?.id, fresh?.id);
  const invalid = { ...recent, ledger: { ...recent.ledger, weakPoints: [null] } };
  const damaged = { shape: 1, exportedAt: now, rounds: [fresh, { ...old, record: invalid }] };
  assert.equal(store.parseRounds(JSON.stringify(damaged)).length, 1);
  for (const input of ["{}", "{", JSON.stringify(damaged), "x".repeat(store.IMPORT_MAX_BYTES + 1)]) {
    assert.throws(() => store.importRounds(input));
  }
  assert.equal(store.getRounds().length, 1);
  store.removeAllRounds();
  s.full = true;
  assert.throws(() => store.importRounds(text));
  assert.equal(store.getRounds().length, 0);
  assert.equal(store.roundsUnsaved(), false);
  s.full = false;
  store.keepFor("private");
  assert.throws(() => store.importRounds(text));
  assert.equal(store.getRounds().length, 0);
});

test("demo and private records never supply comparison points", async () => {
  memory();
  const r: SessionRecord = await record();
  store.addRound(r);
  store.addRound(r);
  const rounds = store.getRounds();
  assert.deepEqual(reportProgress(rounds, rounds[1]!), []);
  const other = structuredClone(r);
  other.ledger.training!.source = "live";
  other.startedAt = "2026-12-14";
  store.addRound(other);
  store.addRound({ ...other, startedAt: "2026-12-15" }, { temporary: true });
  assert.deepEqual(reportProgress(store.getRounds(), store.temporaryRound()!), []);
});

test("an existing modal at the end of a clause is not a wording issue", () => {
  assert.deepEqual(coach.wording("I did what I could to help."), []);
  assert.deepEqual(coach.wording("They were doing all they could to help."), []);
  assert.equal(coach.wording("We should to leave.")[0]?.revision, "We should leave.");
});

test("the shared draft can be compared only after placeholders and the three-sentence limit are satisfied", () => {
  assert.match(reports.comparisonIssue("")!, /answer/i);
  assert.match(reports.comparisonIssue("Please [action].")!, /brackets/i);
  assert.match(reports.comparisonIssue("One. Two. Three. Four.")!, /4/);
  assert.equal(reports.comparisonIssue("Dr. Jones left. The vote went ahead. We waited."), null);
});

test("import rejects inconsistent logs and impossible measurements without disturbing other records", async () => {
  memory();
  const r = await record();
  store.addRound(r);
  const [saved] = store.getRounds();
  assert.ok(saved);
  for (const record of [
    { ...r, log: r.log.slice(1) },
    { ...r, log: r.log.slice(0, -1) },
    { ...r, log: [{ ...r.log[0], signals: { input: {} } }, ...r.log.slice(1)] },
    { ...r, transcript: [] },
    { ...r, stats: { ...r.stats, words: -1 } },
    { ...r, ledger: { ...r.ledger, definitions: [null] } },
    { ...r, ledger: { ...r.ledger, counters: { turn: -1 } } },
    { ...r, settings: { ...r.settings, maxTurns: 50000 } },
  ]) {
    const raw = JSON.stringify({ shape: 1, exportedAt: r.endedAt, rounds: [{ ...saved, id: "new", record }] });
    assert.throws(() => store.importRounds(raw));
    assert.deepEqual(store.getRounds(), [saved]);
  }
});

test("the exercise picks a relevant task even when the level test talk is unavailable", async () => {
  const r = await record("Level Test", Array(6).fill("We took the bus home because it was raining."));
  r.log[5]!.excluded = true;
  const review = reports.buildReport(r).review;
  assert.equal(review.evidence?.turn, 1);
  assert.doesNotMatch(review.headline, /opening|final request/i);
  r.log[3]!.userText = "He don't know the answer.";
  assert.match(reports.buildReport(r).review.rehearsal.pattern ?? "", /position/);
});

test("an optional style edit does not displace a recurring grammar check or a missing audience action", async () => {
  const repeated = await record("Conversation", ["It was very good.", "He don't work today.", "He don't take the bus."]);
  assert.equal(reports.buildReport(repeated).review.evidence?.turn, 2);
  const speech = await record("Speech", ["The old plan was very good.", "We saved time.", "Yes."]);
  const review = reports.buildReport(speech).review;
  assert.match(review.headline, /final request/);
  speech.ledger.training!.focus = coach.carryGoal(review);
  assert.match(coach.goalReview(speech) ?? "", /turn 1/);
});

test("a carried question goal points to evidence and drops an excluded reply", async () => {
  const r = await record("Conversation", ["We arrived in the morning.", "What happened after that?", "I took a walk."]);
  r.ledger.training!.focus = "Follow a detail with a question";
  assert.match(coach.goalReview(r) ?? "", /turn 2/);
  r.log[2]!.excluded = true;
  assert.doesNotMatch(coach.goalReview(r) ?? "", /turn 2/);
});
