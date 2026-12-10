import type { RoundEvent, RoundView } from "./round-machine.ts";

/**
 * The pure parts of the voice stand-in: a development tool that walks a voice
 * round with no microphone and no voice. A typed key stands for speech and a
 * timer stands for silence, so the states that only a voice round has can be
 * reached by playing a round (docs/UX_GUIDE.md, section 12). Nothing here
 * hears or speaks.
 */

/** How long the stand-in takes to "connect" before the opening line, so the connecting state can be seen. */
export const CONNECT_MS = 900;

const MS_PER_WORD = 320;
const SHORTEST_LINE_MS = 1200;

/**
 * How long a line takes to say at a steady pace, and never so short that the
 * state cannot be seen: how long the stand-in "speaks" it, and the reading
 * time a turn gets on top of its silence allowance when the real voice could
 * not play its line (`silenceAllowance` in ./hearing.ts).
 */
export function speakingMs(line: string): number {
  const words = line.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(SHORTEST_LINE_MS, words * MS_PER_WORD);
}

/**
 * The stand-in's voice level `ms` into speaking `line`, from 0 to 1. There is
 * no sound, so the level is made from the words: each word is a swell at the
 * stand-in's speaking pace with a beat for each of its syllables, longer words
 * are louder, and there is a short dip between words. Before and after the line the level is 0. A real voice
 * transport reports the level of the sound it plays instead.
 */
export function standInLevel(line: string, ms: number): number {
  const words = line.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || ms < 0) return 0;
  const total = speakingMs(line);
  if (ms >= total) return 0;
  const perWord = total / words.length;
  const index = Math.min(words.length - 1, Math.floor(ms / perWord));
  const within = (ms - index * perWord) / perWord;
  const word = words[index] ?? "";
  const loudness = 0.55 + 0.45 * Math.min(1, word.length / 8);
  // A word rises and falls inside its share of the time; the last 15 percent is the gap before the next one.
  if (within >= 0.85) return 0;
  const u = within / 0.85;
  const syllables = Math.max(1, (word.toLowerCase().match(/[aeiouy]+/g) ?? []).length);
  const swell = Math.sqrt(Math.sin(u * Math.PI));
  const beat = 0.5 + 0.5 * Math.abs(Math.sin(u * syllables * Math.PI));
  return loudness * swell * beat;
}

/** A time as the clock beside the status line shows it. It only counts up. */
export function clockText(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The microphone is on unless the learner switched it off on this question. A new question brings it back on. */
export function micIsOn(offAtLine: number | null, lineNo: number): boolean {
  return offAtLine !== lineNo;
}

/**
 * What one key press is in a voice round whose speech is typed: the event for
 * the round machine, if the key is one, and the words heard so far. Enter ends
 * the turn, as Done does. With the microphone switched off nothing is heard.
 */
export function heardKey(view: RoundView, key: string, micOn: boolean, heard: string): { event: RoundEvent | null; heard: string } {
  const nothing = { event: null, heard };
  if (view.input !== "voice") return nothing;
  const { phase } = view;
  const learnersTurn = phase === "listening" || phase === "learner_speaking";
  if (key === "Enter") return learnersTurn ? { event: { type: "tap_done", text: heard }, heard } : nothing;
  if (!micOn) return nothing;
  if (key === "Backspace") return learnersTurn ? { event: null, heard: heard.slice(0, -1) } : nothing;
  // A named key (Shift, Tab, ArrowLeft) is not a sound.
  if (key.length !== 1) return nothing;
  if (phase === "listening") return { event: { type: "speech_start" }, heard: heard + key };
  if (phase === "examiner_speaking") return { event: { type: "barge_in" }, heard: heard + key };
  if (phase === "learner_speaking") return { event: null, heard: heard + key };
  return nothing;
}
