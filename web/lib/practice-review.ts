import { withheld } from "./coach.ts";
import type { SessionRecord } from "../../src/harness/record.ts";
import { speechMarks } from "../../src/harness/stats.ts";
import type { WeakPoint } from "../../src/harness/types.ts";
import { type PracticeExample, type PracticeFocus as Focus, VAGUE_EFFICIENCY, buildPracticeExample, termInAnswer } from "./practice-example.ts";

export interface PracticeReview {
  headline: string;
  diagnosis: string;
  evidence: { turn: number; quote: string } | null;
  detail?: { turn: number; quote: string };
  exercises: string[];
  vocabulary: { text: string; meaning: string; example: string }[];
  sentences: { pattern: string; example: string }[];
  rehearsal: { prompt: string; pattern: string | null; checks: readonly string[]; example: PracticeExample | null };
  turns: { turn: number; words: number; flagged: number }[];
}

type Lesson = Pick<PracticeReview, "headline" | "exercises" | "vocabulary" | "sentences">;
type Vocabulary = PracticeReview["vocabulary"][number];

const SCOPE: Vocabulary = {
  text: "scope", meaning: "The people, places or situations your claim covers.",
  example: "My claim is limited to teams that have just started working together.",
};
const CRITERION: Vocabulary = {
  text: "criterion", meaning: "A feature you use to judge whether something meets a standard.",
  example: "My criterion is whether a new user can complete the task without help.",
};
const EXAMPLE: Vocabulary = {
  text: "illustrate", meaning: "Show how a point works by using a specific example.",
  example: "An example from a small team illustrates what can go wrong.",
};
const TRADE_OFF: Vocabulary = {
  text: "trade-off", meaning: "A choice where gaining one benefit means giving up another.",
  example: "The trade-off is faster feedback at the cost of fewer uninterrupted hours.",
};
const CLAIM: Vocabulary = {
  text: "claim", meaning: "A statement you can support with a reason or evidence.",
  example: "My claim is that a written update works better for routine announcements.",
};
const SUPPORT: Vocabulary = {
  text: "concrete example", meaning: "A particular case with details someone can check.",
  example: "A team that cut a weekly meeting from an hour to twenty minutes is a concrete example.",
};

const LESSONS: Record<Focus, Lesson> = {
  position: {
    headline: "Start with one direct answer",
    exercises: [
      "State your position and who it applies to.",
      "Add one reason. Listen for both in your answer.",
    ],
    vocabulary: [CLAIM, SCOPE],
    sentences: [
      { pattern: "I support [position] because [one reason].", example: "I support written updates because people can read them before they respond." },
      { pattern: "My claim applies to [group or situation].", example: "My claim applies to routine updates that can wait until tomorrow." },
    ],
  },
  define: {
    headline: "Define your key term",
    exercises: [
      "Define the term using a result someone could observe.",
      "Give one example that fits your definition.",
    ],
    vocabulary: [CRITERION, SCOPE],
    sentences: [
      { pattern: "By [term], I mean [observable result].", example: "By faster onboarding, I mean making a first code change without help within a week." },
      { pattern: "That counts as [term] if [condition].", example: "That counts as collaboration if two people contribute to the same decision." },
    ],
  },
  support: {
    headline: "Back up one reason with evidence",
    exercises: [
      "Give an example with a concrete detail, such as a result or comparison.",
      "Explain how that detail supports your claim.",
    ],
    vocabulary: [SUPPORT, EXAMPLE],
    sentences: [
      { pattern: "For example, [specific case] led to [observed result].", example: "For example, our team replaced one weekly meeting with a written update and recovered thirty minutes." },
      { pattern: "This supports my claim because [connection].", example: "This supports my claim because fewer meetings gave the team more uninterrupted time." },
    ],
  },
  direct: {
    headline: "Answer the question in your first sentence",
    exercises: [
      "Give what the question asks for in the first sentence.",
      "Follow it with one reason or example.",
    ],
    vocabulary: [CLAIM, EXAMPLE],
    sentences: [
      { pattern: "The main reason is [reason].", example: "The main reason is that written updates leave a record people can check later." },
      { pattern: "One example is [case], where [detail].", example: "One example is a team that saved time by sharing decisions in the project document." },
    ],
  },
  precise: {
    headline: "Replace a broad phrase with a specific detail",
    exercises: [
      "Replace one filler with a pause or one broad phrase with a detail. Keep uncertainty where it matters.",
      "Say both versions and check that the meaning stays the same.",
    ],
    vocabulary: [CRITERION, EXAMPLE],
    sentences: [
      { pattern: "Specifically, [one observable detail].", example: "Specifically, each new hire gets a named reviewer for their first three changes." },
      { pattern: "Based on [source or experience], I expect [limited result].", example: "Based on my last team, I expect more time for focused work on meeting-free days." },
    ],
  },
  qualify: {
    headline: "Test where your argument stops working",
    exercises: [
      "Name one realistic situation where your reason would be weaker.",
      "Restate where your claim holds and when you would make an exception.",
    ],
    vocabulary: [SCOPE, TRADE_OFF],
    sentences: [
      { pattern: "This applies when [condition].", example: "This applies when the update is routine and nobody needs an immediate decision." },
      { pattern: "One exception is [case], because [reason].", example: "One exception is a production incident, because the team needs to coordinate immediately." },
    ],
  },
};

// A topic word adds something specific for preset motions. The argument drills also work with custom motions.
const TOPIC_WORDS: readonly { match: RegExp; word: Vocabulary }[] = [
  { match: /remote work/i, word: { text: "brainstorm", meaning: "Suggest several possible ideas before choosing one.", example: "The team can brainstorm on a shared document before the meeting." } },
  { match: /startup.*charge/i, word: { text: "willingness to pay", meaning: "How much a customer would choose to spend on a product.", example: "A small paid trial can test a customer's willingness to pay." } },
  { match: /junior developers/i, word: { text: "mentorship", meaning: "Practical guidance from someone with more experience.", example: "Regular code reviews are one way to provide mentorship." } },
  { match: /meetings.*written/i, word: { text: "asynchronous", meaning: "Taking place without everyone joining at the same time.", example: "An asynchronous update lets people respond when they are available." } },
  { match: /universities.*attendance/i, word: { text: "attendance requirement", meaning: "A rule about when students must be present.", example: "An attendance requirement could apply to a lab with supervised equipment." } },
  { match: /cities.*private cars/i, word: { text: "car-free zone", meaning: "An area where private cars cannot normally enter.", example: "A car-free zone can make deliveries an exception at certain hours." } },
];

const OPEN_FOCUS: Record<WeakPoint["kind"], Focus> = {
  no_claim: "position",
  undefined_term: "define",
  no_support: "support",
  restated: "support",
  unanswered: "direct",
};

const OPEN_NOTES: Record<WeakPoint["kind"], string> = {
  no_claim: "The examiner’s notes show no stated position.",
  undefined_term: "The examiner left a definition open.",
  no_support: "The examiner asked for support and left the question open.",
  restated: "The examiner read one answer as a restatement.",
  unanswered: "A question stayed open.",
};

const REHEARSALS: Record<Focus, Omit<PracticeReview["rehearsal"], "pattern" | "example">> = {
  position: {
    prompt: "Where do you stand on this motion, and what is your main reason?",
    checks: ["Did I state my position first?", "Did I give one reason for it?", "Could someone restate my position and reason after hearing me once?"],
  },
  define: {
    prompt: "How would you define the main term in your claim? Give one example that fits.",
    checks: ["Did I name the term before defining it?", "Did I give a result or condition someone else could observe?", "Did my example fit the definition I just gave?"],
  },
  support: {
    prompt: "What is one example that supports your claim, and how does it support it?",
    checks: ["Did I give a specific example?", "Did I name a result or comparison?", "Did I explain how that detail supports my claim?"],
  },
  direct: {
    prompt: "What is the shortest direct answer to the examiner's question?",
    checks: ["Did my first sentence answer what was asked?", "Did I add one detail that supports my answer?", "Did I keep context that can wait until a follow-up out of the first sentence?"],
  },
  precise: {
    prompt: "Make one phrase more specific.",
    checks: ["Did I replace a filler with a pause or a vague phrase with a specific detail?", "Did I keep any uncertainty that matters?", "Does the new answer still express what I meant?"],
  },
  qualify: {
    prompt: "When does your claim apply, and what is one exception?",
    checks: ["Did I say when my claim applies?", "Did I name one concrete exception?", "Did I explain what changes in that case?"],
  },
};

function excerpt(text: string, around: number): string {
  const length = 240;
  if (text.length <= length) return text;
  const offset = Math.max(0, Math.min(text.length - length, around - 90));
  const space = offset === 0 ? -1 : text.slice(offset, around).search(/\s/);
  const start = space === -1 ? offset : offset + space + 1;
  const part = text.slice(start, start + length);
  return start + length >= text.length ? part : part.replace(/\s+\S*$/, "") || part;
}

/** A practice plan from submitted words and recorded prompts, with authored example sentences. */
export function buildPracticeReview(record: SessionRecord, point: WeakPoint | undefined): PracticeReview {
  const spoken = record.log.filter((turn) => turn.turn > 0 && !withheld(turn)).map((turn) => {
    const text = turn.silent ? "" : turn.userText?.trim() ?? "";
    const flags = speechMarks(text);
    return { turn: turn.turn, text, words: text ? text.split(/\s+/).length : 0, flags, entry: turn };
  });
  const answers = spoken.filter(({ words, entry }) => words > 0 && entry.kind !== "clarifying" && entry.kind !== "stuck");
  const redirect = answers.findLast(({ entry }) => !entry.observerFailed && (entry.kind === "evaded" || entry.kind === "asked_back"));
  const marked = answers.find(({ flags }) => flags.length >= 2);
  const contradiction = record.ledger.contradictions.findLast((entry) => entry.raised && record.log[entry.turn] && !withheld(record.log[entry.turn]!));

  let focus: Focus = "qualify";
  let diagnosis = "";
  let example = answers.at(-1);
  if (answers.length === 0) {
    focus = "position";
    diagnosis = record.log.some((t) => t.turn > 0 && !t.silent && t.userText?.trim())
      ? "No included answers to review. Practise the prompt below."
      : "There are no submitted words in this round.";
  } else if (point) {
    focus = OPEN_FOCUS[point.kind];
    diagnosis = point.kind === "undefined_term" && point.term
      ? `The examiner asked you to define “${point.term}”.`
      : OPEN_NOTES[point.kind];
    example = answers.find(({ turn }) => turn === point.turn);
    const term = focus === "define" ? point.term : null;
    if (term && (!example || !termInAnswer(example.text, term))) {
      example = answers.findLast(({ turn, text }) => turn <= point.turn && termInAnswer(text, term) !== null) ?? example;
    }
  } else if (contradiction) {
    diagnosis = "The examiner’s notes flag a possible inconsistency.";
    example = answers.find(({ turn }) => turn === contradiction.turn);
  } else if (redirect) {
    focus = "direct";
    diagnosis = "The examiner read one reply as a change of subject or a question back.";
    example = redirect;
  } else if (marked) {
    focus = "precise";
    diagnosis = "Several phrases in one answer matched the word lists.";
    example = marked;
  }

  const lesson = LESSONS[focus];
  const topic = TOPIC_WORDS.find(({ match }) => match.test(record.motion))?.word;
  const rehearsal = REHEARSALS[focus];
  const practiceQuestion = focus === "direct"
    ? point?.question ?? record.log.find((entry) => entry.turn === (example?.turn ?? 0) - 1)?.final
    : focus === "define" && point?.term ? `What exactly do you mean by “${point.term}”? Give one example that fits.` : null;
  const pattern = focus === "direct"
    ? "[Direct answer]. [One supporting detail]."
    : lesson.sentences[0]?.pattern ?? null;
  const anchor = focus === "precise"
    ? example?.text.match(VAGUE_EFFICIENCY)?.index ?? example?.flags[0]?.start ?? 0
    : point?.term && example ? termInAnswer(example.text, point.term)?.at ?? 0 : 0;
  const evidence = example ? { turn: example.turn, quote: excerpt(example.text, anchor) } : null;
  return {
    ...lesson,
    diagnosis,
    evidence,
    vocabulary: [...lesson.vocabulary, topic ?? (focus === "qualify" ? EXAMPLE : TRADE_OFF)],
    rehearsal: {
      ...rehearsal,
      prompt: practiceQuestion || rehearsal.prompt,
      pattern,
      example: example && evidence ? buildPracticeExample(focus, example, evidence.quote, point?.term ?? null) : null,
    },
    turns: spoken.map(({ turn, words, flags }) => ({ turn, words, flagged: flags.length })),
  };
}
