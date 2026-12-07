/**
 * Counts on the learner's own words. No model: these are tallies of habits a
 * learner can train out (crutch words, hedges, vague nouns), and they are the
 * seed of a per-session weakness tracker. They are rough. "Really" is not
 * always a crutch, and a count says nothing about delivery (pace, pauses),
 * which needs audio timestamps from a voice transport.
 */

const CRUTCH = [
  "basically",
  "actually",
  "literally",
  "honestly",
  "you know",
  "i mean",
  "kind of",
  "sort of",
  "like i said",
  "or something",
  "and stuff",
  "um",
  "uh",
  "er",
];
const HEDGE = ["i think", "i guess", "i feel like", "maybe", "probably", "perhaps", "it seems", "in my opinion"];
const VAGUE = ["thing", "things", "stuff", "good", "bad", "nice", "a lot", "very", "really", "many ways", "something"];

export interface SpeechStats {
  turns: number;
  words: number;
  wordsPerTurn: number;
  /** Phrase -> count, most frequent first, zero counts left out. */
  crutch: [string, number][];
  hedge: [string, number][];
  vague: [string, number][];
  /** Flagged words per 100 words spoken. */
  flaggedPer100: number;
}

function tally(text: string, phrases: string[]): [string, number][] {
  const out: [string, number][] = [];
  for (const phrase of phrases) {
    const pattern = new RegExp(String.raw`\b${phrase.replace(/ /g, String.raw`\s+`)}\b`, "gi");
    const count = (text.match(pattern) ?? []).length;
    if (count > 0) out.push([phrase, count]);
  }
  return out.sort((a, b) => b[1] - a[1]);
}

export function speechStats(learnerTurns: string[]): SpeechStats {
  const text = learnerTurns.join("\n");
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const crutch = tally(text, CRUTCH);
  const hedge = tally(text, HEDGE);
  const vague = tally(text, VAGUE);
  const flagged = [...crutch, ...hedge, ...vague].reduce((sum, [, n]) => sum + n, 0);
  return {
    turns: learnerTurns.length,
    words,
    wordsPerTurn: learnerTurns.length ? words / learnerTurns.length : 0,
    crutch,
    hedge,
    vague,
    flaggedPer100: words ? (flagged / words) * 100 : 0,
  };
}
