import assert from "node:assert/strict";
import { test } from "node:test";
import { expressionFeedback } from "../web/lib/expression-feedback.ts";
import { segments } from "../web/lib/report-model.ts";

function feedback(text: string, phrase: string) {
  const line = segments(text);
  const index = line.findIndex((segment) => segment.mark && segment.text.toLowerCase() === phrase);
  const result = expressionFeedback(line, index);
  assert.ok(result);
  return result;
}

test("a filler can be cut from a real sentence without changing the rest of the answer", () => {
  const result = feedback("Um, remote teams need more time. The budget is small.", "um");
  assert.equal(result.original, "Um, remote teams need more time.");
  assert.equal(result.suggestion, "Remote teams need more time.");
  assert.equal(result.needsDetail, false);
  assert.equal(feedback("We could, um, test it.", "um").suggestion, "We could test it.");
});

test("a vague description asks for the missing criterion in the surrounding sentence", () => {
  const result = feedback("Teams came up with good ideas in that meeting.", "good");
  assert.equal(result.suggestion, "Teams came up with ideas that [meet your criterion] in that meeting.");
  assert.equal(result.needsDetail, true);
  assert.match(result.reason, /ideas/);
  assert.equal(feedback("We get a lot of questions each week.", "a lot").suggestion, "We get [number of] questions each week.");
  assert.equal(feedback("It took a lot of time to revise.", "a lot").suggestion, "It took [measurable amount of] time to revise.");
  assert.equal(feedback("We tried good ideas that reduced wait times.", "good").suggestion, "We tried ideas that reduced wait times.");
  assert.equal(feedback("We had good ideas that we could not try.", "good").suggestion, "We had good ideas that we could not try.");
  assert.equal(feedback("We found very good ideas.", "good").suggestion, "We found very [specific description] ideas.");
  assert.equal(feedback("We needed a lot of evidence.", "a lot").suggestion, "We needed [specific quantity of] evidence.");
  assert.equal(feedback("The feature is gone for good.", "good").suggestion, "The feature is gone for good.");
  assert.equal(feedback("Good morning.", "good").suggestion, "Good morning.");
});

test("a hedge can keep the speaker's uncertainty while adding a grounding detail", () => {
  const result = feedback("This change probably saves time.", "probably");
  assert.equal(result.suggestion, "This change probably saves time because [specific reason].");
  assert.equal(result.needsDetail, true);
  assert.equal(feedback("Did you know the answer?", "you know").suggestion, "Did you know the answer?");
  assert.equal(feedback("It is a kind of review.", "kind of").suggestion, "It is a [specific type of] review.");
  assert.equal(feedback("Actually, our costs went up.", "actually").suggestion, "In fact, our costs went up.");
  assert.equal(feedback("I think the numbers are wrong.", "i think").suggestion, "I think the numbers are wrong because [specific reason].");
  assert.equal(feedback("I explained it honestly, but he misunderstood.", "honestly").suggestion, "I explained it honestly, but he misunderstood.");
});

test("feedback targets the selected occurrence and leaves a quoted word intact", () => {
  const line = segments("That was a good result. Those are good ideas.");
  const last = line.findLastIndex((part) => part.text === "good");
  assert.equal(expressionFeedback(line, last)?.original, "Those are good ideas.");
  const quoted = feedback("They called it “good” in the report.", "good");
  assert.equal(quoted.original, quoted.suggestion);
  assert.match(quoted.reason, /quotation/);
  const largerQuote = feedback('They wrote “we need good ideas soon” on the board.', "good");
  assert.equal(largerQuote.original, largerQuote.suggestion);
  const multiSentenceQuote = feedback("They said 'The first plan failed. We need good ideas.'", "good");
  assert.equal(multiSentenceQuote.original, multiSentenceQuote.suggestion);
  const quoteWithContraction = feedback("They said ‘we’d need good ideas’.", "good");
  assert.equal(quoteWithContraction.original, quoteWithContraction.suggestion);
  assert.equal(feedback("Good, we can move on.", "good").suggestion, "Good, we can move on.");
  const feeling = feedback("I feel like a fraud sometimes.", "i feel like");
  assert.equal(feeling.suggestion, feeling.original);
  assert.match(feeling.reason, /feeling/);
});

test("a plain span and a missing position have no clickable feedback", () => {
  assert.equal(expressionFeedback(segments("Specific examples help."), 0), null);
  assert.equal(expressionFeedback([], 2), null);
});
