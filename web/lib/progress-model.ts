import { comparable, group, source } from "./coach.ts";
import type { StoredRound } from "./rounds.ts";

/**
 * What the Progress screen draws: three counts for each round, in the order the
 * rounds were played (docs/UX_GUIDE.md, section 9). They are the report's own
 * numbers. Nothing here sums them into one figure or says which way is better.
 */
export interface ProgressPoint {
  id: string;
  startedAt: string;
  motion: string;
  /** Learner turns taken. */
  turns: number;
  /** Null when no turn had words. */
  wordsPerTurn: number | null;
  /** Null when no turn had words. */
  flaggedPer100: number | null;
  /** Turns taken as an answer. A turn the examiner could not read is not one. */
  answered: number;
}

/** One point for each round that has at least one learner turn, oldest first. A round with none has nothing to count. */
export function progressPoints(rounds: readonly StoredRound[]): ProgressPoint[] {
  return [...rounds]
    .filter(({ record }) => record.ledger.counters.turn > 0)
    .sort((a, b) => a.record.startedAt.localeCompare(b.record.startedAt))
    .map(({ id, record }) => {
      const spoke = record.stats.words > 0;
      return {
        id,
        startedAt: record.startedAt,
        motion: record.motion,
        turns: record.ledger.counters.turn,
        wordsPerTurn: spoke ? record.stats.wordsPerTurn : null,
        flaggedPer100: spoke ? record.stats.flaggedPer100 : null,
        answered: record.log.filter((entry) => entry.turn > 0 && entry.kind === "answered" && !entry.observerFailed && !entry.silent).length,
      };
    });
}

/** Compare the report only to rounds through this one, in the same input mode. */
export function reportProgress(rounds: readonly StoredRound[], current: StoredRound): ProgressPoint[] {
  const currentIndex = rounds.findIndex(({ id }) => id === current.id);
  if (currentIndex < 0 || (current.record.ledger.training && !comparable(current.record))) return [];
  const { input, startedAt } = current.record;
  const matching = rounds.filter(({ record }, index) =>
    record.input === input && source(record) === source(current.record) && group(record) === group(current.record) &&
    (!record.ledger.training || comparable(record)) &&
    (record.startedAt < startedAt || (record.startedAt === startedAt && index <= currentIndex)),
  );
  return progressPoints(matching).slice(-8);
}

/** A whole number at or above `value` that an axis can end on: 1, 2 or 5 times a power of ten. */
export function axisTop(value: number): number {
  if (!(value > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 5, 10]) if (step * power >= value) return step * power;
  return 10 * power;
}
