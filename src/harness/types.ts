import type { Observation } from "./observation.ts";

/** The five stages of one Socratic cycle, in order. DONE ends the session. */
export type State = "CLAIM_LOCK" | "DEFINITION_PROBE" | "ASSUMPTION_DRILL" | "STRESS_TEST" | "SYNTHESIS" | "DONE";

/**
 * What the examiner does next. The reducer picks the move; the writer only
 * words it. The first seven are probes that push the cycle forward. The next
 * four are interrupts: they deal with a turn that did not answer, and leave
 * the cycle where it was.
 */
export type Move =
  | { kind: "open" }
  | { kind: "lock_claim"; attempt: number }
  | { kind: "probe_definition"; term: string }
  | { kind: "drill_assumption"; attempt: number }
  | { kind: "stress_counterexample"; attempt: number }
  | { kind: "stress_contradiction"; earlier: string; now: string }
  | { kind: "request_synthesis"; final: boolean }
  | { kind: "redirect"; cause: "evasion" | "repetition"; pending: string }
  | { kind: "deflect"; pending: string }
  | { kind: "simplify"; pending: string }
  | { kind: "scaffold"; level: 1 | 2; pending: string }
  | { kind: "close" };

export type MoveKind = Move["kind"];

export const INTERRUPTS: readonly MoveKind[] = ["redirect", "deflect", "simplify", "scaffold"];

export type Support = "none" | "anecdote" | "concrete";

/** What a learner turn did with the question it was asked. */
export type TurnKind = "answered" | "evaded" | "asked_back" | "stuck" | "repeated";

export interface Claim {
  id: string;
  text: string;
  turn: number;
}

export interface Contradiction {
  claimId: string;
  earlier: string;
  why: string;
  turn: number;
  raised: boolean;
}

export interface Counters {
  /** Learner turns so far. */
  turn: number;
  lockAttempts: number;
  /** Per cycle: how many of each probe have been spent. */
  probes: number;
  drills: number;
  stress: number;
  cycles: number;
  /** Consecutive turns of each kind. Any other kind of turn resets the streak. */
  stuckStreak: number;
  evasionStreak: number;
  deflectStreak: number;
  repeatStreak: number;
}

/**
 * The claim ledger: everything the harness remembers about the argument. It is
 * small text, rebuilt into every prompt, so it survives whatever a voice model
 * does to its own audio context (truncation, summarising, engine swaps).
 */
export interface Ledger {
  topic: string;
  state: State;
  thesis: string | null;
  thesisHistory: { turn: number; text: string }[];
  claims: Claim[];
  definitions: { term: string; meaning: string; turn: number }[];
  /** Load-bearing terms the learner used and has not pinned down. */
  vagueQueue: string[];
  probedTerms: string[];
  contradictions: Contradiction[];
  /** Things the learner failed to do. Ammunition for stress tests and for the session report. */
  weakPoints: string[];
  /** Best support seen in the current cycle. */
  support: Support;
  /** One-line summary of each learner turn. */
  notes: { turn: number; summary: string }[];
  /** The question that is on the table. Interrupts re-ask this one. */
  pending: string | null;
  lastMove: Move | null;
  finalAsked: boolean;
  counters: Counters;
}

/**
 * Facts about a turn that a voice transport can measure and text cannot. They
 * are logged with the turn for delivery metrics; they do not change the move.
 */
export interface Signals {
  /** Silence before the learner started speaking, in ms. */
  silenceMs?: number;
  /** How long the learner spoke, in ms. With the word count this gives speaking rate. */
  speechMs?: number;
}

export interface Exchange {
  speaker: "examiner" | "learner";
  text: string;
}

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
}

export interface CallMeta {
  /** The model that served the call, read from the response. */
  model: string;
  usage: Usage;
  latencyMs: number;
}

export interface ObserveInput {
  ledger: Ledger;
  userText: string;
  recent: Exchange[];
}

export interface WriteInput {
  move: Move;
  ledger: Ledger;
  userText: string | null;
  recent: Exchange[];
  /** Set on a second attempt: the line the guards rejected, and why. */
  rejected?: { draft: string; problems: string[] };
}

/**
 * The two places the harness needs a language model. Everything else is code.
 * A voice transport calls the same Brain; so do the offline mocks in eval/.
 */
export interface Brain {
  observe(input: ObserveInput): Promise<{ observation: Observation; meta: CallMeta }>;
  write(input: WriteInput): Promise<{ text: string; meta: CallMeta }>;
}

export const ZERO_USAGE: Usage = {
  input_tokens: 0,
  output_tokens: 0,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
};

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    input_tokens: a.input_tokens + b.input_tokens,
    output_tokens: a.output_tokens + b.output_tokens,
    cache_read_input_tokens: a.cache_read_input_tokens + b.cache_read_input_tokens,
    cache_creation_input_tokens: a.cache_creation_input_tokens + b.cache_creation_input_tokens,
  };
}
