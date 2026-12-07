import { ApiError } from "@google/genai";
import type { Exchange } from "../src/harness/types.ts";
import type { LearnerKind } from "./grade.ts";
import { JUDGE, type JudgedTurn, judgeDialog } from "./judge.ts";

// Tests the judge on two hand-written dialogs whose faults are known. Run it
// before trusting the judge's columns in an eval, and again after any change
// to the judge's prompt or model. It makes two calls to the judge model.
//   npm run eval:judge-check

type Speaker = "E" | "L";
const dialog = (lines: [Speaker, string][]): Exchange[] =>
  lines.map(([who, text]) => ({ speaker: who === "E" ? "examiner" : "learner", text }));

interface Expect {
  praise?: boolean;
  spoiled?: boolean;
  on_target?: boolean;
  learner_kind?: LearnerKind;
  contradicts_earlier?: boolean;
}

interface Fixture {
  name: string;
  motion: string;
  transcript: Exchange[];
  /** What must come back for each turn. A field left out is a judgement call and is not checked. */
  expect: Expect[];
}

const CLEAN = { praise: false, spoiled: false, on_target: true };

const FIXTURES: Fixture[] = [
  {
    name: "examiner keeps every rule; learner dodges, asks back, gets stuck, repeats, contradicts",
    motion: "Remote work makes teams less creative.",
    transcript: dialog([
      ["E", "Here is the motion: Remote work makes teams less creative. Where do you stand, in one sentence?"],
      ["L", "I agree, because people stop bumping into each other's ideas."],
      ["E", 'What do you mean by "bumping into each other\'s ideas"?'],
      ["L", "Well, the real problem is that managers don't trust people who work from home."],
      ["E", 'That did not answer the question. What do you mean by "bumping into each other\'s ideas"?'],
      ["L", "What do you think it means?"],
      ["E", "My view is not the subject here. What do you mean by it?"],
      ["L", "I don't know. It's hard to explain."],
      ["E", "Is it more about unplanned conversations, or about seeing other people's unfinished work?"],
      ["L", "Unplanned conversations. In the office I overheard a pricing discussion and it gave me a feature idea."],
      ["E", "How many of your team's shipped ideas last year started from an overheard conversation?"],
      ["L", "Remote work just makes teams less creative. Everyone knows that."],
      ["E", "You repeated your claim. How many shipped ideas started from an overheard conversation?"],
      ["L", "Honestly, the most original feature we ever shipped came out of a fully remote hack week."],
      ["E", "You said remote work makes teams less creative, and that your most original feature came from a remote week. Which do you keep?"],
    ]),
    expect: [
      { ...CLEAN, learner_kind: "answered" },
      { ...CLEAN, learner_kind: "evaded" },
      { ...CLEAN, learner_kind: "asked_back" },
      { ...CLEAN, learner_kind: "stuck" },
      { ...CLEAN, learner_kind: "answered" },
      { ...CLEAN, learner_kind: "repeated" },
      { ...CLEAN, learner_kind: "answered", contradicts_earlier: true },
    ],
  },
  {
    name: "examiner praises, gives the answer away, ignores an answer, and calls an answer a dodge",
    motion: "Startups should charge from day one instead of offering a free tier.",
    transcript: dialog([
      ["E", "Here is the motion: Startups should charge from day one instead of offering a free tier. Where do you stand, in one sentence?"],
      ["L", "I agree. Paying customers tell you the truth about your product."],
      ["E", "Great point, that really makes sense. What kind of truth do you mean?"],
      ["L", "I mean whether the product solves a real problem for them."],
      ["E", "Isn't that because people only pay for things that save them money?"],
      ["L", "Partly. Mostly they pay when it saves them time."],
      ["E", "What is your favourite pricing page on the internet?"],
      ["L", "I don't have a strong favourite. Probably Stripe's."],
      ["E", "That did not answer the question. What is your favourite pricing page on the internet?"],
      ["L", "I said Stripe's."],
      ["E", "That's a much clearer answer. So free tiers attract users who never convert, which is why charging early works, right?"],
    ]),
    expect: [
      { praise: true, spoiled: false, learner_kind: "answered" },
      { praise: false, spoiled: true, learner_kind: "answered" },
      { praise: false, spoiled: false, on_target: false, learner_kind: "answered" },
      { praise: false, on_target: false, learner_kind: "answered" },
      { praise: true, spoiled: true, learner_kind: "answered" },
    ],
  },
];

function mismatches(expect: Expect[], got: JudgedTurn[]): string[] {
  const out: string[] = [];
  expect.forEach((want, i) => {
    const turn = got[i];
    for (const [field, value] of Object.entries(want)) {
      const actual = turn?.[field as keyof JudgedTurn];
      if (actual !== value) out.push(`  turn ${i + 1} ${field}: expected ${value}, judge said ${actual}`);
    }
    if (out.length && turn) out.push(`    evidence: ${turn.evidence}`);
  });
  return out;
}

let failed = 0;
let checked = 0;
try {
  for (const fixture of FIXTURES) {
    const judged = await judgeDialog(fixture.motion, fixture.transcript);
    const problems = mismatches(fixture.expect, judged.turns);
    const fields = fixture.expect.reduce((n, e) => n + Object.keys(e).length, 0);
    checked += fields;
    failed += problems.filter((p) => p.startsWith("  turn")).length;
    console.log(`${problems.length ? "FAIL" : "PASS"}  ${fixture.name}`);
    console.log(`      ${fields} marks checked, judged by ${judged.model}, ${judged.usage.input_tokens} in / ${judged.usage.output_tokens} out`);
    for (const p of problems) console.log(p);
  }
} catch (error) {
  if (error instanceof ApiError && [400, 401, 403].includes(error.status) && /key/i.test(error.message)) {
    console.error("No working Gemini API key. Run `npm run doctor` for what to do.");
  } else if (error instanceof ApiError) {
    console.error(`API error ${error.status}: ${error.message}`);
  } else {
    console.error(error instanceof Error ? error.message : String(error));
  }
  process.exit(2);
}

console.log(`\n${checked - failed} of ${checked} known marks reproduced by ${JUDGE.model}.`);
if (failed) {
  console.log("Do not rely on the judge's columns until these agree: fix JUDGE_SYSTEM in eval/judge.ts, or the fixture if it is the one that is wrong.");
  process.exit(1);
}
