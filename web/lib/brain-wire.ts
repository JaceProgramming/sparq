import { apiStatus, type FailureClass, LlmFailure, passingFault } from "../../src/harness/failure.ts";
import type { Brain, CallMeta, ObserveInput, Suggestion, Usage, WriteInput } from "../../src/harness/types.ts";
import type { Observation } from "../../src/harness/observation.ts";

/**
 * What the browser and the brain's server route say to each other
 * (docs/DECISIONS.md D-026). The session stays in the browser; only the two
 * model calls cross. Nothing here loads the SDK, so both sides can import it.
 */

export const BRAIN_PATH = "/api/brain";

export type BrainRequest = { call: "observe"; input: ObserveInput } | { call: "write"; input: WriteInput };

/**
 * A reply that crossed. `llm` is a call that came back with nothing usable: the
 * session handles it itself (a neutral reading, a fixed line). `error` is a
 * call that did not happen or did not finish: the screen decides whether the
 * turn can be sent again.
 */
export type BrainReply =
  | { ok: true; call: "observe"; result: { observation: Observation; suggestion?: Suggestion; meta: CallMeta } }
  | { ok: true; call: "write"; result: { text: string; meta: CallMeta } }
  | { ok: false; llm: { failure_class: FailureClass; message: string; model?: string; usage?: Usage } }
  | { ok: false; error: { retryable: boolean; message: string } };

/** The names this computer goes by. The live server listens on it alone (package.json, web:live). */
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * Why a request comes from a page of another site, or is addressed to this
 * computer under another name, or null when neither. Each call the route makes
 * is paid for with the owner's key, and any page open in the owner's browser
 * can send a request to 127.0.0.1. A browser says which site a request comes
 * from, and it sends another site's JSON only after asking first; Next answers
 * that asking without allowing other sites, so the browser stops there. The
 * host is checked so that a name made to point at this computer cannot pass
 * for it. A program on this computer that sends no browser headers is not
 * refused: it already runs with the owner's environment and key.
 */
export function foreignRequest(headers: Headers): string | null {
  const host = headers.get("host") ?? "";
  if (!LOOPBACK.has(host.replace(/:\d+$/, ""))) return "the request is not addressed to this computer";
  const site = headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return "the request comes from another site";
  const origin = headers.get("origin");
  if (origin !== null) {
    let from = "";
    try {
      from = new URL(origin).host;
    } catch {
      // Not a URL, so not this page.
    }
    if (from !== host) return "the request comes from another site";
  }
  if (!(headers.get("content-type") ?? "").toLowerCase().match(/^application\/json(?:\s*;|$)/)) return "the body is not sent as JSON";
  return null;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The request a body holds, or why it holds none. Only the shape the route
 * acts on is checked: the session that sent the input is this app's own, run
 * by the one person this server serves (D-026, D-002).
 */
export function readRequest(body: unknown): BrainRequest | string {
  if (!isObject(body)) return "the body is not an object";
  const { call, input } = body;
  if (call !== "observe" && call !== "write") return "call is neither observe nor write";
  if (!isObject(input) || !isObject(input.ledger) || !Array.isArray(input.recent)) return "input is not a brain call's input";
  const ledger = input.ledger;
  const bounded = (v: unknown, max: number) => typeof v === "string" && v.length <= max;
  if (
    !bounded(ledger.topic, 160) ||
    !Array.isArray(ledger.claims) ||
    !Array.isArray(ledger.definitions) ||
    !Array.isArray(ledger.thesisHistory) ||
    !isObject(ledger.counters) ||
    !Number.isInteger(ledger.counters.turn) ||
    Number(ledger.counters.turn) < 0 ||
    Number(ledger.counters.turn) > 16 ||
    input.recent.length > 4 ||
    input.recent.some((row) => !isObject(row) || !bounded(row.text, 12000) || !["examiner", "learner"].includes(String(row.speaker))) ||
    (input.userText !== null && !bounded(input.userText, 12000))
  )
    return "invalid call data";
  if (ledger.training !== undefined) {
    const plan = ledger.training;
    if (
      !isObject(plan) ||
      !["Conversation", "Simulation", "Speech", "Level Test", "Debate"].includes(String(plan.mode)) ||
      !["Guided", "Standard", "Challenge"].includes(String(plan.difficulty)) ||
      plan.source !== "live" ||
      ![0, 1, 1.5, 3, 5].includes(Number(plan.minutes)) ||
      (plan.audience !== undefined && !bounded(plan.audience, 70)) ||
      (plan.focus !== undefined && !bounded(plan.focus, 200))
    )
      return "invalid training";
  }
  if (call === "observe") {
    if (typeof input.userText !== "string") return "an observe call needs the learner's text";
    return { call, input: input as unknown as ObserveInput };
  }
  if (!isObject(input.move) || typeof input.move.kind !== "string") return "a write call needs a move";
  if (
    ![
      "lock_claim",
      "probe_definition",
      "drill_assumption",
      "stress_counterexample",
      "stress_contradiction",
      "request_synthesis",
      "redirect",
      "deflect",
      "simplify",
      "scaffold",
      "close",
      "open",
      "follow_up",
    ].includes(input.move.kind)
  )
    return "invalid move";
  if (input.move.kind === "follow_up" && !bounded(input.move.prompt, 240)) return "invalid follow-up";
  return { call, input: input as unknown as WriteInput };
}

/**
 * What the route sends back for a call that failed. A call that came back with
 * nothing usable crosses as itself, so the session in the browser handles it
 * as it would on the server. Any other failure says whether sending the same
 * turn again can help. `unwrap` in remote-brain.ts reads it on the other side.
 */
export function failureReply(error: unknown): { status: number; body: Extract<BrainReply, { ok: false }> } {
  if (error instanceof LlmFailure) {
    const { failure_class, model, usage } = error;
    const message = "No usable model output.";
    return { status: 200, body: { ok: false, llm: { failure_class, message, model, usage } } };
  }
  const message = "The examiner could not complete this request.";
  return { status: 502, body: { ok: false, error: { retryable: passingFault(error), message } } };
}

/**
 * The route's answer to one request, once the route has found that its server
 * was started to call the model. `brain` makes the brain when a call first
 * needs it, so a brain that cannot be made fails the way a call does. `log`
 * gets one line for each call: the model, the tokens and the time, or how the
 * call failed, with the tokens a reply that could not be used still cost.
 * Never the learner's words.
 */
export async function answerCall(request: Request, brain: () => Brain, log: (line: string) => void): Promise<Response> {
  const reply = (body: BrainReply, status = 200) => Response.json(body, { status });
  const foreign = foreignRequest(request.headers);
  if (foreign !== null) return reply({ ok: false, error: { retryable: false, message: foreign } }, 403);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return reply({ ok: false, error: { retryable: false, message: "The body is not JSON." } }, 400);
  }
  const asked = readRequest(body);
  if (typeof asked === "string") return reply({ ok: false, error: { retryable: false, message: asked } }, 400);

  const tokens = (usage: Usage) => `in ${usage.input_tokens + usage.cache_read_input_tokens} out ${usage.output_tokens}`;
  const cost = ({ model, usage, latencyMs }: CallMeta) => `[brain] ${asked.call} ${model} ${tokens(usage)} ${Math.round(latencyMs)} ms`;
  try {
    if (asked.call === "observe") {
      const result = await brain().observe(asked.input);
      log(cost(result.meta));
      return reply({ ok: true, call: "observe", result });
    }
    const result = await brain().write(asked.input);
    log(cost(result.meta));
    return reply({ ok: true, call: "write", result });
  } catch (error) {
    const { status, body: failed } = failureReply(error);
    if ("llm" in failed) {
      const { model, failure_class, usage } = failed.llm;
      log(`[brain] ${asked.call} ${model ?? "unknown model"} ${failure_class}${usage ? ` ${tokens(usage)}` : ""}`);
    } else {
      const name = error instanceof Error && error.name === "ApiError" ? "ApiError" : "Error";
      const again = failed.error.retryable ? ", can be sent again" : "";
      log(`[brain] ${asked.call} failed: ${name} ${apiStatus(error) ?? "no status"}${again}.`);
    }
    return reply(failed, status);
  }
}
