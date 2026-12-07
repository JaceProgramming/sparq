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

export type MarkKind = "crutch" | "hedge" | "vague";

/** One flagged phrase in a learner turn: where it is in the text, and which list it is on. */
export interface SpeechMark {
  start: number;
  end: number;
  kind: MarkKind;
  /** The phrase as the list has it, lower case. */
  phrase: string;
}

export interface SpeechStats {
  /** Learner turns, silent ones included. */
  turns: number;
  /** Turns with no words. They add nothing to the counts below. */
  silentTurns: number;
  words: number;
  /** Words per turn that had words. */
  wordsPerTurn: number;
  /** Phrase -> count, most frequent first, zero counts left out. */
  crutch: [string, number][];
  hedge: [string, number][];
  vague: [string, number][];
  /** Flagged phrases per 100 words spoken. */
  flaggedPer100: number;
}

const LISTS: Record<MarkKind, string[]> = { crutch: CRUTCH, hedge: HEDGE, vague: VAGUE };
const KIND = new Map<string, MarkKind>();
for (const kind of ["crutch", "hedge", "vague"] as const) for (const phrase of LISTS[kind]) KIND.set(phrase, kind);

// Longest phrases first, so "or something" is tried before "something" at the same place.
const PATTERN = String.raw`\b(?:${[...KIND.keys()]
  .sort((a, b) => b.length - a.length)
  .map((phrase) => phrase.replace(/ /g, String.raw`\s+`))
  .join("|")})\b`;

/**
 * The flagged phrases in one learner turn, in the order they were said. A
 * stretch of text belongs to one phrase only, the longest that fits, so the
 * marks never overlap and a screen can draw them straight onto the words.
 */
export function speechMarks(text: string): SpeechMark[] {
  const marks: SpeechMark[] = [];
  for (const hit of text.matchAll(new RegExp(PATTERN, "gi"))) {
    const phrase = hit[0].toLowerCase().replace(/\s+/g, " ");
    const kind = KIND.get(phrase);
    if (kind) marks.push({ start: hit.index, end: hit.index + hit[0].length, kind, phrase });
  }
  return marks;
}

function tally(marks: SpeechMark[], kind: MarkKind): [string, number][] {
  const counts = new Map<string, number>();
  for (const mark of marks) if (mark.kind === kind) counts.set(mark.phrase, (counts.get(mark.phrase) ?? 0) + 1);
  // Ties keep the order of the list, so the same words always come out in the same order.
  const listed = LISTS[kind];
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || listed.indexOf(a[0]) - listed.indexOf(b[0]));
}

/** Counts over the learner's turns, one string a turn. A turn with no words is the empty string. */
export function speechStats(learnerTurns: string[]): SpeechStats {
  const spoken = learnerTurns.filter((turn) => turn.trim() !== "");
  const words = spoken.reduce((sum, turn) => sum + turn.trim().split(/\s+/).length, 0);
  const marks = spoken.flatMap((turn) => speechMarks(turn));
  return {
    turns: learnerTurns.length,
    silentTurns: learnerTurns.length - spoken.length,
    words,
    wordsPerTurn: spoken.length ? words / spoken.length : 0,
    crutch: tally(marks, "crutch"),
    hedge: tally(marks, "hedge"),
    vague: tally(marks, "vague"),
    flaggedPer100: words ? (marks.length / words) * 100 : 0,
  };
}
