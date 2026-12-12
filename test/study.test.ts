import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SparSession } from "../src/harness/engine.ts";
import { defaultConfig } from "../src/harness/config.ts";
import { sessionRecord } from "../src/harness/record.ts";
import { StandInBrain, standInPlan } from "../web/lib/standin-brain.ts";
import { topics } from "../web/lib/motions.ts";
import type { StoredRound } from "../web/lib/rounds.ts";
import { armStart, takeStart, nextPractice, repeatPlan, studyWeek, findRounds, suggestedDifficulty } from "../web/lib/study.ts";

const today = Date.parse("2026-12-13T00:00:00Z");
async function entry(id: string, day = 0): Promise<StoredRound> {
  const s = new SparSession(
    new StandInBrain({ ...standInPlan(), delayMs: 0 }, 25),
    defaultConfig({ maxTurns: 3 }),
    "Class sizes should be capped.",
    { mode: "Conversation", difficulty: "Standard", minutes: 0, source: "demo" },
  );
  s.open();
  await s.respond("He don't know when the meeting starts.");
  await s.respond("We changed the plan after the train was late.");
  await s.respond("The team left on Friday.");
  const at = new Date(today - 86400000 * day).toISOString();
  return { id, record: sessionRecord(s, { input: "text", startedAt: at, endedAt: at }), again: null, unsent: null, unseen: false };
}

test("a fresh recommendation takes one deliberate action, never just an address or a refresh", () => {
  const { plan, review } = nextPractice([], today, "demo");
  assert.equal(plan.turns, 3);
  assert.equal(plan.input, "text");
  assert.equal(review, null);
  assert.ok(topics.some((t) => t.motion === plan.motion));
  const token = armStart(plan, today);
  assert.equal(takeStart("untrusted", today), null);
  assert.deepEqual(takeStart(token, today), plan);
  assert.equal(takeStart(token, today), null);
  assert.equal(takeStart(armStart(plan, today), today + 90000), null);
});
test("a completed drill leads to one review then an unseen topic with an authored cue only", async () => {
  const item = await entry("first");
  const { review, plan } = nextPractice([item], today, "demo");
  assert.equal(review?.id, "first");
  assert.notEqual(plan.motion, item.record.motion);
  assert.doesNotMatch(JSON.stringify(plan), /meeting starts/);
  assert.ok(plan.training.focus);
  item.again = { text: "He doesn't know.", at: new Date(today).toISOString() };
  assert.equal(nextPractice([item], today, "demo").review, null);
  assert.equal(nextPractice([item], today, "live").review, null);
  item.again = null;
  for (const t of item.record.log) t.excluded = true;
  assert.equal(nextPractice([item], today, "demo").review, null);
});
test("repeats restore conditions and never silently turn demo replies into live inputs", async () => {
  const item = await entry("old");
  item.record.ledger.training = { mode: "Speech", minutes: 5, difficulty: "Challenge", audience: "a colleague", source: "demo" };
  assert.equal(repeatPlan(item, "demo", false)?.training.minutes, 5);
  assert.equal(repeatPlan(item, "demo", false)?.training.audience, "a colleague");
  assert.equal(repeatPlan(item, "live", true), null);
  item.record.motion = "Should we do it?";
  assert.equal(repeatPlan(item, "demo", false), null);
});
test("recent practice includes demo work but no demo grade, repeated wording counts rounds, and exclusions disappear", async () => {
  const first = await entry("one", 1),
    second = await entry("two"),
    old = await entry("old", 9);
  const week = studyWeek([old, first, second], today);
  assert.equal(week.rounds, 2);
  assert.equal(week.words, first.record.stats.words * 2);
  assert.equal(week.checks[0]?.rounds, 2);
  assert.equal(week.graded, 0);
  assert.equal(week.wait, null);
  second.record.log[1]!.excluded = true;
  assert.equal(studyWeek([old, first, second], today).checks[0]?.rounds, 1);
  assert.deepEqual(
    findRounds([old, first, second], "MEETING starts", "Conversation", "all").map((r) => r.id),
    ["two", "one", "old"],
  );
  assert.equal(findRounds([first], "", "Speech", "all").length, 0);
});
test("level advice requires comparable same-mode practice and voice latency ignores openings and demos", async () => {
  const a = await entry("a"),
    b = await entry("b");
  assert.equal(suggestedDifficulty([a, b]), null);
  for (const item of [a, b]) {
    item.record.ledger.training!.source = "live";
    item.record.input = "voice";
    for (const row of item.record.log.slice(1)) {
      row.signals.input = "voice";
      row.observation!.addresses_question = "yes";
      row.observation!.support = "concrete";
    }
    item.voiceTimings = [1, 2, 3].map((lineNo) => ({
      lineNo,
      status: "playback-started",
      transcriptionMs: null,
      thinkingMs: null,
      audioMs: null,
      readingMs: null,
      spokenS: null,
      heardS: null,
      firstAudioMs: null,
      waitMs: lineNo * 1000,
    }));
  }
  assert.equal(suggestedDifficulty([a, b]), "Challenge");
  assert.deepEqual(studyWeek([a, b], today).wait, { n: 4, median: 2500, p95: 3000 });
  a.record.log[2]!.signals.assisted = true;
  assert.equal(suggestedDifficulty([a, b]), null);
});
test("the deployment serves only the isolated static browser build", () => {
  const config = JSON.parse(readFileSync("web/wrangler.json", "utf8"));
  assert.equal(config.assets.directory, "../.sparq-build/web/out");
  assert.equal(config.main, undefined);
  assert.equal(config.preview_urls, false);
  const build = readFileSync("scripts/build-cloudflare.mjs", "utf8");
  assert.match(build, /SPARQ_LIVE: "0"/);
  assert.match(build, /output: "export"/);
});

test("the next mode follows the actual task and closed reviews have a denominator", async () => {
  const done = await entry("test");
  const open = await entry("other");
  const stopped = await entry("stop");
  stopped.record.ended = "stopped";
  done.record.ledger.training!.mode = "Level Test";
  done.record.log[1]!.userText = "We should discuss the plan next week.";
  for (const turn of [4, 5, 6])
    done.record.log.push({ ...done.record.log[3]!, turn, userText: "Here is the plan. Please contact us on Friday." });
  const next = nextPractice([done], today, "demo");
  assert.equal(next.review?.turn, 5);
  assert.equal(next.plan.training.mode, "Speech");
  assert.equal(next.plan.training.minutes, 1);
  done.again = { text: "Please call on Friday.", at: new Date(today).toISOString(), turn: 5 };
  const week = studyWeek([done, open, stopped], today);
  assert.equal(week.reviewable, 2);
  assert.equal(week.reviewed, 1);
  assert.equal(week.rounds, 3);
  done.record.log[5]!.excluded = true;
  assert.equal(studyWeek([done], today).reviewed, 0);
});
test("a completed text exercise goes directly to review without cutting off spoken audio", async () => {
  const { opensReview } = await import("../web/lib/round-machine.ts");
  assert.ok(opensReview({ phase: "closing", input: "text", closed: true }));
  assert.ok(!opensReview({ phase: "closing", input: "voice", closed: true }));
  assert.ok(!opensReview({ phase: "error", input: "text", closed: false }));
  assert.ok(!opensReview({ phase: "thinking", input: "text", closed: false }));
});

test("a free report offers a new short practice in one action and never arms paid or incomplete attempts", async () => {
  const { followOn } = await import("../web/lib/study.ts");
  const a = await entry("old"),
    b = await entry("new");
  b.record.ledger.training!.mode = "Speech";
  const plan = followOn([a, b], a, today, "demo");
  assert.equal(plan?.training.mode, "Conversation");
  assert.ok(plan?.training.focus);
  assert.notEqual(plan?.motion, a.record.motion);
  assert.equal(followOn([a], a, today, "live"), null);
  a.record.ended = "stopped";
  assert.equal(followOn([a], a, today, "demo"), null);
  b.record.ledger.training!.mode = "Level Test";
  assert.equal(followOn([b], b, today, "demo"), null);
});
