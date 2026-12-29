import type { SessionRecord } from "../../src/harness/record.ts";
import { isSessionRecord, restorable } from "./record-check.ts";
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
  /** Older answers did not record their source. Never guess it from the current recommendation. */
  turn?: number;
  text: string;
  /** ISO 8601. */
  at: string;
}

export interface Recall extends Again {
  turn: number;
  stage: 1 | 3 | 7 | 30;
  topic?: string;
}
export interface Clip {
  url: string;
  seconds: number | null;
  gaps: number | null;
}

function validClip(value: unknown): value is Clip {
  const clip = value as Clip | null;
  return (
    !!clip &&
    typeof clip.url === "string" &&
    clip.url.length <= 600000 &&
    /^data:audio\/(webm|ogg|mp4|wav);base64,[A-Za-z0-9+/]+={0,2}$/.test(clip.url) &&
    (clip.seconds === null || measured(clip.seconds) !== null) &&
    (clip.gaps === null || (Number.isSafeInteger(clip.gaps) && clip.gaps >= 0))
  );
}

export interface StoredRound {
  recalls?: Recall[];
  clips?: Record<string, Clip>;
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
export const RETENTION = "sparq.retention";
export function hasDamagedRounds() {
  try {
    const raw = theShelf()?.getItem(ROUNDS_KEY);
    if (!raw) return false;
    const list = JSON.parse(raw)?.rounds;
    return !Array.isArray(list) || !list.every(isStoredRound);
  } catch {
    return true;
  }
}
let snapshot: readonly StoredRound[] = [];
let privateRound: StoredRound | undefined;
export function temporaryRound() {
  return privateRound;
}
export function discardTemporary() {
  privateRound = undefined;
}

export function storageReady() {
  try {
    const s = theShelf();
    if (!s) return false;
    s.setItem("sparq.test", "1");
    s.removeItem("sparq.test");
    return true;
  } catch {
    return false;
  }
}

export function retention() {
  try {
    const value = theShelf()?.getItem(RETENTION);
    return value === "7" || value === "30" || value === "private" ? value : "keep";
  } catch {
    return "private";
  }
}
export function keepFor(value: string) {
  try {
    theShelf()?.setItem(RETENTION, value);
  } catch {
    return;
  }
  if (value === "7" || value === "30") write(unexpired(loaded()));
  changed();
}
function unexpired(list: readonly StoredRound[]) {
  const days = Number(retention());
  return days ? list.filter((r) => Date.parse(r.record.endedAt) >= Date.now() - days * 86400000) : list;
}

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
      if (unsaved || (change.key !== ROUNDS_KEY && change.key !== RETENTION && change.key !== LEFT_KEY && change.key !== null)) return;
      read();
      changed();
    });
  }
  return found;
}

/** Use this store in place of the browser's, and forget what was read. For tests. */
export function setShelf(next: Shelf | null): void {
  shelf = next;
  snapshot = [];
  privateRound = undefined;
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
    /^[a-zA-Z0-9_-]+$/.test(v.id) &&
    isSessionRecord(v.record) &&
    (v.recalls === undefined ||
      (Array.isArray(v.recalls) &&
        v.recalls.length <= 4 &&
        v.recalls.every(
          (a: Recall, i: number) =>
            a &&
            a.stage === [1, 3, 7, 30][i] &&
            Number.isSafeInteger(a.turn) &&
            a.turn > 0 &&
            a.turn < (v.record as SessionRecord).log.length &&
            a.turn === (v.recalls as Recall[])[0]?.turn &&
            typeof a.at === "string" &&
            Number.isFinite(Date.parse(a.at)) &&
            typeof a.text === "string" &&
            !!a.text.trim() &&
            a.text.length <= 3000 &&
            (a.topic === undefined || (typeof a.topic === "string" && a.topic.length <= 160)),
        ))) &&
    (v.clips === undefined ||
      (!!v.clips &&
        typeof v.clips === "object" &&
        !Array.isArray(v.clips) &&
        Object.entries(v.clips).every(([k, c]) => /^(turn-[1-9]\d*|again|recall-(1|3|7|30))$/.test(k) && validClip(c)))) &&
    (v.unsent === null || typeof v.unsent === "string") &&
    typeof v.unseen === "boolean" &&
    (again === null ||
      (typeof again === "object" &&
        typeof again.text === "string" &&
        typeof again.at === "string" &&
        (again.turn === undefined ||
          (typeof again.turn === "number" && Number.isSafeInteger(again.turn) && again.turn > 0 && again.turn < v.record.log.length))))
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
  snapshot = parseRounds(text);
  rounds = unexpired(snapshot);
  if (rounds.length !== snapshot.length) write(rounds);
  lastId = Math.max(storedCount(text), ...rounds.map((round) => idNumber(round.id)));
  left = pointer !== null && rounds.some((round) => round.id === pointer) ? pointer : null;
}

function loaded(): readonly StoredRound[] {
  if (rounds === null) read();
  return rounds ?? [];
}

function write(next: readonly StoredRound[], clear = false, restore = false): void {
  rounds = next;
  const to = theShelf();
  try {
    if (!to) throw new Error("no storage");
    const raw = to.getItem(ROUNDS_KEY);
    const disk = parseRounds(raw);
    // Keep an unreadable container intact until the user explicitly clears it.
    if (raw && !clear && !Array.isArray(JSON.parse(raw)?.rounds)) throw new Error("Unreadable rounds");
    // Merge only this tab's changes. Do not bring back a round another tab deleted.
    const base = new Map(snapshot.map((r) => [r.id, r]));
    const updates = new Map(next.map((r) => [r.id, r]));
    const merged = clear
      ? []
      : disk.flatMap((r) => {
          if (!base.has(r.id)) return [r];
          const local = updates.get(r.id);
          if (!local) return [];
          const original = base.get(r.id)!;
          if (local === original) return [r];
          // Keep unrelated edits from the other tab, especially audio deletions.
          const clips = { ...r.clips };
          for (const key of Object.keys(original.clips ?? {})) if (!local.clips?.[key]) delete clips[key];
          for (const [key, clip] of Object.entries(local.clips ?? {})) if (clip !== original.clips?.[key]) clips[key] = clip;
          return [
            {
              ...local,
              ...(local.record === original.record ? { record: r.record } : {}),
              again: r.again ?? local.again,
              ...(r.recalls && r.recalls.length >= (local.recalls?.length ?? 0) ? { recalls: r.recalls } : {}),
              ...(Object.keys(clips).length || local.clips ? { clips } : {}),
            },
          ];
        });
    for (const r of next) if (!base.has(r.id) && !merged.some((other) => other.id === r.id)) merged.push(r);
    lastId = Math.max(lastId, storedCount(raw));
    if (restore) merged.sort((a, b) => Date.parse(a.record.startedAt) - Date.parse(b.record.startedAt));
    const saved = unexpired(merged);
    to.setItem(ROUNDS_KEY, JSON.stringify({ shape: SHAPE, last: lastId, rounds: saved }));
    rounds = snapshot = saved;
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
export function addRound(
  record: SessionRecord,
  more: {
    temporary?: boolean;
    unsent?: string | null;
    unseen?: boolean;
    voiceTimings?: readonly VoiceTiming[];
    left?: boolean;
    replace?: string | null;
  } = {},
): string {
  const now = loaded();
  const old = more.replace ? now.find((round) => round.id === more.replace) : undefined;
  // A tab may have received a deletion already, or it may only discover it during the write below.
  const removed = Boolean(more.replace && !old);
  lastId++;
  const id = old?.id ?? `round-${crypto.randomUUID()}`;
  const previous = old?.record.log;
  const keptRecord = previous?.some((t) => t.excluded)
    ? { ...record, log: record.log.map((t) => (previous[t.turn]?.excluded ? { ...t, excluded: true } : t)) }
    : record;
  const round: StoredRound = {
    id,
    record: keptRecord,
    unsent: more.unsent?.trim() ? more.unsent : null,
    unseen: more.unseen === true,
    again: old?.again ?? null,
  };
  const timings = readVoiceTimings(more.voiceTimings);
  if (timings) round.voiceTimings = timings;
  if (more.temporary || removed) {
    if (!more.left) privateRound = round;
    return id;
  }
  write(old ? now.map((each) => (each === old ? round : each)) : [...now, round]);
  if (old && !loaded().some((r) => r.id === id)) {
    if (!more.left) privateRound = round;
    if (left === id) point(null);
    changed();
    return id;
  }
  // A round that reached its closing line is finished, wherever the learner went next. Only a stopped round is pointed to.
  if (more.left && record.ended === "stopped") point(id);
  else if (left === id) point(null);
  changed();
  return id;
}

/** Keep the learner's second answer with its round. The first one kept stays: it is done once. */
export function setAgain(id: string, again: Again): boolean {
  const now = loaded();
  const item = now.find((round) => round.id === id);
  if (!item || item.again !== null || !again.text.trim()) return false;
  if (again.turn !== undefined && (!Number.isSafeInteger(again.turn) || again.turn < 1 || !item.record.log[again.turn])) return false;
  write(now.map((round) => (round.id === id ? { ...round, again } : round)));
  changed();
  // A simultaneous save keeps the other tab’s object. Its audio must stay paired with that answer.
  return loaded().some((r) => r.id === id && r.again === again);
}

export function saveRecall(id: string, answer: Recall): boolean {
  const list = loaded();
  const item = list.find((r) => r.id === id);
  if (!item || item.record.ended !== "closed" || retention() === "private") return false;
  const turn = item.record.log[answer.turn];
  if (
    !turn?.userText ||
    turn.excluded ||
    turn.signals?.transcriptUncertain ||
    turn.silent ||
    turn.kind === "stuck" ||
    turn.kind === "clarifying"
  )
    return false;
  const next = { ...item, recalls: [...(item.recalls ?? []), answer] };
  if (!isStoredRound(next)) return false;
  write(list.map((r) => (r === item ? next : r)));
  changed();
  return loaded().some((r) => r.id === id && r.recalls?.includes(answer));
}

/** A refused audio write must never put a saved text answer at risk. */
export function saveClip(id: string, key: string, clip: Clip): boolean {
  const list = loaded();
  const item = list.find((r) => r.id === id);
  if (!item || unsaved || retention() === "private" || !validClip(clip)) return false;
  if (
    key === "again"
      ? !item.again
      : key.startsWith("recall-")
        ? !item.recalls?.some((a) => key === "recall-" + a.stage)
        : !/^turn-[1-9]\d*$/.test(key) || !item.record.log[Number(key.slice(5))]?.userText
  )
    return false;
  const next = { ...item, clips: { ...item.clips, [key]: clip } };
  write(list.map((r) => (r === item ? next : r)));
  if (unsaved) {
    rounds = list;
    unsaved = false;
    return false;
  }
  changed();
  return loaded().some((r) => r.id === id && r.clips?.[key]?.url === clip.url);
}

export function deleteClip(id: string, key: string) {
  write(
    loaded().map((r) => {
      if (r.id !== id || !r.clips?.[key]) return r;
      const clips = { ...r.clips };
      delete clips[key];
      return { ...r, clips };
    }),
  );
  changed();
}

export function setExcluded(id: string, turn: number, excluded: boolean) {
  const update = (r: StoredRound) =>
    r.id !== id ? r : { ...r, record: { ...r.record, log: r.record.log.map((t) => (t.turn === turn ? { ...t, excluded } : t)) } };
  if (privateRound?.id === id) privateRound = update(privateRound);
  else write(loaded().map(update));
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
  discardTemporary();
  write([], true);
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
  return JSON.stringify({ shape: SHAPE, exportedAt, rounds: list.map(({ clips, ...item }) => item) }, null, 2);
}

export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;

/** Restore a local export as one write. An unknown format, invalid row or quota error changes no rounds. */
export function importRounds(raw: string): number {
  if (raw.length > IMPORT_MAX_BYTES || new TextEncoder().encode(raw).byteLength > IMPORT_MAX_BYTES)
    throw new Error("Choose a Sparq export of 5 MB or less.");
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("Choose a Sparq JSON export.");
  }
  if (
    data?.shape !== SHAPE ||
    !Array.isArray(data.rounds) ||
    typeof data.exportedAt !== "string" ||
    !Number.isFinite(Date.parse(data.exportedAt)) ||
    !data.rounds.every((r: unknown) => isStoredRound(r) && restorable(r.record))
  )
    throw new Error("This export contains an unreadable round or uses a different format.");
  if (retention() === "private") throw new Error("Choose a storage period before importing rounds.");
  if (hasDamagedRounds()) throw new Error("Some saved rounds are unreadable. Export them before importing more.");
  const current = loaded();
  if (unsaved || !theShelf()) throw new Error("This tab cannot save more rounds. Export your data first.");
  const known = new Set(current.map((row) => row.id));
  const additions = unexpired(parseRounds(raw).map(({ clips, ...item }) => item)).filter((row) => {
    if (known.has(row.id)) return false;
    known.add(row.id);
    return true;
  });
  if (!additions.length) return 0;
  const before = lastId;
  write([...current, ...additions], false, true);
  if (unsaved) {
    rounds = current;
    lastId = before;
    unsaved = false;
    throw new Error("No rounds imported. Check the space available in this browser.");
  }
  changed();
  return additions.length;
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
