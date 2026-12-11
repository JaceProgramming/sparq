import assert from "node:assert/strict";
import { test } from "node:test";
import { SCRIPTS, build } from "../scripts/make-fixtures.ts";
import type { WeakPoint } from "../src/harness/types.ts";
import { buildPracticeReview } from "../web/lib/practice-review.ts";

async function fixture() {
  const script = SCRIPTS.find((each) => each.name === "normal");
  assert.ok(script);
  return build(script);
}

test("an efficiency rehearsal uses the recorded term and leaves the learner's missing result open", async () => {
  const record = await fixture();
  const said = "I currently work remotely. Based on the growth it’s very efficient, uh, uh.";
  const point: WeakPoint = { kind: "undefined_term", note: "", turn: 1, term: "efficient", question: null, resolvedTurn: null };
  const round = { ...record, ledger: { ...record.ledger, weakPoints: [point], contradictions: [] }, log: [record.log[0]!, { ...record.log[1]!, userText: said }] };
  const practice = buildPracticeReview(round, point).rehearsal.example;
  assert.ok(practice);
  assert.equal(practice.turn, 1);
  assert.equal(practice.original, said);
  assert.equal(practice.revision, "In my own remote work, I judge efficiency by [one result I noticed].");
  assert.equal(practice.revision.match(/\[[^\]]+\]/g)?.length, 1);
  assert.equal(practice.needsDetail, true);
  assert.doesNotMatch(practice.revision, /\b(?:deadline|hours?|minutes?|meetings?|faster|saved|creative)\b/i);
});

test("an example can use the earlier answer that contains the term if the definition turn was silent", async () => {
  const record = await fixture();
  const said = "I think this approach is efficient for small teams.";
  const point: WeakPoint = { kind: "undefined_term", note: "", turn: 2, term: "efficiency", question: null, resolvedTurn: null };
  const log = [record.log[0]!, { ...record.log[1]!, userText: said }, { ...record.log[2]!, silent: true }];
  const round = { ...record, ledger: { ...record.ledger, weakPoints: [point], contradictions: [] }, log };
  const practice = buildPracticeReview(round, point).rehearsal.example;
  assert.ok(practice);
  assert.equal(practice.turn, 1);
  assert.equal(practice.original, said);
  assert.match(practice.revision, /By “efficient,”/);
  assert.doesNotMatch(practice.revision, /remote work/);
});

test("a grounded example keeps meaningful uncertainty and discards only the opening hesitation", async () => {
  const record = await fixture();
  const said = "Um, I think this approach may work for small teams.";
  const point: WeakPoint = { kind: "no_support", note: "", turn: 1, term: null, question: null, resolvedTurn: null };
  const round = { ...record, ledger: { ...record.ledger, weakPoints: [point], contradictions: [] }, log: [record.log[0]!, { ...record.log[1]!, userText: said }] };
  const practice = buildPracticeReview(round, point).rehearsal.example;
  assert.ok(practice);
  assert.equal(practice.original, said);
  assert.match(practice.revision, /^I think this approach may work for small teams\./);
  assert.match(practice.revision, /\[one observed result from a specific case\]/);
  assert.equal(practice.needsDetail, true);
});

test("conditional and quoted remote work do not become a claim about the learner", async () => {
  const record = await fixture();
  const point: WeakPoint = { kind: "undefined_term", note: "", turn: 1, term: "efficient", question: null, resolvedTurn: null };
  for (const said of ["If I work remotely, I might be more efficient.", 'She said, "I work remotely and it is efficient."']) {
    const round = { ...record, log: [record.log[0]!, { ...record.log[1]!, userText: said }] };
    const practice = buildPracticeReview(round, point).rehearsal.example;
    assert.ok(practice);
    assert.equal(practice.original, said);
    assert.match(practice.revision, /^By “efficient,”/);
    assert.doesNotMatch(practice.revision, /my own remote work/);
  }
});

test("precision practice can remove an actual hesitation without inventing an alternative answer", async () => {
  const record = await fixture();
  const said = "Um, um, the libraries close at dusk in winter.";
  const round = { ...record, ledger: { ...record.ledger, weakPoints: [], contradictions: [] }, log: [record.log[0]!, { ...record.log[1]!, userText: said }] };
  const practice = buildPracticeReview(round, undefined).rehearsal.example;
  assert.ok(practice);
  assert.equal(practice.original, said);
  assert.equal(practice.revision, "The libraries close at dusk in winter.");
  assert.equal(practice.needsDetail, false);
});
