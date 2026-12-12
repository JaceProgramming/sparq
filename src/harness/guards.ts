import type { Move } from "./types.ts";

/**
 * Output guards: code that checks every examiner line before it is spoken.
 * A prompt asks the writer to be brief and never to praise; these checks are
 * what makes that true. A rejected line is fixed by code where possible, then
 * rewritten once by the model, then replaced by a fixed line for the move.
 *
 * The praise and reassurance lexicons are a net, not a proof: they catch the
 * common wordings. What they miss is measured by the eval's judge.
 */

export type ViolationCode =
  | "empty"
  | "too_long"
  | "no_question"
  | "multi_question"
  | "not_final_question"
  | "question_in_close"
  | "praise"
  | "opinion"
  | "markup";

export interface Violation {
  code: ViolationCode;
  detail: string;
}

export interface GuardResult {
  ok: boolean;
  violations: Violation[];
  words: number;
  questions: number;
}

/** Normalise a model's line: one line, straight quotes, no wrapping quotes, no speaker label. */
export function tidy(text: string): string {
  let t = text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
  t = t.replace(/^(?:examiner|coach|ai|assistant)\s*:\s*/i, "");
  const wrapped = /^"([^"]*)"$/.exec(t);
  if (wrapped?.[1]) t = wrapped[1].trim();
  return t;
}

export function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

/**
 * Split at sentence-ending punctuation that is followed by a space, so "2.5"
 * stays whole. Joining the pieces with single spaces restores a tidied line.
 */
function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?]["')\]]*)\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * The line without its quoted spans. Quoted words belong to the learner (a
 * phrase handed back to them, the start of a sentence for them to finish), so
 * they are not the examiner's verdict or opinion.
 */
function unquoted(text: string): string {
  return text.replace(/"[^"]*"/g, " ").replace(/\s+/g, " ").trim();
}

const FILLER = String.raw`(?:(?:okay|ok|alright|all right|so|well|hmm|mm|now|ah|oh)[,.]?\s+)?`;

// One-word verdicts. They count only when punctuation follows, so "Good for
// whom?", "Exactly how many?" and "Right now, what is your position?" pass.
const VERDICT = String.raw`(?:great|good|nice|excellent|interesting|fascinating|fair|right|exactly|absolutely|true|sure|indeed|agreed|correct|precisely|perfect|wonderful|awesome|brilliant|lovely|of course|yes|yeah|yep|wow|got it|i see|makes sense|understood|noted|thanks|thank you|fair enough|point taken|well said|well put|well done|well argued|well reasoned|nicely put|nicely done)`;

// "Good point", "That's a fair distinction", "Strong answer". These also count
// before "but" or "and"; "Good work is hard to measure" passes.
const COMPLIMENT =
  String.raw`(?:(?:that was|that's|that is|this is|it's|it is)\s+)?(?:(?:a|an|some|really|very|pretty)\s+)*` +
  String.raw`(?:good|great|nice|excellent|strong|solid|impressive|fair|interesting|sharp|valid)\s+` +
  String.raw`(?:work|job|session|effort|talk|discussion|progress|thinking|reasoning|argument|answer|point|example|start|question|catch|call|observation|distinction|thought|idea|one|definition|try|attempt)`;

/** A verdict on the learner's answer at the start of a sentence. */
const OPENER = new RegExp(
  "^" +
    FILLER +
    "(?:" +
    VERDICT +
    String.raw`\s*(?:[.,!;:—–-]|$)` +
    "|" +
    COMPLIMENT +
    String.raw`\s*(?:[.,!;:—–-]|$|(?:but|and|so|though|although|today|there|here)\b)` +
    ")",
  "i",
);

/**
 * The clauses of a sentence: what a comma, semicolon, colon or dash sets apart.
 * A verdict can open any of them ("That is time, good work today.").
 */
function splitClauses(sentence: string): string[] {
  return sentence
    .split(/\s*[,;:—–]\s+|\s+-\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// Verdicts of two words or more. Unlike "good" or "right" they are not also
// ordinary words in a list ("Is it good, fair, or cheap?"), so they count at
// the start of any clause, not only at the start of the sentence.
const SPOKEN_VERDICT = String.raw`(?:well done|well said|well put|well argued|well reasoned|nicely put|nicely done|thank you|thanks|got it|i see|makes sense|fair enough|point taken)`;

// Inside a sentence "a good one" and "good work" are usually items in a list
// the examiner is asking about ("..., a good one and a bad one: which ...?").
// So a compliment in a later clause counts only in the shapes a verdict takes:
// it names something only the learner's turn can be ("good point"), it is led
// in by "that was" or "it is", it ends a statement ("nice job."), or it is
// said of the moment ("good work today").
const COMPLIMENT_WORDS = String.raw`(?:(?:a|an|some|really|very|pretty)\s+)*(?:good|great|nice|excellent|strong|solid|impressive|fair|interesting|sharp|valid)\s+`;
const ANY_NOUN = String.raw`(?:work|job|session|effort|talk|discussion|progress|thinking|reasoning|argument|answer|point|example|start|question|catch|call|observation|distinction|thought|idea|one|definition|try|attempt)`;
const TURN_NOUN = String.raw`(?:point|answer|example|question|catch|call|observation|distinction|thought|try|attempt|effort)`;
const LED_IN = String.raw`(?:that was|that's|that is|this is|it's|it is)\s+`;

/** A verdict at the start of a clause inside a sentence. */
const CLAUSE_OPENER = new RegExp(
  "^" +
    FILLER +
    "(?:" +
    [
      SPOKEN_VERDICT + String.raw`\s*(?:[.!]|$)`,
      LED_IN + COMPLIMENT_WORDS + ANY_NOUN + String.raw`\s*(?:[.!]|$|(?:but|and|so|though|although|today|there|here)\b)`,
      COMPLIMENT_WORDS + TURN_NOUN + String.raw`\s*(?:[.!]|$|(?:but|so|though|although)\b)`,
      COMPLIMENT_WORDS + ANY_NOUN + String.raw`\s*[.!]$`,
      COMPLIMENT_WORDS + ANY_NOUN + String.raw`\s+(?:today|there|here)\s*(?:[.!]|$)`,
    ].join("|") +
    ")",
  "i",
);

// Reassurance: words that tell the learner how they are doing, or that the
// question may wait. They count at the start of a clause, where the examiner
// is speaking for itself. "Is there no rush to hire?" and "Managers don't
// worry about that; why?" are questions about the topic and pass.
const END = String.raw`\s*(?:[.!]|$)`;
/** Told to the learner: these read as reassurance whatever leads in to them. */
const REASSURE_TOLD = [
  String.raw`take (?:all )?(?:your|the) time(?: you need)?\s*(?:[.!]|$|(?:with|to|on|and|here|now)\b)`,
  String.raw`take (?:a|one|another) (?:moment|second|minute|breath)\s*(?:[.!]|$|(?:to|and|then|here|if)\b)`,
  String.raw`no (?:rush|hurry|pressure|worries|problem)\s*(?:[.!]|$|(?:here|at all|on this)\b)`,
  String.raw`(?:don't|do not) (?:worry|panic|stress)\b`,
  // "Do not rush to the conclusion" is an instruction about the argument. Alone it is about the clock.
  String.raw`(?:don't|do not) rush` + END,
  String.raw`not to worry\b`,
  String.raw`you(?:'re| are) doing (?:just )?(?:fine|well|great|good|okay|ok|alright)\s*(?:[.!]|$|(?:so far|here)\b)`,
  String.raw`i know (?:this|that|it)(?:'s| is) (?:hard|difficult|tough|tricky|not easy)\b`,
  String.raw`you(?:'ve| have) got this\b`,
  String.raw`you can do (?:it|this)` + END,
];
/**
 * Stated as a fact. After "so" such a clause is the learner's own point put
 * back to them ("So there is no pressure, then who ships?"), so "so" does not
 * lead in to these.
 */
const REASSURE_STATED = [
  String.raw`there(?:'s| is) no (?:rush|hurry|pressure|worries|problem)\s*(?:[.!]|$|(?:here|at all|on this)\b)`,
  String.raw`(?:it|that)(?:'s| is) (?:ok|okay|fine|alright|all right)\s*(?:[.!]|$|(?:to|if)\b)`,
  String.raw`there (?:are|is) no (?:wrong|bad|right or wrong) answers?\b`,
  String.raw`(?:that's|that is|this is|it's|it is) (?:a|an) (?:hard|tough|difficult|tricky) (?:one|question)\b`,
];
const QUIET_FILLER = String.raw`(?:(?:okay|ok|alright|all right|well|hmm|mm|now|ah|oh)[,.]?\s+)?`;
const REASSURE_OPENER = new RegExp(
  "^(?:" +
    FILLER +
    String.raw`(?:please\s+)?(?:` +
    REASSURE_TOLD.join("|") +
    ")|" +
    QUIET_FILLER +
    "(?:" +
    REASSURE_STATED.join("|") +
    "))",
  "i",
);

/** Reassurance that reads the same wherever it sits in the line. "Whenever you are ready to hire" is about hiring. */
const REASSURE_ANYWHERE = /\bwhenever you(?:'re| are) ready\b(?!\s+(?:to|for)\b)/i;

/** A clause that hands the clause beside it back to the learner as their words: "..., you said; ...". */
const REPORT_TAG = /^(?:as )?you (?:said|say|claimed|claim|argued|argue|told me|think|believe|mean|meant)\b[\s.]*$/i;

// Words that make the next clause a hypothetical, or a report of what the
// learner holds, and not the examiner's own verdict: "If that's true, ...",
// "What would show that you're right?".
const NOT_OWN = String.raw`(?<!\b(?:if|whether|suppose|supposing|assuming|assume|unless|when|say|said|says|claim|claimed|think|believe|argue|argued|imagine|mean|meant|sure|certain|know|show|shows|prove|proves|that)\s)`;

/** Verdicts that can sit anywhere in a line. */
const PRAISE: RegExp[] = [
  new RegExp(
    NOT_OWN +
      String.raw`\bthat(?:'s| is| was| sounds| seems)\s+(?:(?:a|an|the|quite|very|really|pretty|so|such an?|much|more)\s+)*` +
      String.raw`(?:good|great|excellent|fair|valid|solid|sharp|nice|interesting|fascinating|insightful|thoughtful|compelling|reasonable|legitimate|helpful|true|right|correct|clearer|better|fine|understandable)\b`,
    "i",
  ),
  /\byou(?:'ve| have)?\s+(?:make|made|raise|raised|have|got|give|gave)\s+(?:a|an|some)\s+(?:\w+\s+)?(?:good|great|fair|valid|interesting|excellent|strong|solid|important|reasonable)\s+(?:point|case|argument|example|distinction|observation|question)s?\b/i,
  /\b(?:i agree|i'd agree|i would agree|i like (?:that|this|your|how)|i love (?:that|this|your|how)|i appreciate|i see what you mean|i see your point|i understand (?:that|your|what you|why you|you)|i hear you|fair enough|thanks for|thank you for|you're onto something|you are onto something|now we're getting somewhere|point taken|you did (?:well|great|good))\b/i,
  new RegExp(NOT_OWN + String.raw`\byou(?:'re| are) (?:absolutely |quite |completely )?(?:right|correct)\b`, "i"),
  new RegExp(NOT_OWN + String.raw`\b(?:that|this|it) makes (?:a lot of |perfect |total |more |good )?sense\b`, "i"),
];

// The examiner's own view on the topic.
const OPINION =
  /\b(?:i think|i believe|i feel|i'd say|i would say|i'd argue|i would argue|in my (?:opinion|view|experience)|personally|my (?:view|opinion|take|answer) is|the (?:answer|truth|reality) is)\b/i;

const MARKUP = /[*#`~]|^\s*(?:[-•]|\d+[.)])\s|\p{Extended_Pictographic}/u;

/** The first phrase in `text` that passes a verdict on the learner, or null. */
export function findPraise(text: string): string | null {
  const own = unquoted(tidy(text));
  for (const sentence of splitSentences(own)) {
    const opener = OPENER.exec(sentence.replace(/^[^\p{L}]+/u, ""));
    if (opener) return opener[0].trim();
    for (const clause of splitClauses(sentence).slice(1)) {
      const inside = CLAUSE_OPENER.exec(clause);
      if (inside) return inside[0].trim();
    }
  }
  for (const pattern of PRAISE) {
    const hit = pattern.exec(own);
    if (hit) return hit[0].trim();
  }
  return null;
}

/** The first phrase in `text` that reassures the learner, or null. */
export function findReassurance(text: string): string | null {
  const own = unquoted(tidy(text));
  for (const sentence of splitSentences(own)) {
    const clauses = splitClauses(sentence);
    for (const [i, clause] of clauses.entries()) {
      // "It is okay to charge more, you said; ..." reports the learner's view. It is not the examiner's comfort.
      if (REPORT_TAG.test(clauses[i - 1] ?? "") || REPORT_TAG.test(clauses[i + 1] ?? "")) continue;
      const opener = REASSURE_OPENER.exec(clause.replace(/^[^\p{L}]+/u, ""));
      if (opener) return opener[0].trim();
    }
  }
  return REASSURE_ANYWHERE.exec(own)?.[0].trim() ?? null;
}

/** Anything in a sentence that tells the learner how they did or how they are doing. */
function findVerdict(text: string): string | null {
  return findPraise(text) ?? findReassurance(text);
}

export function check(raw: string, move: Move, maxWords: number): GuardResult {
  const text = tidy(raw);
  const violations: Violation[] = [];
  const words = countWords(text);
  const questions = (text.match(/\?/g) ?? []).length;

  if (words === 0) {
    return { ok: false, violations: [{ code: "empty", detail: "the line is empty" }], words, questions };
  }
  if (words > maxWords) violations.push({ code: "too_long", detail: `${words} words; the limit is ${maxWords}` });

  if (move.kind === "close") {
    if (questions > 0) violations.push({ code: "question_in_close", detail: "the closing line asks a question" });
  } else if (questions === 0) {
    violations.push({ code: "no_question", detail: "it does not ask a question" });
  } else if (questions > 1) {
    violations.push({ code: "multi_question", detail: `it asks ${questions} questions; ask one` });
  } else if (!/\?["')\]]*$/.test(text)) {
    violations.push({ code: "not_final_question", detail: "it keeps talking after the question" });
  }

  const praise = findPraise(text);
  if (praise) {
    violations.push({ code: "praise", detail: `"${praise}" passes a verdict on the learner's answer` });
  } else {
    // Reassurance is the same kind of signal: it tells the learner how they are doing.
    const soothing = findReassurance(text);
    if (soothing) violations.push({ code: "praise", detail: `"${soothing}" reassures the learner; say nothing about how they are doing` });
  }

  // A deflect line has to mention the view it withholds ("My view is not the subject").
  if (move.kind !== "deflect") {
    const opinion = OPINION.exec(unquoted(text));
    if (opinion) violations.push({ code: "opinion", detail: `"${opinion[0]}" gives the examiner's own view` });
  }
  if (MARKUP.test(text)) {
    violations.push({ code: "markup", detail: "it contains formatting or symbols that cannot be spoken" });
  }

  return { ok: violations.length === 0, violations, words, questions };
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Fix a rejected line without a model call, when the fix is mechanical: drop a
 * verdict that opens the line, keep the first question when there are several,
 * cut what follows the question. Returns a line that passes, or null.
 */
export function repair(raw: string, move: Move, maxWords: number): string | null {
  const text = tidy(raw);
  let sentences = splitSentences(text);

  // "Good point. What is your evidence?" -> "What is your evidence?"
  // "Take your time. What is your evidence?" -> "What is your evidence?"
  sentences = sentences.filter((s) => s.includes("?") || findVerdict(s) === null);

  // "Right, so what is your evidence?" -> "So what is your evidence?"
  sentences = sentences.map((s) => {
    const opener = OPENER.exec(s);
    if (!opener || opener[0].length >= s.length) return s;
    return capitalise(s.slice(opener[0].length).trim());
  });

  if (move.kind !== "close") {
    // Keep the lead-in and the first question; drop later questions and trailing statements.
    const firstQuestion = sentences.findIndex((s) => s.includes("?"));
    if (firstQuestion >= 0) sentences = sentences.slice(0, firstQuestion + 1);
  }

  const candidate = sentences.join(" ").trim();
  if (!candidate || candidate === text) return null;
  return check(candidate, move, maxWords).ok ? candidate : null;
}

/** Text from the ledger made safe to put inside a fixed line: no quotes, question marks or symbols, capped in length. */
function quotable(text: string, maxWords: number): string {
  const words = text
    .replace(/["“”?*#`~]/g, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return words.length <= maxWords ? words.join(" ") : `${words.slice(0, maxWords).join(" ")}...`;
}

/** The pending question, if it is short enough to re-ask after a lead-in of `leadWords` words. */
function reask(pending: string, leadWords: number, maxWords: number): string {
  const p = tidy(pending);
  const usable = (p.match(/\?/g) ?? []).length === 1 && p.endsWith("?") && countWords(p) + leadWords <= maxWords;
  return usable ? p : "What is your answer to the question I asked?";
}

/**
 * The opening line. Fixed wording, so every session and every eval dialog
 * starts with the motion when it fits the session guards.
 */
export function openingLine(topic: string): string {
  const motion = topic.trim().replace(/[.?!\s]+$/, "");
  return `Here is the motion: ${motion}. Where do you stand, in one sentence?`;
}

/**
 * A fixed line for each move, used when the writer fails the guards twice or
 * the call itself fails. Blunt, but always within the rules, so the examiner
 * never goes silent and never says something the guards rejected.
 */
export function fallbackLine(move: Move, topic: string, maxWords: number): string {
  switch (move.kind) {
    case "follow_up":
      return move.prompt;
    case "open":
      return openingLine(topic);
    case "lock_claim":
      return "What is the one claim you are prepared to defend here?";
    case "probe_definition":
      return `What exactly do you mean by "${quotable(move.term, 4)}"?`;
    case "drill_assumption":
      if(move.neutral)return "What evidence would help you decide whether the motion holds?";
      return move.attempt <= 1
        ? "What evidence makes you confident in that claim?"
        : "What is one specific case, with a name or a number, that shows it?";
    case "stress_counterexample":
      if(move.neutral)return "When might the motion fail?";
      if(move.boundary)return "Where would you draw the limit of that argument?";
      return "What is the strongest case against your claim, and why does your claim survive it?";
    case "stress_contradiction":
      return `Earlier you said "${quotable(move.earlier, 8)}". How does that fit with what you just said?`;
    case "request_synthesis":
      return "What is your position now, in two sentences, conclusion first?";
    case "redirect":
      return move.cause === "repetition"
        ? `You repeated your claim. ${reask(move.pending, 4, maxWords)}`
        : `That did not answer the question. ${reask(move.pending, 6, maxWords)}`;
    case "deflect":
      return `My view is not the subject here. ${reask(move.pending, 7, maxWords)}`;
    case "simplify":
      return "Try a smaller version: what is one thing you are sure of here?";
    case "scaffold":
      return move.level === 1
        ? "Which matters more to your position: what it costs, or who it affects?"
        : 'Can you finish this sentence: "The main reason is..."?';
    case "close":
      return "That is time. We stop here.";
  }
}

/** Violations as plain sentences, for the rewrite request. */
export function describe(violations: Violation[]): string[] {
  return violations.map((v) => v.detail);
}
