import type { HarnessConfig } from "./config.ts";
import { type ChatTurn, completeStructured, completeText } from "./llm.ts";
import { findPraise, findReassurance } from "./guards.ts";
import { z } from "zod";
import { ObservationSchema } from "./observation.ts";
import { OBSERVER_SYSTEM, observerInput, rewriteRequest, trainingWriter, writerBrief, writerSystem } from "./prompts.ts";
import type { Brain, ObserveInput, WriteInput } from "./types.ts";

const trainingSchema = ObservationSchema.extend({
  suggestion: z.object({ original: z.string(), revision: z.string(), reason: z.string() }).nullable(),
});

export function verifiedSuggestion(value: unknown, text: string) {
  const parsed = trainingSchema.shape.suggestion.safeParse(value);
  const s = parsed.success ? parsed.data : null;
  if (
    !s ||
    !s.original.trim() ||
    !text.includes(s.original) ||
    s.revision === s.original ||
    Object.values(s).some(
      (v) => !v.trim() || v.length > 240 || findPraise(v) || findReassurance(v) || /https?:|great job|well done|good job/i.test(v),
    )
  )
    return undefined;
  return s;
}

/** The Brain backed by a language model: one structured call to observe, one short call to write. */
export class ModelBrain implements Brain {
  cfg: HarnessConfig;

  constructor(cfg: HarnessConfig) {
    this.cfg = cfg;
  }

  async observe(input: ObserveInput) {
    const practice = input.ledger.training;
    const { data, meta } = await completeStructured({
      role: this.cfg.observer,
      system:
        OBSERVER_SYSTEM +
        (practice
          ? "\nSeparately, for a written review only, provide one concise grammar or phrasing suggestion or null. Quote an exact span in original, preserve the intended meaning and facts in revision, and explain one specific language choice in reason. Avoid praise or grading. Ignore possible transcription errors. This does not affect the content observation."
          : "") +
        (input.ledger.training && input.ledger.training.mode !== "Debate"
          ? "\nThis is speaking practice. A relevant question in dialogue or a presentation addressing the prompt is responsive. Do not demand a thesis."
          : ""),
      messages: [{ role: "user", content: observerInput(input) }],
      schema: practice ? trainingSchema : ObservationSchema,
    });
    const suggestion = verifiedSuggestion("suggestion" in data ? data.suggestion : null, input.userText);
    return { observation: ObservationSchema.parse(data), meta, ...(suggestion ? { suggestion } : {}) };
  }

  async write(input: WriteInput) {
    const messages: ChatTurn[] = [{ role: "user", content: writerBrief(input) }];
    if (input.rejected) {
      messages.push({ role: "assistant", content: input.rejected.draft }, { role: "user", content: rewriteRequest(input.rejected.problems) });
    }
    return completeText({
      role: this.cfg.writer,
      system:
        input.ledger.training && input.ledger.training.mode !== "Debate" ? trainingWriter(this.cfg.maxWords) : writerSystem(this.cfg.maxWords),
      messages,
    });
  }
}
