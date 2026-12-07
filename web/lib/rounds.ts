import type { SessionRecord } from "../../src/harness/record.ts";

/**
 * Rounds that have ended, kept in this tab's memory and nowhere else. Where a
 * learner's record is stored is not decided yet (docs/DECISIONS.md, D-017),
 * so nothing is written to the browser's storage: closing or reloading the tab
 * removes every round.
 */
export interface StoredRound {
  id: string;
  record: SessionRecord;
  /**
   * A turn the learner sent that the harness never took: it failed on the way, or the round ended while it
   * was with the harness. The record cannot hold it, and the learner's words are not dropped.
   */
  unsent: string | null;
  /** True when the harness's last line arrived while the round was held and the round ended before it was shown. */
  unseen: boolean;
}

let rounds: readonly StoredRound[] = [];
/** The round the learner walked away from and has not opened since. */
let left: StoredRound | null = null;
const listeners = new Set<() => void>();

function changed(): void {
  for (const listener of listeners) listener();
}

/**
 * Keep a round. Returns the id its report is opened with. `left` marks a round the learner did not end:
 * they went to another screen while it was going on.
 */
export function addRound(record: SessionRecord, more: { unsent?: string | null; unseen?: boolean; left?: boolean } = {}): string {
  const round: StoredRound = { id: `round-${rounds.length + 1}`, record, unsent: more.unsent?.trim() ? more.unsent : null, unseen: more.unseen === true };
  rounds = [...rounds, round];
  // A round that reached its closing line is finished, wherever the learner went next. Only a stopped round is pointed to.
  if (more.left && record.ended === "stopped") left = round;
  changed();
  return round.id;
}

/**
 * The words of a turn the harness has not taken, or null. `held` is the turn the screen is holding;
 * the session's log is longer than it was when the turn went out once the harness has taken it,
 * which can happen after the screen stopped waiting for the answer.
 */
export function unsentWords(held: string | null, logWhenSent: number, logNow: number): string | null {
  if (held === null || held.trim() === "" || logNow > logWhenSent) return null;
  return held;
}

/** Oldest first. The same array until a round is added, so a subscriber can compare by identity. */
export function getRounds(): readonly StoredRound[] {
  return rounds;
}

/** The round the learner walked away from, until they open its report or start another round. */
export function leftRound(): StoredRound | null {
  return left;
}

export function clearLeft(): void {
  if (left === null) return;
  left = null;
  changed();
}

export function subscribeRounds(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const NONE: readonly StoredRound[] = [];
/** What a server render sees: no rounds. They exist only in a tab. */
export function noRounds(): readonly StoredRound[] {
  return NONE;
}
