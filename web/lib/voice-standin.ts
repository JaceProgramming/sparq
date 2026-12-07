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

/** How long the stand-in "speaks" a line: a steady pace, and never so short that the state cannot be seen. */
export function speakingMs(line: string): number {
  const words = line.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(SHORTEST_LINE_MS, words * MS_PER_WORD);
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
