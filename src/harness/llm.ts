import {
  AudioTranscriptionConfigMode,
  type CreateAuthTokenParameters,
  type GenerateContentConfig,
  type GenerateContentResponse,
  GoogleGenAI,
  type Interactions,
  Modality,
  ThinkingLevel,
} from "@google/genai";
import { z } from "zod";
import { LIVE_API_VERSION, type RoleModel, TRANSCRIBE_LANGUAGES, TRANSCRIBE_MODE, type Thinking } from "./config.ts";
import { LlmFailure } from "./failure.ts";
import type { CallMeta, Usage } from "./types.ts";

export { type FailureClass, LlmFailure } from "./failure.ts";

/** Plain text turns. The Gemini API calls the assistant side "model"; the harness keeps its own names. */
export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

interface Request {
  role: RoleModel;
  system: string;
  messages: ChatTurn[];
}

let shared: GoogleGenAI | undefined;

/**
 * One client for the process. The SDK reads the key from the environment
 * itself (GOOGLE_API_KEY when it is set, otherwise GEMINI_API_KEY); this code
 * never looks at it. The key has to belong to a project with billing on: the
 * free tier lets Google use what is sent. Vertex AI is switched off here so
 * that a variable left in the shell cannot send the calls somewhere else.
 */
export function client(): GoogleGenAI {
  shared ??= new GoogleGenAI({ vertexai: false });
  return shared;
}

/** Retries inside one call, for 408, 429 and 5xx. The eval runner adds its own backoff on top. */
const ATTEMPTS = 3;

const LEVELS: Record<Thinking, ThinkingLevel> = {
  minimal: ThinkingLevel.MINIMAL,
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
};

/** Finish and block reasons that mean the model, or a filter in front of it, declined to answer. */
const DECLINED = new Set([
  "SAFETY",
  "RECITATION",
  "LANGUAGE",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "JAILBREAK",
  "MODEL_ARMOR",
  "BLOCKED_REASON_UNSPECIFIED",
]);

/** The parts of a response the harness reads, in the harness's own terms. */
export interface Reply {
  model: string;
  /** Why generation stopped: the candidate's finish reason, or the prompt's block reason when nothing was generated. */
  stop: string | null;
  usage: Usage;
  text: string;
}

/**
 * Thinking is billed as output, so it is counted there. Cached prompt tokens
 * are counted apart from the rest of the prompt, so that a cached price can be
 * put on them (eval/summarize.ts).
 */
export function usageOf(meta: GenerateContentResponse["usageMetadata"]): Usage {
  const cached = meta?.cachedContentTokenCount ?? 0;
  return {
    input_tokens: (meta?.promptTokenCount ?? 0) - cached,
    output_tokens: (meta?.candidatesTokenCount ?? 0) + (meta?.thoughtsTokenCount ?? 0),
    cache_read_input_tokens: cached,
    cache_creation_input_tokens: 0,
  };
}

/** The answer text of a response. Thought summaries are parts too, so they are left out by their flag. */
export function replyOf(response: GenerateContentResponse, requested: string): Reply {
  const candidate = response.candidates?.[0];
  const text = (candidate?.content?.parts ?? [])
    .map((part) => (part.thought || typeof part.text !== "string" ? "" : part.text))
    .join("")
    .trim();
  return {
    // Without a reported version the served model is unknown, and saying so lets the eval runner refuse the row.
    model: response.modelVersion ?? `unreported (asked for ${requested})`,
    stop: candidate?.finishReason ?? response.promptFeedback?.blockReason ?? null,
    usage: usageOf(response.usageMetadata),
    text,
  };
}

function assertUsable(reply: Reply, meta: CallMeta): void {
  if (reply.stop === "MAX_TOKENS") {
    throw new LlmFailure("truncated", `${meta.model} hit maxOutputTokens before finishing`, meta.model, meta.usage);
  }
  // A blocked prompt has no candidate at all, and its block reason is the stop.
  if (reply.stop !== null && (DECLINED.has(reply.stop) || (reply.stop === "OTHER" && !reply.text))) {
    throw new LlmFailure("refusal", `${meta.model} declined the request (${reply.stop})`, meta.model, meta.usage);
  }
}

/**
 * Turn a structured response into data, or into the LlmFailure that says what
 * was wrong with it. The stop reason is read before the text, so JSON that was
 * cut off at the token limit is "truncated" and not a parse error, and a reply
 * that does not parse keeps the model and the usage it was billed for.
 */
export function structuredResult<T>(reply: Reply, format: { parse(content: string): T }, latencyMs: number): { data: T; meta: CallMeta } {
  const meta: CallMeta = { model: reply.model, usage: reply.usage, latencyMs };
  assertUsable(reply, meta);
  if (!reply.text) throw new LlmFailure("empty", `${meta.model} returned no text`, meta.model, meta.usage);
  try {
    return { data: format.parse(reply.text), meta };
  } catch (error) {
    // Only the parse is inside this try. A request that failed never gets here, so an API error keeps its own type.
    // A schema mismatch arrives as many lines of JSON. One line, cut short, still names the first field that was wrong.
    const why = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").slice(0, 300);
    throw new LlmFailure("unparsed", `${meta.model} returned output that did not match the schema: ${why}`, meta.model, meta.usage);
  }
}

/** Parses the reply as JSON and then against the schema. The API is given the same schema, but the harness does not trust it. */
export function jsonFormat<S extends z.ZodType>(schema: S): { parse(content: string): z.infer<S> } {
  return { parse: (content: string) => schema.parse(JSON.parse(content)) };
}

function configOf(req: Request): GenerateContentConfig {
  return {
    systemInstruction: req.system,
    // Counts thinking and answer together.
    maxOutputTokens: req.role.maxTokens,
    thinkingConfig: { thinkingLevel: LEVELS[req.role.thinking] },
    httpOptions: { timeout: req.role.timeoutMs, retryOptions: { attempts: ATTEMPTS } },
  };
}

function contentsOf(messages: ChatTurn[]) {
  return messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
}

export async function completeText(req: Request): Promise<{ text: string; meta: CallMeta }> {
  const started = performance.now();
  const response = await client().models.generateContent({
    model: req.role.model,
    contents: contentsOf(req.messages),
    config: configOf(req),
  });
  const reply = replyOf(response, req.role.model);
  const meta: CallMeta = { model: reply.model, usage: reply.usage, latencyMs: performance.now() - started };
  assertUsable(reply, meta);
  if (!reply.text) throw new LlmFailure("empty", `${meta.model} returned no text`, meta.model, meta.usage);
  return { text: reply.text, meta };
}

export async function completeStructured<S extends z.ZodType>(req: Request & { schema: S }): Promise<{ data: z.infer<S>; meta: CallMeta }> {
  const started = performance.now();
  const response = await client().models.generateContent({
    model: req.role.model,
    contents: contentsOf(req.messages),
    config: {
      ...configOf(req),
      responseMimeType: "application/json",
      responseJsonSchema: z.toJSONSchema(req.schema),
    },
  });
  return structuredResult(replyOf(response, req.role.model), jsonFormat(req.schema), performance.now() - started);
}

/** What one spoken line came back as: raw 16-bit mono PCM at `sampleRate`, and how long it took. */
export interface Speech {
  model: string;
  pcm: Buffer;
  sampleRate: number;
  /** From sending the line to the first audio arriving: what a learner waits before hearing the examiner. */
  firstAudioMs: number;
  totalMs: number;
  /** The status the last `interaction.completed` event carried, or null when the stream sent none. */
  ended: string | null;
}

export const SPEECH_SAMPLE_RATE = 24_000;

let speechShared: GoogleGenAI | undefined;

/**
 * The client for speech. The text-to-speech models are served on the v1beta
 * API only, so this client asks for it; everything else about it is as
 * `client()`: the SDK finds the key, and Vertex AI is off.
 */
function speechClient(): GoogleGenAI {
  speechShared ??= new GoogleGenAI({ vertexai: false, apiVersion: "v1beta" });
  return speechShared;
}

/**
 * Read `text` aloud with a text-to-speech model, streamed. The model reads the
 * text as a verbatim transcript, so the words spoken are the words given
 * (docs/DECISIONS.md D-005, D-010). No style is sent: the voice reads flat.
 */
export async function speak(text: string, model: string, voice: string): Promise<Speech> {
  const started = performance.now();
  const stream = await speechClient().interactions.create({
    model,
    input: text,
    response_format: { type: "audio", mime_type: "audio/l16", sample_rate: SPEECH_SAMPLE_RATE },
    generation_config: { speech_config: [{ voice }] },
    stream: true,
  });
  return collectSpeech(stream, model, started);
}

/**
 * The statuses an interaction ends with when it did not read the whole line.
 * `requires_continuation` is one only at the end of the stream: along the way
 * the SDK passes it on and carries on with the next part of the same reading.
 */
const UNFINISHED = new Set(["failed", "cancelled", "incomplete", "budget_exceeded"]);
const TO_BE_CONTINUED = "requires_continuation";

/**
 * The audio of a streamed reading. A stream that says it ended unfinished
 * fails as a whole, as an LlmFailure, even when some audio came first: playing
 * that audio would say part of the line, and the examiner says only whole lines
 * that passed the guards (docs/DECISIONS.md D-005). An error event is the API's
 * error, not the model's answer (docs/HARNESS_SPEC.md section 8), so it is
 * thrown as an Error with the API's code. Whether it is worth sending again is
 * for the voice layer to decide. The last completed event decides: a reading
 * that still needed continuing when the stream closed, because the SDK did not
 * carry it on, is unfinished too. A stream that stops with no completed event
 * is not caught here: `ended` records how each stream ended, so a sample run
 * shows what the API sends, and the speech route refuses any reading that did
 * not end `completed` (`answerSpeak` in web/lib/voice-wire.ts). Exported for its tests.
 */
export async function collectSpeech(
  events: AsyncIterable<Interactions.InteractionSSEEvent>,
  model: string,
  started: number,
  now: () => number = () => performance.now(),
): Promise<Speech> {
  const chunks: Buffer[] = [];
  let firstAudioMs: number | null = null;
  let ended: string | null = null;
  const failure = (why: string) => new LlmFailure(firstAudioMs === null ? "empty" : "truncated", `${model} ${why}`, model, undefined);
  for await (const event of events) {
    if (event.event_type === "error") {
      const { code, message } = event.error ?? {};
      throw Object.assign(new Error(`${model} stream error${code ? ` ${code}` : ""}: ${message ?? "no message"}`), { name: "SpeechStreamError", code });
    }
    if (event.event_type === "interaction.status_update" && UNFINISHED.has(event.status)) throw failure(`ended ${event.status}`);
    if (event.event_type === "interaction.completed") {
      ended = event.interaction.status;
      if (UNFINISHED.has(ended)) throw failure(`ended ${ended}`);
    }
    if (event.event_type !== "step.delta" || event.delta.type !== "audio" || !event.delta.data) continue;
    firstAudioMs ??= now() - started;
    chunks.push(Buffer.from(event.delta.data, "base64"));
  }
  if (ended === TO_BE_CONTINUED) throw failure(`ended ${ended}`);
  if (firstAudioMs === null) throw failure("returned no audio");
  return { model, pcm: Buffer.concat(chunks), sampleRate: SPEECH_SAMPLE_RATE, firstAudioMs, totalMs: now() - started, ended };
}

/** A short-lived key that lets a browser open one live connection, and when it stops working. */
export interface LiveKey {
  name: string;
  expiresAt: string;
}

/** How long a browser has to open its connection with a key, and how long the connection can then last. */
export const LIVE_KEY_OPEN_MS = 60_000;
/** One learner turn at most: the transcription model ends a connection after 10 minutes. */
export const LIVE_KEY_LAST_MS = 11 * 60_000;

/**
 * What a short-lived key for hearing is asked for: one connection, opened
 * within a minute, to the live transcription model with its settings locked.
 * A key that leaks from the page cannot be used for any other model, any other
 * setting, or a second connection. Exported for its tests.
 */
export function hearingKeyRequest(model: string, now: Date): CreateAuthTokenParameters {
  return {
    config: {
      uses: 1,
      newSessionExpireTime: new Date(now.getTime() + LIVE_KEY_OPEN_MS).toISOString(),
      expireTime: new Date(now.getTime() + LIVE_KEY_LAST_MS).toISOString(),
      liveConnectConstraints: {
        model,
        config: {
          responseModalities: [Modality.TEXT],
          inputAudioTranscription: { languageCodes: [...TRANSCRIBE_LANGUAGES], mode: AudioTranscriptionConfigMode[TRANSCRIBE_MODE] },
        },
      },
    },
  };
}

let liveShared: GoogleGenAI | undefined;

/** The client that makes keys for live connections. The SDK finds the owner's key, as for `client()`. */
function liveClient(): GoogleGenAI {
  liveShared ??= new GoogleGenAI({ vertexai: false, apiVersion: LIVE_API_VERSION });
  return liveShared;
}

/**
 * A short-lived key for one live transcription connection (docs/DECISIONS.md
 * D-026). The browser connects with it directly, so the owner's own key never
 * leaves the server. Making a key calls no model; whether it is billed was not
 * checked. What is heard on the connection is billed.
 */
export async function liveKey(model: string): Promise<LiveKey> {
  const now = new Date();
  const request = hearingKeyRequest(model, now);
  const token = await liveClient().authTokens.create(request);
  if (!token.name) throw new Error(`${model}: the API made no key`);
  return { name: token.name, expiresAt: request.config?.expireTime ?? "" };
}
