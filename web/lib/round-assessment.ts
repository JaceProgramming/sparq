import { withheld } from "./coach.ts";
import type { Observation } from "../../src/harness/observation.ts";
import type { SessionRecord } from "../../src/harness/record.ts";
import { INTERRUPTS, type Move } from "../../src/harness/types.ts";

export type AssessmentLevel = 1 | 2 | 3;

export interface AssessmentCriterion {
  id: "directness" | "position" | "precision" | "support";
  label: string;
  /** The observable descriptions of levels 1, 2 and 3, in order. */
  criteria: readonly [string, string, string];
  level: AssessmentLevel | null;
  reason: string;
  evidence: { turn: number; quote: string; question?: string } | null;
}

type Criterion = Pick<AssessmentCriterion, "id" | "label" | "criteria">;
type Finding = Pick<AssessmentCriterion, "level" | "reason" | "evidence">;

export const assessmentLevels = {
  directness: {
    id: "directness",
    label: "Answering the question",
    criteria: [
      "The observed replies missed what was asked.",
      "Some observed replies addressed the question or touched on it in part.",
      "At least two observed replies addressed what was asked, with no partial or missed replies in that evidence.",
    ],
  },
  position: {
    id: "position",
    label: "Stating your position",
    criteria: [
      "Repeated replies to position questions leave the speaker’s side unstated.",
      "A position is stated, with limited or conflicting evidence of its defense.",
      "A stated position is defended or narrowed in a responsive follow-up.",
    ],
  },
  precision: {
    id: "precision",
    label: "Defining key terms",
    criteria: [
      "A key term is still undefined after a reply to a definition question.",
      "A key term stays broad, or one is defined while another remains open.",
      "A key term is defined and no observed key terms remain open.",
    ],
  },
  support: {
    id: "support",
    label: "Supporting your claim",
    criteria: [
      "A reply to a request for support offers no supporting detail.",
      "A reply offers general or anecdotal support, or concrete support in a partial answer.",
      "A responsive answer offers concrete support such as a case, number, or mechanism.",
    ],
  },
} as const satisfies Record<AssessmentCriterion["id"], Criterion>;

interface ObservedTurn {
  turn: number;
  text: string;
  observation: Partial<Observation>;
  question: Move | null;
  examinerLine: string | null;
}

/** Follow the original question through redirects and hints, but never across a gap in the record. */
function roundEvidence(record: SessionRecord): { turns: ObservedTurn[]; submitted: number } {
  const turns: ObservedTurn[] = [];
  let submitted = 0;
  let question: Move | null = null;
  let examinerLine: string | null = null;
  let previous = -1;
  for (const entry of record.log) {
    if (!entry || !Number.isSafeInteger(entry.turn) || entry.turn <= previous) continue;
    if (entry.turn !== previous + 1) {
      question = null;
      examinerLine = null;
    }
    const { turn, userText: text, observation, move } = entry;
    if (!withheld(entry) && entry.kind !== "stuck" && entry.kind !== "clarifying" && turn > 0 && entry.silent === false && present(text)) {
      submitted++;
      if (entry.observerFailed === false && observation && typeof observation === "object") {
        turns.push({ turn, text, observation, question, examinerLine });
      }
    }
    if (!move || typeof move.kind !== "string" || move.kind === "close" || !present(entry.final)) {
      question = null;
      examinerLine = null;
    } else {
      examinerLine = entry.final;
      if (!INTERRUPTS.includes(move.kind)) question = move;
    }
    previous = turn;
  }
  return { turns, submitted };
}

function present(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function phraseIndex(text: string, phrase: string): number {
  if (!present(phrase)) return -1;
  const escaped = phrase.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "iu").exec(text)?.index ?? -1;
}

const SENTENCES = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("en", { granularity: "sentence" }) : null;

/** Keep the whole submitted reply if its recorded signal cannot be located in one exact sentence. */
function graded(level: AssessmentLevel, reason: string, turn: ObservedTurn, anchor?: string): Finding {
  const index = anchor === undefined ? -1 : phraseIndex(turn.text, anchor);
  const sentence = index < 0 ? null : SENTENCES?.segment(turn.text).containing(index);
  const quote = sentence?.segment.trim() || turn.text.trim();
  const evidence: NonNullable<AssessmentCriterion["evidence"]> = { turn: turn.turn, quote };
  if (turn.examinerLine !== null) evidence.question = turn.examinerLine;
  return { level, reason, evidence };
}

function insufficient(reason: string): Finding {
  return { level: null, reason, evidence: null };
}

function positionCue(text: string): string | undefined {
  return text.match(/(?:^|[.!?]\s+)(I agree|I disagree|I support|I oppose|my (?:claim|position|view) (?:is|now is))\b/i)?.[1];
}

function directness(turns: ObservedTurn[], submitted: number): Finding {
  const responses = turns.filter(({ question, observation }) => question !== null &&
    (observation.addresses_question === "yes" || observation.addresses_question === "partly" || observation.addresses_question === "no"));
  if (responses.length < 2) return insufficient("There are fewer than two observed replies to compare.");
  if (responses.length * 2 < submitted) return insufficient("Fewer than half of your submitted replies could be compared to their questions.");
  const direct = responses.filter(({ observation }) => observation.addresses_question === "yes");
  if (direct.length === responses.length) {
    const first = direct[0]!;
    const anchor = first.question?.kind === "open" || first.question?.kind === "lock_claim" ? positionCue(first.text) : undefined;
    return graded(3, "Each observed reply addressed the question asked.", first, anchor);
  }
  const partial = responses.find(({ observation }) => observation.addresses_question === "partly");
  const missed = responses.find(({ observation }) => observation.addresses_question === "no");
  if (partial) return graded(2, "This reply addressed only part of the question.", partial);
  if (direct.length > 0 && missed) return graded(2, "Some replies addressed the question. This one did not.", missed);
  return graded(1, "The observed replies missed what was asked.", responses[0]!);
}

function hasPosition({ observation }: ObservedTurn): boolean {
  return present(observation.thesis) && (observation.stance === "states" || observation.stance === "revises" || observation.stance === "concedes") &&
    (observation.addresses_question === "yes" || observation.addresses_question === "partly");
}

function position(turns: ObservedTurn[]): Finding {
  const stated = turns.find(hasPosition);
  if (!stated) {
    const attempts = turns.filter(({ question, observation }) =>
      (question?.kind === "open" || question?.kind === "lock_claim") && observation.stance === "none" && observation.thesis === null);
    const missed = attempts[1];
    return missed
      ? graded(1, "Replies to position questions left your side unstated.", missed)
      : insufficient("There is not enough observed evidence about a position you stated.");
  }

  const followUps = turns.filter(({ turn }) => turn > stated.turn);
  const defense = followUps.findLast(({ observation, question }) =>
    observation.addresses_question === "yes" && (question?.kind === "drill_assumption" || question?.kind === "stress_counterexample" ||
      question?.kind === "stress_contradiction" || question?.kind === "request_synthesis") && (
      ((observation.stance === "revises" || observation.stance === "concedes") && present(observation.thesis)) ||
      (observation.stance === "holds" && (observation.support === "concrete" || observation.support === "anecdote" ||
        (Array.isArray(observation.new_claims) && observation.new_claims.some(present))))));
  const conflict = followUps.find(({ observation }) => observation.stance !== "revises" && observation.stance !== "concedes" &&
    present(observation.contradiction?.claim_id) && present(observation.contradiction?.why));
  if (conflict) return graded(2, "You stated a position. The examiner marked this follow-up as possibly conflicting with an earlier claim.", conflict);
  if (defense) {
    const { observation } = defense;
    const narrowed = observation.stance === "revises" || observation.stance === "concedes";
    return graded(3, narrowed ? "You narrowed your position in a reply to a follow-up." : "You supported your stated position in a reply to a follow-up.", defense, observation.thesis ?? undefined);
  }
  const thesis = stated.observation.thesis;
  const anchor = present(thesis) && phraseIndex(stated.text, thesis) >= 0 ? thesis : positionCue(stated.text);
  return graded(2, "You stated a position. The observed follow-ups give limited evidence of defending or narrowing it.", stated, anchor);
}

const termKey = (term: string) => term.trim().toLowerCase().replace(/\s+/g, " ");

function precision(turns: ObservedTurn[]): Finding {
  const broad = new Map<string, { term: string; source: ObservedTurn; afterProbe?: ObservedTurn }>();
  const definitions = new Map<string, { term: string; meaning: string; source: ObservedTurn }>();
  for (const turn of turns) {
    const { question, observation, text } = turn;
    if (observation.addresses_question !== "yes" && observation.addresses_question !== "partly") continue;
    if (!Array.isArray(observation.vague_terms)) continue;
    const probed = question?.kind === "probe_definition" && present(question.term) ? termKey(question.term) : null;
    const terms = observation.vague_terms.filter((term) => present(term) && phraseIndex(text, term) >= 0);
    for (const term of terms) {
      const key = termKey(term);
      broad.set(key, { term, source: turn, afterProbe: broad.get(key)?.afterProbe });
    }
    const resolved = observation.resolved_terms;
    if (!Array.isArray(resolved) || !resolved.every((definition) => present(definition?.term) && present(definition?.meaning))) continue;
    const actual = resolved.filter(({ term, meaning }) => termKey(term) !== termKey(meaning));
    for (const definition of actual) {
      const key = termKey(definition.term);
      if ((key === probed || phraseIndex(text, definition.term) >= 0) && !terms.some((term) => termKey(term) === key)) {
        definitions.set(key, { term: definition.term, meaning: definition.meaning, source: turn });
        broad.delete(key);
      }
    }
    const open = probed === null ? undefined : broad.get(probed);
    if (open && !actual.some(({ term }) => termKey(term) === probed)) open.afterProbe = turn;
  }

  const defined = [...definitions.values()].at(-1);
  const remaining = [...broad.values()];
  const missed = remaining.find(({ afterProbe }) => afterProbe !== undefined);
  const unclear = missed ?? remaining.at(-1);
  if (defined && !unclear) return graded(3, `You defined “${defined.term}”. No observed key terms remain open.`, defined.source, defined.meaning);
  if (defined && unclear) return graded(2, `You defined “${defined.term}”. “${unclear.term}” remained broad.`, unclear.afterProbe ?? unclear.source, unclear.afterProbe ? undefined : unclear.term);
  if (missed?.afterProbe) return graded(1, `“${missed.term}” stayed open after a reply to a definition question.`, missed.afterProbe);
  return unclear
    ? graded(2, `The observer noted “${unclear.term}” as a broad term in this reply.`, unclear.source, unclear.term)
    : insufficient("There is no observed key-term definition or specific unresolved wording to assess.");
}

function support(turns: ObservedTurn[]): Finding {
  const responsive = turns.filter(({ observation }) => observation.addresses_question === "yes" || observation.addresses_question === "partly");
  const detailed = responsive.find(({ observation }) => observation.support === "concrete" && observation.addresses_question === "yes");
  if (detailed) {
    const claims = detailed.observation.new_claims;
    const quotedClaim = Array.isArray(claims) ? claims.find((claim) => present(claim) && phraseIndex(detailed.text, claim) >= 0) : undefined;
    const anchor = quotedClaim ?? detailed.text.match(/(?:^|[.!?]\s+)(for example|for instance)\b/i)?.[1];
    return graded(3, "This responsive reply offered concrete support.", detailed, anchor);
  }
  const some = responsive.find(({ observation }) => observation.support === "anecdote" || observation.support === "concrete");
  if (some) return graded(2, some.observation.support === "concrete" ? "This partial answer gave a specific detail." : "This reply gave general or anecdotal support.", some);
  const requested = responsive.find(({ question, observation }) => question?.kind === "drill_assumption" && observation.support === "none");
  return requested
    ? graded(1, "This reply to a request for support gave no supporting detail.", requested)
    : insufficient("There is no observed relevant reply with support or to a request for support.");
}

/** Describe four skills in this round from saved observations and submitted replies. */
export function buildRoundAssessment(record: SessionRecord): AssessmentCriterion[] {
  const { turns, submitted } = roundEvidence(record);
  return [
    { ...assessmentLevels.directness, ...directness(turns, submitted) },
    { ...assessmentLevels.position, ...position(turns) },
    { ...assessmentLevels.precision, ...precision(turns) },
    { ...assessmentLevels.support, ...support(turns) },
  ];
}
