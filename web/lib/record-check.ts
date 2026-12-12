import type { SessionRecord } from "../../src/harness/record.ts";

const text = (value: unknown): value is string => typeof value === "string";
const finite = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0;
const turn = (value: number) => Number.isSafeInteger(value) && value >= 0;
const date = (value: unknown) => text(value) && Number.isFinite(Date.parse(value));
const moves = new Set([
  "follow_up", "open", "lock_claim", "probe_definition", "drill_assumption", "stress_counterexample",
  "stress_contradiction", "request_synthesis", "redirect", "deflect", "simplify", "scaffold", "close",
]);

/** Check every value that can be drawn, counted or used as a practice prompt after a reload or import. */
export function isSessionRecord(value: unknown): value is SessionRecord {
  if (!value || typeof value !== "object") return false;
  const { version, motion, startedAt, endedAt, ended, input, ledger, settings, stats, log, transcript } = value as SessionRecord;
  const plan = ledger?.training;
  if (
    plan !== undefined &&
    (!plan ||
      !["Conversation", "Debate", "Speech", "Simulation", "Level Test"].includes(plan.mode) ||
      !["Guided", "Standard", "Challenge"].includes(plan.difficulty) ||
      !["demo", "live"].includes(plan.source) ||
      ![0, 1, 1.5, 3, 5].includes(plan.minutes) ||
      (plan.audience !== undefined && !text(plan.audience)) ||
      (plan.focus !== undefined && !text(plan.focus)))
  ) return false;
  return (
    version === 1 && text(motion) && date(startedAt) && date(endedAt) &&
    (ended === "closed" || ended === "stopped") && (input === "voice" || input === "text") &&
    turn(settings?.maxTurns) && settings.maxTurns > 0 && turn(settings.maxWords) && settings.maxWords > 0 &&
    turn(ledger?.counters?.turn) &&
    Array.isArray(ledger.contradictions) &&
    ledger.contradictions.every((c) => c && turn(c.turn) && text(c.earlier) && text(c.why)) &&
    Array.isArray(ledger.weakPoints) &&
    ledger.weakPoints.every((w) =>
      w && turn(w.turn) && (w.resolvedTurn === null || turn(w.resolvedTurn)) &&
      ["no_claim", "undefined_term", "no_support", "restated", "unanswered"].includes(w.kind) &&
      (w.term === null || (text(w.term) && w.term.length <= 12000)) && (w.question === null || text(w.question))) &&
    Array.isArray(ledger.thesisHistory) && ledger.thesisHistory.every((t) => t && turn(t.turn) && text(t.text)) &&
    Array.isArray(ledger.definitions) && ledger.definitions.every((d) => d && turn(d.turn) && text(d.term) && text(d.meaning)) &&
    Array.isArray(log) && log.length <= settings.maxTurns + 1 &&
    log.every((entry, i) =>
      entry?.turn === i && text(entry.final) && moves.has(entry.move?.kind) &&
      (entry.userText === null || text(entry.userText)) &&
      typeof entry.silent === "boolean" && (entry.excluded === undefined || typeof entry.excluded === "boolean") &&
      (entry.kind === null || ["clarifying", "answered", "evaded", "asked_back", "stuck", "repeated"].includes(entry.kind)) &&
      (entry.observerFailed === undefined || typeof entry.observerFailed === "boolean") &&
      (entry.signals === undefined || (entry.signals !== null && typeof entry.signals === "object")) &&
      (entry.signals?.input === undefined || ["voice", "text"].includes(entry.signals.input)) &&
      (entry.signals?.assisted === undefined || typeof entry.signals.assisted === "boolean") &&
      (entry.signals?.transcriptUncertain === undefined || typeof entry.signals.transcriptUncertain === "boolean") &&
      (entry.signals?.speechMs === undefined || finite(entry.signals.speechMs)) &&
      (!entry.observation || (text(entry.observation.summary) &&
        (entry.observation.thesis === null || text(entry.observation.thesis)) &&
        Array.isArray(entry.observation.vague_terms) && entry.observation.vague_terms.every(text) &&
        Array.isArray(entry.observation.new_claims) && entry.observation.new_claims.every(text) &&
        Array.isArray(entry.observation.resolved_terms) && entry.observation.resolved_terms.every((d) => d && text(d.term) && text(d.meaning)))) &&
      (!entry.calls || (Array.isArray(entry.calls) && entry.calls.every((c) => text(c?.model)))) &&
      (!entry.suggestion || [entry.suggestion.original, entry.suggestion.revision, entry.suggestion.reason].every(text)) &&
      text(entry.draft) && text(entry.repair) && Array.isArray(entry.draftViolations) && entry.draftViolations.every(text) &&
      text(entry.stateBefore) && text(entry.stateAfter) && finite(entry.ms?.total) && finite(entry.ms?.observe) &&
      finite(entry.ms?.write) && finite(entry.ms?.rewrite)) &&
    Array.isArray(transcript) && transcript.every((line) => line && text(line.text) && ["examiner", "learner"].includes(line.speaker)) &&
    finite(stats?.words) && finite(stats.wordsPerTurn) && finite(stats.flaggedPer100) && finite(stats.silentTurns) &&
    [stats.crutch, stats.hedge, stats.vague].every(
      (list) => Array.isArray(list) && list.every((row) => Array.isArray(row) && text(row[0]) && finite(row[1])),
    )
  );
}


/** A portable browser export must describe a coherent round, including its opening and the exact sequence of replies. */
export function restorable(record: SessionRecord): boolean {
  const { settings, log, ledger, transcript, stats, ended } = record;
  const n = ledger.counters.turn;
  if (settings.maxTurns > 16 || settings.maxWords > 100 || n > settings.maxTurns || n !== stats.turns) return false;
  if (!log.length) return !n && !transcript.length && ended === "stopped";
  if (log.length !== n + 1 || transcript.length !== 2 * n + 1 || log[0]?.move.kind !== "open") return false;
  if ((ended === "closed") !== (log.at(-1)?.move.kind === "close")) return false;
  return log.every((row, i) => {
    if (transcript[2 * i]?.speaker !== "examiner" || transcript[2 * i]?.text !== row.final) return false;
    if (!i) return row.userText === null && row.kind === null;
    return transcript[2 * i - 1]?.speaker === "learner" && transcript[2 * i - 1]?.text === row.userText && row.kind !== null;
  });
}
