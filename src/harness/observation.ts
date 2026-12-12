import { z } from "zod";

/**
 * What the observer reports about one learner turn. The reducer turns these
 * facts into the next move with plain code, so every field here is something a
 * transition rule reads. Field meanings are spelled out in OBSERVER_SYSTEM.
 */
export const ObservationSchema = z.object({
  summary: z.string().describe("One neutral sentence: what the learner said this turn."),
  addresses_question: z
    .enum(["yes", "partly", "no"])
    .describe("Did the turn respond to the examiner's pending question? A weak answer is still yes."),
  engagement: z.enum(["engaged", "stuck"]).describe("stuck = cannot answer, gives up, or says nothing of substance."),
  asks_examiner_opinion: z.boolean().describe("The learner asks for the examiner's view or answer instead of answering the question."),
  repeats_without_new_support: z
    .boolean()
    .describe("Asked for a definition, evidence or a reply to a challenge, the learner only restated an earlier claim."),
  stance: z.enum(["none", "states", "holds", "revises", "concedes"]),
  thesis: z
    .string()
    .nullable()
    .describe("The learner's main position in one sentence, only on a turn where they first state it or change it."),
  support: z.enum(["none", "anecdote", "concrete"]).describe("Best support offered this turn."),
  vague_terms: z.array(z.string()).describe("Up to three load-bearing words with no fixed meaning as used."),
  resolved_terms: z
    .array(z.object({ term: z.string(), meaning: z.string() }))
    .describe("Terms the learner pinned down this turn, with the meaning they gave."),
  new_claims: z.array(z.string()).describe("Up to two new supporting claims, one short sentence each."),
  contradiction: z
    .object({ claim_id: z.string(), why: z.string() })
    .nullable()
    .describe("A ledger claim that cannot be true together with this turn, and why."),
});

export type Observation = z.infer<typeof ObservationSchema>;

/** A turn that raises no flags. Used when the observer call fails in a live session. */
export function neutralObservation(summary: string): Observation {
  return {
    summary,
    addresses_question: "yes",
    engagement: "engaged",
    asks_examiner_opinion: false,
    repeats_without_new_support: false,
    stance: "holds",
    thesis: null,
    support: "none",
    vague_terms: [],
    resolved_terms: [],
    new_claims: [],
    contradiction: null,
  };
}
