import type { Observation } from "./observation.ts";

/** The five stages of one Socratic cycle, in order. DONE ends the session. */
export type State = "CLAIM_LOCK" | "DEFINITION_PROBE" | "ASSUMPTION_DRILL" | "STRESS_TEST" | "SYNTHESIS" | "DONE";

/**
 * What the examiner does next. The reducer picks the move; the writer only
 * words it. The first seven are probes that push the cycle forward. The next
 * four are interrupts: they deal with a turn that did not answer, and leave
 * the cycle where it was.
 */
export interface Training {
  mode: "Conversation" | "Debate" | "Speech" | "Simulation" | "Level Test";
  difficulty: "Guided" | "Standard" | "Challenge";
  minutes: number;
  source: "demo" | "live";
  audience?: string;
  focus?: string;
}

export type Move =
  | { kind: "follow_up"; prompt: string }
  | { kind: "open" }
  | { kind: "lock_claim"; attempt: number }
  | { kind: "probe_definition"; term: string }
  | { kind: "drill_assumption"; attempt: number; neutral?: boolean }
  | { kind: "stress_counterexample"; attempt: number; neutral?: boolean; boundary?: boolean }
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
export type TurnKind = "clarifying" | "answered" | "evaded" | "asked_back" | "stuck" | "repeated";

/**
 * What a learner turn with no words in it is written as, in the transcript and
 * in the turn log. It is the harness's mark, not something the learner said:
 * nothing counts it as speech.
 */
export const SILENT_TURN = "(said nothing)";

/** What kind of thing the learner did not do. */
export type WeakKind = "no_claim" | "undefined_term" | "no_support" | "restated" | "unanswered";

/**
 * Something the learner had not done by a given turn. It stays in the ledger
 * when they later do it; `resolvedTurn` then says when. A report shows open
 * points as open and says of the others when they were closed.
 */
export interface WeakPoint {
  kind: WeakKind;
  /** The sentence the harness writes for it. */
  note: string;
  /** The learner turn at which it was recorded. */
  turn: number;
  /** The word that was not defined. Null for the other kinds. */
  term: string | null;
  /** The question that went unanswered. Null for the other kinds. */
  question: string | null;
  /** The learner turn at which they did it after all, or null while it is open. */
  resolvedTurn: number | null;
}

export interface Claim {
  id: string;
  text: string;
  turn: number;
}

/** A short, verbatim part of an exchange in this round, never an observer's reconstruction. */
export interface DialogueDetail {
  speaker: Exchange["speaker"];
  turn: number;
  topic: "event" | "outcome" | "budget" | "deadline" | "constraint" | "agreement" | "message";
  quote: string;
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
  training?: Training;
  /** Only open-ended speaking practice uses details and a history of authored follow-up intents. */
  dialogue?: { details: DialogueDetail[]; prompts: string[] };
  topic: string;
  state: State;
  thesis: string | null;
  /**
   * Each position the round examined. `from` is "learner" when they stated it,
   * and "motion" when they never committed and the motion stood in for it.
   */
  thesisHistory: { turn: number; text: string; from: "learner" | "motion" }[];
  claims: Claim[];
  definitions: { term: string; meaning: string; turn: number }[];
  /** Load-bearing terms the learner used and has not pinned down. */
  vagueQueue: string[];
  probedTerms: string[];
  contradictions: Contradiction[];
  /** Things the learner had not done when the drill moved on. Material for the session report. */
  weakPoints: WeakPoint[];
  /** Best support seen in the current cycle. */
  support: Support;
  /** One-line summary of each learner turn. */
  notes: { turn: number; summary: string }[];
  /** The question that is on the table. Interrupts re-ask this one. */
  pending: string | null;
  /**
   * The last question put by a move that is not an interrupt: a probe's, or
   * the opening's. Help for a stuck learner (a smaller question, a choice, a
   * sentence to finish) replaces `pending` but not this, so the ledger still
   * knows which question the help was for.
   */
  asked: string | null;
  lastMove: Move | null;
  finalAsked: boolean;
  counters: Counters;
}

/**
 * Facts about a turn that a voice transport can measure and text cannot. They
 * are logged with the turn for delivery metrics; they do not change the move.
 */
export interface Signals {
  input?: "text" | "voice";
  assisted?: boolean;
  /** The transport could not confirm that the transcript was complete. */
  transcriptUncertain?: boolean;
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
export interface Suggestion {
  original: string;
  revision: string;
  reason: string;
}

export interface Brain {
  observe(input: ObserveInput): Promise<{ observation: Observation; meta: CallMeta; suggestion?: Suggestion }>;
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
