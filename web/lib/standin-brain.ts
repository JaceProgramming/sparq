import { scenarios } from "./goals.ts";
import { check, fallbackLine } from "../../src/harness/guards.ts";
import { type Observation, neutralObservation } from "../../src/harness/observation.ts";
import { type Brain, type CallMeta, type ObserveInput, type WriteInput, ZERO_USAGE } from "../../src/harness/types.ts";

/**
 * The examiner's stand-in for building screens: a Brain with no model behind
 * it. It reads a learner turn with a few word rules and words every move with
 * the harness's own fixed line. The rules are crude on purpose. They exist so
 * every path of a round can be walked on screen, not to judge anyone's answer,
 * and a screen that runs on this brain says so (docs/COPY_GUIDE.md, section 5).
 * Where a turn could be read either way it is read as an answer.
 */

/** How a turn is to be read, when the person at the dev panel decides it and the word rules do not. */
export type Reading = "auto" | "answer" | "evidence" | "not_an_answer" | "asks_view" | "claim_again" | "conflicts";

export const STANDIN_MODEL = "stand-in";

/**
 * The three word rules below fire only when the whole turn is the phrase. "I'm not sure, but ...", "Pass rates
 * fell", "Anyway, people talk less at home" and "... Do you agree?" open or close like them and are answers:
 * a rule that looked at a turn's first or last words would send someone who answered back to the question.
 * Whatever these rules do not catch can be set by hand in the dev panel.
 */
const STUCK_PHRASE = String.raw`(?:(?:i\s+)?(?:really\s+)?(?:do\s+not|don't|dont)\s+know(?:\s+(?:what\s+to\s+say|the\s+answer|how\s+to\s+answer(?:\s+(?:that|this))?))?|(?:i\s+have\s+)?no\s+idea|(?:i\s+am|i'm)\s+(?:stuck|not\s+sure)|i\s+(?:cannot|can't|cant)\s+(?:answer|say|think)(?:\s+(?:that|this|of\s+(?:one|anything)))?|pass|skip)`;
const ASK_PHRASE = String.raw`(?:what\s+(?:do|would)\s+you\s+(?:think|say)(?:\s+about\s+(?:it|that|this))?|what\s+is\s+your\s+(?:view|opinion|answer)|(?:(?:can\s+you|please|just)\s+)*(?:tell|give)\s+me\s+the\s+answer|do\s+you\s+agree)`;
const BETWEEN = String.raw`[\s.,!?]+`;
const STUCK = new RegExp(`^${STUCK_PHRASE}$`, "i");
/** One or more questions put to the examiner, with at most a stuck phrase before them. */
const ASKS_VIEW = new RegExp(`^(?:${STUCK_PHRASE}${BETWEEN})?${ASK_PHRASE}(?:${BETWEEN}${ASK_PHRASE})*$`, "i");
const CHANGES_SUBJECT =
  /^(?:(?:anyway[\s,]+)?(?:let\s+us|let's|can\s+we)\s+(?:talk\s+about|move\s+on\s+to)\s+something\s+else|(?:that\s+is|that's)\s+not\s+the\s+point|next\s+question(?:[\s,]+please)?|(?:i\s+would|i'd)\s+rather\s+not\s+(?:answer|say))$/i;
const CONCRETE = /\d|\bfor\s+(?:example|instance)\b|\b(?:study|survey|data|percent|research)\b/i;
const ANECDOTE = /\b(?:my|our)\s+(?:team|company|manager|job|office|school|experience)\b|\bwhen\s+i\b|\bi\s+(?:saw|worked|once)\b/i;
const REVISES = /\b(?:i\s+(?:take\s+that\s+back|change\s+my\s+(?:mind|claim|position))|let\s+me\s+(?:change|revise)|on\s+second\s+thought)\b/i;
/** Words a claim often leans on without saying what they mean. The first one found is asked about. */
const LOOSE = [
  "creative",
  "efficient",
  "productive",
  "effective",
  "fair",
  "successful",
  "better",
  "worse",
  "important",
  "quality",
  "healthy",
  "flexible",
  "innovative",
];

const words = (text: string) => text.trim().split(/\s+/).filter(Boolean);

/** The first sentence of a turn, cut to a length a ledger line can hold. */
function firstSentence(text: string): string {
  const sentence = /^.*?[.!?](?=\s|$)/.exec(text.trim())?.[0] ?? text.trim();
  return sentence.length > 160 ? `${sentence.slice(0, 157).trimEnd()}...` : sentence;
}

/** What the word rules make of one turn. Exported for its tests. */
export function read({ ledger, userText }: ObserveInput, reading: Reading = "auto"): Observation {
  const text = userText.trim();
  const base = neutralObservation(firstSentence(text));
  const count = words(text).length;

  const forced = reading !== "auto";
  if (reading === "not_an_answer") return { ...base, addresses_question: "no" };
  if (reading === "asks_view") return { ...base, asks_examiner_opinion: true };
  if (reading === "claim_again") return { ...base, repeats_without_new_support: true };

  if (!forced) {
    // A phone's keyboard types a curled apostrophe; the rules are written with the straight one.
    const bare = text.replace(/[\u2018\u2019]/g, "'").replace(/[\s.!?,;:]+$/, "");
    if (STUCK.test(bare)) return { ...base, engagement: "stuck", addresses_question: "no", stance: "none" };
    if (ASKS_VIEW.test(bare)) return { ...base, asks_examiner_opinion: true };
    if (CHANGES_SUBJECT.test(bare)) return { ...base, addresses_question: "no" };
    // No rule reads a turn as the claim said again. The same words twice can be the answer both times (the harness
    // asks some questions twice, and one asks for the position again), so only the dev panel can say so.
  }

  const obs: Observation = { ...base };
  const noClaimYet = ledger.thesis === null || ledger.thesisHistory.at(-1)?.from === "motion";
  if (noClaimYet) {
    // A few words are not yet a position. The harness asks again; it does not guess one.
    if (count >= 4) {
      obs.stance = "states";
      obs.thesis = firstSentence(text);
    } else {
      obs.stance = "none";
    }
  } else if (REVISES.test(text)) {
    obs.stance = "revises";
    obs.thesis = firstSentence(text.replace(REVISES, "").replace(/^[\s,.:;-]+/, "") || text);
  }

  if (reading === "evidence" || CONCRETE.test(text)) obs.support = "concrete";
  else if (ANECDOTE.test(text)) obs.support = "anecdote";

  const asked = ledger.lastMove?.kind === "probe_definition" ? ledger.lastMove.term : null;
  if (asked && count >= 5) obs.resolved_terms = [{ term: asked, meaning: firstSentence(text) }];

  const lower = text.toLowerCase();
  const known = new Set([...ledger.probedTerms, ...ledger.vagueQueue, ...ledger.definitions.map((d) => d.term)].map((t) => t.toLowerCase()));
  obs.vague_terms = LOOSE.filter((term) => new RegExp(String.raw`\b${term}\b`).test(lower) && !known.has(term)).slice(0, 3);

  const because = /\bbecause\s+([^.!?]{12,140})/i.exec(text)?.[1]?.trim();
  if (because && !noClaimYet) obs.new_claims = [because.charAt(0).toUpperCase() + because.slice(1)];

  if (reading === "conflicts") {
    const first = ledger.claims[0];
    if (first) obs.contradiction = { claim_id: first.id, why: "this turn and that claim cannot both hold" };
  }
  return obs;
}

/** A failure the stand-in is told to have: the kind a second try gets past, or the kind it does not. */
export class StandInFailure extends Error {
  retryable: boolean;
  constructor(retryable: boolean) {
    super(retryable ? "the stand-in examiner was told to drop this turn once" : "the stand-in examiner was told to be unavailable");
    this.name = "StandInFailure";
    this.retryable = retryable;
  }
}

/** What the dev panel can ask of the stand-in. Plain data, changed in place between turns. */
export interface StandInPlan {
  /** How the next turn is read. Goes back to "auto" once used. */
  reading: Reading;
  /** Drop the next turn once, as a passing error would. Goes back to false once used. */
  failOnce: boolean;
  /** Fail every turn, as an error that a second try does not get past. */
  unavailable: boolean;
  /** How long a turn takes, so the waiting states can be seen. */
  delayMs: number;
}

export const DEFAULT_DELAY_MS = 600;

export function standInPlan(): StandInPlan {
  return { reading: "auto", failOnce: false, unavailable: false, delayMs: DEFAULT_DELAY_MS };
}

/** Only words or short figures matched in this round may enter the authored question. */
const EVENT = /\b(?:(?:missed|took|caught|changed|lost|cancelled|rescheduled) (?:a |the |my |our )?(?:bus|train|flight|meeting|interview)|bus route|train station|school trip|job interview)\b/i;
const DETAIL = /\b(?:bus|train|flight|trip|commute|transport|deadline|cost|price|budget|schedule|journey|team|interview|class|school|meeting|customer|project|family|decision|problem|delay|contract|plan|change|proposal|presentation|route|pilot|supplier)\b/i;
const LIMIT = /(?:[$£€]\d{1,6}(?:,\d{3}){0,2}(?:\.\d{1,2})?(?!\w|[.,]\d)|(?<![\d.,])\b\d{1,6}(?:,\d{3}){0,2}(?:\.\d{1,2})? (?:dollars|pounds|euros|minutes|hours|days|weeks)\b|\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|noon|tomorrow)\b)/i;

function trainingLine({ move, ledger, userText }: WriteInput): string | null {
  if (move.kind !== "follow_up" || !ledger.dialogue || !userText) return null;
  const mode = ledger.training?.mode;
  const turn = ledger.counters.turn;
  if (mode === "Simulation" && userText.includes("?") && !/\d/.test(userText)) {
    const scene = scenarios.find(s=>s.motion===ledger.topic && s.role===ledger.training?.audience);
    if (scene) {
      const topic = /\b(?:budget|costs?|price|spend|afford)\b/i.test(userText) ? "budget"
        : /\b(?:deadline|when|time|schedule|arrive|due)\b/i.test(userText) ? "deadline" : null;
      if (topic && !ledger.dialogue.details.some(d=>d.topic===topic)) return scene[topic]+" "+move.prompt;
    }
  }
  if (mode === "Simulation" && turn === 1 && userText.includes("?")) {
    if (/\b(?:budget|cost|price|spend|afford)\b/i.test(userText)) return "What costs would you check before suggesting a budget?";
    if (/\b(?:deadline|when|time|schedule)\b/i.test(userText)) return "Which part of your recommendation depends on the deadline?";
  }
  // Refer back on the next exchange or after a change, without repeating the same lead-in every turn.
  const details = ledger.dialogue.details.filter((d) => d.speaker === "learner");
  const current = details.findLast((d) => d.turn === turn);
  if (!current && turn > 2 && turn % 4 !== 0) return null;
  const prior = mode === "Simulation"
    ? details.findLast((d) => d.topic === "budget" || d.topic === "deadline")
    : details.find((d) => d.topic === "event" || d.topic === "message");
  const quote = current?.quote ?? prior?.quote;
  if (!quote) return null;
  const cue = (mode === "Simulation" ? LIMIT : EVENT).exec(quote)?.[0] ?? DETAIL.exec(quote)?.[0];
  if (!cue || move.prompt.toLowerCase().includes(cue.toLowerCase())) return null;
  const lead = turn === 1 ? "You mentioned" : turn === 2 ? "Thinking of" : "Returning to";
  return turn === 1
    ? lead + " “" + cue + "”. " + move.prompt
    : lead + " “" + cue + "”, " + move.prompt[0]!.toLowerCase() + move.prompt.slice(1);
}

export class StandInBrain implements Brain {
  plan: StandInPlan;
  maxWords: number;

  constructor(plan: StandInPlan, maxWords: number) {
    this.plan = plan;
    this.maxWords = maxWords;
  }

  meta(latencyMs: number): CallMeta {
    return { model: STANDIN_MODEL, usage: ZERO_USAGE, latencyMs };
  }

  async observe(input: ObserveInput) {
    const { delayMs } = this.plan;
    if (delayMs > 0) await new Promise((done) => setTimeout(done, delayMs));
    // Thrown before anything is read, so the plan for this turn is still there when it is sent again.
    if (this.plan.unavailable) throw new StandInFailure(false);
    if (this.plan.failOnce) {
      this.plan.failOnce = false;
      throw new StandInFailure(true);
    }
    const observation = read(input, this.plan.reading);
    this.plan.reading = "auto";
    return { observation, meta: this.meta(delayMs) };
  }

  async write(input: WriteInput) {
    // A silent turn skips observe, so the turn's failure and its wait are here too.
    if (this.plan.unavailable) throw new StandInFailure(false);
    const { move, ledger } = input;
    const line = trainingLine(input);
    if (line && check(line, move, this.maxWords).ok) return { text: line, meta: this.meta(0) };
    return { text: fallbackLine(move, ledger.topic, this.maxWords), meta: this.meta(0) };
  }
}
