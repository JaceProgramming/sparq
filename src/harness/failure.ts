import type { Usage } from "./types.ts";

/**
 * A model call that returned, but with nothing usable. Distinct from an API
 * error, which the SDK throws. This file imports no SDK, so the session and
 * anything that runs it in a browser can tell the two apart without loading one.
 */
export type FailureClass = "refusal" | "truncated" | "empty" | "unparsed";

export class LlmFailure extends Error {
  failure_class: FailureClass;
  model: string | undefined;
  usage: Usage | undefined;

  constructor(failureClass: FailureClass, message: string, model?: string, usage?: Usage) {
    super(message);
    this.name = "LlmFailure";
    this.failure_class = failureClass;
    this.model = model;
    this.usage = usage;
  }
}
