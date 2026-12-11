import assert from "node:assert/strict";
import { test } from "node:test";
import { SCRIPTS, build } from "../scripts/make-fixtures.ts";
import { fallbackLine } from "../src/harness/guards.ts";
import type { SessionRecord } from "../src/harness/record.ts";
import type { Move, TurnKind, WeakPoint } from "../src/harness/types.ts";
import { NO_REPLY, NO_WORDS, NOT_READ, NOT_SHOWN, SENT_NOT_READ, TAKEN_AS, closedLabel, moveLabel, weakLabel } from "../web/lib/copy.ts";
import { buildReport, segments, summarize } from "../web/lib/report-model.ts";

const fixture = async (name: string): Promise<SessionRecord> => {
  const script = SCRIPTS.find((s) => s.name === name);
  assert.ok(script, `no fixture script named ${name}`);
  return build(script);
};

test("a learner turn is cut at its flagged phrases and put back together unchanged", () => {
  const text = "Um, I think it is kind of good, or something.";
  const cut = segments(text);
  assert.equal(cut.map((s) => s.text).join(""), text, "the record is the learner's words, letter for letter");
  assert.deepEqual(
    cut.filter((s) => s.mark).map((s) => [s.text, s.mark]),
    [
      ["Um", "crutch"],
      ["I think", "hedge"],
      ["kind of", "crutch"],
      ["good", "vague"],
      ["or something", "crutch"],
    ],
  );
  assert.deepEqual(segments("Fifty clinics stayed."), [{ text: "Fifty clinics stayed.", mark: null }]);
});

test("the record numbers each turn on the examiner's line that opens it, and the closing line opens none", async () => {
  const report = buildReport(await fixture("normal"));
  assert.deepEqual(
    report.record.map((row) => row.turn),
    [1, 2, 3, 4, 5, 6, 7, 8, null],
  );
  assert.equal(report.record[0]?.examiner.label, "Opened the round");
  assert.match(report.record[0]?.examiner.text ?? "", /^Here is the motion/);
  assert.equal(report.record.at(-1)?.examiner.label, "Ended the round");
  assert.equal(report.record.at(-1)?.learner, null);
  assert.equal(report.turns, 8);
  assert.equal(report.stoppedAtTurn, null);
});

test("a turn taken as an answer carries no label; the others say how they were taken", async () => {
  const report = buildReport(await fixture("normal"));
  const taken = report.record.map((row) => row.learner?.taken ?? null);
  assert.equal(taken[0], null);
  assert.equal(taken[2], TAKEN_AS.evaded, "turn 3 changed the subject");
  assert.equal(taken.filter((t) => t !== null).length, 1);
  assert.ok(report.hasMarks);
});

test("a turn with no words is not shown as speech, and a turn the observer could not read is not called an answer", async () => {
  const quiet = buildReport(await fixture("quiet"));
  const first = quiet.record[0]?.learner;
  assert.deepEqual(first, { silent: true, segments: [], taken: NO_WORDS });
  assert.ok(!JSON.stringify(quiet.record).includes("(said nothing)"), "the silence mark never reaches the screen as words");

  const long = buildReport(await fixture("long"));
  assert.equal(long.record[9]?.learner?.taken, NOT_READ, "turn 10 was not read");
  assert.deepEqual(
    long.distribution.find((row) => row.label === NOT_READ),
    { label: NOT_READ, count: 1 },
  );
  assert.equal(long.distribution.reduce((sum, row) => sum + row.count, 0), 12, "every turn is counted once");
  assert.ok(long.distribution.every((row) => row.count > 0), "kinds with no turns are left out");
});

test("what was left open is apart from what was closed later, each with the learner's words on that turn", async () => {
  const report = buildReport(await fixture("normal"));
  assert.deepEqual(
    report.open.map((item) => [item.label, item.turn, item.closed]),
    [['"good ideas": no definition when asked', 4, null]],
  );
  assert.match(report.open[0]?.said?.map((s) => s.text).join("") ?? "", /^Good ideas are, like I said/);
  assert.deepEqual(
    report.closedLater.map((item) => [item.label, item.turn, item.closed]),
    [["No specific evidence when asked", 6, "Specific evidence in turn 7"]],
  );
});

test("practice review links a next step to evidence from the recorded answer and gives examples", async () => {
  const record = await fixture("normal");
  const { review } = buildReport(record, { unsent: "This draft was not heard." });
  assert.equal(review.headline, "Define your key term");
  assert.ok(review.diagnosis.includes("good ideas"));
  assert.equal(review.evidence?.turn, 4);
  assert.ok(record.log[4]?.userText?.includes(review.evidence?.quote ?? ""));
  assert.ok(review.exercises.some((instruction) => instruction.includes("observe")));
  assert.ok(review.vocabulary.some(({ text }) => text === "brainstorm"));
  assert.ok(review.sentences.length >= 2);
  assert.equal(review.turns.length, 8);
  assert.equal(review.turns.reduce((total, row) => total + row.words, 0), record.stats.words);
  assert.equal(review.turns.reduce((total, row) => total + row.flagged, 0), record.stats.crutch.concat(record.stats.hedge, record.stats.vague).reduce((sum, [, count]) => sum + count, 0));
  assert.ok(!JSON.stringify(review).includes("This draft was not heard."));
});

test("practice review gives a starting drill without fabricating a quote from an empty or quiet round", async () => {
  const record = await fixture("quiet");
  for (const log of [record.log.slice(0, 1), record.log.filter((turn) => turn.turn === 0 || turn.silent)]) {
    const round = { ...record, log };
    const { review } = buildReport(round);
    assert.equal(review.headline, "Start with one direct answer");
    assert.equal(review.evidence, null);
    assert.equal(review.rehearsal.example, null);
    assert.ok(review.diagnosis.includes("no submitted words"));
    assert.ok(review.turns.every(({ words }) => words === 0));
    assert.ok(!JSON.stringify(review).includes("(said nothing)"));
  }
});

test("practice review does not turn an unread answer or an uncertain expression into a grade", async () => {
  const record = await fixture("long");
  const unread = record.log.find((entry) => entry.observerFailed);
  assert.ok(unread);
  const short = {
    ...record,
    ledger: { ...record.ledger, weakPoints: [], contradictions: [] },
    log: record.log.slice(0, 1).concat({ ...unread, kind: "evaded", userText: "I think the idea probably works in some teams." }),
  };
  const { review } = buildReport(short);
  assert.equal(review.headline, "Replace a broad phrase with a specific detail");
  assert.ok(review.exercises.some((instruction) => instruction.includes("Keep uncertainty")));
  assert.ok(!review.diagnosis.includes("change of subject"));
});

test("word-choice practice quotes the relevant expression even when it is late in a long answer", async () => {
  const record = await fixture("long");
  const text = `Preparation takes time. ${"People need clear goals and support. ".repeat(14)}I think this is really good.`;
  const reply = { ...record.log[1]!, userText: text };
  const round = { ...record, ledger: { ...record.ledger, weakPoints: [], contradictions: [] }, log: [record.log[0]!, reply] };
  const { review } = buildReport(round);
  assert.match(review.evidence?.quote ?? "", /I think this is really good/);
  assert.ok(text.includes(review.evidence?.quote ?? ""));
});

test("rehearsal gives a focus-specific prompt and observable self-checks", async () => {
  const record = await fixture("normal");
  const defined = buildReport(record).review.rehearsal;
  assert.equal(defined.prompt, "What exactly do you mean by “good ideas”? Give one example that fits.");
  assert.equal(defined.checks.length, 3);
  assert.ok(defined.checks.some((check) => check.includes("observe")));

  const directed = buildReport({ ...record, ledger: { ...record.ledger, weakPoints: [], contradictions: [] } }).review.rehearsal;
  assert.equal(directed.prompt, record.log[2]?.final, "practice the recorded question behind the redirected answer");
  assert.equal(directed.pattern, "[Direct answer]. [One supporting detail].");
  assert.notDeepEqual(directed.checks, defined.checks);
});

test("the one thing for next time is the open item recorded last, with the harness's fixed question for it", async () => {
  const normal = await fixture("normal");
  const report = buildReport(normal);
  assert.equal(report.next?.item.label, '"good ideas": no definition when asked');
  assert.equal(report.next?.question, fallbackLine({ kind: "probe_definition", term: "good ideas" }, normal.motion, normal.settings.maxWords));

  assert.equal(buildReport(await fixture("long")).next, null, "nothing was left open, so there is no such section");

  const quiet = buildReport(await fixture("quiet"));
  assert.equal(quiet.next?.item.kind, "no_claim");
  assert.equal(quiet.next?.question, "What is the one claim you are prepared to defend here?");
  const unanswered = quiet.open.find((item) => item.kind === "unanswered");
  assert.equal(unanswered?.question, "What is the one claim you are prepared to defend here?", "the question is the examiner's own line");
  assert.equal(unanswered?.said, null, "that turn had no words");
});

test("the motion standing in for a claim is not shown as the learner's claim", async () => {
  const quiet = await fixture("quiet");
  assert.deepEqual(buildReport(quiet).claim, { kind: "motion", motion: quiet.motion });
  assert.deepEqual(
    buildReport(await fixture("normal")).claim,
    {
      kind: "stated",
      history: [
        { turn: 1, text: "Remote teams come up with fewer new ideas." },
        { turn: 8, text: "Remote work cuts new ideas in teams that are still learning the product." },
      ],
    },
  );
  const none: SessionRecord = { ...quiet, ledger: { ...quiet.ledger, thesisHistory: [], thesis: null } };
  assert.deepEqual(buildReport(none).claim, { kind: "none" });
});

test("two statements set side by side carry the later one from the transcript, not from the ledger", async () => {
  const long = await fixture("long");
  const [pair] = buildReport(long).sideBySide;
  assert.ok(pair);
  assert.equal(pair.turn, 8);
  assert.equal(pair.earlier, long.ledger.claims[0]?.text);
  assert.equal(pair.later?.map((s) => s.text).join(""), long.log[8]?.userText);
});

test("a round the learner left says where it stopped, and its last question has no reply", async () => {
  const report = buildReport(await fixture("quiet"));
  assert.equal(report.stoppedAtTurn, 10);
  assert.equal(report.maxTurns, 12);
  const last = report.record.at(-1);
  assert.equal(last?.turn, 10);
  assert.equal(last?.learner, null);
});

test("counts are the record's counts, and a history line is drawn from the same record", async () => {
  const normal = await fixture("normal");
  const report = buildReport(normal);
  assert.equal(report.counts.words, normal.stats.words);
  assert.deepEqual(
    report.counts.tallies.map((t) => t.label),
    ["Filler words", "Hedges", "Vague words"],
  );
  const fillers = report.counts.tallies[0];
  assert.equal(fillers?.total, normal.stats.crutch.reduce((sum, [, n]) => sum + n, 0));
  assert.deepEqual(summarize(normal), { motion: normal.motion, startedAt: normal.startedAt, turns: 8, open: 1 });
});

test("words that were sent and never read are shown as sent and not read, never as no reply", async () => {
  const quiet = await fixture("quiet");
  const words = "Um, a large company has more people to learn from.";
  const report = buildReport(quiet, { unsent: words });
  const last = report.record.at(-1);
  assert.equal(last?.turn, 10);
  assert.equal(last?.learner?.segments.map((s) => s.text).join(""), words, "the words are the learner's, letter for letter");
  assert.equal(last?.learner?.silent, false);
  assert.equal(last?.learner?.taken, SENT_NOT_READ);
  assert.ok(last?.learner?.segments.every((s) => s.mark === null), "nothing in them is underlined: the counts below do not take them in, and what is underlined is what was counted");
  assert.equal(report.counts.words, buildReport(quiet).counts.words, "the counts are the record's and do not take in a turn the harness never had");

  for (const none of [null, undefined, "", "   "]) assert.equal(buildReport(quiet, { unsent: none }).record.at(-1)?.learner, null);
  const closed = await fixture("normal");
  assert.deepEqual(buildReport(closed, { unsent: words }).record, buildReport(closed).record, "a round that reached its closing line has no question left to hang words on");
});

test("the last question of a stopped round says why it has no reply: none was sent, or the question was never shown", async () => {
  const quiet = await fixture("quiet");
  assert.equal(buildReport(quiet).record.at(-1)?.note, NO_REPLY);
  assert.equal(buildReport(quiet, { unseen: true }).record.at(-1)?.note, NOT_SHOWN, "a line that arrived while the round was paused and never reached the screen");
  assert.equal(buildReport(quiet, { unsent: "Some words." }).record.at(-1)?.note, null, "the learner's line carries its own label");
  assert.ok(buildReport(quiet).record.slice(0, -1).every((row) => row.note === null));
  const closed = buildReport(await fixture("normal"), { unseen: true });
  assert.ok(closed.record.every((row) => row.note === null), "a closing line is not a question left without a reply");
});

test("the report and the history line agree on what was left open when the ledger holds two entries for one thing", async () => {
  const normal = await fixture("normal");
  const point = (kind: WeakPoint["kind"], turn: number, extra: Partial<WeakPoint> = {}): WeakPoint => ({ kind, note: "", turn, term: null, question: null, resolvedTurn: null, ...extra });
  const question = 'What exactly do you mean by "good ideas"?';
  const record: SessionRecord = { ...normal, ledger: { ...normal.ledger, weakPoints: [point("no_support", 3), point("unanswered", 6, { question }), point("undefined_term", 6, { term: "good ideas" })] } };
  const report = buildReport(record);
  assert.deepEqual(
    report.open.map((item) => item.kind),
    ["no_support", "unanswered"],
  );
  assert.equal(report.open.length, summarize(record).open);
  assert.equal(report.next?.item.kind, "unanswered");
  assert.equal(report.next?.question, question);
});

test("the turns are counted under every way a turn can be taken, so a new kind cannot go missing from the report", async () => {
  const normal = await fixture("normal");
  const kinds = Object.keys(TAKEN_AS) as TurnKind[];
  assert.ok(kinds.length < normal.log.length - 1, "the fixture has too few turns to give one to each kind");
  // One turn taken each way, and one the observer could not read. A row with nothing to count is left out.
  const log = normal.log.map((entry, index) => {
    const kind = kinds[index - 1];
    if (kind) return { ...entry, kind, observerFailed: false };
    return index === kinds.length + 1 ? { ...entry, kind: "answered" as const, observerFailed: true } : entry;
  });
  const rows = buildReport({ ...normal, log }).distribution;
  assert.deepEqual(
    rows.filter((row) => row.count > 0).map((row) => row.label),
    [...kinds.map((kind) => TAKEN_AS[kind]), NOT_READ],
  );
});

test("a question the learner stuck on about a word counts once in the history line, though the ledger holds two entries for it", async () => {
  const normal = await fixture("normal");
  const point = (kind: WeakPoint["kind"], turn: number, extra: Partial<WeakPoint> = {}): WeakPoint => ({ kind, note: "", turn, term: null, question: null, resolvedTurn: null, ...extra });
  const withPoints = (weakPoints: WeakPoint[]): SessionRecord => ({ ...normal, ledger: { ...normal.ledger, weakPoints } });

  // docs/HARNESS_SPEC.md, section 4: five stuck turns on a definition question leave both entries on one turn.
  const double = [point("unanswered", 6, { question: 'What exactly do you mean by "fair"?' }), point("undefined_term", 6, { term: "fair" })];
  assert.equal(summarize(withPoints(double)).open, 1);
  assert.equal(summarize(withPoints([...double, point("no_support", 8)])).open, 2);
  assert.equal(summarize(withPoints([point("unanswered", 5, { question: "q" }), point("undefined_term", 6, { term: "fair" })])).open, 2, "entries on different turns are different things");
  assert.equal(summarize(withPoints([...double, point("undefined_term", 3, { term: "good", resolvedTurn: 4 })])).open, 1, "what was closed later is not counted");
});

test("every move, turn kind and weak point has screen wording, and none of it praises or judges", () => {
  const moves: Move[] = [
    { kind: "open" },
    { kind: "lock_claim", attempt: 1 },
    { kind: "probe_definition", term: "fair" },
    { kind: "drill_assumption", attempt: 1 },
    { kind: "stress_counterexample", attempt: 1 },
    { kind: "stress_contradiction", earlier: "a", now: "b" },
    { kind: "request_synthesis", final: true },
    { kind: "redirect", cause: "evasion", pending: "q?" },
    { kind: "deflect", pending: "q?" },
    { kind: "simplify", pending: "q?" },
    { kind: "scaffold", level: 1, pending: "q?" },
    { kind: "scaffold", level: 2, pending: "q?" },
    { kind: "close" },
  ];
  const labels = moves.map(moveLabel);
  assert.equal(new Set(labels).size, labels.length, "each move reads differently");
  const kinds: TurnKind[] = ["answered", "evaded", "asked_back", "stuck", "repeated"];
  const point = (kind: WeakPoint["kind"], resolvedTurn: number | null = null): WeakPoint => ({ kind, note: "", turn: 3, term: "fair", question: "q?", resolvedTurn });
  const weak: WeakPoint["kind"][] = ["no_claim", "undefined_term", "no_support", "restated", "unanswered"];
  const all = [...labels, ...kinds.map((k) => TAKEN_AS[k]), ...weak.map((k) => weakLabel(point(k))), ...weak.map((k) => closedLabel(point(k, 6)) ?? "")];
  // docs/COPY_GUIDE.md, section 2: verdicts on the performance.
  for (const line of all) assert.doesNotMatch(line, /\b(?:wrong|bad|failed|mistake|weak|better|tighter|improved|good|great)\b/i, line);
  assert.equal(closedLabel(point("undefined_term", 6)), "Defined in turn 6");
  assert.equal(closedLabel(point("unanswered", 6)), null, "a question that went unanswered is not closed later");
  assert.equal(closedLabel(point("no_support")), null);
});
