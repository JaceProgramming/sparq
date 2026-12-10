import type { Move, TurnKind, WeakPoint } from "../../src/harness/types.ts";
import type { Examiner } from "./examiner.ts";

/**
 * Screen wording that is chosen by a value from the harness. Every line here is
 * a row of docs/COPY_GUIDE.md, sections 3 to 5: add the row there first.
 */

/** What the examiner did, as the report's record names it. Never shown during a live round. */
export function moveLabel(move: Move): string {
  switch (move.kind) {
    case "open":
      return "Opened the round";
    case "lock_claim":
      return "Asked for your claim in one sentence";
    case "probe_definition":
      return "Asked what a word means";
    case "drill_assumption":
      return "Asked for evidence";
    case "stress_counterexample":
      return "Asked for the strongest case against your claim";
    case "stress_contradiction":
      return "Set two of your statements side by side";
    case "request_synthesis":
      return "Asked for your claim as it is now";
    case "redirect":
      return "Asked the same question again";
    case "deflect":
      return "Gave no view and asked the same question again";
    case "simplify":
      return "Asked a smaller question";
    case "scaffold":
      return move.level === 1 ? "Offered two options" : "Offered the start of a sentence";
    case "close":
      return "Ended the round";
  }
}

/** How the harness took a learner turn. A reading, so it is worded as one. */
export const TAKEN_AS: Record<TurnKind, string> = {
  answered: "Taken as: an answer",
  evaded: "Taken as: not an answer to the question",
  asked_back: "Taken as: asking for the examiner's view",
  stuck: "Taken as: stuck",
  repeated: "Taken as: the claim again",
};

export const NO_WORDS = "No words this turn";
export const NOT_READ = "Not read";
/** The last question of a round that stopped before the learner sent anything. */
export const NO_REPLY = "No reply. The round ended here.";
/** The last question of a round that stopped while it was held: the harness had asked it, and it never reached the screen. */
export const NOT_SHOWN = "The round ended before this question was shown.";
/** Words the learner sent that the harness never took: the turn failed, or the round ended while it was on its way. */
export const SENT_NOT_READ = "Not read. The round ended here.";

/**
 * Two numbers the wording carries. They are the reducer's (src/harness/reducer.ts), which does not name them:
 * a test plays stuck turns and repeats through a session and fails if these differ from what the reducer does.
 */
export const STUCK_TURNS_NOTED = 5;
export const REPEATS_NOTED = 2;

/** What was left open, by kind. The ledger's own note is not shown. */
export function weakLabel(point: WeakPoint): string {
  switch (point.kind) {
    case "no_claim":
      return "No one-sentence claim when asked";
    case "undefined_term":
      return `"${point.term ?? ""}": no definition when asked`;
    case "no_support":
      return "No specific evidence when asked";
    case "restated":
      return `The claim again, ${REPEATS_NOTED} turns in a row`;
    case "unanswered":
      return `Stuck ${STUCK_TURNS_NOTED} turns in a row on this question:`;
  }
}

/** What is added to a point the learner closed later. Null for the kinds that do not close. */
export function closedLabel(point: WeakPoint): string | null {
  if (point.resolvedTurn === null) return null;
  switch (point.kind) {
    case "no_claim":
      return `Claim stated in turn ${point.resolvedTurn}`;
    case "undefined_term":
      return `Defined in turn ${point.resolvedTurn}`;
    case "no_support":
      return `Specific evidence in turn ${point.resolvedTurn}`;
    case "restated":
    case "unanswered":
      return null;
  }
}

export function turnOf(turn: number, of: number): string {
  return `Turn ${turn} of ${of}`;
}

export function stoppedAt(turn: number, of: number): string {
  return `This round stopped at turn ${turn} of ${of}.`;
}

/**
 * What the learner is told on other screens about a round they walked away from. "This round" would point at
 * whatever is on the screen, which may be another round's report.
 */
export function leftAndKept(turn: number, of: number): string {
  return `The round you left stopped at turn ${turn} of ${of}. Your record so far is kept.`;
}

/** The turn a round is on: one past the turns the harness has taken, and never past the last. */
export function turnNow(taken: number, of: number): number {
  return Math.min(taken + 1, of);
}

export function noRoundsYet(turns: number): string {
  return `No rounds yet. In a round you defend your claim on one motion. The examiner asks one question at a time, about ${turns} in all.`;
}

export function turnsCount(turns: number): string {
  return turns === 1 ? "1 turn" : `${turns} turns`;
}

/** How many turns the learner took, of how many the round allowed. */
export function turnsTaken(turns: number, of: number): string {
  return `${turns} of ${of} turns`;
}

export function leftOpenCount(count: number): string {
  return `${count} left open`;
}

export function roundsCount(count: number): string {
  return count === 1 ? "1 round" : `${count} rounds`;
}

/** Where rounds are kept, said the same way on every screen that says it. */
export const KEPT_HERE = "Rounds are kept in this browser only.";
/** Beside KEPT_HERE in Settings, with the stand-in: nothing leaves the browser. */
export const SENT_NOWHERE = "Nothing is sent anywhere.";
/**
 * Beside KEPT_HERE in Settings, with the model as the examiner (D-026): what each of the brain's calls carries.
 * The ledger is the examiner's notes, and the last four lines of the transcript, the report's Record, go with it.
 */
export const SENT_LIVE = "During a round, each turn is sent to Google's Gemini model, with the motion, the examiner's notes and the last few lines of the record.";

/** Settings, under Your rounds: where the rounds are kept, and what leaves this browser with the examiner this server has. */
export function whereTurnsGo(examiner: Examiner): string {
  return `${KEPT_HERE} ${examiner === "live" ? SENT_LIVE : SENT_NOWHERE}`;
}

export const STAND_IN_NOTE = "Stand-in examiner: it reads your turns with simple word rules and asks fixed questions. No model is called.";
/**
 * The model reads every turn and drafts the lines; the opening line, and any draft that fails the guards, is a
 * fixed line from the harness. So the model helps write the questions, not writes them all.
 */
export const LIVE_NOTE = "Gemini examiner: Google's Gemini model reads your turns and helps write the questions. Each turn is sent to Google.";

/** The line that says which examiner a round has: under Start round, under the live round's controls, and in Settings. */
export function examinerNote(examiner: Examiner): string {
  return examiner === "live" ? LIVE_NOTE : STAND_IN_NOTE;
}
/**
 * The browser refused a write: what happened, what is left, and (beside it) the way to keep the rounds.
 * It is said the same way whether a round was being kept or deleted, so it names the change and not the round.
 */
export const NOT_SAVED = "The browser did not store your last change. What you see is in this tab only, until it is closed or reloaded.";

/** The second answer ran long. The count is rough, so it is worded as a reading. */
export function tooManySentences(limit: number, count: number): string {
  return `${limit} sentences at most. This reads as ${count}.`;
}

/** How many of a round's turns were taken as an answer. */
export function ofTurns(count: number, turns: number): string {
  return `${count} of ${turns}`;
}
