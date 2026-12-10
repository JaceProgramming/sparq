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

/** No answer came back at all: the fetch under the SDK failed before any status. */
export function unreachable(error: unknown): boolean {
  return error instanceof TypeError && /fetch failed/i.test(error.message);
}

/** The SDK gave up waiting: it aborts an attempt after `timeoutMs` and throws the abort. */
export function timedOut(error: unknown): boolean {
  return error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
}

/** The HTTP status an API error carries. Read off the error, so that this file need not load the SDK. */
export function apiStatus(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}

/**
 * Whether the same call, sent again, can succeed: the API could not be reached,
 * did not answer in time, was rate limited, or had trouble of its own. A
 * missing or refused key, a request the API rejects and a fault in this code
 * fail the same way every time. The terminal session and the brain's server
 * route both decide with this.
 */
export function passingFault(error: unknown): boolean {
  if (unreachable(error) || timedOut(error)) return true;
  const status = apiStatus(error);
  return status !== undefined && (status === 408 || status === 429 || status >= 500);
}
