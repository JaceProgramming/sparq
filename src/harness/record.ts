import type { HarnessConfig } from "./config.ts";
import type { TurnLog } from "./engine.ts";
import { type SpeechStats, speechStats } from "./stats.ts";
import type { Exchange, Ledger } from "./types.ts";

/**
 * One finished round, as it is saved and as a screen reads it. Plain data: it
 * goes through JSON unchanged. The entry point supplies the times, so nothing
 * here reads a clock.
 */
export interface SessionRecord {
  /** The shape of this record. Raise it when a field changes meaning. */
  version: 1;
  motion: string;
  /** How the learner's turns came in. */
  input: "text" | "voice";
  /** ISO 8601, from the entry point that ran the round. */
  startedAt: string;
  endedAt: string;
  /** "closed": the harness spoke its closing line. "stopped": the round ended before that, because the learner left or the round could not go on. */
  ended: "closed" | "stopped";
  /** The settings a reader needs to make sense of the round. */
  settings: { maxTurns: number; maxWords: number; stuckSilenceMs: number };
  ledger: Ledger;
  transcript: Exchange[];
  log: TurnLog[];
  stats: SpeechStats;
}

/** What a record is built from. A SparSession fits. */
interface Round {
  cfg: HarnessConfig;
  ledger: Ledger;
  transcript: Exchange[];
  log: TurnLog[];
}

export function sessionRecord(round: Round, when: { input: "text" | "voice"; startedAt: string; endedAt: string }): SessionRecord {
  const { maxTurns, maxWords, stuckSilenceMs } = round.cfg;
  return structuredClone({
    version: 1,
    motion: round.ledger.topic,
    input: when.input,
    startedAt: when.startedAt,
    endedAt: when.endedAt,
    ended: round.ledger.state === "DONE" ? "closed" : "stopped",
    settings: { maxTurns, maxWords, stuckSilenceMs },
    ledger: round.ledger,
    transcript: round.transcript,
    log: round.log,
    // Which turns had no words is the log's fact. The transcript writes such a turn as a mark, and a learner can type the same characters.
    stats: speechStats(round.log.filter((e) => e.turn > 0).map((e) => (e.silent ? "" : (e.userText ?? "")))),
  });
}
