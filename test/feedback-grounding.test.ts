import assert from "node:assert/strict";
import test from "node:test";
import { verifiedSuggestion } from "../src/harness/brain.ts";
import { defaultConfig } from "../src/harness/config.ts";
import { SparSession } from "../src/harness/engine.ts";
import { LlmFailure } from "../src/harness/failure.ts";
import { fallbackLine } from "../src/harness/guards.ts";
import { neutralObservation, ObservationSchema } from "../src/harness/observation.ts";
import { sessionRecord } from "../src/harness/record.ts";
import { type Brain, type Training, ZERO_USAGE } from "../src/harness/types.ts";
import { coach } from "../web/lib/coach.ts";
import { SENT_NOT_READ } from "../web/lib/copy.ts";
import { expressionFeedback } from "../web/lib/expression-feedback.ts";
import { hear, heardWords, startHearing, turnSignals } from "../web/lib/hearing.ts";
import { restorable } from "../web/lib/record-check.ts";
import { buildReport, type Segment } from "../web/lib/report-model.ts";
import { addRound, getRounds, setExcluded, setShelf } from "../web/lib/rounds.ts";
import { replies as r, type Reply } from "./feedback-fixtures.ts";

const meta = { model: "fixture", usage: ZERO_USAGE, latencyMs: 0 };
const motion = "Schools should run a late bus.";
const join = (segments: Segment[]) => segments.map((s) => s.text).join("");

interface Round {
  mode?: Training["mode"];
  exclude?: number;
  unsent?: string;
}

async function replay(turns: Reply[], { mode = "Debate", exclude, unsent }: Round = {}) {
  const cfg = defaultConfig({ maxTurns: mode === "Level Test" ? 6 : 3, resilient: true });
  let index = 0;
  const brain: Brain = {
    async observe({ userText }) {
      const turn = turns[index++]!;
      assert.equal(userText, turn.text);
      if (turn.observation === "unreadable") throw new LlmFailure("unparsed", "Unreadable fixture response");
      const observation = ObservationSchema.parse({ ...neutralObservation("Observer paraphrase."), ...turn.observation });
      return { observation, suggestion: verifiedSuggestion(turn.candidate, userText), meta };
    },
    async write({ move }) {
      return { text: fallbackLine(move, motion, cfg.maxWords), meta };
    },
  };
  // Exercise live-record eligibility with synthetic metadata only. The only brain is the fixed one above.
  const session = new SparSession(brain, cfg, motion, {
    mode, difficulty: "Standard", minutes: mode === "Speech" ? 1 : 0, source: "live",
  });
  session.open();
  for (const { text, transcription } of turns) {
    if (transcription) {
      const hearing = hear(startHearing(), { [transcription]: text }, 100);
      await session.respond(heardWords(hearing), { input: "voice", ...turnSignals(hearing, 500) });
    } else {
      await session.respond(text, { input: "text" });
    }
  }
  assert.equal(index, turns.length);
  const finished = sessionRecord(session, {
    input: turns.some((t) => t.transcription) ? "voice" : "text",
    startedAt: "2026-12-13T00:00:00Z", endedAt: "2026-12-13T00:01:00Z",
  });

  // Round-trip through the browser store in memory, including the learner's exclusion action.
  const data = new Map<string, string>();
  const shelf = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
  setShelf(shelf);
  const id = addRound(finished, { unsent });
  if (exclude) setExcluded(id, exclude, true);
  setShelf(shelf);
  const [saved] = getRounds();
  setShelf(null);
  assert.ok(saved && restorable(saved.record));
  const { record } = saved;
  const report = buildReport(record, { unsent: saved.unsent });
  const profile = coach(record);

  // Check both the source and the report against the independent input, never against an observer note.
  const learner = record.transcript.filter((line) => line.speaker === "learner").map((line) => line.text);
  assert.deepEqual(learner, turns.map((turn) => turn.text));
  for (const [i, text] of learner.entries()) assert.equal(join(report.record[i]!.learner!.segments), text);
  function cited(turn: number, quote: string) {
    assert.notEqual(turn, exclude);
    assert.notEqual(turns[turn - 1]?.transcription, "interim");
    assert.ok(quote.trim() && learner[turn - 1]?.includes(quote), `Turn ${turn} never said "${quote}"`);
  }
  function proposed(turn: number, original: string, revision: string) {
    cited(turn, original);
    assert.ok(revision.trim() && revision !== original);
    assert.ok(!learner[turn - 1]!.includes(revision), "the proposed text must be separate in these fixtures");
  }
  for (const { level, evidence } of report.assessment) {
    assert.equal(evidence === null, level === null);
    if (!evidence) continue;
    cited(evidence.turn, evidence.quote);
    assert.equal(record.log[evidence.turn]!.observerFailed, false);
    assert.equal(evidence.question, record.transcript[2 * evidence.turn - 2]!.text);
  }
  const { evidence, rehearsal } = report.review;
  if (evidence) cited(evidence.turn, evidence.quote);
  if (rehearsal.example) {
    const { turn, original, revision } = rehearsal.example;
    assert.equal(turn, evidence?.turn);
    proposed(turn, original, revision);
  }
  for (const { turn, original, revision } of profile.edits) proposed(turn, original, revision);
  if (evidence) {
    assert.ok(report.comparison?.first, "keep the original answer for comparison");
    assert.equal(report.comparison.turn, evidence.turn);
    assert.equal(join(report.comparison.first.segments), learner[evidence.turn - 1]);
  }
  if (mode !== "Level Test") assert.equal(profile.level, null);
  return { record, report, profile, review: report.review };
}

type Result = Awaited<ReturnType<typeof replay>>;
type Levels = Partial<Record<"directness" | "position" | "precision" | "support", 1 | 2 | 3>>;

// Only Debate shows the four criteria. Unlisted criteria must abstain, including their quotes.
function debate({ report }: Result, expected: Levels) {
  const { directness = null, position = null, precision = null, support = null } = expected;
  assert.deepEqual(Object.fromEntries(report.assessment.map((row) => [row.id, row.level])), { directness, position, precision, support });
  return report.assessment.find((row) => row.id === "support")!;
}

function noEvidence(result: Result) {
  debate(result, {});
  assert.equal(result.report.counts.words, 0);
  assert.equal(result.report.claim.kind, "none");
  assert.deepEqual(result.review.turns, []);
  assert.equal(result.review.evidence, null);
  assert.equal(result.review.rehearsal.example, null);
  assert.equal(result.report.comparison, null);
  assert.deepEqual(result.profile.edits, []);
  assert.deepEqual(result.profile.rows, []);
}

test("F01 a definition and a narrower position cite the replies, never the examiner's paraphrase", async () => {
  const result = await replay([r.position, r.definition, r.narrower]);
  assert.equal(result.record.ended, "closed");
  debate(result, { directness: 3, position: 3, precision: 3 });
  assert.equal(result.report.assessment.find((row) => row.id === "precision")!.evidence?.quote, r.definition.text);
  assert.deepEqual(result.review.evidence, { turn: 3, quote: r.narrower.text });
});

test("F02 a matching claim alone cannot replace the concrete example in a support citation", async (t) => {
  const result = await replay([r.claim, r.example, r.narrower]);
  const support = debate(result, { directness: 3, position: 3, support: 3 });
  t.diagnostic(JSON.stringify({ level: support.level, ...support.evidence }));
  assert.equal(support.evidence?.turn, 2);
  assert.equal(support.evidence?.quote, r.example.text);
});

test("F03 one tentative word supplies neither a level nor a completed answer", async () => {
  const result = await replay([r.short]);
  debate(result, {});
  assert.deepEqual(result.review.evidence, { turn: 1, quote: "Maybe." });
  const hint = expressionFeedback(result.report.record[0]!.learner!.segments, 0);
  assert.equal(hint?.original, "Maybe.");
  assert.equal(hint?.suggestion, "Maybe because [specific reason].");
  assert.equal(hint?.needsDetail, true);
  assert.equal(result.review.rehearsal.example, null);
  assert.deepEqual(result.profile.edits, []);
});

test("F04 a speech without a conclusion leaves the final action for the learner", async () => {
  const { review, profile } = await replay([r.noConclusion], { mode: "Speech" });
  assert.equal(review.headline, "Connect your opening to a final request");
  assert.deepEqual(review.evidence, { turn: 1, quote: r.noConclusion.text });
  assert.equal(review.rehearsal.example?.needsDetail, true);
  assert.equal(review.rehearsal.example?.revision, "My main point is [message]. For example, [case]. Please [action].");
  assert.ok(profile.cards.find(([name]) => name === "Speech delivery")?.[1]?.includes("Closing: “The last bus leaves at eight.”"));
});

test("F05 excluding a transcript missing 'not' preserves the text but removes it from feedback", async (t) => {
  const result = await replay([r.droppedNot], { exclude: 1 });
  t.diagnostic(JSON.stringify({ transcript: join(result.report.record[0]!.learner!.segments), omitted: result.report.omitted,
    levels: result.report.assessment.map((row) => row.level), edits: result.profile.edits, evidence: result.review.evidence }));
  assert.equal(result.report.omitted, 1);
  noEvidence(result);
});

test("F06 a final transcript cannot supply 'not' from a mismatched correction", async () => {
  const result = await replay([r.droppedNot]);
  debate(result, { position: 2 });
  assert.equal(result.record.log[1]!.suggestion, undefined);
  assert.deepEqual(result.profile.edits, []);
  assert.deepEqual(result.review.evidence, { turn: 1, quote: r.droppedNot.text });
  assert.doesNotMatch(result.review.rehearsal.example!.revision, /do not support|oppose/i);
});

test("F07 an interrupted interim transcript cannot earn credit or trigger even a matching correction", async () => {
  const result = await replay([r.cutOff]);
  assert.equal(result.record.log[1]!.signals.transcriptUncertain, true);
  assert.deepEqual(result.record.log[1]!.suggestion, r.cutOff.candidate);
  assert.equal(result.report.omitted, 1);
  noEvidence(result);
});

test("F08 an emphatic claim without an opportunity to reply cannot earn or lose support credit", async () => {
  const result = await replay([r.claim]);
  debate(result, { position: 2 });
  assert.equal(result.record.log[1]!.move.kind, "drill_assumption");
  assert.equal(result.review.evidence?.quote, r.claim.text);
});

test("F09 a bare assertion after a support request earns level one, never concrete support", async () => {
  const result = await replay([r.claim, r.unsupported]);
  const support = debate(result, { directness: 3, position: 2, support: 1 });
  assert.equal(support.evidence?.turn, 2);
  assert.equal(support.evidence?.quote, r.unsupported.text);
});

test("F10 a verified wording change is a draft, never the original or the comparison answer", async (t) => {
  const { profile, review } = await replay([r.change, r.outcome], { mode: "Conversation" });
  t.diagnostic(JSON.stringify({ evidence: review.evidence, draft: review.rehearsal.example }));
  assert.deepEqual(review.evidence, { turn: 2, quote: "It take an hour" });
  assert.deepEqual(review.rehearsal.example, { turn: 2, original: "It take an hour", revision: "It takes an hour", needsDetail: false });
  assert.deepEqual(profile.edits, [{ ...r.outcome.candidate, phrase: "It take an hour", turn: 2 }]);
});

test("F11 even verbatim words from another turn cannot authorize a correction", async () => {
  const candidate = { original: r.change.text, revision: "I switched routes.", reason: "Shorten the sentence." };
  const { record, review, profile } = await replay([r.change, { ...r.outcome, candidate }], { mode: "Conversation" });
  assert.equal(record.log[2]!.suggestion, undefined);
  assert.deepEqual(profile.edits, []);
  assert.notEqual(review.rehearsal.example?.revision, candidate.revision);
});

test("F12 an observer failure retains the second reply without upgrading the first", async () => {
  const result = await replay([r.claim, { ...r.example, observation: "unreadable" }]);
  assert.equal(result.record.log[2]!.observerFailed, true);
  debate(result, { position: 2 });
});

test("F13 an unfinished submission outside the session stays unread and unscored", async () => {
  const result = await replay([], { unsent: r.cutOff.text });
  const line = result.report.record[0]!.learner!;
  assert.equal(join(line.segments), r.cutOff.text);
  assert.equal(line.taken, SENT_NOT_READ);
  noEvidence(result);
});

for (const [id, talk, words, level] of [
  ["F14", r.noConclusion, 79, null],
  ["F15", r.request, 80, "3 · Connected responses"],
] as const) {
  test(`${id} six observed tasks at ${words} words give ${level ?? "no level"}`, async () => {
    const { profile, record } = await replay([r.change, r.outcome, r.claim, r.counterexample, talk, r.cost], { mode: "Level Test" });
    assert.equal(record.ended, "closed");
    assert.equal(profile.words, words);
    assert.equal(profile.level, level);
    assert.equal(profile.edits.find((e) => e.turn === 6)?.revision, "We were able to share the cost with another school on the same route last year.");
  });
}
