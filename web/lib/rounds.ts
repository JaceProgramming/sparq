import type { SessionRecord } from "../../src/harness/record.ts";

/**
 * Finished rounds, kept in this tab's memory and nowhere else. Where a
 * learner's record is stored is not decided yet (docs/DECISIONS.md, D-017),
 * so nothing is written to the browser's storage: closing or reloading the tab
 * removes every round.
 */
export interface StoredRound {
  id: string;
  record: SessionRecord;
}

let rounds: readonly StoredRound[] = [];
const listeners = new Set<() => void>();

/** Keep a finished round. Returns the id its report is opened with. */
export function addRound(record: SessionRecord): string {
  const id = `round-${rounds.length + 1}`;
  rounds = [...rounds, { id, record }];
  for (const listener of listeners) listener();
  return id;
}

/** Oldest first. The same array until a round is added, so a subscriber can compare by identity. */
export function getRounds(): readonly StoredRound[] {
  return rounds;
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
