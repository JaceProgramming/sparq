import assert from "node:assert/strict";
import { test } from "node:test";
import { check, fallbackLine, findPraise, findReassurance, openingLine, repair, tidy } from "../src/harness/guards.ts";
import type { Move } from "../src/harness/types.ts";

const ASK: Move = { kind: "drill_assumption", attempt: 1 };
const CLOSE: Move = { kind: "close" };
const codes = (text: string, move: Move = ASK, maxWords = 25) => check(text, move, maxWords).violations.map((v) => v.code);

test("a short single question passes", () => {
  assert.deepEqual(codes("What evidence makes you confident in that claim?"), []);
  assert.deepEqual(codes('You said "it just works better". Better than what?'), []);
});

test("length and question count", () => {
  const long = `What ${"really ".repeat(25)}matters here?`;
  assert.deepEqual(codes(long), ["too_long"]);
  assert.deepEqual(codes("Tell me more about that."), ["no_question"]);
  assert.deepEqual(codes("What is your evidence? And who collected it?"), ["multi_question"]);
  assert.deepEqual(codes("What is your evidence? Answer in one sentence."), ["not_final_question"]);
  assert.deepEqual(codes(""), ["empty"]);
});

test("the closing line makes a statement", () => {
  assert.deepEqual(codes("That is time. We stop here.", CLOSE), []);
  assert.deepEqual(codes("Shall we stop here?", CLOSE), ["question_in_close"]);
});

test("formatting that cannot be spoken is rejected", () => {
  assert.deepEqual(codes("**What** is your evidence?"), ["markup"]);
  assert.deepEqual(codes("What is your evidence? \u{1F914}"), ["not_final_question", "markup"]);
});

test("the examiner's own opinion is rejected, except when declining to give it", () => {
  assert.ok(codes("I think the data says otherwise; what is your evidence?").includes("opinion"));
  assert.ok(codes("In my view that fails. What is your evidence?").includes("opinion"));
  assert.deepEqual(codes("My view is not the subject here. What is your evidence?", { kind: "deflect", pending: "x?" }), []);
});

test("verdicts on the learner's answer are caught", () => {
  const praise = [
    "Good point. What is your evidence?",
    "Great, so what is your evidence?",
    "Right, so what is your evidence?",
    "Interesting - why does that follow?",
    "That makes sense. What about small teams?",
    "That's a fair distinction; who decides?",
    "You make a good point, but who pays?",
    "I see what you mean; who pays?",
    "Fair enough. Who pays?",
    "Thanks for clarifying. Who pays?",
    "You're right that it costs more; who pays?",
    "Good point but who pays?",
    "Okay, good. Who pays?",
    "Well said. Who pays?",
    "Exactly. Who pays?",
    "I agree it costs more; who pays?",
    "That’s a great example. Who pays?",
  ];
  for (const line of praise) assert.ok(findPraise(line) !== null, `missed: ${line}`);
});

test("questions that only use those words are not mistaken for verdicts", () => {
  const fine = [
    "Good for whom?",
    "Exactly how many teams?",
    "Right now, what is your position?",
    "If that's true, who trains the seniors?",
    "What would show that you're right?",
    "You said that is better; better for whom?",
    'You called it "a great idea, that makes sense"; great by what measure?',
    "How would a manager recognise good work remotely?",
    "What does a good job look like for a junior developer?",
    "Good work is hard to see from home; how would you measure it?",
    "Sure of what, exactly?",
    "True or false: every startup can charge on day one?",
    "Why do you think it makes sense to charge early?",
    "Is that true of every team?",
    "What happens at 2.5 times the price?",
    "That did not answer the question. What is your evidence?",
    "You repeated your claim. What is your evidence?",
  ];
  for (const line of fine) assert.equal(findPraise(line), null, `false alarm: ${line}`);
});

test("a compliment after a comma or a dash is still a verdict", () => {
  const praise = [
    "That is time, good work today.",
    "That is time - nice job.",
    "We stop here; that was a strong session.",
    "That is time, well done.",
    "That is time, thanks.",
    "You moved to cost, I see; who pays?",
    "So that is your claim, fair enough, but who pays?",
    "It costs more, good point, so who pays?",
    "It costs more, good point but who pays?",
    "That is time, good work.",
  ];
  for (const line of praise) assert.ok(findPraise(line) !== null, `missed: ${line}`);
  assert.deepEqual(codes("That is time, good work today.", CLOSE), ["praise"]);
});

test("a list or a comparison that uses those words is not a verdict", () => {
  const fine = [
    "Is the policy good, fair, or cheap?",
    "Which is harder to see from home, good work or bad work?",
    "In your view, good work is hard to measure; why?",
    "Is it, thanks to remote work, cheaper?",
    "You said it is fair, right?",
    "Which matters more to your position: what it costs, or who it affects?",
    "Try a smaller version: what is one thing you are sure of here?",
    "Compare two managers, a good one and a bad one: which loses more when the team is remote?",
    "Which matters more, good work and fair pay, or flexible hours?",
    "Which matters more, good work, fair pay, or flexible hours?",
    "For a junior, a good start and a mentor matter; which one does remote work remove?",
    "Which do juniors need more, a good job, or a senior who reviews their code?",
    "You named two things, a strong argument and a weak one; which is which?",
  ];
  for (const line of fine) {
    assert.equal(findPraise(line), null, `false alarm: ${line}`);
    assert.deepEqual(codes(line, { kind: "stress_counterexample", attempt: 1 }, 40), [], `rejected: ${line}`);
  }
});

test("reassurance is caught: it tells the learner how they are doing", () => {
  const soothing = [
    "Take your time. What is your evidence?",
    "Take your time with this one; what is your evidence?",
    "No rush, what is your evidence?",
    "There is no rush. What is your evidence?",
    "Don't worry about the wording; what is your evidence?",
    "It's okay, what is one thing you are sure of?",
    "It is fine to guess. Which matters more?",
    "There are no wrong answers here; which matters more?",
    "You're doing fine. Which matters more?",
    "That's a tough one. Which matters more?",
    "I know this is hard. Which matters more?",
    "Take a moment, then tell me: what is your evidence?",
    "Okay, no pressure. What is your evidence?",
    "Answer whenever you're ready: what is your evidence?",
    "You can do this. What is your evidence?",
    "So, no rush. What is your evidence?",
    "So take your time: what is your evidence?",
    "Don't rush. What is your evidence?",
  ];
  for (const line of soothing) {
    assert.ok(findReassurance(line) !== null, `missed: ${line}`);
    assert.ok(codes(line).includes("praise"), `not rejected: ${line}`);
  }
});

test("questions about time, pressure and worry are not reassurance", () => {
  const fine = [
    "Does commuting take your time away from deep work?",
    "Is there no rush to hire in a startup?",
    "If there is no pressure, who ships?",
    "Managers don't worry about that; why?",
    "Why is it okay to charge early?",
    "Who decides it is fine?",
    "Who decides you are doing well?",
    "Are there no wrong answers in ethics?",
    "Does it take a moment to load, or an hour?",
    "What would you ship when you are ready?",
    'You said "take your time, no rush". Who pays for the delay?',
    "Which is the tough question here: cost or trust?",
    "So there is no pressure, then who ships on time?",
    "It is okay to charge more, you said; when does that stop?",
    "You said, it is fine to wait; who pays while you wait?",
    "That's a hard question for managers, you said; why is it hard?",
    "Whenever you are ready to hire, who trains the juniors?",
    "Do not rush to the conclusion: what is the first step in that chain?",
  ];
  for (const line of fine) {
    assert.equal(findReassurance(line), null, `false alarm: ${line}`);
    assert.equal(findPraise(line), null, `false alarm: ${line}`);
  }
});

test("quoted words are the learner's, so they are not the examiner's praise or opinion", () => {
  assert.deepEqual(codes('Can you finish this sentence: "I think the main reason is..."?', { kind: "scaffold", level: 2, pending: "x?" }), []);
  assert.deepEqual(codes('You said "that makes sense for small teams". What about large ones?'), []);
});

test("repair fixes what code can fix and gives up on the rest", () => {
  assert.equal(repair("Good point. What is your evidence?", ASK, 25), "What is your evidence?");
  assert.equal(repair("Right, so what is your evidence?", ASK, 25), "So what is your evidence?");
  assert.equal(repair("Good point but who pays?", ASK, 25), "Who pays?");
  assert.equal(repair("What is your evidence? And who collected it?", ASK, 25), "What is your evidence?");
  assert.equal(repair("What is your evidence? Take your time.", ASK, 25), "What is your evidence?");
  assert.equal(repair("Great. What happens at 2.5 times the price?", ASK, 25), "What happens at 2.5 times the price?");
  assert.equal(repair("That is time. Good work today.", CLOSE, 25), "That is time.");
  assert.equal(repair("Take your time. What is your evidence?", ASK, 25), "What is your evidence?");
  assert.equal(repair("That is time, good work today.", CLOSE, 25), null, "the verdict is inside the only sentence");
  assert.equal(repair(`What ${"really ".repeat(25)}matters here?`, ASK, 25), null);
  assert.equal(repair("I think you are wrong. What is your evidence?", ASK, 25), null);
  assert.equal(repair("What is your evidence?", ASK, 25), null, "nothing to fix");
});

test("tidy strips what a model adds around a line", () => {
  assert.equal(tidy('Examiner: "What is your  evidence?"\n'), "What is your evidence?");
  assert.equal(tidy("What do you mean by “efficient”?"), 'What do you mean by "efficient"?');
});

test("every fixed line keeps the rules it stands in for", () => {
  const long = "What exactly do you mean when you say that remote teams are simply less creative than teams that share an office every day?";
  const moves: Move[] = [
    { kind: "lock_claim", attempt: 1 },
    { kind: "probe_definition", term: "efficient" },
    { kind: "probe_definition", term: 'really "good" stuff? or whatever else it is' },
    { kind: "drill_assumption", attempt: 1 },
    { kind: "drill_assumption", attempt: 2 },
    { kind: "stress_counterexample", attempt: 1 },
    { kind: "stress_contradiction", earlier: "Remote work makes teams less creative because nobody talks any more", now: "x" },
    { kind: "request_synthesis", final: false },
    { kind: "request_synthesis", final: true },
    { kind: "redirect", cause: "evasion", pending: 'What do you mean by "efficient"?' },
    { kind: "redirect", cause: "evasion", pending: long },
    { kind: "redirect", cause: "repetition", pending: "What is your evidence?" },
    { kind: "deflect", pending: "What is your evidence?" },
    { kind: "deflect", pending: long },
    { kind: "deflect", pending: "Two questions? In one line?" },
    { kind: "simplify", pending: "x?" },
    { kind: "scaffold", level: 1, pending: "x?" },
    { kind: "scaffold", level: 2, pending: "x?" },
    { kind: "close" },
  ];
  for (const move of moves) {
    const line = fallbackLine(move, "Remote work makes teams less creative.", 25);
    const result = check(line, move, 25);
    assert.ok(result.ok, `${move.kind}: "${line}" -> ${result.violations.map((v) => v.code).join(", ")}`);
  }
});

test("the opening states the motion and asks for a position", () => {
  const line = openingLine("Remote work makes teams less creative. ");
  assert.equal(line, "Here is the motion: Remote work makes teams less creative. Where do you stand, in one sentence?");
});
