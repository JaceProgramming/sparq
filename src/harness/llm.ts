import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import type { RoleModel } from "./config.ts";
import { LlmFailure } from "./failure.ts";
import type { CallMeta, Usage } from "./types.ts";

export { type FailureClass, LlmFailure } from "./failure.ts";

/** Plain text turns: valid for both the stable and the beta Messages endpoints. */
export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

interface Request {
  role: RoleModel;
  system: string;
  messages: ChatTurn[];
}

let shared: Anthropic | undefined;

/** One client for the process. Credentials resolve from the environment or an `ant auth login` profile. */
export function client(): Anthropic {
  shared ??= new Anthropic();
  return shared;
}

function usageOf(u: {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}): Usage {
  return {
    input_tokens: u.input_tokens,
    output_tokens: u.output_tokens,
    cache_read_input_tokens: u.cache_read_input_tokens ?? 0,
    cache_creation_input_tokens: u.cache_creation_input_tokens ?? 0,
  };
}

function assertUsable(stopReason: string | null, meta: CallMeta): void {
  if (stopReason === "refusal") {
    throw new LlmFailure("refusal", `${meta.model} declined the request`, meta.model, meta.usage);
  }
  if (stopReason === "max_tokens") {
    throw new LlmFailure("truncated", `${meta.model} hit max_tokens before finishing`, meta.model, meta.usage);
  }
}

/** The parts of a response the harness reads. Both the stable and the beta message types fit it. */
interface Reply {
  model: string;
  stop_reason: string | null;
  usage: Parameters<typeof usageOf>[0];
  content: { type: string; text?: string }[];
}

/** The text of a response. It can begin with thinking blocks, so text blocks are read by type. */
function textOf(reply: Reply): string {
  return reply.content
    .map((block) => (block.type === "text" ? (block.text ?? "") : ""))
    .join("")
    .trim();
}

/**
 * Turn a structured response into data, or into the LlmFailure that says what
 * was wrong with it. The stop reason is read before the text, so JSON that was
 * cut off at the token limit is "truncated" and not a parse error, and a reply
 * that does not parse keeps the model and the usage it was billed for.
 */
export function structuredResult<T>(reply: Reply, format: { parse(content: string): T }, latencyMs: number): { data: T; meta: CallMeta } {
  const meta: CallMeta = { model: reply.model, usage: usageOf(reply.usage), latencyMs };
  assertUsable(reply.stop_reason, meta);
  const text = textOf(reply);
  if (!text) throw new LlmFailure("empty", `${meta.model} returned no text`, meta.model, meta.usage);
  try {
    return { data: format.parse(text), meta };
  } catch (error) {
    // Only the parse is inside this try. A request that failed never gets here, so an API error keeps its own type.
    // A schema mismatch arrives as many lines of JSON. One line, cut short, still names the first field that was wrong.
    const why = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").slice(0, 300);
    throw new LlmFailure("unparsed", `${meta.model} returned output that did not match the schema: ${why}`, meta.model, meta.usage);
  }
}

function thinkingParam(role: RoleModel): { thinking: { type: "disabled" } | { type: "adaptive" } } {
  return { thinking: { type: role.thinking } };
}

export async function completeText(req: Request): Promise<{ text: string; meta: CallMeta }> {
  const started = performance.now();
  const message = await client().messages.create(
    {
      model: req.role.model,
      max_tokens: req.role.maxTokens,
      system: req.system,
      messages: req.messages,
      output_config: { effort: req.role.effort },
      ...thinkingParam(req.role),
    },
    { timeout: req.role.timeoutMs },
  );
  const meta: CallMeta = {
    model: message.model,
    usage: usageOf(message.usage),
    latencyMs: performance.now() - started,
  };
  assertUsable(message.stop_reason, meta);
  const text = textOf(message);
  if (!text) throw new LlmFailure("empty", `${meta.model} returned no text`, meta.model, meta.usage);
  return { text, meta };
}

export async function completeStructured<S extends z.ZodType>(
  req: Request & {
    schema: S;
    /**
     * Retry a declined request on the fallback model inside the same call
     * (server-side fallback, beta). For Claude Sonnet 5.5; Claude Haiku 5.5 has no
     * server-side fallback, so leave it off there.
     */
    fallback?: boolean;
  },
): Promise<{ data: z.infer<S>; meta: CallMeta }> {
  const started = performance.now();
  const base = {
    model: req.role.model,
    max_tokens: req.role.maxTokens,
    system: req.system,
    messages: req.messages,
    ...thinkingParam(req.role),
  };
  // `create`, not the SDK's `parse`: that helper throws its own error on output it cannot read, before
  // the stop reason or the usage can be looked at. The same format object does the parsing below.
  if (req.fallback) {
    const format = betaZodOutputFormat(req.schema);
    const message = await client().beta.messages.create(
      {
        ...base,
        // The SDK's `parse` added the structured-outputs beta by itself; `create` does not, so it is named here.
        betas: ["server-side-fallback-2026-07-01", "structured-outputs-2025-12-15"],
        fallbacks: "default",
        output_config: { effort: req.role.effort, format },
      },
      { timeout: req.role.timeoutMs },
    );
    return structuredResult<z.infer<S>>(message, format, performance.now() - started);
  }
  const format = zodOutputFormat(req.schema);
  const message = await client().messages.create(
    { ...base, output_config: { effort: req.role.effort, format } },
    { timeout: req.role.timeoutMs },
  );
  return structuredResult<z.infer<S>>(message, format, performance.now() - started);
}
