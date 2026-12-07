import assert from "node:assert/strict";
import { test } from "node:test";
import { type HarnessConfig, defaultConfig } from "../src/harness/config.ts";
import { type Observation, neutralObservation } from "../src/harness/observation.ts";
import { commitUtterance, createLedger, step } from "../src/harness/reducer.ts";
import { INTERRUPTS, type Move } from "../src/harness/types.ts";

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
  const open = ledger.weakPoints.filter((w) => w.resolvedTurn === null);
  assert.ok(open.some((w) => w.kind === "undefined_term" && w.term === "efficient" && w.note === 'never defined "efficient"'));
  assert.ok(open.some((w) => w.kind === "no_support" && w.note === "offered no concrete support for the position"));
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

test("no position: ask for one twice, then examine the motion, marked as not the learner's claim", () => {
  const none = o({ stance: "none", summary: "They talked about commuting." });
  const { kinds, ledger, moves } = play([none, none, none]);
  assert.deepEqual(kinds, ["lock_claim", "lock_claim", "drill_assumption"]);
  assert.deepEqual(moves[1], { kind: "lock_claim", attempt: 2 });
  // The observer's summary is its own sentence about the learner. It is never put in the learner's mouth.
  assert.equal(ledger.thesis, "Remote work makes teams less creative.");
  assert.deepEqual(ledger.thesisHistory, [{ turn: 3, text: "Remote work makes teams less creative.", from: "motion" }]);
  assert.deepEqual(ledger.claims, [], "the learner did not say the motion, so it is not one of their claims");
  assert.deepEqual(
    ledger.weakPoints.map((w) => [w.kind, w.note, w.turn, w.resolvedTurn]),
    [["no_claim", "never committed to a one-sentence position", 3, null]],
  );
});

test("silence never becomes the claim", () => {
  const none = o({ stance: "none", summary: "They talked about commuting." });
  const silent = o({ engagement: "stuck", addresses_question: "no", stance: "none", summary: "The learner said nothing." });
  const { ledger } = play([none, none, silent, silent, silent, silent, silent]);
  assert.equal(ledger.thesis, "Remote work makes teams less creative.");
  assert.equal(ledger.thesisHistory.at(-1)?.from, "motion");
});

test("a claim stated after the motion stood in replaces it, and the open point is closed", () => {
  const none = o({ stance: "none" });
  const { ledger } = play([none, none, none, o({ stance: "states", thesis: "It hurts new teams most" })]);
  assert.equal(ledger.thesis, "It hurts new teams most");
  assert.deepEqual(
    ledger.thesisHistory.map((t) => [t.turn, t.from]),
    [
      [3, "motion"],
      [4, "learner"],
    ],
  );
  assert.equal(ledger.claims[0]?.text, "It hurts new teams most");
  assert.deepEqual(
    ledger.weakPoints.map((w) => [w.kind, w.resolvedTurn]),
    [["no_claim", 4]],
  );
});

test("a learner who states the motion word for word has stated a claim", () => {
  // Agreeing with the motion in its own words is the most natural claim there is. It is theirs once they say it.
  const none = o({ stance: "none" });
  for (const thesis of ["Remote work makes teams less creative.", "remote work makes teams less creative."]) {
    const { ledger } = play([none, none, none, o({ stance: "states", thesis })]);
    assert.deepEqual(
      ledger.thesisHistory.map((t) => [t.turn, t.from]),
      [
        [3, "motion"],
        [4, "learner"],
      ],
      thesis,
    );
    assert.equal(ledger.claims[0]?.text, thesis);
    assert.deepEqual(
      ledger.weakPoints.map((w) => [w.kind, w.resolvedTurn]),
      [["no_claim", 4]],
    );
  }
});

test("only a move that puts a new question replaces the question on record; an interrupt never does", () => {
  const base = commitUtterance(createLedger("Remote work makes teams less creative."), { kind: "probe_definition", term: "creative" }, "the question?");
  const interrupts: Move[] = [
    { kind: "redirect", cause: "evasion", pending: "the question?" },
    { kind: "deflect", pending: "the question?" },
    { kind: "simplify", pending: "the question?" },
    { kind: "scaffold", level: 1, pending: "the question?" },
  ];
  assert.deepEqual(interrupts.map((m) => m.kind).sort(), [...INTERRUPTS].sort(), "this test lists every interrupt in types.ts");
  for (const move of interrupts) assert.equal(commitUtterance(base, move, "help?").asked, "the question?", move.kind);
  const asks: Move[] = [
    { kind: "lock_claim", attempt: 1 },
    { kind: "drill_assumption", attempt: 1 },
    { kind: "stress_counterexample", attempt: 1 },
    { kind: "request_synthesis", final: false },
  ];
  for (const move of asks) assert.equal(commitUtterance(base, move, "a new question?").asked, "a new question?", move.kind);
});

test("stuck: a smaller question, then a choice, then a sentence to finish, then move on", () => {
  const { kinds, moves, ledger } = play([STATED, STUCK, STUCK, STUCK, STUCK, STUCK]);
  assert.deepEqual(kinds, ["drill_assumption", "simplify", "scaffold", "scaffold", "scaffold", "drill_assumption"]);
  assert.deepEqual(moves[2], { kind: "scaffold", level: 1, pending: "question 2?" });
  assert.equal((moves[3] as { level: number }).level, 2);
  // The question that went unanswered is the one the examiner asked, not the last line of help.
  assert.deepEqual(ledger.weakPoints, [
    { kind: "unanswered", note: "could not answer: question 1?", turn: 6, term: null, question: "question 1?", resolvedTurn: null },
  ]);
  assert.equal(ledger.counters.stuckStreak, 0);
});

test("the question being pressed is the last probe: help and re-asks do not replace it", () => {
  const { ledger } = play([STATED, STUCK, DODGE, ASKS]);
  assert.equal(ledger.asked, "question 1?");
  assert.equal(ledger.pending, "question 2?", "a smaller question is what is pending");
  assert.equal(play([STATED, o()]).ledger.asked, "question 2?", "the next probe is the new question");
});

test("a word defined after the definition stage is no longer left open", () => {
  const { ledger } = play([
    o({ stance: "states", thesis: "It is more efficient", vague_terms: ["efficient"] }),
    o(),
    o(),
    o({ resolved_terms: [{ term: "Efficient", meaning: "fewer hours per feature" }] }),
  ]);
  assert.deepEqual(
    ledger.weakPoints.filter((w) => w.kind === "undefined_term").map((w) => [w.term, w.turn, w.resolvedTurn]),
    [["efficient", 2, 4]],
  );
});

test("specific evidence given later closes the open evidence point", () => {
  const { ledger } = play([STATED, o(), o(), CONCRETE]);
  assert.deepEqual(
    ledger.weakPoints.map((w) => [w.kind, w.turn, w.resolvedTurn]),
    [["no_support", 3, 4]],
  );
});

test("what a learner says while dodging closes nothing", () => {
  const { ledger } = play([STATED, o(), o(), o({ addresses_question: "no", support: "concrete" })]);
  assert.deepEqual(
    ledger.weakPoints.map((w) => [w.kind, w.resolvedTurn]),
    [["no_support", null]],
  );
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
  assert.deepEqual(
    ledger.weakPoints.map((w) => [w.kind, w.note, w.turn]),
    [["restated", "restates the claim instead of supporting it", 3]],
  );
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
  assert.deepEqual(ledger.thesisHistory, [
    { turn: 1, text: "Remote work hurts creativity", from: "learner" },
    { turn: 3, text: "Only for new teams", from: "learner" },
  ]);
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
