import { LIVE_API_VERSION, TRANSCRIBE_LANGUAGES, TRANSCRIBE_MODE, TRANSCRIBE_MODEL, defaultConfig } from "../../src/harness/config.ts";
import type { Signals } from "../../src/harness/types.ts";
import { HEARING_MIME } from "./pcm.ts";
import type { RoundView } from "./round-machine.ts";
import { speakingMs } from "./voice-standin.ts";

/**
 * What the voice round decides about the learner's speech, as pure functions:
 * what is said on the live transcription connection, what the transcription
 * has written down so far, when speech began, when the words of a turn are
 * complete enough to send, and when quiet is silence. The transport
 * (web/app/round/voice.ts) feeds it messages and the clock, and acts on the
 * answers. Nothing here hears anything.
 *
 * The rules lean toward the learner (AGENTS.md, invariant 5): a turn that may
 * have had speech in it is taken as speech, and words that may still be on
 * their way are waited for before the turn is sent.
 */

/**
 * The live transcription connection, opened by the browser with a short-lived
 * key (docs/DECISIONS.md D-026). The page speaks the Live API's WebSocket
 * protocol itself, as @google/genai 3.7.0 does (its `live.connect`, read
 * 2026-12-10), so that no screen loads the SDK (docs/ARCHITECTURE.md, section 3).
 * A key made with settings locked opens the "constrained" method, with the key
 * as `access_token`.
 */
export function liveSocketUrl(key: string, apiVersion: string = LIVE_API_VERSION): string {
  return `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.${apiVersion}.GenerativeService.BidiGenerateContentConstrained?access_token=${key}`;
}

/**
 * The first message on the connection. The key locks the same settings
 * (`hearingKeyRequest` in src/harness/llm.ts); they are sent here too, as the
 * SDK sends them.
 */
export function setupMessage(): string {
  return JSON.stringify({
    setup: {
      model: `models/${TRANSCRIBE_MODEL}`,
      generationConfig: { responseModalities: ["TEXT"] },
      inputAudioTranscription: { languageCodes: [...TRANSCRIBE_LANGUAGES], mode: TRANSCRIBE_MODE },
    },
  });
}

/** One stretch of the learner's audio: 16-bit PCM at 16 kHz, as base64. */
export function audioMessage(base64: string): string {
  return JSON.stringify({ realtimeInput: { audio: { data: base64, mimeType: HEARING_MIME } } });
}

/** The learner pressed Done: the model writes down what it has heard so far without waiting for a pause. */
export const END_OF_AUDIO = JSON.stringify({ realtimeInput: { audioStreamEnd: true } });

/** The parts of a live transcription message this app reads. */
export interface HeardMessage {
  /** The connection is set up and takes audio. */
  ready?: boolean;
  /** The model's guess at what is being said now. A later guess replaces it. */
  interim?: string;
  /** Words written down for good. Each one follows the ones before it. */
  final?: string;
  /** The model heard speech begin. */
  speechStart?: boolean;
  /** The model heard speech end. */
  speechEnd?: boolean;
  /**
   * The model marked its transcription finished. The model's own turn being
   * complete is not taken for this: the SDK says the transcription is
   * independent of the model's turn, with no order between the two.
   */
  ended?: boolean;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const textOf = (value: unknown): string | undefined => (isObject(value) && typeof value.text === "string" ? value.text : undefined);

/**
 * Read one message of the live connection, already parsed from JSON. Only the
 * set-up, the transcription and the voice activity are taken from it; a
 * message with none of them is nothing.
 */
export function readMessage(message: unknown): HeardMessage {
  if (!isObject(message)) return {};
  const content = isObject(message.serverContent) ? message.serverContent : {};
  const out: HeardMessage = {};
  if (message.setupComplete !== undefined) out.ready = true;
  const interim = textOf(content.interimInputTranscription);
  const final = textOf(content.inputTranscription);
  if (interim !== undefined) out.interim = interim;
  if (final !== undefined) out.final = final;
  if (isObject(content.inputTranscription) && content.inputTranscription.finished === true) out.ended = true;
  const activity = isObject(message.voiceActivity) ? message.voiceActivity.voiceActivityType : undefined;
  if (activity === "ACTIVITY_START") out.speechStart = true;
  if (activity === "ACTIVITY_END") out.speechEnd = true;
  return out;
}

/** One learner turn as it is being heard. Times are in ms from when the turn began. */
export interface Hearing {
  finals: string[];
  interim: string;
  /** When the first sign of speech came. Null before any. */
  spokeAt: number | null;
  /** When the last message with words in it came. Null before any has, in this hearing of the turn. */
  lastAt: number | null;
  /** When the model last marked its transcription finished. Null before it has. */
  endedAt: number | null;
  /** When the model last heard speech begin that it has not heard end. Null while there is none. */
  speakingSince: number | null;
  /**
   * When the learner first pressed Done in the turn. Null before they have. By
   * then they had begun to answer: the quiet before their first word is not
   * counted past it, and silence no longer ends the turn, whatever happens to
   * it after (docs/UX_GUIDE.md, section 5.5).
   */
  answeredAt: number | null;
  /**
   * What the same turn measured before a pause, a lost connection or the
   * microphone stopped it and it was heard again: the quiet before its first
   * word, how long it had been spoken, and how far its clock had gone. Null in
   * a turn heard from its start.
   */
  earlier: { silenceMs: number; speechMs: number; clockMs: number; uncertain: boolean } | null;
}

export function startHearing(): Hearing {
  return { finals: [], interim: "", spokeAt: null, lastAt: null, endedAt: null, speakingSince: null, answeredAt: null, earlier: null };
}

/** The turn after the learner pressed Done at `at`. The first press is the one kept. */
export function pressedDone(hearing: Hearing, at: number): Hearing {
  return hearing.answeredAt === null ? { ...hearing, answeredAt: at } : hearing;
}

/**
 * Where the speech of a turn ended, as near as the transcription tells: when
 * the last words came, and never after `stoppedAt` (Done, or where the turn
 * stopped). Words that come after Done were said before it.
 */
function lastSpokeAt(hearing: Hearing, stoppedAt: number): number {
  return Math.min(stoppedAt, Math.max(hearing.spokeAt ?? 0, hearing.lastAt ?? 0));
}

/** A new connection cannot confirm a guess carried from the old connection. */
function unfinished(hearing: Hearing): boolean {
  return (
    hearing.earlier?.uncertain === true ||
    hearing.interim !== "" ||
    (hearing.speakingSince !== null && (hearing.endedAt === null || hearing.endedAt < hearing.speakingSince))
  );
}

/**
 * The same turn, heard again on a new connection: after a pause, a lost
 * connection or the microphone stopped it at `stoppedAt` (ms from when it was
 * last begun), or after Done found no words in it. What was heard is kept, the
 * guess at the last words included, so the learner is not asked to say it
 * again and the turn goes to the examiner whole. The time already spoken and
 * the clock are carried, and so is a Done. A turn stopped before any speech
 * and before any Done starts as new, with the whole silence allowance.
 *
 * A turn with a Done and no speech yet goes on as it was, on the same clock:
 * it has measured nothing to carry, and its clock goes on from where it
 * stopped (`clockAgain`).
 */
export function heardAgain(hearing: Hearing, stoppedAt: number): Hearing {
  if (hearing.spokeAt === null) return hearing.answeredAt === null ? startHearing() : { ...startHearing(), answeredAt: hearing.answeredAt };
  const words = heardWords(hearing);
  return {
    ...startHearing(),
    finals: words === "" ? [] : [words],
    // The learner was speaking when the turn stopped: they are taken as speaking from the moment it is heard again.
    spokeAt: 0,
    // Done was pressed before this hearing began.
    answeredAt: hearing.answeredAt === null ? null : 0,
    earlier: {
      silenceMs: hearing.earlier?.silenceMs ?? Math.min(hearing.spokeAt, hearing.answeredAt ?? Infinity),
      speechMs: (hearing.earlier?.speechMs ?? 0) + Math.max(0, lastSpokeAt(hearing, stoppedAt) - hearing.spokeAt),
      clockMs: turnClock(hearing, stoppedAt),
      uncertain: unfinished(hearing) && words !== "",
    },
  };
}

/**
 * Where the clock of a turn heard again goes on from, in ms, given the turn as
 * it stopped at `stoppedAt`: from there for a turn with a Done and no speech
 * yet, which `heardAgain` keeps on its own clock; otherwise from 0, since
 * `heardAgain` carried what the clock had measured.
 */
export function clockAgain(hearing: Hearing, stoppedAt: number): number {
  return hearing.spokeAt === null && hearing.answeredAt !== null ? stoppedAt : 0;
}

/**
 * What the turn's clock shows at `at`: the quiet so far before any speech,
 * then the time since speech began, going on from where a stopped turn's clock
 * was. It only counts up.
 */
export function turnClock(hearing: Hearing, at: number): number {
  if (hearing.spokeAt === null) return at;
  return (hearing.earlier?.clockMs ?? 0) + Math.max(0, at - hearing.spokeAt);
}

/**
 * Take one message into the turn. Any words, written for good or only guessed,
 * count as a sign of speech, and so does the model saying it heard speech
 * begin: the learner is not taken as silent while the model is hearing them.
 */
export function hear(hearing: Hearing, message: HeardMessage, at: number): Hearing {
  const final = message.final?.trim() ?? "";
  const interim = message.interim?.trim();
  const words = final !== "" || (interim !== undefined && interim !== "");
  const next: Hearing = { ...hearing };
  if (final !== "") {
    next.finals = [...hearing.finals, final];
    // What was being guessed is now written down.
    next.interim = "";
  }
  if (interim !== undefined) next.interim = interim;
  if (words) next.lastAt = at;
  if (message.ended) next.endedAt = at;
  if (message.speechStart) next.speakingSince = at;
  if (message.speechEnd) next.speakingSince = null;
  if ((words || message.speechStart) && hearing.spokeAt === null) next.spokeAt = at;
  return next;
}

/** True once there has been any sign of speech in the turn. */
export function spoke(hearing: Hearing): boolean {
  return hearing.spokeAt !== null;
}

/**
 * The words of the turn: what was written down for good, and after it the last
 * guess if the model had not yet written that part down. A guess is sent
 * rather than dropped: the words are the learner's, and a turn sent short of
 * its last words is taken as an answer that stopped there.
 */
export function heardWords(hearing: Hearing): string {
  return [...hearing.finals, hearing.interim]
    .filter((part) => part !== "")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** After Done, how long nothing has to arrive before the words are taken as complete. */
export const SETTLE_MS = 400;
/** After Done, the longest the turn waits for the last words to be written down. Then the guess is sent. */
export const FINAL_WAIT_MS = 2500;
/**
 * Quiet before Done that is taken as no speech still on its way. The model
 * sends a guess within moments of hearing words, so when none has come for
 * this long, the learner was most likely not speaking when they pressed Done.
 * It counts from words that came: when none has come at all, it may be that
 * none has come yet.
 */
export const QUIET_BEFORE_DONE_MS = 1500;

/**
 * After the learner pressed Done at `doneAt`: whether the words are complete
 * enough to send. Never while words are only guessed, or while the model has
 * heard speech begin and not end: those words are still on their way. Then,
 * after a short quiet: when words came after Done, or the model marked its
 * transcription finished after Done, or no words had come for a while before
 * Done. Otherwise only when the wait has gone on as long as it may, which is
 * also how a hearing with no words in it yet ends, a mark that the
 * transcription finished included: the learner pressed Done because they
 * spoke, and their words may still be on their way. Nothing
 * the model says ends the wait at once: what it sends comes in no set order,
 * and words can follow a mark that it has finished. Waiting longer than needed
 * costs the learner a moment; sending before the last words are in costs them
 * their words.
 */
export function settled(hearing: Hearing, doneAt: number, now: number): boolean {
  if (now - doneAt >= FINAL_WAIT_MS) return true;
  if (hearing.interim !== "" || hearing.speakingSince !== null || hearing.lastAt === null) return false;
  const lastSign = Math.max(hearing.lastAt, hearing.endedAt ?? -Infinity);
  const afterDone = lastSign >= doneAt;
  const quietBefore = doneAt - hearing.lastAt >= QUIET_BEFORE_DONE_MS;
  return (afterDone || quietBefore) && now - Math.max(doneAt, lastSign) >= SETTLE_MS;
}

/**
 * The silence allowances a learner can choose in Settings, the harness default
 * first. It is the shortest: a learner can give themselves longer, not less
 * (docs/UX_GUIDE.md, section 5.5). The one chosen is the round's `stuckSilenceMs`.
 */
export const SILENCE_CHOICES = [defaultConfig().stuckSilenceMs, 6000, 8000, 10000];

/**
 * How much longer than the silence allowance the turn waits before it takes
 * quiet as silence. Speech that began just before the allowance ran out may
 * not have been written down yet; waiting this much longer keeps a learner who
 * did speak from being taken as stuck.
 */
export const HEARING_GRACE_MS = 1000;

/**
 * Whether the quiet in a turn is silence: no sign of speech once the silence
 * allowance and the grace have gone by. `now` and `openedAt` are ms from when
 * the turn began: the allowance counts from the end of the examiner's line.
 * `openedAt` is when the connection could first hear, null while it cannot.
 * Nothing is taken as silence that the connection was not there to hear: a
 * connection that opened late gets the grace from when it opened, so speech it
 * was sent late still has time to be written down.
 *
 * `quietFrom` is when the learner last switched the microphone back on, 0 if
 * they never switched it off. Quiet before it is not counted: the learner chose
 * not to be heard, as they choose Stuck, and the allowance and the grace start
 * again from when they can be heard (docs/UX_GUIDE.md, section 5.5). The
 * transport does not ask while the microphone is off.
 *
 * A turn the learner pressed Done in is never silent: they answered, and words
 * that were not heard are not taken as being stuck (AGENTS.md, invariant 5).
 * Only Stuck sends such a turn empty.
 */
export function silent(hearing: Hearing, now: number, openedAt: number | null, silenceMs: number, quietFrom = 0): boolean {
  if (spoke(hearing) || hearing.answeredAt !== null || openedAt === null) return false;
  const quiet = now - quietFrom;
  const heard = Math.max(0, openedAt - quietFrom);
  return quiet >= silenceMs + HEARING_GRACE_MS && quiet - heard >= HEARING_GRACE_MS;
}

/**
 * The silence allowance for one turn. A line whose voice could not be played
 * is read on screen instead, so the learner gets the time it would have taken
 * to say it on top: without it, reading the question would use up the
 * allowance meant for answering it.
 */
export function silenceAllowance(silenceMs: number, unplayedLine: string | null): number {
  return unplayedLine === null ? silenceMs : silenceMs + speakingMs(unplayedLine);
}

/**
 * What was measured about a turn the learner spoke, for the harness to log
 * (`Signals`): the silence before the first sign of speech, never past the
 * first Done, by when they had begun to answer; and how long they spoke, from
 * then until the last words came, never past Done. A pause before pressing
 * Done is not speech. A turn that was stopped and heard again counts
 * the time spoken before it stopped, not the time it was stopped. A turn with
 * no speech in it carries none. When the words came in one piece, with no sign
 * of speech before them, how long they took to say was not measured, and the
 * time spoken is left out rather than given as none.
 */
export function turnSignals(hearing: Hearing, doneAt: number): Signals {
  if (hearing.spokeAt === null) return {};
  const silenceMs = Math.round(hearing.earlier?.silenceMs ?? Math.min(hearing.spokeAt, hearing.answeredAt ?? Infinity));
  const speechMs = Math.round((hearing.earlier?.speechMs ?? 0) + Math.max(0, lastSpokeAt(hearing, doneAt) - hearing.spokeAt));
  const signals: Signals = speechMs > 0 ? { silenceMs, speechMs } : { silenceMs };
  if (unfinished(hearing) && heardWords(hearing) !== "") signals.transcriptUncertain = true;
  return signals;
}

/**
 * The line the examiner's voice is to read now, or null. It is the line on
 * screen, word for word: the session's `final`, which passed the guards or is
 * a fixed line (docs/DECISIONS.md D-005). The question is read while the
 * examiner has the floor, and the closing line when the round has closed.
 */
export function lineToSpeak(view: RoundView): { lineNo: number; text: string } | null {
  if (view.input !== "voice" || view.line === null) return null;
  if (view.phase !== "examiner_speaking" && view.phase !== "closing") return null;
  return { lineNo: view.lineNo, text: view.line };
}
