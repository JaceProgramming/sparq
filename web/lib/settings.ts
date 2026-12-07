import { defaultConfig } from "../../src/harness/config.ts";
import { MIN_TURNS } from "./motions.ts";

/**
 * The two settings that do something today: the theme and the length of a new
 * round. They are preferences about the screen, not a learner's record, and
 * are kept in the browser's local storage so they hold between visits.
 */
export type Theme = "light" | "dark";

export interface Settings {
  theme: Theme;
  /** Learner turns in a new round. */
  turns: number;
}

export const THEME_KEY = "sparq.theme";
const TURNS_KEY = "sparq.turns";

export const DEFAULT_TURNS = defaultConfig().maxTurns;
const SERVER: Settings = { theme: "light", turns: DEFAULT_TURNS };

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
  return { theme, turns: Number.isInteger(turns) && turns >= MIN_TURNS ? turns : DEFAULT_TURNS };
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

/**
 * Runs before the page is painted, so a dark theme does not flash light first.
 * A stored choice wins; without one the system's setting decides.
 */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}`;
