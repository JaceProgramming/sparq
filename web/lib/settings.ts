import { EXAMINER_VOICES, type ExaminerVoice, defaultConfig } from "../../src/harness/config.ts";
import { SILENCE_CHOICES } from "./hearing.ts";
import { MIN_TURNS } from "./motions.ts";

/**
 * The settings: the theme, the length of a new round, and for voice rounds
 * the silence allowance and the examiner's voice. They are preferences about
 * the screen, not a learner's record, and are kept in the browser's local
 * storage so they hold between visits.
 */
export type Theme = "light" | "dark";

export interface Settings {
  theme: Theme;
  /** Learner turns in a new round. */
  turns: number;
  /** In a voice round, how long saying nothing after a question is taken as stuck (`stuckSilenceMs`). */
  silenceMs: number;
  /** The voice that reads the examiner's lines (D-010). */
  voice: ExaminerVoice;
}

export const THEME_KEY = "sparq.theme";
const TURNS_KEY = "sparq.turns";
const SILENCE_KEY = "sparq.silence";
const VOICE_KEY = "sparq.voice";

export const DEFAULT_TURNS = defaultConfig().maxTurns;
export const DEFAULT_SILENCE_MS = defaultConfig().stuckSilenceMs;
export const DEFAULT_VOICE: ExaminerVoice = EXAMINER_VOICES[0];
const SERVER: Settings = { theme: "light", turns: DEFAULT_TURNS, silenceMs: DEFAULT_SILENCE_MS, voice: DEFAULT_VOICE };

function isVoice(name: string | null): name is ExaminerVoice {
  return (EXAMINER_VOICES as readonly (string | null)[]).includes(name);
}

let current: Settings | null = null;
const listeners = new Set<() => void>();

function stored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    // Storage can be switched off. The settings then last as long as the tab.
    return null;
  }
}

function store(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // See above.
  }
}

function load(): Settings {
  // The script in the layout has already put the theme on the root element, before the first paint.
  const theme: Theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  const turns = Number(stored(TURNS_KEY));
  const silenceMs = Number(stored(SILENCE_KEY));
  const voice = stored(VOICE_KEY);
  return {
    theme,
    turns: Number.isInteger(turns) && turns >= MIN_TURNS ? turns : DEFAULT_TURNS,
    silenceMs: SILENCE_CHOICES.includes(silenceMs) ? silenceMs : DEFAULT_SILENCE_MS,
    voice: isVoice(voice) ? voice : DEFAULT_VOICE,
  };
}

export function getSettings(): Settings {
  current ??= load();
  return current;
}

/** What a server render uses. The browser's own values replace it after hydration. */
export function serverSettings(): Settings {
  return SERVER;
}

export function subscribeSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function set(next: Settings): void {
  current = next;
  for (const listener of listeners) listener();
}

export function setTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  store(THEME_KEY, theme);
  set({ ...getSettings(), theme });
}

export function setTurns(turns: number): void {
  if (!Number.isInteger(turns) || turns < MIN_TURNS) return;
  store(TURNS_KEY, String(turns));
  set({ ...getSettings(), turns });
}

export function setSilence(silenceMs: number): void {
  if (!SILENCE_CHOICES.includes(silenceMs)) return;
  store(SILENCE_KEY, String(silenceMs));
  set({ ...getSettings(), silenceMs });
}

export function setVoice(voice: ExaminerVoice): void {
  if (!isVoice(voice)) return;
  store(VOICE_KEY, voice);
  set({ ...getSettings(), voice });
}

/**
 * Runs before the page is painted, so a dark theme does not flash light first.
 * A stored choice wins; without one the system's setting decides.
 */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}`;
