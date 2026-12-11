import type { SessionRecord } from "../../src/harness/record.ts";
import { isSessionRecord } from "./record-check.ts";
import { VOICE_TIMING_STATUSES, type VoiceTiming } from "./voice-diagnostics.ts";

/**
 * Rounds that have ended, kept in this browser and nowhere else
 * (docs/DECISIONS.md, D-017). They are written to the browser's local storage,
 * so they hold between visits; nothing is sent to a server. When the browser
 * refuses a write (storage full or switched off) the tab's memory and the
 * storage differ, and `unsaved` says so: a kept round is in the tab only, a
 * deleted one is still stored.
 */

/** The learner's second answer to the report's one question (docs/UX_GUIDE.md, section 8). */
export interface Again {
  text: string;
  /** ISO 8601. */
  at: string;
}

export interface StoredRound {
  id: string;
  record: SessionRecord;
  /**
   * A turn the learner sent that the harness never took: it failed on the way, or the round ended while it
   * was with the harness. The record cannot hold it, and the learner's words are not dropped.
   */
  unsent: string | null;
  /** True when the harness's last line arrived while the round was held and the round ended before it was shown. */
  unseen: boolean;
  /** Browser measurements and line states from the voice round, when available. */
  voiceTimings?: VoiceTiming[];
  /** Null until the learner has answered the report's question again. It is done once. */
  again: Again | null;
}

/** Where rounds are written. A browser's local storage fits; a test passes its own. */
export interface Shelf {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const ROUNDS_KEY = "sparq.rounds";
export const LEFT_KEY = "sparq.left";
const SHAPE = 1;

/** Null until the first read. Oldest first. */
let rounds: readonly StoredRound[] | null = null;
/** The id of the round the learner walked away from and has not opened since. */
let left: string | null = null;
/** True when the browser did not take the last write: what is in the tab is not what is stored. */
let unsaved = false;
/** The number in the last id handed out. Stored with the rounds, so a deleted round's id is not given to another. */
let lastId = 0;
let shelf: Shelf | null | undefined;
const listeners = new Set<() => void>();

function changed(): void {
  for (const listener of listeners) listener();
}

/** The part of a browser window this file uses. Tests and the server have none, and this file is read without the browser's types. */
interface Browser {
  localStorage: Shelf;
  addEventListener(type: "storage", listener: (change: { key: string | null }) => void): void;
}

function theShelf(): Shelf | null {
  if (shelf !== undefined) return shelf;
  const browser = (globalThis as { window?: Browser }).window;
  let found: Shelf | null = null;
  try {
    found = browser?.localStorage ?? null;
  } catch {
    // Storage can be switched off.
  }
  shelf = found;
  if (found && browser) {
    // Another tab of this browser changed the rounds. This tab shows what is stored, unless it holds rounds the browser refused.
    browser.addEventListener("storage", (change) => {
      if (unsaved || (change.key !== ROUNDS_KEY && change.key !== LEFT_KEY && change.key !== null)) return;
      read();
      changed();
    });
  }
  return found;
}

/** Use this store in place of the browser's, and forget what was read. For tests. */
export function setShelf(next: Shelf | null): void {
  shelf = next;
  rounds = null;
  left = null;
  unsaved = false;
  lastId = 0;
}

function isStoredRound(value: unknown): value is StoredRound {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  const again = v.again as Record<string, unknown> | null | undefined;
  return (
    typeof v.id === "string" &&
    isSessionRecord(v.record) &&
    (v.unsent === null || typeof v.unsent === "string") &&
    typeof v.unseen === "boolean" &&
    (again === null || (typeof again === "object" && typeof again.text === "string" && typeof again.at === "string"))
  );
}

function measured(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/** Keep a copy of the timing fields; nothing from the voice buffers goes into diagnostics. */
function readVoiceTimings(value: unknown): VoiceTiming[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const timings = new Map<number, VoiceTiming>();
  for (const item of value) {
    if (typeof item !== "object" || item === null) continue;
    const row = item as Record<string, unknown>;
    const { lineNo } = row;
    const status = VOICE_TIMING_STATUSES.find((known) => known === row.status);
    if (typeof lineNo !== "number" || !Number.isSafeInteger(lineNo) || lineNo < 1 || status === undefined) continue;
    timings.set(lineNo, {
      lineNo,
      status,
      transcriptionMs: measured(row.transcriptionMs),
      thinkingMs: measured(row.thinkingMs),
      audioMs: measured(row.audioMs),
      firstAudioMs: measured(row.firstAudioMs),
      readingMs: measured(row.readingMs),
      waitMs: measured(row.waitMs),
      spokenS: measured(row.spokenS),
      heardS: measured(row.heardS),
    });
  }
  return timings.size ? [...timings.values()].sort((a, b) => a.lineNo - b.lineNo) : undefined;
}

/** The rounds in a stored text. Anything that is not a round this code can draw is left out; a text that does not parse holds none. */
export function parseRounds(text: string | null): StoredRound[] {
  if (text === null) return [];
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null) return [];
    const list = (value as Record<string, unknown>).rounds;
    if (!Array.isArray(list)) return [];
    return list.filter(isStoredRound).map(({ voiceTimings, ...stored }) => {
      const timings = readVoiceTimings(voiceTimings);
      return timings ? { ...stored, voiceTimings: timings } : stored;
    });
  } catch {
    return [];
  }
}

/** The number at the end of an id this file made. Zero for any other. */
function idNumber(id: string): number {
  const n = Number(/^round-(\d+)$/.exec(id)?.[1] ?? 0);
  return Number.isSafeInteger(n) ? n : 0;
}

/** The count of ids handed out, as the stored text has it. */
function storedCount(text: string | null): number {
  try {
    const last = text === null ? 0 : (JSON.parse(text) as { last?: unknown } | null)?.last;
    return typeof last === "number" && Number.isSafeInteger(last) && last > 0 ? last : 0;
  } catch {
    return 0;
  }
}

function read(): void {
  const from = theShelf();
  let text: string | null = null;
  let pointer: string | null = null;
  try {
    text = from?.getItem(ROUNDS_KEY) ?? null;
    pointer = from?.getItem(LEFT_KEY) ?? null;
  } catch {
    // Read as empty.
  }
  rounds = parseRounds(text);
  lastId = Math.max(storedCount(text), ...rounds.map((round) => idNumber(round.id)));
  left = pointer !== null && rounds.some((round) => round.id === pointer) ? pointer : null;
}

function loaded(): readonly StoredRound[] {
  if (rounds === null) read();
  return rounds ?? [];
}

function write(next: readonly StoredRound[]): void {
  rounds = next;
  const to = theShelf();
  try {
    if (!to) throw new Error("no storage");
    to.setItem(ROUNDS_KEY, JSON.stringify({ shape: SHAPE, last: lastId, rounds: next }));
    unsaved = false;
  } catch {
    // Full, or switched off. The tab and the storage now differ, and the screen says so. With no storage at all
    // and no rounds there is nothing to differ.
    unsaved = to !== null || next.length > 0;
  }
}

function point(id: string | null): void {
  left = id;
  try {
    if (id === null) theShelf()?.removeItem(LEFT_KEY);
    else theShelf()?.setItem(LEFT_KEY, id);
  } catch {
    // The pointer then lasts as long as the tab.
  }
}

/**
 * Keep a round. Returns the id its report is opened with. `left` marks a round the learner did not end:
 * they went to another screen while it was going on. `replace` is the id of an earlier keeping of the same
 * round (the page was being closed, and then was not); the round takes its place.
 */
export function addRound(record: SessionRecord, more: { unsent?: string | null; unseen?: boolean; voiceTimings?: readonly VoiceTiming[]; left?: boolean; replace?: string | null } = {}): string {
  const now = loaded();
  const old = more.replace ? now.find((round) => round.id === more.replace) : undefined;
  // A new number every time, so the address of a deleted round's report never comes to mean another round.
  const id = old?.id ?? `round-${++lastId}`;
  const round: StoredRound = { id, record, unsent: more.unsent?.trim() ? more.unsent : null, unseen: more.unseen === true, again: null };
  const timings = readVoiceTimings(more.voiceTimings);
  if (timings) round.voiceTimings = timings;
  write(old ? now.map((each) => (each === old ? round : each)) : [...now, round]);
  // A round that reached its closing line is finished, wherever the learner went next. Only a stopped round is pointed to.
  if (more.left && record.ended === "stopped") point(id);
  else if (left === id) point(null);
  changed();
  return id;
}

/** Keep the learner's second answer with its round. The first one kept stays: it is done once. */
export function setAgain(id: string, again: Again): void {
  const now = loaded();
  if (!now.some((round) => round.id === id && round.again === null)) return;
  write(now.map((round) => (round.id === id ? { ...round, again } : round)));
  changed();
}

export function removeRound(id: string): void {
  const now = loaded();
  if (!now.some((round) => round.id === id)) return;
  write(now.filter((round) => round.id !== id));
  if (left === id) point(null);
  changed();
}

export function removeAllRounds(): void {
  loaded();
  write([]);
  if (unsaved) {
    // The empty list did not go in. Taking the entry out needs no room, and leaves nothing of the learner's stored.
    try {
      theShelf()?.removeItem(ROUNDS_KEY);
      unsaved = false;
    } catch {
      // Still stored. The screen says so.
    }
  }
  point(null);
  changed();
}

/**
 * The words of a turn the harness has not taken, or null. `held` is the turn the screen is holding;
 * the session's log is longer than it was when the turn went out once the harness has taken it,
 * which can happen after the screen stopped waiting for the answer.
 */
export function unsentWords(held: string | null, logWhenSent: number, logNow: number): string | null {
  if (held === null || held.trim() === "" || logNow > logWhenSent) return null;
  return held;
}

/** Oldest first. The same array until the rounds change, so a subscriber can compare by identity. */
export function getRounds(): readonly StoredRound[] {
  return loaded();
}

/** The round the learner walked away from, until they open its report or start another round. */
export function leftRound(): StoredRound | null {
  const now = loaded();
  return left === null ? null : (now.find((round) => round.id === left) ?? null);
}

export function clearLeft(): void {
  loaded();
  if (left === null) return;
  point(null);
  changed();
}

/** True when the browser did not take the last write. */
export function roundsUnsaved(): boolean {
  loaded();
  return unsaved;
}

/** Every round as one text, for the learner to keep as a file. */
export function exportRounds(list: readonly StoredRound[], exportedAt: string): string {
  return JSON.stringify({ shape: SHAPE, exportedAt, rounds: list }, null, 2);
}

export function subscribeRounds(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const NONE: readonly StoredRound[] = [];
/** What a server render sees: no rounds. They exist only in a browser. */
export function noRounds(): readonly StoredRound[] {
  return NONE;
}
