import assert from "node:assert/strict";
import { test } from "node:test";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { LlmFailure } from "../src/harness/failure.ts";
import { structuredResult } from "../src/harness/llm.ts";
import { ObservationSchema, neutralObservation } from "../src/harness/observation.ts";

// What the harness makes of a structured response, on made-up responses. No request is sent.

const USAGE = { input_tokens: 900, output_tokens: 40 };
const format = zodOutputFormat(ObservationSchema);
const reply = (text: string, stop_reason: string | null = "end_turn") => ({
  model: "stub-model",
  stop_reason,
  usage: USAGE,
  content: [{ type: "text", text }],
});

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
  const error = failure(() => structuredResult(reply(cut, "max_tokens"), format, 0));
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
  assert.equal(failure(() => structuredResult(reply("", "refusal"), format, 0)).failure_class, "refusal");
  assert.equal(failure(() => structuredResult({ ...reply(""), content: [{ type: "thinking" }] }, format, 0)).failure_class, "empty");
});
