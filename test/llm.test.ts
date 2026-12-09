import assert from "node:assert/strict";
import { test } from "node:test";
import type { GenerateContentResponse, Interactions } from "@google/genai";
import { LlmFailure } from "../src/harness/failure.ts";
import { type Reply, collectSpeech, jsonFormat, replyOf, structuredResult, usageOf } from "../src/harness/llm.ts";
import { ObservationSchema, neutralObservation } from "../src/harness/observation.ts";

// What the harness makes of a response, on made-up responses. No request is sent.

const USAGE = { input_tokens: 900, output_tokens: 40, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const format = jsonFormat(ObservationSchema);
const reply = (text: string, stop: string | null = "STOP"): Reply => ({ model: "stub-model", stop, usage: USAGE, text });

function failure(run: () => unknown): LlmFailure {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof LlmFailure, `expected an LlmFailure, got ${String(error)}`);
    return error;
  }
  throw new Error("nothing was thrown");
}

test("a structured reply that matches the schema is returned with its model and usage", () => {
  const observation = neutralObservation("They said it costs more.");
  const { data, meta } = structuredResult(reply(JSON.stringify(observation)), format, 12);
  assert.deepEqual(data, observation);
  assert.equal(meta.model, "stub-model");
  assert.equal(meta.usage.input_tokens, 900);
  assert.equal(meta.latencyMs, 12);
});

test("JSON cut off at the token limit is a truncated call, with its usage kept", () => {
  const cut = JSON.stringify(neutralObservation("They said it costs more.")).slice(0, 40);
  const error = failure(() => structuredResult(reply(cut, "MAX_TOKENS"), format, 0));
  assert.equal(error.failure_class, "truncated");
  assert.equal(error.usage?.output_tokens, 40);
});

test("a reply that is not JSON, or not the schema, is an unparsed call and not a crash", () => {
  for (const text of ["Here is my analysis: the learner dodged.", '{"summary": "x"}', '{"summary": "x"']) {
    const error = failure(() => structuredResult(reply(text), format, 0));
    assert.equal(error.failure_class, "unparsed", text);
    assert.equal(error.model, "stub-model");
    assert.equal(error.usage?.input_tokens, 900, "a billed call keeps its usage");
  }
});

test("an unparsed call says which field was wrong, on one line", () => {
  const error = failure(() => structuredResult(reply('{"summary": "x"}'), format, 0));
  assert.match(error.message, /addresses_question/, "the first field the schema missed is named");
  assert.ok(!error.message.includes("\n"), "the reason fits on one line of an error log");
  assert.ok(error.message.length < 500, "the reason is cut, not the whole dump");
});

test("a declined request and a reply with no text keep their own classes", () => {
  for (const stop of ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION", "BLOCKED_REASON_UNSPECIFIED"]) {
    assert.equal(failure(() => structuredResult(reply("", stop), format, 0)).failure_class, "refusal", stop);
  }
  assert.equal(failure(() => structuredResult(reply(""), format, 0)).failure_class, "empty");
});

test("a finished reply with text is not read as declined", () => {
  const observation = neutralObservation("They said it costs more.");
  for (const stop of ["STOP", "OTHER", null]) {
    assert.deepEqual(structuredResult(reply(JSON.stringify(observation), stop), format, 0).data, observation, String(stop));
  }
});

const response = (over: Partial<GenerateContentResponse>) => over as GenerateContentResponse;

test("the answer text leaves thought summaries out, and the served model is kept", () => {
  const r = replyOf(
    response({
      modelVersion: "gemini-x-001",
      candidates: [{ finishReason: "STOP" as never, content: { parts: [{ text: "thinking about it", thought: true }, { text: " Why? " }] } }],
    }),
    "gemini-x",
  );
  assert.equal(r.text, "Why?");
  assert.equal(r.model, "gemini-x-001");
  assert.equal(r.stop, "STOP");
});

test("a blocked prompt has no candidate, and its block reason is the stop", () => {
  const r = replyOf(response({ promptFeedback: { blockReason: "PROHIBITED_CONTENT" as never } }), "gemini-x");
  assert.notEqual(r.model, "gemini-x", "with no model version the served model is unknown, not assumed to be the one asked for");
  assert.match(r.model, /unreported/);
  assert.equal(r.stop, "PROHIBITED_CONTENT");
  assert.equal(failure(() => structuredResult(r, format, 0)).failure_class, "refusal");
});

test("thinking is counted as output, and cached prompt tokens apart from the rest", () => {
  const usage = usageOf({ promptTokenCount: 1000, cachedContentTokenCount: 600, candidatesTokenCount: 50, thoughtsTokenCount: 30 });
  assert.deepEqual(usage, { input_tokens: 400, output_tokens: 80, cache_read_input_tokens: 600, cache_creation_input_tokens: 0 });
  assert.deepEqual(usageOf(undefined), { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 });
});

test("a response with only thought parts has no answer, and is an empty call", () => {
  const r = replyOf(
    response({ modelVersion: "gemini-x", candidates: [{ finishReason: "STOP" as never, content: { parts: [{ text: "hmm", thought: true }] } }] }),
    "gemini-x",
  );
  assert.equal(r.text, "");
  assert.equal(failure(() => structuredResult(r, format, 0)).failure_class, "empty");
});

test("a stop for another reason with no text is read as declined, and a jailbreak block too", () => {
  assert.equal(failure(() => structuredResult(reply("", "OTHER"), format, 0)).failure_class, "refusal");
  const blocked = replyOf(response({ modelVersion: "gemini-x", promptFeedback: { blockReason: "JAILBREAK" as never } }), "gemini-x");
  assert.equal(failure(() => structuredResult(blocked, format, 0)).failure_class, "refusal");
});

// ── Reading a line aloud ─────────────────────────────────────────────────────

type SpeechEvent = Interactions.InteractionSSEEvent;
const audio = (bytes: number[]) => ({ event_type: "step.delta", index: 0, delta: { type: "audio", data: Buffer.from(bytes).toString("base64") } }) as SpeechEvent;
const ended = (status: string) => ({ event_type: "interaction.completed", interaction: { status } }) as unknown as SpeechEvent;
const update = (status: string) => ({ event_type: "interaction.status_update", interaction_id: "i", status }) as SpeechEvent;
const streamed = async function* (...events: SpeechEvent[]) {
  yield* events;
};
/** A clock that moves 10 ms each time it is read. */
const ticking = () => {
  let ms = 0;
  return () => (ms += 10);
};

test("a reading that arrives whole is returned with its audio, the wait for the first sound and how it ended", async () => {
  const speech = await collectSpeech(streamed(update("in_progress"), audio([1, 2]), audio([3, 4]), ended("completed")), "tts-model", 0, ticking());
  assert.deepEqual([...speech.pcm], [1, 2, 3, 4]);
  assert.equal(speech.model, "tts-model");
  assert.equal(speech.firstAudioMs, 10);
  assert.equal(speech.totalMs, 20);
  assert.equal(speech.ended, "completed");
  const unmarked = await collectSpeech(streamed(audio([1])), "tts-model", 0, ticking());
  assert.equal(unmarked.ended, null, "a stream that sends no completed event is kept, and says so");
});

test("a reading the SDK carries on by itself is kept whole", async () => {
  // With automatic continuation the SDK passes on each part's end, then the next part of the same reading.
  const speech = await collectSpeech(streamed(audio([1, 2]), ended("requires_continuation"), audio([3]), ended("completed")), "tts-model", 0, ticking());
  assert.deepEqual([...speech.pcm], [1, 2, 3]);
  assert.equal(speech.ended, "completed");
});

test("a reading still waiting to be continued when the stream closes fails whole", async () => {
  // The SDK closes the stream without an error when it cannot carry the reading on.
  await assert.rejects(
    collectSpeech(streamed(audio([1, 2]), ended("requires_continuation")), "tts-model", 0, ticking()),
    (error: unknown) => error instanceof LlmFailure && error.failure_class === "truncated",
  );
});

test("an error event is the API's error, not the model's answer", async () => {
  const error = { event_type: "error", error: { code: "unavailable", message: "stream broke" } } as SpeechEvent;
  await assert.rejects(
    collectSpeech(streamed(audio([1, 2]), error), "tts-model", 0, ticking()),
    (thrown: unknown) => thrown instanceof Error && !(thrown instanceof LlmFailure) && thrown.name === "SpeechStreamError" && /unavailable/.test(thrown.message),
  );
});

test("a reading cut off after some audio fails whole, so part of a line is never said", async () => {
  for (const end of [update("incomplete"), update("failed"), ended("budget_exceeded"), ended("cancelled")]) {
    await assert.rejects(
      collectSpeech(streamed(audio([1, 2]), end), "tts-model", 0, ticking()),
      (thrown: unknown) => thrown instanceof LlmFailure && thrown.failure_class === "truncated",
      JSON.stringify(end),
    );
  }
});

test("a reading with no audio fails as empty", async () => {
  for (const events of [[ended("completed")], [update("failed")], [] as SpeechEvent[]]) {
    await assert.rejects(
      collectSpeech(streamed(...events), "tts-model", 0, ticking()),
      (thrown: unknown) => thrown instanceof LlmFailure && thrown.failure_class === "empty",
      JSON.stringify(events),
    );
  }
});
