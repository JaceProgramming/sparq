import type { HarnessConfig } from "./config.ts";
import { type ChatTurn, completeStructured, completeText } from "./llm.ts";
import { ObservationSchema } from "./observation.ts";
import { OBSERVER_SYSTEM, observerInput, rewriteRequest, writerBrief, writerSystem } from "./prompts.ts";
import type { Brain, ObserveInput, WriteInput } from "./types.ts";

/** The Brain backed by a language model: one structured call to observe, one short call to write. */
export class ModelBrain implements Brain {
  cfg: HarnessConfig;

  constructor(cfg: HarnessConfig) {
    this.cfg = cfg;
  }

  async observe(input: ObserveInput) {
    const { data, meta } = await completeStructured({
      role: this.cfg.observer,
      system: OBSERVER_SYSTEM,
      messages: [{ role: "user", content: observerInput(input) }],
      schema: ObservationSchema,
    });
    return { observation: data, meta };
  }

  async write(input: WriteInput) {
    const messages: ChatTurn[] = [{ role: "user", content: writerBrief(input) }];
    if (input.rejected) {
      messages.push(
        { role: "assistant", content: input.rejected.draft },
        { role: "user", content: rewriteRequest(input.rejected.problems) },
      );
    }
    return completeText({ role: this.cfg.writer, system: writerSystem(this.cfg.maxWords), messages });
  }
}
