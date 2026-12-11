import assert from "node:assert/strict";
import { test } from "node:test";
import { SCRIPTS, build } from "../scripts/make-fixtures.ts";
import type { SessionRecord } from "../src/harness/record.ts";
import { speechStats } from "../src/harness/stats.ts";
import { axisTop, progressPoints, reportProgress } from "../web/lib/progress-model.ts";
import { AGAIN_SENTENCES, buildReport, countAnswer, sentenceCount } from "../web/lib/report-model.ts";
import {
  LEFT_KEY,
  ROUNDS_KEY,
  type Shelf,
  type StoredRound,
  addRound,
  exportRounds,
  getRounds,
  leftRound,
  parseRounds,
  removeAllRounds,
  removeRound,
  roundsUnsaved,
  setAgain,
  setShelf,
} from "../web/lib/rounds.ts";
import type { VoiceTiming } from "../web/lib/voice-diagnostics.ts";

const fixture = async (name: string): Promise<SessionRecord> => {
  const script = SCRIPTS.find((s) => s.name === name);
  assert.ok(script, `no fixture script named ${name}`);
  return build(script);
};

test("a report compares recent rounds in its mode without including later practice or inventing empty points", async () => {
  const record = await fixture("normal");
  const rounds = Array.from({ length: 11 }, (_, index) => ({
    id: `r${index}`,
    record: { ...record, input: index === 5 ? "text" as const : "voice" as const, startedAt: new Date(Date.UTC(2026, 11, index + 1)).toISOString() },
    unsent: null,
    unseen: false,
    again: null,
  }));
  const current = rounds[9]!;
  assert.deepEqual(reportProgress(rounds, current).map(({ id }) => id), ["r1", "r2", "r3", "r4", "r6", "r7", "r8", "r9"]);
  const empty = { ...current, record: { ...current.record, ledger: { ...current.record.ledger, counters: { ...current.record.ledger.counters, turn: 0 } } } };
  assert.ok(reportProgress(rounds.map((round) => round.id === empty.id ? empty : round), empty).every(({ id }) => id !== empty.id));
});

/** A browser's storage, as far as the round store uses it. `full` makes every write fail, as a full or switched-off store does. */
function shelf(): Shelf & { items: Map<string, string>; full: boolean } {
  const items = new Map<string, string>();
  return {
    items,
    full: false,
    getItem: (key) => items.get(key) ?? null,
    setItem(key, value) {
      if (this.full) throw new Error("QuotaExceededError");
      items.set(key, value);
    },
    removeItem: (key) => void items.delete(key),
  };
}

// ── Rounds kept in the browser ───────────────────────────────────────────────

test("a kept round is written to the browser's storage and read back the same after a reload", async () => {
  const store = shelf();
  setShelf(store);
  const record = await fixture("normal");
  const id = addRound(record, { unsent: "Because they talk less." });
  assert.equal(roundsUnsaved(), false);

  // A reload: the tab's memory is gone, the storage is not.
  setShelf(store);
  const back = getRounds();
  assert.equal(back.length, 1);
  assert.equal(back[0]?.id, id);
  assert.deepEqual(back[0]?.record, record, "the record goes through storage unchanged");
  assert.equal(back[0]?.unsent, "Because they talk less.");
  assert.equal(back[0]?.again, null);
  assert.equal(getRounds(), back, "the same array until the rounds change, so a screen is not drawn again for nothing");
});

const voiceTiming = (details: Partial<VoiceTiming> = {}): VoiceTiming => ({
  lineNo: 1,
  transcriptionMs: null,
  thinkingMs: null,
  audioMs: 5090,
  firstAudioMs: 2710,
  readingMs: 5020,
  waitMs: null,
  spokenS: 1.8,
  heardS: null,
  status: "playback-started",
  ...details,
});

test("a stopped voice round keeps timing and the unseen question after reloading", async () => {
  const store = shelf();
  setShelf(store);
  const complete = await fixture("normal");
  const record: SessionRecord = {
    ...complete,
    input: "voice",
    ended: "stopped",
    log: complete.log.slice(0, 2),
    ledger: { ...complete.ledger, counters: { ...complete.ledger.counters, turn: 1 } },
  };
  const timing = [
    voiceTiming(),
    voiceTiming({ lineNo: 2, transcriptionMs: 0, thinkingMs: 1820, audioMs: null, firstAudioMs: null, readingMs: null, spokenS: null, heardS: 5.7, status: "preparing-audio" }),
  ];
  const id = addRound(record, { unseen: true, voiceTimings: timing });
  const pending = timing[1];
  assert.ok(pending);
  pending.status = "playback-started";

  setShelf(store);
  const [back] = getRounds();
  assert.ok(back);
  assert.equal(back.id, id);
  assert.equal(back.unseen, true);
  assert.equal(back.voiceTimings?.[1]?.status, "preparing-audio", "what happened after the report opened cannot replace what was saved");
  assert.deepEqual(parseRounds(exportRounds([back], "2026-12-08T11:00:00.000Z")), [back]);

  const report = buildReport(back.record, { unseen: back.unseen, voiceTimings: back.voiceTimings });
  assert.deepEqual(report.voiceTiming.map((row) => [row.line, row.statusLabel]), [
    ["Opening question", "Playback started"],
    ["After turn 1", "Ended while preparing audio"],
  ]);
  assert.equal(report.voiceTiming[1]?.transcriptionMs, 0, "zero is a measurement");
  assert.equal(report.voiceTiming[1]?.waitMs, null, "a line never played has no time to playback");
  assert.match(report.record.at(-1)?.note ?? "", /before this question was shown/);
});

test("older or malformed voice timing is optional and only timing fields are retained", async () => {
  const record = await fixture("normal");
  const legacy: StoredRound = { id: "round-1", record, unsent: null, unseen: false, again: null };
  const valid = { ...voiceTiming({ lineNo: record.log.length }), raw: "do not keep this" };
  const corrupted = { id: "round-2", status: "broken", lineNo: 3 };
  const [old, extra, mixed] = parseRounds(JSON.stringify({ rounds: [
    legacy,
    { ...legacy, id: "round-2", voiceTimings: corrupted },
    { ...legacy, id: "round-3", voiceTimings: [valid, corrupted, { ...voiceTiming(), thinkingMs: -1, readingMs: "words" }] },
  ] }));
  assert.deepEqual(old, legacy);
  assert.deepEqual(extra, { ...legacy, id: "round-2" });
  assert.deepEqual(mixed?.voiceTimings, [voiceTiming({ readingMs: null }), voiceTiming({ lineNo: record.log.length })]);
  assert.equal(buildReport(record).voiceTiming.length, 0, "no timings are inferred for an older round");
  assert.equal(buildReport(record, { voiceTimings: mixed?.voiceTimings }).voiceTiming.at(-1)?.line, "Closing line after turn 8");
});

test("a round the learner left is still pointed to after a reload, and no longer once it is deleted", async () => {
  const store = shelf();
  setShelf(store);
  const stopped: SessionRecord = { ...(await fixture("normal")), ended: "stopped" };
  const id = addRound(stopped, { left: true });
  setShelf(store);
  assert.equal(leftRound()?.id, id);
  removeRound(id);
  assert.equal(leftRound(), null);
  assert.equal(store.items.has(LEFT_KEY), false);
  setShelf(store);
  assert.equal(getRounds().length, 0);
});

test("a round kept while the page was closing is replaced, not doubled, when the round goes on and ends", async () => {
  setShelf(shelf());
  const record = await fixture("normal");
  const stopped: SessionRecord = { ...record, ended: "stopped" };
  const first = addRound(stopped, { left: true });
  const again = addRound(stopped, { left: true, replace: first });
  assert.equal(again, first);
  const ended = addRound(record, { replace: first });
  assert.equal(ended, first);
  assert.equal(getRounds().length, 1);
  assert.equal(getRounds()[0]?.record.ended, "closed");
  assert.equal(leftRound(), null, "a round that reached its closing line is not pointed to as left");
});

test("deleting a round does not hand its id to the next one", async () => {
  setShelf(shelf());
  const record = await fixture("quiet");
  const a = addRound(record);
  const b = addRound(record);
  removeRound(a);
  const c = addRound(record);
  assert.notEqual(c, b, "an open report's address never comes to mean another round");
  assert.deepEqual(
    getRounds().map((round) => round.id),
    [b, c],
  );
  // The newest one deleted, and then a reload: its id is still not handed out again.
  const store = shelf();
  setShelf(store);
  const first = addRound(record);
  const second = addRound(record);
  removeRound(second);
  assert.ok(![first, second].includes(addRound(record)), "the id of the round deleted last is not given to the next round");
  removeAllRounds();
  assert.equal(getRounds().length, 0);
  setShelf(store);
  assert.ok(![first, second].includes(addRound(record)), "nor after every round is deleted and the page is loaded again");
});

test("when the browser refuses the write the rounds stay in the tab and are said to be unsaved", async () => {
  const store = shelf();
  setShelf(store);
  const record = await fixture("quiet");
  store.full = true;
  const id = addRound(record);
  assert.equal(getRounds().at(-1)?.id, id, "the round is not dropped");
  assert.equal(roundsUnsaved(), true);
  store.full = false;
  addRound(record);
  assert.equal(roundsUnsaved(), false, "the next write that goes through stores every round in the tab");
  assert.equal(parseRounds(store.items.get(ROUNDS_KEY) ?? null).length, 2);

  // No storage at all: the same, and deleting everything leaves nothing unsaved.
  setShelf(null);
  addRound(record);
  assert.equal(roundsUnsaved(), true);
  removeAllRounds();
  assert.equal(roundsUnsaved(), false);
});

test("a delete the browser refuses to store is said, and deleting everything still takes the rounds out of storage", async () => {
  const store = shelf();
  setShelf(store);
  const record = await fixture("quiet");
  const a = addRound(record);
  addRound(record);
  store.full = true;
  removeRound(a);
  assert.equal(roundsUnsaved(), true, "the deleted round is still stored, and the screen must not say otherwise");
  assert.equal(parseRounds(store.items.get(ROUNDS_KEY) ?? null).length, 2);

  // A full store cannot take even an empty list. Removing the entry needs no room.
  removeAllRounds();
  assert.equal(getRounds().length, 0);
  assert.equal(store.items.has(ROUNDS_KEY), false, "nothing of the learner's is left behind");
  assert.equal(roundsUnsaved(), false);
  store.full = false;
  setShelf(store);
  assert.equal(getRounds().length, 0, "the rounds do not come back on a reload");
});

test("stored text that is not rounds reads as no rounds, and one bad entry does not take the others with it", async () => {
  assert.deepEqual(parseRounds(null), []);
  assert.deepEqual(parseRounds("not json"), []);
  assert.deepEqual(parseRounds("[]"), []);
  assert.deepEqual(parseRounds('{"rounds":"none"}'), []);
  const good: StoredRound = { id: "round-1", record: await fixture("quiet"), unsent: null, unseen: false, again: null };
  const text = JSON.stringify({ rounds: [good, { id: "round-2" }, { ...good, id: 3 }, { ...good, id: "round-4", again: { text: 5 } }] });
  assert.deepEqual(
    parseRounds(text).map((round) => round.id),
    ["round-1"],
  );
});

test("the export holds every round and reads back as the same rounds", async () => {
  const rounds: StoredRound[] = [{ id: "round-1", record: await fixture("normal"), unsent: "Words.", unseen: true, again: { text: "Again.", at: "2026-12-08T10:00:00.000Z" } }];
  const text = exportRounds(rounds, "2026-12-08T11:00:00.000Z");
  assert.equal(JSON.parse(text).exportedAt, "2026-12-08T11:00:00.000Z");
  assert.deepEqual(parseRounds(text), rounds);
});

// ── The second answer ────────────────────────────────────────────────────────

test("the second answer is kept with its round once, and a later one does not replace it", async () => {
  const store = shelf();
  setShelf(store);
  const id = addRound(await fixture("normal"));
  setAgain(id, { text: "First.", at: "2026-12-08T10:00:00.000Z" });
  setAgain(id, { text: "Second.", at: "2026-12-08T10:01:00.000Z" });
  setShelf(store);
  assert.equal(getRounds()[0]?.again?.text, "First.");
  setAgain("no-such-round", { text: "x", at: "" });
  assert.equal(getRounds().length, 1);
});

test("an answer is counted the way the round is: the same word lists and the same division", () => {
  const text = "I think it is kind of good. Fifty clinics stayed.";
  const counted = countAnswer(text);
  const stats = speechStats([text]);
  assert.equal(counted.words, stats.words);
  assert.equal(counted.flagged, 3);
  assert.equal(counted.flaggedPer100, stats.flaggedPer100);
  assert.equal(counted.segments.map((s) => s.text).join(""), text, "the words are the learner's, letter for letter");
  assert.equal(countAnswer("Rent.").flaggedPer100, 0);
});

test("the report's one question comes with the learner's own words on that turn, or with none when the turn had none", async () => {
  for (const name of ["normal", "long", "quiet"]) {
    const record = await fixture(name);
    const report = buildReport(record);
    if (!report.next) continue;
    const entry = record.log.find((e) => e.turn === report.next?.item.turn);
    const said = entry && !entry.silent && entry.userText?.trim() ? entry.userText : null;
    assert.equal(report.next.first?.segments.map((s) => s.text).join("") ?? null, said, name);
    if (said !== null) assert.equal(report.next.first?.words, speechStats([said]).words, name);
  }
});

test("sentences are counted roughly and low, so a short answer is not turned away", () => {
  assert.equal(AGAIN_SENTENCES, 3);
  assert.equal(sentenceCount(""), 0);
  assert.equal(sentenceCount("Rent is the largest cost"), 1);
  assert.equal(sentenceCount("Rent is the largest cost. It rose 12% in 2024! Is that not enough?"), 3);
  assert.equal(sentenceCount("One. Two. Three. Four."), 4);
  assert.equal(sentenceCount("It rose 3.5 points, e.g. in rent. That is all."), 2, "a stop inside a number or before a small letter does not end a sentence");
  assert.equal(sentenceCount('She said "no." Then she left.'), 2);
  // Three sentences each. A stop after a shortened word, an initial or a row of dots is not an end, capital or not.
  for (const three of [
    "Dr. Smith said so. Rents rose. That is all.",
    "In the U.S. Government pays. It is so. Done here.",
    "Well... I think rent matters. It rose. That is it.",
    "Rent rose, e.g. Seoul and Busan. Yes. No.",
  ]) {
    assert.ok(sentenceCount(three) <= AGAIN_SENTENCES, `turned away a three-sentence answer: ${three}`);
  }
});

// ── Progress ─────────────────────────────────────────────────────────────────

test("progress has one point for each round with a turn, oldest first, with the report's own numbers", async () => {
  const [normal, long, quiet] = await Promise.all([fixture("normal"), fixture("long"), fixture("quiet")]);
  const empty: SessionRecord = structuredClone(normal);
  empty.ledger.counters.turn = 0;
  const round = (id: string, record: SessionRecord): StoredRound => ({ id, record, unsent: null, unseen: false, again: null });
  // Given newest first: the points come out by when the round started.
  const points = progressPoints([round("q", quiet), round("e", empty), round("l", long), round("n", normal)]);
  assert.deepEqual(
    points.map((point) => point.id),
    ["n", "l", "q"],
  );
  for (const [point, record] of [
    [points[0], normal],
    [points[1], long],
    [points[2], quiet],
  ] as const) {
    assert.ok(point);
    const report = buildReport(record);
    assert.equal(point.turns, report.turns);
    assert.equal(point.wordsPerTurn, report.counts.wordsPerTurn);
    assert.equal(point.flaggedPer100, report.counts.flaggedPer100);
    const read = record.log.filter((e) => e.turn > 0);
    const notAnswers = report.distribution.filter((row) => row.label !== "Taken as: an answer").reduce((sum, row) => sum + row.count, 0);
    const silentAnswers = read.filter((e) => e.silent && e.kind === "answered" && !e.observerFailed).length;
    assert.equal(point.answered, read.length - notAnswers - silentAnswers, "the count agrees with the report's own table");
    assert.ok(point.answered <= point.turns);
  }
});

test("a round where nothing was said has turns and no word counts", async () => {
  const record = structuredClone(await fixture("quiet"));
  record.stats = speechStats(record.log.filter((e) => e.turn > 0).map(() => ""));
  const [point] = progressPoints([{ id: "s", record, unsent: null, unseen: false, again: null }]);
  assert.equal(point?.wordsPerTurn, null);
  assert.equal(point?.flaggedPer100, null);
});

test("a chart's axis ends on a round number at or above its largest value", () => {
  assert.equal(axisTop(0), 1);
  assert.equal(axisTop(0.4), 0.5);
  assert.equal(axisTop(1), 1);
  assert.equal(axisTop(9.8), 10);
  assert.equal(axisTop(22.2), 50);
  assert.equal(axisTop(66.3), 100);
  assert.equal(axisTop(100), 100);
  assert.equal(axisTop(101), 200);
});
