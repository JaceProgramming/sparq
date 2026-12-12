import { assignment, withheld } from "./coach.ts";
import type { TurnLog } from "../../src/harness/engine.ts";
import { fallbackLine } from "../../src/harness/guards.ts";
import type { SessionRecord } from "../../src/harness/record.ts";
import { type MarkKind, speechMarks, speechStats } from "../../src/harness/stats.ts";
import type { Move, TurnKind, WeakPoint } from "../../src/harness/types.ts";
import { NO_REPLY, NO_WORDS, NOT_READ, NOT_SHOWN, SENT_NOT_READ, TAKEN_AS, closedLabel, moveLabel, tooManySentences, turnNow, weakLabel } from "./copy.ts";
import { type PracticeReview, buildPracticeReview } from "./practice-review.ts";
import { type AssessmentCriterion, buildRoundAssessment } from "./round-assessment.ts";
import type { VoiceTiming } from "./voice-diagnostics.ts";

/**
 * What the report screen draws, worked out from one session record with no
 * model. Two sources stay apart all the way down: `said` and `segments` are the
 * learner's words from the transcript, everything else that is prose is the
 * ledger's reading of them.
 */

/** A stretch of a learner turn. `mark` is set where a word list flagged it. */
export interface Segment {
  text: string;
  mark: MarkKind | null;
}

export interface LearnerLine {
  /** True when the turn had no words. Then there are no segments. */
  silent: boolean;
  segments: Segment[];
  /** How the turn was taken, or null when it was taken as an answer. */
  taken: string | null;
}

/** One turn of the record: the examiner's line that opens it and the learner's reply. */
export interface RecordTurn {
  /** The learner turn this line opens. Null for a line that opens none (the closing line). */
  turn: number | null;
  examiner: { label: string; text: string };
  /** Null when the round ended before the learner replied to this line. */
  learner: LearnerLine | null;
  /** Why a question has nothing under it: the round ended with no reply sent, or before the question was shown. */
  note: string | null;
}

export type ClaimNote =
  /** The round ended before any claim was noted. */
  | { kind: "none" }
  /** The learner never committed, so the motion stood in. It is not shown as their claim. */
  | { kind: "motion"; motion: string }
  | { kind: "stated"; history: { turn: number; text: string }[] };

export interface OpenItem {
  kind: WeakPoint["kind"];
  label: string;
  turn: number;
  /** The learner's words on that turn, from the transcript. Null when there were none. */
  said: Segment[] | null;
  /** The examiner's question that went unanswered. Only for that kind. */
  question: string | null;
  /** Set on an item the learner closed later. */
  closed: string | null;
}

export interface SideBySide {
  turn: number;
  /** The earlier claim, as the ledger has it. */
  earlier: string;
  why: string;
  /** What the learner said on the turn the two were set side by side, from the transcript. */
  later: Segment[] | null;
}

export interface Tally {
  label: string;
  total: number;
  phrases: [phrase: string, count: number][];
}

export interface VoiceTimingRow extends VoiceTiming {
  line: string;
  statusLabel: string;
}

export interface ReportModel {
  motion: string;
  startedAt: string;
  input: SessionRecord["input"];
  /** Learner turns taken. */
  turns: number;
  maxTurns: number;
  /** Set when the learner left before the closing line: the turn they were on. */
  stoppedAtTurn: number | null;
  record: RecordTurn[];
  assessment: AssessmentCriterion[];
  review: PracticeReview;
  /** Full, immutable source turn for the one second answer. */
  comparison: Comparison | null;
  omitted: number;
  voiceTiming: VoiceTimingRow[];
  /** True when any learner line carries a flagged phrase, so the legend has something to explain. */
  hasMarks: boolean;
  claim: ClaimNote;
  definitions: { term: string; meaning: string; turn: number }[];
  open: OpenItem[];
  closedLater: OpenItem[];
  sideBySide: SideBySide[];
  counts: {
    words: number;
    wordsPerTurn: number;
    silentTurns: number;
    flaggedPer100: number;
    tallies: Tally[];
  };
  /** How the turns were taken, kinds with no turns left out. */
  distribution: { label: string; count: number }[];
  /**
   * The one open item to work on, the fixed question that asks for it again, and the learner's words on
   * that turn with their counts. `first` is null when the turn had no words.
   */
  next: { item: OpenItem; question: string; first: Counted | null } | null;
}

/** One answer with the numbers the report counts on it. */
export interface Counted {
  segments: Segment[];
  words: number;
  flagged: number;
  flaggedPer100: number;
}

/** Count one answer the way the report counts the round: the same word lists, the same division. */
export function countAnswer(text: string): Counted {
  const stats = speechStats([text]);
  return { segments: segments(text), words: stats.words, flagged: speechMarks(text).length, flaggedPer100: stats.flaggedPer100 };
}

/** The second answer is short (docs/UX_GUIDE.md, section 8). */
export const AGAIN_SENTENCES = 3;

/** Words whose full stop does not end a sentence. Lower case, without the last stop. */
const SHORTENED = new Set(["dr", "mr", "mrs", "ms", "prof", "st", "vs", "etc", "e.g", "i.e", "inc", "ltd", "co", "jr", "sr", "approx", "fig"]);

/**
 * How many sentences a text reads as. A full stop, question mark or exclamation mark ends one when a word
 * with a capital follows it. A stop does not count after a shortened word ("Dr.", "e.g."), after a single
 * letter ("U.S.", "Plan B.") or as part of a row of dots. The count is rough and leans low on purpose:
 * turning away a three-sentence answer is the worse mistake.
 */
export function sentenceCount(text: string): number {
  const trimmed = text.trim();
  if (trimmed === "") return 0;
  let ends = 0;
  for (const hit of trimmed.matchAll(/(\S*?)([.!?]+)["')\]]*\s+(?=["'(]?[A-Z])/g)) {
    const word = (hit[1] ?? "").toLowerCase().replace(/^["'(\[]+/, "");
    const stops = hit[2] ?? "";
    if (/^\.{2,}$/.test(stops)) continue;
    if (stops === "." && (SHORTENED.has(word) || /(?:^|\.)[a-z]$/.test(word))) continue;
    ends++;
  }
  return ends + 1;
}

/** A single draft is used for both rehearsal and the optional saved second answer. */
export function comparisonIssue(text: string): string | null {
  if (!text.trim()) return "Write your answer to compare it.";
  if (/\[[^\]]*\]/.test(text)) return "Replace the brackets with your own detail.";
  const count = sentenceCount(text);
  return count > AGAIN_SENTENCES ? tooManySentences(AGAIN_SENTENCES, count) : null;
}

/** Cut a learner turn into flagged and plain stretches. */
export function segments(text: string): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  for (const mark of speechMarks(text)) {
    if (mark.start > at) out.push({ text: text.slice(at, mark.start), mark: null });
    out.push({ text: text.slice(mark.start, mark.end), mark: mark.kind });
    at = mark.end;
  }
  if (at < text.length) out.push({ text: text.slice(at), mark: null });
  return out;
}

function taken(entry: TurnLog): string | null {
  if (entry.silent) return NO_WORDS;
  // A turn the observer could not read is logged as answered. It was not read.
  if (entry.observerFailed) return NOT_READ;
  if (entry.kind === null || entry.kind === "answered") return null;
  return TAKEN_AS[entry.kind];
}

function learnerLine(entry: TurnLog): LearnerLine {
  const silent = entry.silent || entry.userText === null;
  return { silent, segments: silent || entry.userText === null ? [] : segments(entry.userText), taken: taken(entry) };
}

/** The learner's words on a turn, or null when the turn is missing or had none. */
function saidOn(log: TurnLog[], turn: number): Segment[] | null {
  const entry = log.find((e) => e.turn === turn);
  if (!entry || entry.silent || entry.userText === null) return null;
  return segments(entry.userText);
}

function firstAnswer(log: TurnLog[], turn: number): Counted | null {
  const entry = log.find((e) => e.turn === turn);
  if (!entry || entry.silent || entry.userText === null || entry.userText.trim() === "") return null;
  return countAnswer(entry.userText);
}

function claimNote(record: SessionRecord): ClaimNote {
  const history = record.ledger.thesisHistory.filter((h) => included(record, h.turn));
  const stated = history.filter((h) => h.from === "learner").map(({ turn, text }) => ({ turn, text }));
  if (stated.length > 0) return { kind: "stated", history: stated };
  if (history.some((h) => h.from === "motion")) return { kind: "motion", motion: record.motion };
  return { kind: "none" };
}

export interface Comparison {
  turn: number;
  question: string;
  first: Counted | null;
}

/** Look up the original question and complete answer. A preview or newly selected exercise cannot replace them. */
export function comparisonFor(record: SessionRecord, turn: number): Comparison | null {
  if (!Number.isSafeInteger(turn) || turn < 1) return null;
  const line = record.log[turn - 1];
  if (!line || line.turn !== turn - 1 || line.move.kind === "close" || record.log[turn]?.turn !== turn) return null;
  return { turn, question: line.final, first: firstAnswer(record.log, turn) };
}

function included(record: SessionRecord, turn: number): boolean {
  const row = record.log[turn];
  return !row || !withheld(row);
}

/** The fixed question for the move that asks for what was left open. The screen writes no question of its own. */
function askAgain(point: WeakPoint, record: SessionRecord): string {
  const line = (move: Move) => fallbackLine(move, record.motion, record.settings.maxWords);
  switch (point.kind) {
    case "no_claim":
      return line({ kind: "lock_claim", attempt: 1 });
    case "undefined_term":
      return line({ kind: "probe_definition", term: point.term ?? "" });
    case "no_support":
    case "restated":
      return line({ kind: "drill_assumption", attempt: 1 });
    case "unanswered":
      return point.question ?? line({ kind: "request_synthesis", final: false });
  }
}

/** Every way a turn can be taken, in the order the wording lists them. A kind added to the core is here as soon as it has wording. */
const DISTRIBUTION = Object.keys(TAKEN_AS) as TurnKind[];

/**
 * What was still open when the round ended, one entry for one thing. Five stuck turns on "what do you mean
 * by X" leave two entries on one turn, the question and the word; the question stands for both
 * (docs/UX_GUIDE.md, section 7.3).
 */
function stillOpen(points: WeakPoint[]): WeakPoint[] {
  const open = points.filter((p) => p.resolvedTurn === null);
  const stuckOn = new Set(open.filter((p) => p.kind === "unanswered").map((p) => p.turn));
  return open.filter((p) => !(p.kind === "undefined_term" && stuckOn.has(p.turn)));
}

/** What the screen knew about the end of a round that the record does not hold. */
export interface RoundEnd {
  /** A turn the learner sent that the harness never took: it failed on the way, or the round ended while it was with the harness. */
  unsent?: string | null;
  /** The harness's last line arrived while the round was held and was never put on screen. */
  unseen?: boolean;
  voiceTimings?: readonly VoiceTiming[];
}

const VOICE_STATUS: Record<VoiceTiming["status"], string> = {
  "waiting-for-microphone": "Ended before the microphone was ready",
  "waiting-for-transcription": "Ended before transcription was complete",
  "waiting-for-question": "Ended before the next line was ready",
  "preparing-audio": "Ended while preparing audio",
  ready: "Line ready, not shown",
  shown: "Text shown",
  "playback-started": "Playback started",
  "audio-unavailable": "Shown without audio",
  "no-words-heard": "No words were heard",
  "question-unavailable": "Question unavailable",
};

function voiceLineLabel(lineNo: number, log: readonly TurnLog[]): string {
  if (lineNo === 1) return "Opening question";
  const turn = lineNo - 1;
  return log[turn]?.move.kind === "close" ? `Closing line after turn ${turn}` : `After turn ${turn}`;
}

export function buildReport(record: SessionRecord, end: RoundEnd = {}): ReportModel {
  const { log, ledger, settings } = record;
  const words = end.unsent?.trim() ? end.unsent : null;

  const rows: RecordTurn[] = log.map((asked, index) => {
    const reply = log[index + 1];
    const open = asked.move.kind !== "close";
    const last = index === log.length - 1;
    return {
      turn: open ? asked.turn + 1 : null,
      examiner: { label: moveLabel(asked.move), text: asked.final },
      // The last question of a round that stopped: the learner's words if they sent any, said to be unread.
      // Nothing in them is underlined. The counts are the record's, and what is underlined is what was counted.
      learner: reply ? learnerLine(reply) : open && words !== null ? { silent: false, segments: [{ text: words, mark: null }], taken: SENT_NOT_READ } : null,
      note: !last || !open || words !== null ? null : end.unseen ? NOT_SHOWN : NO_REPLY,
    };
  });

  const item = (point: WeakPoint): OpenItem => ({
    kind: point.kind,
    label: weakLabel(point),
    turn: point.turn,
    said: saidOn(log, point.turn),
    question: point.kind === "unanswered" ? point.question : null,
    closed: closedLabel(point),
  });
  const left = stillOpen(ledger.weakPoints).filter((point) => included(record, point.turn));
  const open = left.map(item);
  const closedLater = ledger.weakPoints.filter((p) => p.resolvedTurn !== null && included(record, p.turn) && included(record, p.resolvedTurn)).map(item);

  const learnerTurns = log.filter((e) => e.turn > 0 && !withheld(e));
  const omitted = log.filter((e) => e.turn > 0 && withheld(e)).length;
  const stats = omitted ? speechStats(learnerTurns.map((e) => e.silent ? "" : e.userText ?? "")) : record.stats;
  const read = learnerTurns.filter((e) => !e.observerFailed);
  const distribution = DISTRIBUTION.map((kind) => ({ label: TAKEN_AS[kind], count: read.filter((e) => e.kind === kind).length }));
  distribution.push({ label: NOT_READ, count: learnerTurns.length - read.length });

  const tally = (label: string, phrases: [string, number][]): Tally => ({
    label,
    total: phrases.reduce((sum, [, count]) => sum + count, 0),
    phrases,
  });

  // The rule for now: the open item recorded last. docs/UX_GUIDE.md, section 15.
  const last = left.at(-1);
  const review = assignment(record, buildPracticeReview(record, last));
  const turn = review.evidence?.turn ?? last?.turn;

  return {
    motion: record.motion,
    startedAt: record.startedAt,
    input: record.input,
    turns: ledger.counters.turn,
    maxTurns: settings.maxTurns,
    stoppedAtTurn: record.ended === "stopped" ? turnNow(ledger.counters.turn, settings.maxTurns) : null,
    record: rows,
    assessment: buildRoundAssessment(record),
    review,
    comparison: turn === undefined ? null : comparisonFor(record, turn),
    omitted,
    voiceTiming: (end.voiceTimings ?? []).map((timing) => ({
      ...timing,
      line: voiceLineLabel(timing.lineNo, log),
      statusLabel: VOICE_STATUS[timing.status],
    })),
    hasMarks: rows.some((row) => row.learner?.segments.some((s) => s.mark !== null)),
    claim: claimNote(record),
    definitions: ledger.definitions.filter((d) => included(record, d.turn)).map(({ term, meaning, turn }) => ({ term, meaning, turn })),
    open,
    closedLater,
    sideBySide: ledger.contradictions
      .filter((c) => c.raised && included(record, c.turn))
      .map((c) => ({ turn: c.turn, earlier: c.earlier, why: c.why, later: saidOn(log, c.turn) })),
    counts: {
      words: stats.words,
      wordsPerTurn: stats.wordsPerTurn,
      silentTurns: stats.silentTurns,
      flaggedPer100: stats.flaggedPer100,
      tallies: [tally("Filler words", stats.crutch), tally("Hedges", stats.hedge), tally("Vague words", stats.vague)],
    },
    distribution: distribution.filter((row) => row.count > 0),
    next: last ? { item: item(last), question: askAgain(last, record), first: firstAnswer(log, last.turn) } : null,
  };
}

/** One line of the history list. */
export interface RoundSummary {
  motion: string;
  startedAt: string;
  turns: number;
  open: number;
}

export function summarize(record: SessionRecord): RoundSummary {
  return {
    motion: record.motion,
    startedAt: record.startedAt,
    turns: record.ledger.counters.turn,
    open: stillOpen(record.ledger.weakPoints).filter((p) => included(record, p.turn)).length,
  };
}
