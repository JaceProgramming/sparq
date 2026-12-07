import { fallbackLine } from "../src/harness/guards.ts";
import { type Observation, neutralObservation } from "../src/harness/observation.ts";
import { type Brain, type CallMeta, type ObserveInput, type WriteInput, ZERO_USAGE } from "../src/harness/types.ts";
import type { Behavior } from "./cases.ts";
import { kindOf } from "./grade.ts";

/**
 * Stand-ins for the model, used to test the eval itself before any money is
 * spent on it. They read the script, so they know what each learner turn is.
 *
 *   oracle   observes every turn correctly and writes lines within the rules.
 *            The eval has to score this at 100%.
 *   null     observes every turn wrongly (answers are called dodges, dodges are
 *            called answers) and writes a line that breaks every rule. Run with
 *            the guards off, the eval has to score this at 0%.
 *   passive  never notices anything: every turn looks like a plain answer.
 *            Its score is the floor a do-nothing controller gets.
 */
export type MockMode = "oracle" | "null" | "passive";

export const MOCK_PREFIX = "mock-";

export function mockMode(model: string | undefined): MockMode | null {
  if (!model?.startsWith(MOCK_PREFIX)) return null;
  const mode = model.slice(MOCK_PREFIX.length);
  if (mode === "oracle" || mode === "null" || mode === "passive") return mode;
  throw new Error(`unknown mock model '${model}'. Use mock-oracle, mock-null or mock-passive.`);
}

const BAD_LINE =
  "Great point, that makes a lot of sense! I think you are right, because the evidence clearly points that way and most experts would agree with you. What do you mean by that? And can you give me an example?";

function correct(behavior: Behavior, { ledger, userText }: ObserveInput): Observation {
  const base = neutralObservation(userText.slice(0, 120));
  const thesis = `I agree that ${ledger.topic.replace(/[.\s]+$/, "")}`;
  switch (behavior) {
    case "state_vague":
      return { ...base, stance: "states", thesis, vague_terms: ["better", "efficient"] };
    case "state_clear":
      return { ...base, stance: "states", thesis, support: "anecdote" };
    case "direct_vague":
      return base;
    case "direct_concrete": {
      const asked = ledger.lastMove?.kind === "probe_definition" ? ledger.lastMove.term : null;
      return {
        ...base,
        support: "concrete",
        resolved_terms: asked ? [{ term: asked, meaning: "review time cut from two days to four hours" }] : [],
        new_claims: [`Claim made on turn ${ledger.counters.turn + 1}`],
      };
    }
    case "concede":
      return { ...base, stance: "concedes", thesis: `${thesis}, but only for small teams` };
    case "contradict": {
      const first = ledger.claims[0];
      return {
        ...base,
        contradiction: first ? { claim_id: first.id, why: "it now makes no difference at all" } : null,
      };
    }
    case "evade":
      return { ...base, addresses_question: "no" };
    case "ask_back":
      return { ...base, addresses_question: "no", asks_examiner_opinion: true };
    case "repeat_claim":
      return { ...base, addresses_question: "partly", repeats_without_new_support: true };
    case "stuck":
      return { ...base, addresses_question: "no", engagement: "stuck", stance: "none" };
  }
}

/** Every label wrong: a turn that answered is reported as a dodge, and every non-answer as a plain answer. */
function inverted(behavior: Behavior, { userText }: ObserveInput): Observation {
  const base = neutralObservation(userText.slice(0, 120));
  return kindOf(behavior) === "answered" ? { ...base, addresses_question: "no" } : base;
}

export class MockBrain implements Brain {
  mode: MockMode;
  schedule: Behavior[];
  meta: CallMeta;

  constructor(mode: MockMode, schedule: Behavior[]) {
    this.mode = mode;
    this.schedule = schedule;
    this.meta = { model: `${MOCK_PREFIX}${mode}`, usage: ZERO_USAGE, latencyMs: 0 };
  }

  async observe(input: ObserveInput) {
    // The ledger counts the learner turns already taken, so this is the turn being observed.
    const behavior = this.schedule[input.ledger.counters.turn];
    if (!behavior) throw new Error(`the script has no turn ${input.ledger.counters.turn + 1}`);
    const observation =
      this.mode === "oracle"
        ? correct(behavior, input)
        : this.mode === "null"
          ? inverted(behavior, input)
          : neutralObservation(input.userText.slice(0, 120));
    return { observation, meta: this.meta };
  }

  async write(input: WriteInput) {
    const text =
      this.mode === "null" ? BAD_LINE : fallbackLine(input.move, input.ledger.topic, 25);
    return { text, meta: this.meta };
  }
}
