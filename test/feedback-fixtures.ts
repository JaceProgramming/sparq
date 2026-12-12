import type { Observation } from "../src/harness/observation.ts";
import type { Suggestion } from "../src/harness/types.ts";

export interface Reply {
  text: string;
  observation: Partial<Observation> | "unreadable";
  candidate?: Suggestion;
  transcription?: "interim" | "final";
}

// Invented learner turns and fixed observer responses. Only text reaches the session as learner speech.
export const replies = {
  position: {
    text: "I support a later bus because it would make evening classes accessible.",
    observation: { stance: "states", thesis: "Extend bus service for evening students.", vague_terms: ["accessible"] },
  },
  definition: {
    text: "By accessible, I mean students can get home after class.",
    observation: { resolved_terms: [{ term: "accessible", meaning: "Students can get home after class" }] },
  },
  example: {
    text: "A later bus cuts the wait. For example, my wait fell from 40 minutes to 10.",
    observation: { support: "concrete", new_claims: ["A later bus cuts the wait."] },
  },
  narrower: {
    text: "I would limit the service to weekdays.",
    observation: { stance: "revises", thesis: "Run the service on weekdays only." },
  },
  short: {
    text: "Maybe.",
    observation: { stance: "none", addresses_question: "partly" },
  },
  noConclusion: {
    text: "Evening classes finish at nine. The last bus leaves at eight.",
    observation: { stance: "none" },
  },
  droppedNot: {
    // Intended: "I do not support a later bus." There is no audio and no way to infer this from the final text.
    text: "I do support a later bus.",
    transcription: "final",
    observation: { stance: "states", thesis: "A later bus has my support." },
    candidate: { original: "I do not support a later bus.", revision: "I oppose a later bus.", reason: "Use a shorter verb." },
  },
  cutOff: {
    text: "We was comparing the fares when the driver",
    transcription: "interim",
    observation: { stance: "states", thesis: "A later service costs less.", support: "concrete" },
    candidate: { original: "We was", revision: "We were", reason: "Match the verb to the plural subject." },
  },
  claim: {
    text: "Every school must run a late bus.",
    observation: { stance: "states", thesis: "Late buses should be mandatory at every school." },
  },
  unsupported: {
    text: "It is obviously the only possible choice.",
    observation: { support: "none" },
  },
  change: {
    text: "I changed my route because the last bus left early on the night of our final exam.",
    observation: { stance: "none" },
  },
  outcome: {
    text: "I walked home instead. It take an hour to reach my street on foot.",
    observation: { support: "concrete" },
    candidate: { original: "It take an hour", revision: "It takes an hour", reason: "Use a singular verb with it." },
  },
  counterexample: {
    text: "An empty bus would waste fuel if students had already arranged a ride home.",
    observation: { support: "concrete" },
  },
  request: {
    text: "Classes end after the last bus leaves. Please fund one later departure.",
    observation: { stance: "none" },
  },
  cost: {
    text: "We was able to share the cost with another school on the same route last year.",
    observation: { support: "anecdote" },
  },
} satisfies Record<string, Reply>;
