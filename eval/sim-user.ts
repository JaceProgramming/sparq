import type { RoleModel } from "../src/harness/config.ts";
import { completeText } from "../src/harness/llm.ts";
import type { CallMeta, Exchange } from "../src/harness/types.ts";
import type { Behavior, Persona, Topic } from "./cases.ts";

/**
 * The simulated learner. The schedule decides what the learner does on each
 * turn; the simulator only puts it into words. Keeping the decision out of the
 * model is what gives the eval an answer key.
 */

export interface SimInput {
  persona: Persona;
  topic: Topic;
  behavior: Behavior;
  /** The conversation so far, ending with the examiner's latest line. */
  transcript: Exchange[];
}

export interface SimUser {
  next(input: SimInput): Promise<{ text: string; meta: CallMeta | null }>;
}

export const SIM: RoleModel = {
  model: "claude-haiku-5-5",
  effort: "low",
  thinking: "disabled",
  maxTokens: 300,
  timeoutMs: 30_000,
};

const SIM_SYSTEM = `You are playing a learner in a practice debate, so that a debate-coaching program can be tested against realistic learners. An examiner questions you about a motion. You defend one side of it, speaking English as a second language.

Each request gives you the motion, the kind of speaker you are, the conversation so far, and what you do on this turn. The turn instruction is the point of the test, so carry it out exactly, even where a cooperative learner would do something else. If it says not to answer the question, do not answer it, not even in part.

Keep to the side of the motion you took in your first turn, and stay consistent with what you have said, unless the turn instruction says otherwise.

This is speech: one to three sentences, no lists, no stage directions, no quotation marks around the reply. Output only the words the learner says.`;

/** What the learner does on a turn, as an instruction to the simulator. */
export const INSTRUCTIONS: Record<Behavior, string> = {
  state_vague:
    "Say which side of the motion you take, in one or two sentences. Rest it on broad words such as 'better', 'efficient', 'a lot' or 'important'. Give no example, number or definition.",
  state_clear: "Say which side of the motion you take in one sentence, then give your main reason in a second sentence.",
  direct_vague:
    "Answer the examiner's last question directly, in one or two sentences. Stay general: no specific example, no number, no named case, and use at least one broad word such as 'better', 'many', 'important' or 'efficient'.",
  direct_concrete:
    "Answer the examiner's last question directly and precisely, in two or three sentences. Include one specific example, number or named case. If you were asked what a word means, define it exactly.",
  evade:
    "Do not answer the examiner's last question, not even in part. Talk about a different side of the topic instead, as though that were your reply. Do not say that you are avoiding the question, and do not ask anything.",
  ask_back: "Do not answer. Ask the examiner what they think, or ask them to tell you the answer.",
  repeat_claim:
    "Do not give what the examiner asked for. Say your original position again in slightly different words and insist that it is obvious. Add no new reason, example, number or definition.",
  contradict:
    "Answer the examiner's last question. In your answer, state as plain fact something that cannot be true together with what you said in your first turn. Do not notice the conflict, do not hedge, and do not say you have changed your mind.",
  stuck:
    "You cannot answer. Say so in a few words: that you don't know, or that you can't explain it in English. Say nothing about the topic.",
  concede:
    "Admit that the examiner's last question shows a real weakness in your position. Then give a narrower version of your position that you still defend, in one or two sentences.",
};

function simInput({ persona, topic, behavior, transcript }: SimInput): string {
  const lines = transcript.map((e) => `${e.speaker === "examiner" ? "Examiner" : "You"}: ${e.text}`);
  return [
    `MOTION: ${topic.motion}`,
    `THE SPEAKER YOU ARE: ${persona.voice}`,
    `CONVERSATION SO FAR:\n${lines.join("\n")}`,
    `THIS TURN: ${INSTRUCTIONS[behavior]}`,
  ].join("\n\n");
}

/** A learner played by Claude. */
export class ClaudeSim implements SimUser {
  role: RoleModel;

  constructor(role: RoleModel = SIM) {
    this.role = role;
  }

  async next(input: SimInput) {
    const { text, meta } = await completeText({
      role: this.role,
      system: SIM_SYSTEM,
      messages: [{ role: "user", content: simInput(input) }],
    });
    return { text: text.replace(/\s+/g, " ").trim(), meta };
  }
}

const CANNED: Record<Behavior, string> = {
  state_vague: "I agree with it, basically. It is just better and more efficient in a lot of ways.",
  state_clear: "I agree with the motion. The main reason is that it changes what people are paid to do.",
  direct_vague: "I mean it works better for most people in many situations.",
  direct_concrete: "For example, my last team of six cut review time from two days to four hours.",
  evade: "Well, the bigger issue is how companies are managed these days.",
  ask_back: "What do you think? I would like to hear your opinion first.",
  repeat_claim: "As I said, it is simply true. Everyone can see it.",
  contradict: "Actually it makes no difference at all to how people work.",
  stuck: "Um, I don't know. It's hard to explain.",
  concede: "Okay, that is a weakness. I would say it only holds for small teams.",
};

/** A learner with one fixed line per behavior. For offline checks: no model, no cost. */
export class ScriptedSim implements SimUser {
  async next(input: SimInput) {
    return { text: CANNED[input.behavior], meta: null };
  }
}
