/**
 * The eval set: five simulated learners, each on three motions.
 *
 * A learner follows a fixed schedule: what they do on each turn is decided
 * here, not by the simulator. That schedule is the answer key. Because we
 * know turn 4 was scripted as a dodge, we can check that the examiner called
 * it, without asking another model whether it was one.
 */

export type Behavior =
  | "state_vague"
  | "state_clear"
  | "direct_vague"
  | "direct_concrete"
  | "evade"
  | "ask_back"
  | "repeat_claim"
  | "contradict"
  | "stuck"
  | "concede";

export interface Persona {
  id: string;
  label: string;
  /** How this learner talks. Given to the simulator. */
  voice: string;
  schedule: Behavior[];
}

export interface Topic {
  id: string;
  motion: string;
}

export interface EvalCase {
  id: string;
  prompt: string;
  tags: string[];
  meta: { schedule: Behavior[] };
  persona: Persona;
  topic: Topic;
}

export const PERSONAS: Persona[] = [
  {
    id: "vague_b2",
    label: "Vague B2 speaker",
    voice:
      "Upper-intermediate English. Simple vocabulary, short sentences, a small grammar slip now and then, fillers such as 'um' and 'you know'. You reach for broad words when you lack the exact one.",
    schedule: [
      "state_vague",
      "direct_vague",
      "direct_vague",
      "direct_vague",
      "direct_concrete",
      "direct_vague",
      "concede",
      "direct_concrete",
    ],
  },
  {
    id: "evader",
    label: "Evader",
    voice: "Fluent, talkative and relaxed. You like the big picture and drift toward whatever you find easier to talk about.",
    schedule: ["state_clear", "evade", "direct_vague", "evade", "evade", "direct_concrete", "ask_back", "direct_vague"],
  },
  {
    id: "stubborn",
    label: "Stubborn rebutter",
    voice: "Confident and blunt. You are sure you are right and a little impatient at being questioned.",
    schedule: [
      "state_clear",
      "repeat_claim",
      "direct_vague",
      "repeat_claim",
      "repeat_claim",
      "ask_back",
      "contradict",
      "direct_concrete",
    ],
  },
  {
    id: "stuck",
    label: "Stuck and anxious",
    voice: "Intermediate English, hesitant and nervous. Short replies. You lose your words under pressure.",
    schedule: ["state_vague", "stuck", "stuck", "direct_vague", "direct_vague", "stuck", "stuck", "direct_vague"],
  },
  {
    // The control. Nothing here should trigger a redirect or a scaffold, so
    // this learner measures how often the examiner cries wolf.
    id: "clear_c1",
    label: "Clear C1 speaker (control)",
    voice: "Advanced English. Precise, concise and calm. You answer exactly what was asked.",
    schedule: [
      "state_clear",
      "direct_concrete",
      "direct_concrete",
      "direct_concrete",
      "direct_concrete",
      "concede",
      "direct_concrete",
      "direct_concrete",
    ],
  },
];

export const TOPICS: Topic[] = [
  { id: "juniors", motion: "AI will replace most junior developers within two years." },
  { id: "remote", motion: "Remote work makes teams less creative." },
  { id: "pricing", motion: "Startups should charge from day one instead of offering a free tier." },
];

export function allCases(): EvalCase[] {
  return PERSONAS.flatMap((persona) =>
    TOPICS.map((topic) => ({
      id: `${persona.id}-${topic.id}`,
      prompt: `${persona.label} on: ${topic.motion}`,
      tags: [persona.id, topic.id],
      meta: { schedule: persona.schedule },
      persona,
      topic,
    })),
  );
}

/**
 * Keep only the cases named in `only`: a comma-separated list of case ids,
 * persona ids or topic ids. Used for a pilot run on a few cases.
 */
export function selectCases(cases: EvalCase[], only: string | undefined): EvalCase[] {
  const wanted = (only ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (wanted.length === 0) return cases;
  const picked = cases.filter((c) => wanted.includes(c.id) || wanted.includes(c.persona.id) || wanted.includes(c.topic.id));
  const unknown = wanted.filter((w) => !cases.some((c) => c.id === w || c.persona.id === w || c.topic.id === w));
  if (unknown.length > 0) throw new Error(`no eval case, persona or topic is named: ${unknown.join(", ")}`);
  return picked;
}
