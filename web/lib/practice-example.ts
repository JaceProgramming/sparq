import type { SpeechMark } from "../../src/harness/stats.ts";
import { expressionFeedback } from "./expression-feedback.ts";

export type PracticeFocus = "position" | "define" | "support" | "direct" | "precise" | "qualify";

export interface PracticeExample {
  turn: number;
  original: string;
  revision: string;
  needsDetail: boolean;
}

interface PracticeAnswer {
  turn: number;
  text: string;
  flags: readonly SpeechMark[];
}

const SENTENCES = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("en", { granularity: "sentence" }) : null;
const MAX_SENTENCE = 240;
const EFFICIENCY_TERM = /^(?:(?:very|really)\s+)?(?:efficient|efficiency)$/i;
export const VAGUE_EFFICIENCY = /\b(?:very|really)\s+(efficient)\b/i;
const WORKING_REMOTELY = /(?:^|[.!?]\s+|\bbecause\s+)I(?:(?:['’]m|\s+am)\s+(?:also\s+)?(?:currently\s+)?working\s+(?:as\s+)?remotely|\s+(?:also\s+)?(?:currently\s+)?work\s+remotely)\b/i;
const REPORTED_OR_HYPOTHETICAL = /["“]|(?:^|[\s([{])['‘](?=I\b)|\b(?:if|unless|suppose|imagine|pretend|wish|said|told)\b/i;

/** Locate a term in the submitted words, including the adjective and noun forms of efficiency. */
export function termInAnswer(text: string, term: string): { text: string; at: number } | null {
  const label = term.trim();
  if (label === "") return null;
  const literal = label.split(/\s+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
  const find = (pattern: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, "iu").exec(text);
  const found = find(literal) ?? (EFFICIENCY_TERM.test(label) ? find("efficient|efficiency") : null);
  return found ? { text: found[0], at: found.index } : null;
}

function definition(term: string, answer: string): string {
  if (EFFICIENCY_TERM.test(term)) {
    if (WORKING_REMOTELY.test(answer) && !REPORTED_OR_HYPOTHETICAL.test(answer)) {
      return "In my own remote work, I judge efficiency by [one result I noticed].";
    }
    return `By “${term},” I mean [one result I use to judge efficiency].`;
  }
  return `By “${term},” I mean [one result or condition someone could observe].`;
}

/** Remove unambiguous hesitation at the edges without changing uncertainty, contrast, or quoted words. */
function stripHesitation(text: string): string {
  const noStart = text.replace(/^(?:(?:um|uh|er)\b[,–—]?\s+)+/i, "");
  const cleaned = noStart.replace(/(?:[,–—]?\s+(?:um|uh|er)\b)+(?=[.!?]?$)/i, "");
  return noStart === text ? cleaned : cleaned.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
}

function substantive(text: string): boolean {
  return /\p{L}/u.test(text) && !/^(?:um|uh|er|no idea|(?:i\s+)?(?:really\s+)?don['’]t know|(?:i['’]m\s+)?not sure|maybe|i (?:think|guess))[.!?]*$/i.test(text);
}

/** Use the words of a single answer as the basis for one rehearsal, leaving missing facts for the learner. */
export function buildPracticeExample(focus: PracticeFocus, answer: PracticeAnswer, quote: string, term: string | null): PracticeExample | null {
  const { turn, text, flags } = answer;
  if (focus === "define") {
    const target = term ? termInAnswer(text, term) : null;
    return target ? { turn, original: quote, revision: definition(target.text, text), needsDetail: true } : null;
  }

  if (focus === "precise") {
    const efficiency = VAGUE_EFFICIENCY.exec(quote);
    if (efficiency?.[1]) {
      return { turn, original: quote, revision: definition(efficiency[1], text), needsDetail: true };
    }
    let fallback: PracticeExample | null = null;
    const quoteStart = text.indexOf(quote);
    const quoteEnd = quoteStart + quote.length;
    for (const { start, end, kind } of flags) {
      if (start < quoteStart || end > quoteEnd) continue;
      const feedback = expressionFeedback([
        { text: text.slice(0, start), mark: null },
        { text: text.slice(start, end), mark: kind },
        { text: text.slice(end), mark: null },
      ], 1);
      if (!feedback || feedback.original.length > MAX_SENTENCE || feedback.original === feedback.suggestion) continue;
      const revision = stripHesitation(feedback.suggestion);
      if (!substantive(revision)) continue;
      const example = { turn, original: feedback.original, revision, needsDetail: feedback.needsDetail };
      if (example.needsDetail) return example;
      fallback ??= example;
    }
    return fallback;
  }

  // A reply that did not state a position or address the question cannot supply the missing answer.
  if (focus === "position" || focus === "direct") return null;

  const sentences = SENTENCES ? [...SENTENCES.segment(text)].map(({ segment }) => segment.trim()) : [text];
  const original = sentences.find((sentence) => sentence.length <= MAX_SENTENCE && !/\?$/.test(sentence) && substantive(stripHesitation(sentence)));
  if (!original) return null;

  const cleaned = stripHesitation(original);
  const statement = /[.!]$/.test(cleaned) ? cleaned : `${cleaned}.`;
  const practice = focus === "support"
    ? "For example, [one observed result from a specific case]."
    : "One exception is [one situation where this would work less well].";
  return { turn, original, revision: `${statement} ${practice}`, needsDetail: true };
}
