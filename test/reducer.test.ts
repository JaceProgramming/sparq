import assert from "node:assert/strict";
import { test } from "node:test";
import { type HarnessConfig, defaultConfig } from "../src/harness/config.ts";
import { type Observation, neutralObservation } from "../src/harness/observation.ts";
import { commitUtterance, createLedger, step } from "../src/harness/reducer.ts";
import type { Move } from "../src/harness/types.ts";

const o = (over: Partial<Observation> = {}): Observation => ({ ...neutralObservation("said something"), ...over });
const STATED = o({ stance: "states", thesis: "Remote work hurts creativity" });
const STUCK = o({ engagement: "stuck", addresses_question: "no" });
const DODGE = o({ addresses_question: "no" });
const ASKS = o({ asks_examiner_opinion: true });
const REPEAT = o({ repeats_without_new_support: true });
const CONCRETE = o({ support: "concrete" });

/** Play observations through the reducer. The examiner's line after turn n is "question n?". */
function play(observations: Observation[], cfg: HarnessConfig = defaultConfig()) {
  let ledger = commitUtterance(createLedger("Remote work makes teams less creative."), { kind: "open" }, "question 0?");
  const moves: Move[] = [];
  for (const [i, observation] of observations.entries()) {
    const out = step(ledger, observation, cfg);
    moves.push(out.move);
    ledger = commitUtterance(out.ledger, out.move, `question ${i + 1}?`);
  }
  return { ledger, moves, kinds: moves.map((m) => m.kind) };
}

test("a full cycle: define the terms, ask for support, stress the claim, ask for a synthesis", () => {
  const { kinds, ledger } = play([
    o({ stance: "states", thesis: "It is more efficient", vague_terms: ["efficient", "better"] }),
    o(),
    o(),
    o(),
    o(),
    o(),
    o(),
    o(),
  ]);
  assert.deepEqual(kinds, [
    "probe_definition",
    "probe_definition",
    "drill_assumption",
    "drill_assumption",
    "stress_counterexample",
    "stress_counterexample",
    "request_synthesis",
    "drill_assumption",
  ]);
  assert.equal(ledger.counters.cycles, 1);
  assert.ok(ledger.weakPoints.includes('never defined "efficient"'));
  assert.ok(ledger.weakPoints.includes("offered no concrete support for the position"));
});

test("concrete support ends the drill early", () => {
  const { kinds } = play([STATED, CONCRETE]);
  assert.deepEqual(kinds, ["drill_assumption", "stress_counterexample"]);
});

test("a term the learner defines leaves the queue and is not probed again", () => {
  const { kinds, ledger } = play([
    o({ stance: "states", thesis: "It is more efficient", vague_terms: ["efficient"] }),
    o({ resolved_terms: [{ term: "Efficient", meaning: "fewer hours per feature" }], vague_terms: ["efficient"] }),
  ]);
  assert.deepEqual(kinds, ["probe_definition", "drill_assumption"]);
  assert.deepEqual(ledger.vagueQueue, []);
  assert.equal(ledger.definitions[0]?.meaning, "fewer hours per feature");
  assert.deepEqual(ledger.weakPoints, []);
});

test("no position: ask for one twice, then examine whatever was said", () => {
  const none = o({ stance: "none", summary: "They talked about commuting." });
  const { kinds, ledger, moves } = play([none, none, none]);
  assert.deepEqual(kinds, ["lock_claim", "lock_claim", "drill_assumption"]);
  assert.deepEqual(moves[1], { kind: "lock_claim", attempt: 2 });
  assert.equal(ledger.thesis, "They talked about commuting.");
  assert.ok(ledger.weakPoints.includes("never committed to a one-sentence position"));
});

test("stuck: a smaller question, then a choice, then a sentence to finish, then move on", () => {
  const { kinds, moves, ledger } = play([STATED, STUCK, STUCK, STUCK, STUCK, STUCK]);
  assert.deepEqual(kinds, ["drill_assumption", "simplify", "scaffold", "scaffold", "scaffold", "drill_assumption"]);
  assert.deepEqual(moves[2], { kind: "scaffold", level: 1, pending: "question 2?" });
  assert.equal((moves[3] as { level: number }).level, 2);
  assert.ok(ledger.weakPoints.some((w) => w.startsWith("could not answer")));
  assert.equal(ledger.counters.stuckStreak, 0);
});

test("an answer after being stuck resets the ladder and resumes the cycle where it was", () => {
  const { kinds, ledger } = play([STATED, STUCK, STUCK, o(), STUCK]);
  assert.deepEqual(kinds, ["drill_assumption", "simplify", "scaffold", "drill_assumption", "simplify"]);
  assert.equal(ledger.state, "ASSUMPTION_DRILL");
});

test("a dodge gets the same question back; the third dodge in a row gets a smaller one", () => {
  const { kinds, moves } = play([STATED, DODGE, DODGE, DODGE]);
  assert.deepEqual(kinds, ["drill_assumption", "redirect", "redirect", "simplify"]);
  assert.deepEqual(moves[1], { kind: "redirect", cause: "evasion", pending: "question 1?" });
  // The redirect re-asks the original question, not its own wording of it.
  assert.deepEqual(moves[2], { kind: "redirect", cause: "evasion", pending: "question 1?" });
});

test("what a learner says while dodging is not added to the argument", () => {
  const { ledger } = play([
    STATED,
    o({ addresses_question: "no", stance: "revises", thesis: "Something else", new_claims: ["x"], vague_terms: ["stuff"] }),
  ]);
  assert.equal(ledger.thesis, "Remote work hurts creativity");
  assert.equal(ledger.claims.length, 1);
  assert.deepEqual(ledger.vagueQueue, []);
});

test("asking for the examiner's view is declined twice, then treated as a dodge", () => {
  const { kinds } = play([STATED, ASKS, ASKS, ASKS]);
  assert.deepEqual(kinds, ["drill_assumption", "deflect", "deflect", "redirect"]);
});

test("repeating the claim is called out once, then met with a hard case", () => {
  const { kinds, moves, ledger } = play([STATED, REPEAT, REPEAT]);
  assert.deepEqual(kinds, ["drill_assumption", "redirect", "stress_counterexample"]);
  assert.deepEqual(moves[1], { kind: "redirect", cause: "repetition", pending: "question 1?" });
  assert.equal(ledger.state, "STRESS_TEST");
  assert.ok(ledger.weakPoints.includes("restates the claim instead of supporting it"));
});

test("restating the position is not repetition while the position is still being asked for", () => {
  const { kinds } = play([o({ stance: "none", repeats_without_new_support: true })]);
  assert.deepEqual(kinds, ["lock_claim"]);
});

test("a contradiction outranks the next probe and is raised once", () => {
  const clash = o({ contradiction: { claim_id: "c1", why: "they now say it makes no difference" } });
  const { kinds, moves, ledger } = play([STATED, clash, clash, o()]);
  assert.deepEqual(kinds.slice(0, 2), ["drill_assumption", "stress_contradiction"]);
  assert.deepEqual(moves[1], {
    kind: "stress_contradiction",
    earlier: "Remote work hurts creativity",
    now: "they now say it makes no difference",
  });
  assert.ok(!kinds.slice(2).includes("stress_contradiction"));
  assert.equal(ledger.contradictions.length, 1);
});

test("a contradiction against a claim that is not in the ledger is ignored", () => {
  const { kinds, ledger } = play([STATED, o({ contradiction: { claim_id: "c9", why: "?" } })]);
  assert.deepEqual(kinds, ["drill_assumption", "drill_assumption"]);
  assert.equal(ledger.contradictions.length, 0);
});

test("a contradiction spotted during a dodge waits until the dodge is dealt with", () => {
  const { kinds } = play([
    STATED,
    o({ addresses_question: "no", contradiction: { claim_id: "c1", why: "conflict" } }),
    o(),
  ]);
  assert.deepEqual(kinds, ["drill_assumption", "redirect", "stress_contradiction"]);
});

test("conceding under stress goes straight to the synthesis", () => {
  const { kinds } = play([STATED, CONCRETE, o({ stance: "concedes", thesis: "Only for new teams" })]);
  assert.deepEqual(kinds, ["drill_assumption", "stress_counterexample", "request_synthesis"]);
});

test("the position changes only when the learner revises or concedes", () => {
  const { ledger } = play([
    STATED,
    o({ stance: "holds", thesis: "A different wording" }),
    o({ stance: "revises", thesis: "Only for new teams" }),
  ]);
  assert.equal(ledger.thesis, "Only for new teams");
  assert.deepEqual(
    ledger.thesisHistory.map((t) => t.text),
    ["Remote work hurts creativity", "Only for new teams"],
  );
});

test("the session ends on a final synthesis whatever state it is in", () => {
  const { kinds, moves, ledger } = play([STATED, o(), STUCK, o()], defaultConfig({ maxTurns: 4 }));
  assert.deepEqual(kinds, ["drill_assumption", "drill_assumption", "request_synthesis", "close"]);
  assert.deepEqual(moves[2], { kind: "request_synthesis", final: true });
  assert.equal(ledger.state, "DONE");
  assert.equal(ledger.pending, null);
});

test("step does not modify the ledger it is given", () => {
  const before = commitUtterance(createLedger("A motion."), { kind: "open" }, "question 0?");
  const copy = structuredClone(before);
  step(before, o({ stance: "states", thesis: "T", vague_terms: ["good"], new_claims: ["c"] }), defaultConfig());
  assert.deepEqual(before, copy);
});
