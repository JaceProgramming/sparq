import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import type { RoleModel } from "./config.ts";
import type { CallMeta, Usage } from "./types.ts";

/** A call that returned, but with nothing usable. Distinct from an API error, which the SDK throws. */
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
  // A response can begin with thinking blocks, so read text blocks by type.
  const text = message.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("")
    .trim();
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
  const message = req.fallback
    ? await client().beta.messages.parse(
        {
          ...base,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          output_config: { effort: req.role.effort, format: betaZodOutputFormat(req.schema) },
        },
        { timeout: req.role.timeoutMs },
      )
    : await client().messages.parse(
        { ...base, output_config: { effort: req.role.effort, format: zodOutputFormat(req.schema) } },
        { timeout: req.role.timeoutMs },
      );
  const meta: CallMeta = {
    model: message.model,
    usage: usageOf(message.usage),
    latencyMs: performance.now() - started,
  };
  assertUsable(message.stop_reason, meta);
  if (message.parsed_output == null) {
    throw new LlmFailure("unparsed", `${meta.model} returned output that did not match the schema`, meta.model, meta.usage);
  }
  return { data: message.parsed_output as z.infer<S>, meta };
}
