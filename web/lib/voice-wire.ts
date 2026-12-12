import { EXAMINER_VOICES, type ExaminerVoice } from "../../src/harness/config.ts";
import { LlmFailure, apiStatus, passingFault } from "../../src/harness/failure.ts";
import { foreignRequest } from "./brain-wire.ts";
import { fromBase64, toBase64 } from "./pcm.ts";

/**
 * What the browser and the voice's two server routes say to each other
 * (docs/DECISIONS.md D-010, D-026): a line to read aloud and its audio, and a
 * short-lived key to be heard with. Both sides load this file, so nothing here
 * loads the SDK. The routes' work (`answerSpeak`, `answerKey`) takes the call
 * as an argument, so tests run it with no network and no key.
 */

export const SPEAK_PATH = "/api/voice/speak";
export const KEY_PATH = "/api/voice/key";

/**
 * The longest text the speech route reads. An examiner's line is at most
 * `maxWords` words; the opening line also carries the motion, which a learner
 * writes and which has no length limit of its own (docs/UX_GUIDE.md, section 15).
 * This bounds what one call can cost.
 */
export const MAX_SPOKEN_CHARS = 1000;

export interface SpeakRequest {
  text: string;
  voice: ExaminerVoice;
}

export interface Failed {
  ok: false;
  error: { retryable: boolean; message: string };
}

export type SpeakReply = { ok: true; audio: string; sampleRate: number; model: string; firstAudioMs: number; totalMs: number } | Failed;
export type KeyReply = { ok: true; key: string; expiresAt: string } | Failed;

/** A spoken line as the browser gets it. */
export interface SpokenLine {
  pcm: Uint8Array;
  sampleRate: number;
  model: string;
  /** How long the speech model took to the first sound, and to the end, on the server. */
  firstAudioMs: number;
  totalMs: number;
}

export function isExaminerVoice(name: unknown): name is ExaminerVoice {
  return typeof name === "string" && (EXAMINER_VOICES as readonly string[]).includes(name);
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The line and voice a body asks for, or why it asks for none. */
export function readSpeakRequest(body: unknown): SpeakRequest | string {
  if (!isObject(body)) return "the body is not an object";
  const { text, voice } = body;
  if (typeof text !== "string" || text.trim() === "") return "there is no text to read";
  if (text.length > MAX_SPOKEN_CHARS) return `the text is longer than ${MAX_SPOKEN_CHARS} characters`;
  if (!isExaminerVoice(voice)) return `the voice is not one of ${EXAMINER_VOICES.join(", ")}`;
  return { text, voice };
}

/** The body the browser sends to have a line read: the line exactly as the session gave it. */
export function speakBody(text: string, voice: ExaminerVoice): string {
  return JSON.stringify({ text, voice } satisfies SpeakRequest);
}

/**
 * Whether a failed reading is worth asking for again. A reading that came back
 * unfinished or empty (an LlmFailure) may come back whole the next time, and
 * nothing in the round depends on it, so it is; an API error is as for the
 * brain (`passingFault`). The transport asks again once.
 */
export function speechRetryable(error: unknown): boolean {
  return error instanceof LlmFailure || passingFault(error);
}

const reply = (body: SpeakReply | KeyReply, status = 200) => Response.json(body, { status });
const refuse = (message: string, status: number) => reply({ ok: false, error: { retryable: false, message } }, status);

/** What a failed call prints: the kind of error and its status, never what was being read. */
function failedLine(what: string, error: unknown, retryable: boolean): string {
  const name = error instanceof LlmFailure ? "LlmFailure" : "Error";
  return `[voice] ${what} failed: ${name} ${apiStatus(error) ?? "no status"}${retryable ? ", can be asked again" : ""}.`;
}

/** What the speech route needs of a reading: Buffer, which the server's reading is, is a Uint8Array. */
export interface Reading {
  model: string;
  pcm: Uint8Array;
  sampleRate: number;
  firstAudioMs: number;
  totalMs: number;
  /** How the stream said the reading ended: the status of its last completed event, or null when it sent none. */
  ended: string | null;
}

/** The status a reading ends with when the model read the whole line. */
export const READ_WHOLE = "completed";

/**
 * The speech route's answer to one request, once the route has found that its
 * server was started to call the model. `read` is called with the text as it
 * came, and nothing else is read. A reading the stream did not say was
 * finished may be part of the line, and the examiner says only whole lines
 * (docs/DECISIONS.md D-005): it is refused as unfinished, which can be asked
 * for again. `log` gets one line per call: the model, the voice, how long the
 * line was and how long the reading took, or how it failed. Never the text:
 * the examiner's line can quote the learner.
 */
export async function answerSpeak(request: Request, read: (text: string, voice: ExaminerVoice) => Promise<Reading>, log: (line: string) => void): Promise<Response> {
  const foreign = foreignRequest(request.headers);
  if (foreign !== null) return refuse(foreign, 403);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return refuse("The body is not JSON.", 400);
  }
  const asked = readSpeakRequest(body);
  if (typeof asked === "string") return refuse(asked, 400);
  try {
    const reading = await read(asked.text, asked.voice);
    if (reading.ended !== READ_WHOLE) {
      const how = reading.ended === null ? "no completed event" : `the status ${reading.ended}`;
      throw new LlmFailure("truncated", `${reading.model}: the reading ended with ${how}, so it may be part of the line`, reading.model);
    }
    const audioSeconds = reading.pcm.length / 2 / reading.sampleRate;
    log(
      `[voice] speak ${reading.model} ${asked.voice} ${asked.text.length} characters: first sound ${Math.round(reading.firstAudioMs)} ms, done ${Math.round(reading.totalMs)} ms, ${audioSeconds.toFixed(1)} s of audio`,
    );
    const { model, sampleRate, firstAudioMs, totalMs } = reading;
    return reply({ ok: true, audio: toBase64(reading.pcm), sampleRate, model, firstAudioMs, totalMs });
  } catch (error) {
    const retryable = speechRetryable(error);
    log(failedLine("speak", error, retryable));
    return reply({ ok: false, error: { retryable, message: "Voice service unavailable." } }, 502);
  }
}

/**
 * The key route's answer to one request. Making a key calls no model; what is
 * then heard on the connection is billed to the owner's account. `log` gets
 * one line per key: how long it took, or how it failed.
 */
export async function answerKey(request: Request, make: () => Promise<{ name: string; expiresAt: string }>, log: (line: string) => void): Promise<Response> {
  const foreign = foreignRequest(request.headers);
  if (foreign !== null) return refuse(foreign, 403);
  try {
    const body: unknown = await request.json();
    if (!isObject(body) || Object.keys(body).length) return refuse("Expected an empty object.",400);
  } catch { return refuse("Expected JSON.",400); }
  const started = performance.now();
  try {
    const key = await make();
    log(`[voice] key made ${Math.round(performance.now() - started)} ms`);
    return reply({ ok: true, key: key.name, expiresAt: key.expiresAt });
  } catch (error) {
    const retryable = passingFault(error);
    log(failedLine("key", error, retryable));
    return reply({ ok: false, error: { retryable, message: "Voice service unavailable." } }, 502);
  }
}

/** A voice call that did not come back with what was asked. `retryable` says whether asking again can help. */
export class VoiceCallFailure extends Error {
  retryable: boolean;

  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = "VoiceCallFailure";
    this.retryable = retryable;
  }
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/** Post a JSON body and read the reply. A request that never came back can be asked again; a page with no reply in it cannot. */
async function post<T extends SpeakReply | KeyReply>(send: Fetch, path: string, body: string): Promise<Extract<T, { ok: true }>> {
  let response: Response;
  try {
    response = await send(path, { method: "POST", headers: { "content-type": "application/json" }, body });
  } catch (error) {
    throw new VoiceCallFailure(error instanceof Error ? error.message : String(error), true);
  }
  let answer: T;
  try {
    answer = (await response.json()) as T;
  } catch {
    throw new VoiceCallFailure(`the server answered ${response.status} with no reply in it`, false);
  }
  if (!answer.ok) throw new VoiceCallFailure(answer.error.message, answer.error.retryable);
  return answer as Extract<T, { ok: true }>;
}

/** Have the server read one line aloud. The text goes as it is given. */
export async function requestSpeech(text: string, voice: ExaminerVoice, send: Fetch = (input, init) => fetch(input, init)): Promise<SpokenLine> {
  const answer = await post<SpeakReply>(send, SPEAK_PATH, speakBody(text, voice));
  const { sampleRate, model, firstAudioMs, totalMs } = answer;
  return { pcm: fromBase64(answer.audio), sampleRate, model, firstAudioMs, totalMs };
}

/** A short-lived key for one live transcription connection. The body is empty JSON, so another site's page cannot send it without asking. */
export async function requestKey(send: Fetch = (input, init) => fetch(input, init)): Promise<string> {
  return (await post<KeyReply>(send, KEY_PATH, "{}")).key;
}
