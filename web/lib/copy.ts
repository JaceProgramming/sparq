import type { Move, TurnKind, WeakPoint } from "../../src/harness/types.ts";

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
      return "The claim again, 2 turns in a row";
    case "unanswered":
      return "Stuck 5 turns in a row on this question:";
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
