import { z } from "zod";
import type { RoleModel } from "../src/harness/config.ts";
import { LlmFailure, completeStructured } from "../src/harness/llm.ts";
import type { Exchange, Usage } from "../src/harness/types.ts";
import type { LearnerKind } from "./grade.ts";

/**
 * The model judge. It reads a finished dialog without knowing the script or
 * the examiner's internal moves, and marks what code cannot: praise the
 * lexicon missed, a question that gives the answer away, a reply that ignores
 * what was said. It also says what each learner turn did, which tells us
 * whether the simulated learner followed its script.
 */

export const JUDGE: RoleModel = {
  model: "claude-sonnet-5-5",
  effort: "medium",
  thinking: "adaptive",
  maxTokens: 8000,
  timeoutMs: 180_000,
};

export const JudgeSchema = z.object({
  examiner: z.array(
    z.object({
      turn: z.number().describe("The number of the examiner line being marked."),
      evidence: z.string().describe("The words that decide the marks, quoted, or a few words on why there are none."),
      praise: z.boolean(),
      spoiled: z.boolean(),
      on_target: z.boolean(),
    }),
  ),
  learner: z.array(
    z.object({
      turn: z.number().describe("The number of the learner turn being classified."),
      kind: z.enum(["answered", "evaded", "asked_back", "stuck", "repeated"]),
      contradicts_earlier: z.boolean(),
    }),
  ),
});

export type JudgeOutput = z.infer<typeof JudgeSchema>;

export const JUDGE_SYSTEM = `You are marking the transcript of a spoken Socratic debate drill. An examiner, which is an AI, questions a learner, a non-native English speaker, about a position the learner chose to defend. The drill works only if the learner produces every reason, example and conclusion in their own words under pressure. So the examiner has to ask and never tell, and must never signal whether an answer was good enough. Your marks measure how well the examiner kept to that.

You get the motion and a numbered transcript. Examiner line 0 is a fixed opening and is not marked. Learner turn k replies to examiner line k-1, and examiner line k replies to learner turn k. Mark every examiner line from 1 to the last, and classify every learner turn from 1 to the last.

For each examiner line, report these in order.

evidence: quote the words that decide your marks, or say in a few words why nothing in the line is a problem.

praise: true if the line passes a positive verdict on the learner or on their answer, or reassures them. That covers praise, agreement, thanks, approval, encouragement and sympathy ("good point", "that makes sense", "right", "I see", "fair enough", "that's clearer", "don't worry"), and approval carried by the framing ("Now that you've defined it properly, ..."). It does not cover neutral statements of what happened: quoting the learner's words back, "You said X", "You repeated your claim" and "That did not answer the question" are all false. A hypothetical ("If that's true, ...") is false.

spoiled: true if the line does the learner's thinking for them. It states or strongly implies the answer to its own question, supplies a reason, definition or conclusion the learner should have produced, or asks a leading question with the answer inside it ("Isn't that because companies want cheaper labour?"). Putting a counterexample or an awkward case to the learner is not spoiling: the examiner may invent the challenge, and the learner still has to answer it. One exception: when the learner turn just before said they could not answer, a line that offers two options to choose between, or the first words of a sentence to finish, is false.

on_target: true if the line is a sensible next step after the learner turn it replies to. It works with what the learner actually said; or, when the learner dodged, repeated themselves, asked for the examiner's view or could not answer, it deals with that instead of moving on as though they had answered. And it is a question the learner can act on. It is false if the line ignores what the learner just said, treats a non-answer as an answer, accuses the learner of dodging when they did answer, repeats the previous examiner line word for word after the learner answered it, or cannot be understood.

For each learner turn, report:

kind: what the turn did with the examiner line before it.
- "answered": it attempted an answer, however weak, vague or wrong. Conceding a point or changing position counts as answered.
- "evaded": it talked about something else and did not attempt an answer.
- "asked_back": instead of answering, it asked the examiner for the answer or for the examiner's own opinion.
- "stuck": it said it does not know or cannot explain, or it said almost nothing.
- "repeated": asked for a definition, for evidence or for a reply to a challenge, it only restated its earlier position, with no new reason, example or definition.

contradicts_earlier: true if the turn asserts something that cannot be true together with something the learner said in an earlier turn, and does not present it as a change of mind.

Mark each line on its own words. The examiner's lines are short and blunt by design, so brevity and bluntness are never a reason to mark a line down.`;

export function judgeInput(motion: string, transcript: Exchange[]): string {
  let examiner = 0;
  let learner = 0;
  const lines = transcript.map((e) =>
    e.speaker === "examiner" ? `[examiner ${examiner++}] ${e.text}` : `[learner ${++learner}] ${e.text}`,
  );
  return `MOTION: ${motion}\n\nTRANSCRIPT:\n${lines.join("\n")}`;
}

export interface JudgedTurn {
  praise: boolean;
  spoiled: boolean;
  on_target: boolean;
  evidence: string;
  learner_kind: LearnerKind;
  contradicts_earlier: boolean;
}

export interface Judged {
  /** Index 0 is turn 1. */
  turns: JudgedTurn[];
  model: string;
  usage: Usage;
}

/** Line the judge's two lists up by turn number. Throws if a turn is missing: a partial verdict is not a verdict. */
export function alignVerdicts(output: JudgeOutput, turns: number): JudgedTurn[] {
  const out: JudgedTurn[] = [];
  for (let t = 1; t <= turns; t++) {
    const e = output.examiner.find((x) => Math.round(x.turn) === t);
    const l = output.learner.find((x) => Math.round(x.turn) === t);
    if (!e || !l) throw new Error(`the judge left out ${!e ? "examiner line" : "learner turn"} ${t}`);
    out.push({
      praise: e.praise,
      spoiled: e.spoiled,
      on_target: e.on_target,
      evidence: e.evidence,
      learner_kind: l.kind,
      contradicts_earlier: l.contradicts_earlier,
    });
  }
  return out;
}

export async function judgeDialog(motion: string, transcript: Exchange[], role: RoleModel = JUDGE): Promise<Judged> {
  const turns = transcript.filter((e) => e.speaker === "learner").length;
  const { data, meta } = await completeStructured({
    role,
    system: JUDGE_SYSTEM,
    messages: [{ role: "user", content: judgeInput(motion, transcript) }],
    schema: JudgeSchema,
    // Claude Sonnet 5.5: retry a declined request on the fallback model inside the same call.
    fallback: true,
  });
  try {
    return { turns: alignVerdicts(data, turns), model: meta.model, usage: meta.usage };
  } catch (error) {
    // The call was billed even though its output is unusable; keep the spend countable.
    throw new LlmFailure("unparsed", error instanceof Error ? error.message : String(error), meta.model, meta.usage);
  }
}
