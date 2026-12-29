import test from "node:test";
import assert from "node:assert/strict";
import { defaultConfig } from "../src/harness/config.ts";
import { SparSession } from "../src/harness/engine.ts";
import { sessionRecord } from "../src/harness/record.ts";
import { StandInBrain, standInPlan } from "../web/lib/standin-brain.ts";
import { buildReport } from "../web/lib/report-model.ts";
import { duePractice, phrasebook, matchRounds, answerFacts, quietGaps, voiceSummary } from "../web/lib/practice-cycle.ts";
import { goals, scenarios } from "../web/lib/goals.ts";
import { motionProblem } from "../web/lib/motions.ts";
import * as store from "../web/lib/rounds.ts";

const day = 86400000;
const now = Date.parse("2026-12-01T12:00:00Z");
async function entry(id = "one"): Promise<store.StoredRound> {
  const s = new SparSession(
    new StandInBrain({ ...standInPlan(), delayMs: 0 }, 25),
    defaultConfig({ maxTurns: 3 }),
    "Robots should handle routine service.",
    { mode: "Conversation", source: "demo", minutes: 0, difficulty: "Standard" },
  );
  s.open();
  for (const a of [
    "I think the chatbot was really good. It helped me a lot.",
    "The chatbot found my order in 30 seconds.",
    "It depends on the order.",
  ])
    await s.respond(a);
  const at = new Date(now).toISOString();
  return { id, record: sessionRecord(s, { input: "text", startedAt: at, endedAt: at }), again: null, unseen: false, unsent: null };
}
test("ground a vague answer in another included turn, without inventing an example", async () => {
  const { record } = await entry();
  const review = buildReport(record).review;
  assert.equal(review.evidence?.turn, 1);
  assert.equal(review.detail?.quote, record.log[2]!.userText);
  assert.match(review.headline, /detail/i);
  assert.doesNotMatch(JSON.stringify(review), /commute/);
  record.log[2]!.signals.transcriptUncertain = true;
  assert.equal(buildReport(record).review.detail, undefined);
  for (const goal of goals) {
    record.ledger.training!.focus = goal.cue;
    assert.equal(buildReport(record).review.headline, goal.cue);
  }
  for (const scene of scenarios) assert.equal(motionProblem(scene.motion), null);
});
test("revisit at increasing intervals and never leak withheld answers into study", async () => {
  const a = await entry();
  assert.equal(duePractice([a], now, "demo").length, 0);
  assert.equal(duePractice([a], now + day, "demo")[0]?.stage, 1);
  assert.equal(duePractice([a], now + day, "live").length, 0);
  a.recalls = [{ stage: 1, turn: 1, at: new Date(now + day).toISOString(), text: "The bot located my order." }];
  assert.equal(duePractice([a], now + 2 * day, "demo").length, 0);
  assert.equal(duePractice([a], now + 3 * day, "demo")[0]?.stage, 3);
  assert.equal(duePractice([a], now + 3 * day, "demo")[0]?.turn, 1);
  a.record.log[1]!.excluded = true;
  assert.equal(duePractice([a], now + 4 * day, "demo").length, 0);
  assert.ok(!phrasebook([a]).some((p) => p.phrase === "good"));
});
test("phrasebook counts distinct rounds, and same-topic comparison respects conditions", async () => {
  const a = await entry(),
    b = await entry("two");
  b.record.startedAt = new Date(now + 30 * day).toISOString();
  b.record.endedAt = b.record.startedAt;
  assert.equal(phrasebook([a, b]).find((p) => p.phrase === "good")?.rounds, 2);
  assert.ok(phrasebook([a]).some((p) => p.phrase === "it depends"));
  assert.equal(matchRounds([a, b]).length, 1);
  a.record.ledger.training!.difficulty = "Guided";
  assert.equal(matchRounds([a, b]).length, 0);
  assert.equal(answerFacts("I think it was really good. It helped a lot.").marked, 4);
  assert.equal(answerFacts("Was that 30 seconds?").questions, 1);
  assert.equal(voiceSummary(a.record).seconds, null);
  assert.equal(quietGaps([1, ...Array(20).fill(0), 1, ...Array(30).fill(0)]), 1);
  assert.equal(quietGaps([0, 0, 0]), 0);
});
test("local clips are opt-in, deletable, omitted from backups and never restored from files", async () => {
  const data = new Map<string, string>();
  store.setShelf({
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  });
  const a = await entry();
  const id = store.addRound(a.record);
  const clip = { url: "data:audio/webm;base64,QUJD", seconds: 3, gaps: 0 };
  assert.equal(store.saveClip(id, "turn-1", clip), true);
  assert.equal(store.saveClip(id, "turn-9", clip), false);
  assert.equal(store.saveClip(id, "turn-2", { ...clip, url: "https://invalid" }), false);
  assert.equal(store.getRounds()[0]?.clips?.["turn-1"]?.url, clip.url);
  const backup = store.exportRounds(store.getRounds(), a.record.endedAt);
  assert.ok(!backup.includes(clip.url));
  store.deleteClip(id, "turn-1");
  assert.equal(store.getRounds()[0]?.clips?.["turn-1"], undefined);
  const recall = { stage: 1 as const, turn: 1, text: "My own example.", at: new Date(now + day).toISOString() };
  store.saveRecall(id, recall);
  store.saveRecall(id, recall);
  assert.equal(store.getRounds()[0]?.recalls?.length, 1);
  store.removeAllRounds();
  const obj = JSON.parse(backup);
  obj.rounds[0].clips = { "turn-1": clip };
  store.importRounds(JSON.stringify(obj));
  assert.equal(store.getRounds()[0]?.clips, undefined);
});

test("the daily route uses local weekdays, a new topic and an authored goal", async () => {
  const { dailyPlan } = await import("../web/lib/study.ts");
  const a = await entry();
  const plan = dailyPlan([a], new Date(2026, 11, 16, 10).getTime(), "demo");
  assert.equal(plan.training.mode, "Simulation");
  assert.equal(plan.turns, 6);
  assert.equal(plan.input, "text");
  assert.notEqual(plan.motion, a.record.motion);
  assert.doesNotMatch(JSON.stringify(plan), /chatbot/);
});

test("only a matching scripted role answers a constraint question with the scenario fact", async () => {
  for (const scene of scenarios) {
    const s = new SparSession(new StandInBrain({ ...standInPlan(), delayMs: 0 }, 25), defaultConfig({ maxTurns: 6 }), scene.motion, {
      mode: "Simulation",
      difficulty: "Standard",
      source: "demo",
      minutes: 0,
      audience: scene.role,
    });
    s.open();
    const response = await s.respond("What is your budget and when is your deadline?");
    assert.ok(response.final.startsWith("I ") || response.final.startsWith("We "), response.final);
    assert.equal(response.final.match(/\?/g)?.length, 1);
    assert.ok(s.ledger.dialogue?.details.some((d) => d.speaker === "examiner"));
  }
});

test("overdue reviews never stack, malformed attempts are rejected and audio quota leaves text intact", async () => {
  const a = await entry();
  a.recalls = [{ stage: 1, turn: 1, at: new Date(now + 10 * day).toISOString(), text: "Earlier." }];
  assert.equal(duePractice([a], now + 10 * day, "demo").length, 0);
  assert.equal(duePractice([a], now + 11 * day, "demo")[0]?.stage, 3);
  const data = new Map<string, string>();
  store.setShelf({
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      if (v.includes("base64")) throw Error("quota");
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  });
  const id = store.addRound(a.record);
  assert.equal(store.saveRecall(id, { ...a.recalls[0]!, turn: 0 }), false);
  assert.equal(store.saveRecall(id, { ...a.recalls[0]!, stage: 7 }), false);
  assert.equal(store.saveClip(id, "turn-1", { url: "data:audio/webm;base64,QUJD", seconds: null, gaps: null }), false);
  assert.equal(store.getRounds()[0]!.record.motion, a.record.motion);
  assert.equal(store.getRounds()[0]!.clips, undefined);
  assert.equal(store.roundsUnsaved(), false);
});

test("a detail excerpt preserves decimal quantities and excludes unsupported fragments", async () => {
  const { record } = await entry();
  record.log[2]!.userText = "It took 2.5 hours. The order arrived.";
  assert.equal(buildReport(record).review.detail?.quote, "It took 2.5 hours.");
});
test("an edit in a stale tab cannot restore audio deleted elsewhere", async () => {
  const data = new Map<string, string>();
  store.setShelf({
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  });
  const a = await entry();
  const id = store.addRound(a.record);
  store.saveClip(id, "turn-1", { url: "data:audio/webm;base64,QUJD", seconds: null, gaps: null });
  const disk = JSON.parse(data.get(store.ROUNDS_KEY)!);
  delete disk.rounds[0].clips;
  data.set(store.ROUNDS_KEY, JSON.stringify(disk));
  store.setExcluded(id, 2, true);
  assert.ok(!store.getRounds()[0]?.clips?.["turn-1"]);
});

test("the phrasebook opens exactly the suggested library topic without exposing a private topic", async () => {
  const { phrasePractice } = await import("../web/lib/practice-cycle.ts");
  const { topics } = await import("../web/lib/motions.ts");
  for (const original of [...topics, { motion: "My private example.", area: "Custom" }]) {
    const { topic, href } = phrasePractice(original.motion);
    const params = new URLSearchParams(href.split("?")[1]);
    assert.equal(params.get("topic"), topic);
    assert.equal(params.get("goal"), "Precision");
    assert.equal(params.get("mode"), "Conversation");
    assert.ok(topics.some((t) => t.motion === topic && t.area !== original.area));
    assert.ok(!decodeURIComponent(href).includes(original.motion));
  }
});
test("a full set of four recall attempts ends the schedule", async () => {
  const a = await entry();
  a.recalls = [];
  for (const stage of [1, 3, 7, 30] as const) {
    const at = now + day * stage;
    assert.equal(duePractice([a], at - 1, "demo").length, 0);
    const task = duePractice([a], at, "demo")[0]!;
    assert.equal(task.stage, stage);
    assert.equal(task.topic !== a.record.motion, stage === 3);
    a.recalls.push({ stage, at: new Date(at).toISOString(), turn: task.turn, text: "I have a different idea." });
  }
  assert.equal(duePractice([a], now + 90 * day, "demo").length, 0);
});

test("conflicting practice submissions cannot attach recordings to another tab’s text", async () => {
  const data = new Map<string, string>();
  store.setShelf({
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  });
  const a = await entry();
  const id = store.addRound(a.record);
  const disk = JSON.parse(data.get(store.ROUNDS_KEY)!);
  const other = { text: "Saved elsewhere.", at: new Date(now + day).toISOString(), turn: 1 };
  disk.rounds[0].again = other;
  disk.rounds[0].recalls = [{ ...other, stage: 1 }];
  data.set(store.ROUNDS_KEY, JSON.stringify(disk));
  const mine = { ...other, text: "Typed here." };
  assert.equal(store.saveRecall(id, { ...mine, stage: 1 }), false);
  assert.equal(store.setAgain(id, mine), false);
  assert.equal(store.getRounds()[0]?.again?.text, other.text);
});

test("the phrasebook keeps the relevant wording suggestion with the original reply", async () => {
  const a = await entry();
  a.record.log[1]!.userText = "We was waiting for an hour.";
  assert.equal(phrasebook([a]).find((p) => p.phrase === "we was")?.revision, "We were waiting for an hour.");
});
