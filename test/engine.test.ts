import assert from "node:assert/strict";
import { test } from "node:test";
import { type HarnessConfig, defaultConfig } from "../src/harness/config.ts";
import { SparSession } from "../src/harness/engine.ts";
import { check, fallbackLine } from "../src/harness/guards.ts";
import { LlmFailure } from "../src/harness/llm.ts";
import { type Observation, neutralObservation } from "../src/harness/observation.ts";
import { speechStats } from "../src/harness/stats.ts";
import { type Brain, type CallMeta, type ObserveInput, type WriteInput, ZERO_USAGE } from "../src/harness/types.ts";

const META: CallMeta = { model: "stub", usage: ZERO_USAGE, latencyMs: 0 };
const STATED: Observation = { ...neutralObservation("stated a position"), stance: "states", thesis: "Remote work hurts creativity" };
const TOO_LONG = `What ${"really ".repeat(25)}matters here?`;
const GOOD = "What is your evidence?";

/** A brain that returns the given lines in order, then keeps returning the last one. An Error in the list is thrown. */
function stub(lines: (string | Error)[], observe: Observation | Error = STATED) {
  const seen = { observes: [] as ObserveInput[], writes: [] as WriteInput[] };
  const brain: Brain = {
    async observe(input) {
      seen.observes.push(input);
      if (observe instanceof Error) throw observe;
      return { observation: observe, meta: META };
    },
    async write(input) {
      const line = lines[Math.min(seen.writes.length, lines.length - 1)] as string | Error;
      seen.writes.push(input);
      if (line instanceof Error) throw line;
      return { text: line, meta: META };
    },
  };
  return { brain, seen };
}

function session(lines: (string | Error)[], cfg: Partial<HarnessConfig> = {}, observe: Observation | Error = STATED) {
  const { brain, seen } = stub(lines, observe);
  const s = new SparSession(brain, defaultConfig(cfg), "Remote work makes teams less creative.");
  s.open();
  return { s, seen };
}

test("a clean draft is spoken as written", async () => {
  const { s, seen } = session([GOOD]);
  const turn = await s.respond("I agree with the motion.");
  assert.equal(turn.final, GOOD);
  assert.equal(turn.repair, "none");
  assert.equal(seen.writes.length, 1);
  assert.deepEqual(
    s.transcript.map((e) => e.speaker),
    ["examiner", "learner", "examiner"],
  );
  assert.equal(s.ledger.pending, GOOD);
});

test("a praise opener is cut in code, with no second model call", async () => {
  const { s, seen } = session([`Good point. ${GOOD}`]);
  const turn = await s.respond("I agree with the motion.");
  assert.equal(turn.final, GOOD);
  assert.equal(turn.repair, "deterministic");
  assert.deepEqual(turn.draftViolations, ["praise"]);
  assert.equal(seen.writes.length, 1);
});

test("a draft code cannot fix gets one rewrite, and the rewrite is told why", async () => {
  const { s, seen } = session([TOO_LONG, GOOD]);
  const turn = await s.respond("I agree with the motion.");
  assert.equal(turn.final, GOOD);
  assert.equal(turn.repair, "rewrite");
  assert.equal(seen.writes.length, 2);
  assert.equal(seen.writes[1]?.rejected?.draft, TOO_LONG);
  assert.match(seen.writes[1]?.rejected?.problems.join(" ") ?? "", /the limit is 25/);
});

test("two bad drafts end in the fixed line for the move", async () => {
  const { s } = session([TOO_LONG]);
  const turn = await s.respond("I agree with the motion.");
  assert.equal(turn.repair, "fallback");
  assert.equal(turn.final, fallbackLine(turn.move, s.ledger.topic, 25));
  assert.ok(check(turn.final, turn.move, 25).ok);
});

test("a writer that returns nothing usable still leaves the examiner with a line", async () => {
  const { s } = session([new LlmFailure("refusal", "declined")]);
  const turn = await s.respond("I agree with the motion.");
  assert.equal(turn.repair, "fallback");
  assert.deepEqual(turn.draftViolations, ["empty"]);
  assert.ok(check(turn.final, turn.move, 25).ok);
});

test("with the guards off the draft is spoken as it is, and its violations are still recorded", async () => {
  const { s } = session([`Good point. ${GOOD} And why?`], { guards: false });
  const turn = await s.respond("I agree with the motion.");
  assert.equal(turn.final, `Good point. ${GOOD} And why?`);
  assert.deepEqual(turn.draftViolations, ["multi_question", "praise"]);
});

test("an API error leaves the session unchanged, so the turn can be sent again", async () => {
  const { brain } = stub([new Error("503 from the API"), GOOD]);
  const s = new SparSession(brain, defaultConfig(), "Remote work makes teams less creative.");
  s.open();
  await assert.rejects(s.respond("I agree with the motion."), /503/);
  assert.equal(s.transcript.length, 1);
  assert.equal(s.ledger.counters.turn, 0);
  assert.equal(s.log.length, 1);
  const turn = await s.respond("I agree with the motion.");
  assert.equal(turn.turn, 1);
  assert.equal(turn.final, GOOD);
});

test("a failed observer stops an eval run but not a live session", async () => {
  const failure = new LlmFailure("truncated", "cut off");
  await assert.rejects(session([GOOD], { resilient: false }, failure).s.respond("I agree."), LlmFailure);

  const { s } = session([GOOD], { resilient: true }, failure);
  const turn = await s.respond("I agree.");
  assert.equal(turn.observerFailed, true);
  assert.equal(turn.final, GOOD);
});

test("an empty turn is silence: no observer call, and the learner is treated as stuck", async () => {
  const { s, seen } = session(["Try this: what is one thing you are sure of?"]);
  const turn = await s.respond("   ", { silenceMs: 4200 });
  assert.equal(seen.observes.length, 0);
  assert.equal(turn.move.kind, "simplify");
  assert.equal(turn.userText, "(said nothing)");
  assert.deepEqual(turn.signals, { silenceMs: 4200 });
});

test("the session asks for a final synthesis, closes, and then refuses more turns", async () => {
  const { s } = session([GOOD, "What is your position now, in two sentences?", "That is time. We stop here."], { maxTurns: 3 });
  const kinds: string[] = [];
  for (const said of ["I agree.", "Because people talk less.", "It hurts creativity for new teams."]) {
    kinds.push((await s.respond(said)).move.kind);
  }
  assert.deepEqual(kinds, ["drill_assumption", "request_synthesis", "close"]);
  assert.equal(s.done, true);
  await assert.rejects(s.respond("One more thing."), /over/);
});

test("the models see the ledger and the last two exchanges, not the whole transcript", async () => {
  const { s, seen } = session([GOOD]);
  for (const said of ["one", "two", "three", "four"]) await s.respond(said);
  const last = seen.observes.at(-1);
  assert.equal(last?.recent.length, 4);
  assert.equal(last?.recent.at(-1)?.speaker, "examiner");
  assert.equal(last?.userText, "four");
});

test("speech stats count crutch words, hedges and vague words", () => {
  const stats = speechStats(["Um, I think it is basically a good thing, you know.", "Maybe. It is kind of better."]);
  assert.equal(stats.turns, 2);
  assert.equal(stats.words, 17);
  assert.deepEqual(Object.fromEntries(stats.crutch), { basically: 1, "you know": 1, "kind of": 1, um: 1 });
  assert.deepEqual(Object.fromEntries(stats.hedge), { "i think": 1, maybe: 1 });
  assert.deepEqual(Object.fromEntries(stats.vague), { thing: 1, good: 1 });
});
