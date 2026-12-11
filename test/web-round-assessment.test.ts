import assert from "node:assert/strict";
import { test } from "node:test";
import { SCRIPTS, build } from "../scripts/make-fixtures.ts";
import { neutralObservation, type Observation } from "../src/harness/observation.ts";
import type { SessionRecord } from "../src/harness/record.ts";
import type { Move, TurnKind } from "../src/harness/types.ts";
import { buildRoundAssessment } from "../web/lib/round-assessment.ts";

type Reply = {
  text: string;
  observation?: Partial<Observation> | null;
  next?: Move;
  kind?: TurnKind;
  unread?: boolean;
};

const normal = () => build(SCRIPTS[0]!);

async function round(replies: Reply[], first: Move = { kind: "open" }): Promise<SessionRecord> {
  const record = await normal();
  const [opening, template] = record.log;
  assert.ok(opening && template);
  return {
    ...record,
    log: [
      { ...opening, move: first },
      ...replies.map(({ text, observation, next, kind = "answered", unread = false }, index) => ({
        ...template,
        turn: index + 1,
        userText: text,
        silent: !text.trim(),
        observerFailed: unread,
        observation: observation === null ? null : { ...neutralObservation("Examiner paraphrase."), ...observation },
        move: next ?? (index + 1 === replies.length ? { kind: "close" } : { kind: "request_synthesis", final: false }),
        kind,
      })),
    ],
  };
}

const assessment = (record: SessionRecord) => Object.fromEntries(buildRoundAssessment(record).map((row) => [row.id, row]));

test("round assessment exposes four ordered criteria and cites only submitted words", async () => {
  const record = await normal();
  const rows = buildRoundAssessment(record);
  assert.deepEqual(rows.map(({ id }) => id), ["directness", "position", "precision", "support"]);
  assert.deepEqual(rows.map(({ level }) => level), [2, 3, 2, 3]);
  for (const row of rows) {
    assert.equal(row.criteria.length, 3);
    assert.ok(row.evidence?.quote);
    assert.ok(record.log.find(({ turn }) => turn === row.evidence?.turn)?.userText?.includes(row.evidence.quote));
  }
});

test("long-turn evidence keeps the actual definition, not a sentence that only names the term", async () => {
  const script = SCRIPTS.find(({ name }) => name === "long");
  assert.ok(script);
  const record = await build(script);
  const rows = assessment(record);
  assert.match(rows.precision?.evidence?.quote ?? "", /saves them more time or money/);
  assert.equal(rows.precision?.evidence?.turn, 3);
  assert.match(rows.directness?.evidence?.quote ?? "", /^I agree with the motion/);
  assert.ok((rows.directness?.evidence?.quote.length ?? Infinity) < 100, "the stated side is enough evidence to show this reply answered the position question");
});

test("directness distinguishes a partial answer even when the turn was taken as answered", async () => {
  const direct = { text: "I support the plan because it gives small teams time to revise.", observation: { addresses_question: "yes" as const } };
  const partial = { text: "Some teams already use a different plan.", kind: "answered" as const, observation: { addresses_question: "partly" as const } };
  const missed = { text: "I would rather discuss last year's schedule.", observation: { addresses_question: "no" as const } };
  const two = await round([direct, partial]);
  const mixed = assessment(two).directness;
  assert.equal(mixed?.level, 2);
  assert.deepEqual(mixed?.evidence, { turn: 2, quote: partial.text, question: two.log[1]!.final });
  assert.equal(assessment(await round([direct, direct])).directness?.level, 3);
  assert.equal(assessment(await round([missed, missed])).directness?.level, 1);
  assert.equal(assessment(await round([direct])).directness?.level, null);
  const unread = { ...direct, unread: true };
  assert.equal(assessment(await round([direct, direct, unread, unread, unread])).directness?.level, null, "two readable replies are too sparse for five submissions");
});

test("evidence keeps the adjacent examiner line, including a re-asked prompt, and skips missing context", async () => {
  const record = await round([
    { text: "The timeline is separate.", observation: { addresses_question: "yes" }, next: { kind: "redirect", cause: "evasion", pending: "What supports that?" } },
    { text: "There was some time available.", observation: { addresses_question: "partly" } },
  ], { kind: "drill_assumption", attempt: 1 });
  record.log[0]!.final = "What supports that?";
  record.log[1]!.final = "What is one reason to support it?";
  assert.equal(assessment(record).directness?.evidence?.question, "What is one reason to support it?");
  assert.equal(assessment(record).support?.evidence?.question, "What supports that?");
  const gapped = { ...record, log: [record.log[0]!, record.log[2]!] };
  assert.equal(assessment(gapped).support?.level, null, "no support opportunity is guessed across a missing turn");
  assert.equal(assessment(gapped).directness?.level, null, "the earlier question cannot be attached to the later reply");
  record.log[1]!.observation!.addresses_question = "no";
  const afterRedirect = assessment(record).support;
  assert.equal(afterRedirect?.level, 1);
  assert.equal(afterRedirect?.evidence?.question, "What is one reason to support it?");
});

test("blank, unread, and legacy replies do not supply evidence or a level", async () => {
  const record = await round([
    { text: "", observation: { support: "concrete" } },
    { text: "A published study found a twenty-minute difference.", observation: { support: "concrete", thesis: "The proposal works.", stance: "states" }, unread: true },
    { text: "The source was a report from a clinic.", observation: null },
  ]);
  assert.ok(buildRoundAssessment(record).every(({ level, evidence }) => level === null && evidence === null));
  const { observerFailed: _, ...legacy } = record.log[2]!;
  const withoutStatus = { ...record, log: [record.log[0]!, legacy as unknown as SessionRecord["log"][number]] };
  assert.ok(buildRoundAssessment(withoutStatus).every(({ level }) => level === null));
});

test("a responsive follow-up alone does not show defense, while an explicit narrowing does", async () => {
  const statement: Reply = {
    text: "The plan should apply to teams across the company.",
    observation: { stance: "states", thesis: "The plan should apply to teams across the company." },
    next: { kind: "stress_counterexample", attempt: 1 },
  };
  const acknowledgement: Reply = { text: "That is a situation worth considering." };
  const revision: Reply = {
    text: "I would limit the plan to small teams with their own managers.",
    observation: { stance: "revises", thesis: "Limit the plan to small teams with their own managers." },
  };
  assert.equal(assessment(await round([statement, acknowledgement])).position?.level, 2);
  const revised = await round([statement, revision]);
  const narrowed = assessment(revised).position;
  assert.equal(narrowed?.level, 3);
  assert.deepEqual(narrowed?.evidence, { turn: 2, quote: revision.text, question: revised.log[1]!.final });
  const conflict: Reply = { ...revision, observation: { stance: "holds", support: "concrete", contradiction: { claim_id: "c1", why: "The scope conflicts with the original position." } } };
  const conflicting = await round([statement, conflict]);
  const limited = assessment(conflicting).position;
  assert.equal(limited?.level, 2);
  assert.deepEqual(limited?.evidence, { turn: 2, quote: conflict.text, question: conflicting.log[1]!.final });
});

test("position needs submitted evidence and never treats the motion as the learner's stance", async () => {
  const noPosition: Reply = { text: "I have not chosen a side.", observation: { stance: "none", thesis: null }, next: { kind: "lock_claim", attempt: 1 } };
  const once = await round([noPosition]);
  once.ledger.thesisHistory = [{ from: "motion", text: once.motion, turn: 1 }];
  assert.equal(assessment(once).position?.level, null);
  assert.equal(assessment(await round([noPosition, noPosition])).position?.level, 1);
});

test("precision uses exact argument terms, a definition probe, and a positive definition", async () => {
  const noTerm = { text: "I think, um, the named team met twice." };
  assert.equal(assessment(await round([noTerm])).precision?.level, null, "word-list marks do not grade precision");
  const broad: Reply = { text: "We need a more productive workplace.", observation: { vague_terms: ["productive"] }, next: { kind: "probe_definition", term: "productive" } };
  const unrelated: Reply = { ...broad, observation: { vague_terms: ["efficiency"] } };
  assert.equal(assessment(await round([unrelated])).precision?.level, null, "a term absent from the reply is not evidence");
  assert.equal(assessment(await round([broad])).precision?.level, 2);
  const circular: Reply = { text: "Productive means getting productive work done.", observation: { vague_terms: ["productive"], resolved_terms: [] } };
  const probed = await round([broad, circular]);
  const missed = assessment(probed).precision;
  assert.equal(missed?.level, 1);
  assert.deepEqual(missed?.evidence, { turn: 2, quote: circular.text, question: probed.log[1]!.final });
  const defined: Reply = { text: "I mean completing one checkable feature per week.", observation: { resolved_terms: [{ term: "productive", meaning: "Completing one checkable feature per week" }] } };
  assert.equal(assessment(await round([broad, defined])).precision?.level, 3, "an answer may define the term without repeating its name");
  const circularReading: Reply = { ...circular, observation: { vague_terms: [], resolved_terms: [{ term: "productive", meaning: "Productive" }] } };
  assert.equal(assessment(await round([broad, circularReading])).precision?.level, 1, "repeating the term alone cannot earn a definition level");
});

test("support distinguishes an observed opportunity, general support, and a concrete relevant answer", async () => {
  const claim: Reply = { text: "I think the plan should stay in place.", next: { kind: "drill_assumption", attempt: 1 } };
  assert.equal(assessment(await round([claim])).support?.level, null, "asking for support after the last answer is not a missed opportunity");
  const unsupported = { text: "It should stay in place because it should." };
  assert.equal(assessment(await round([claim, unsupported])).support?.level, 1);
  const dodge: Reply = { ...unsupported, observation: { addresses_question: "no" } };
  assert.equal(assessment(await round([claim, dodge])).support?.level, null, "a dodge alone does not demonstrate weak evidence");
  const general: Reply = { text: "People I know usually prefer it.", observation: { support: "anecdote" } };
  assert.equal(assessment(await round([claim, general])).support?.level, 2);
  const detailed: Reply = { text: "Our clinic reduced waiting time from 30 to 20 minutes.", observation: { support: "concrete" } };
  assert.equal(assessment(await round([claim, detailed])).support?.level, 3);
  assert.equal(assessment(await round([claim, { ...detailed, observation: { support: "concrete", addresses_question: "partly" } }])).support?.level, 2);
});
