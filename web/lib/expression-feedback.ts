import type { Segment } from "./report-model.ts";

export interface ExpressionFeedback {
  original: string;
  reason: string;
  suggestion: string;
  /** An editable slot marks the detail only the learner can supply. */
  needsDetail: boolean;
}

interface PhraseContext {
  original: string;
  before: string;
  after: string;
}

const SENTENCES = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("en", { granularity: "sentence" }) : null;

function feedback(original: string, reason: string, suggestion = original, needsDetail = false): ExpressionFeedback {
  return { original, reason, suggestion, needsDetail };
}

function firstCapital(text: string): string {
  return text.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
}

function withPhrase(context: PhraseContext, text: string, after = context.after): string {
  const result = `${context.before}${text}${after}`.trim();
  return context.before.trim() === "" ? firstCapital(result) : result;
}

function isQuoted(before: string, after: string): boolean {
  return (
    (before.lastIndexOf("“") > before.lastIndexOf("”") && after.includes("”")) ||
    (/‘(?:[^’]|’(?=\p{L}))*$/u.test(before) && /’(?!\p{L})/u.test(after)) ||
    ((before.match(/"/g)?.length ?? 0) % 2 === 1 && after.includes('"')) ||
    (/(?:^|[\s([{])'(?:[^']|'(?=\p{L}))*$/u.test(before) && /'(?!\p{L})/u.test(after))
  );
}

function withoutPhrase(context: PhraseContext): string {
  const before = context.before.trimEnd();
  const after = context.after.trimStart();
  if (before === "") return firstCapital(after.replace(/^[,;:–—]\s*/, "").trim());
  if (/^[,;–—]/.test(after)) {
    return `${before.replace(/[,;–—]$/, "").trimEnd()} ${after.slice(1).trimStart()}`.trim();
  }
  if (/^[.!?]/.test(after)) return `${before.replace(/[,;–—]$/, "").trimEnd()}${after}`;
  return `${before} ${after}`.trim();
}

/** Keep the wording's degree of certainty. Ask for a reason only when the sentence has no reason cue already. */
function ground(context: PhraseContext, reason: string): ExpressionFeedback {
  if (/[!?]$|\b(?:because|since|given|based on|due to)\b/i.test(context.original)) {
    return feedback(context.original, reason);
  }
  return feedback(context.original, reason, `${context.original.replace(/\.$/, "")} because [specific reason].`, true);
}

function vague(context: PhraseContext, phrase: string): ExpressionFeedback {
  const { original, after } = context;
  const quantity = after.match(/^\s+of\b/i)?.[0];
  if (phrase === "a lot" && quantity) {
    const rest = after.slice(quantity.length);
    const slot = /^\s+(?:questions|calls|people|users|students|ideas|meetings)\b/i.test(rest) ? "[number of]"
      : /^\s+(?:time|money|effort|practice|space)\b/i.test(rest) ? "[measurable amount of]" : "[specific quantity of]";
    return feedback(original, "The listener hears a quantity without knowing its scale. Give a measurement, count, or useful comparison.", withPhrase(context, slot, rest), true);
  }
  if (phrase === "good") {
    const greeting = context.before.trim() === "" && /^\s+(?:morning|afternoon|evening|night|luck)\b/i.test(after);
    if (greeting || (/\bfor\s+$/i.test(context.before) && /^\s*[.!?…]*\s*$/.test(after))) {
      return feedback(original, "This is a fixed expression. Keep the wording when it conveys the greeting, wish, or ending you intended.");
    }
    const noun = after.match(/^\s+(ideas|results|options|examples|outcomes)\b/i);
    if (noun) {
      const rest = after.slice(noun[0].length);
      const qualifier = /\b(?:not|no|never|very|really|quite|pretty|so|rather|\w+n['’]t)\s*$/i.test(context.before);
      if (!qualifier && /^\s+that\s+(?:(?:saved|reduced)\s+(?:time|costs?|wait times?)|improved|helped)\b/i.test(rest)) {
        return feedback(original, "The next part of your sentence already names a benefit. If that is what you meant by “good”, let that detail carry the point.", withoutPhrase(context));
      }
      if (/^\s+(?:that|which|who)\b/i.test(rest)) {
        return feedback(original, "The clause after this phrase already narrows down which ones you mean. Keep it. If the listener asks why they were good, state the criterion separately.");
      }
      if (!qualifier) {
        const name = noun[1]!;
        return feedback(original, `“Good” does not say what made the ${name.toLowerCase()} work for you. Name a criterion such as originality, usefulness, or ease of testing.`, withPhrase(context, `${name} that [meet your criterion]`, rest), true);
      }
    }
  }
  if (phrase === "really" || phrase === "very") {
    return ground(context, "This adds emphasis. Explain what makes the description apply here, so the listener has something specific to picture.");
  }
  if (phrase === "a lot" || phrase === "many ways") {
    return feedback(original, "A broad quantity leaves the scale unclear. Give a count, frequency, or example that supports the claim.", withPhrase(context, phrase === "a lot" ? "[how often or how much]" : "ways such as [one specific example]"), true);
  }
  const description = phrase === "good" || phrase === "bad" || phrase === "nice";
  if (description) {
    if (context.before.trim() === "" && /^\s*[,!–—]/.test(after)) {
      return feedback(original, "Here the word can stand as a short reaction. If you mean to assess an idea or result, say the quality you are reacting to.");
    }
    return feedback(original, `“${phrase}” gives an impression without naming the quality that matters here. Give the listener a quality or an observable result.`, withPhrase(context, "[specific description]"), true);
  }
  return feedback(original, `“${phrase}” leaves the person, action, or item unnamed. Put the specific thing you mean in the sentence.`, withPhrase(context, phrase === "thing" || phrase === "something" ? "[specific item or action]" : "[specific items or actions]"), true);
}

function hedge(context: PhraseContext, phrase: string): ExpressionFeedback {
  const { original, before, after } = context;
  if (phrase === "i feel like" && /^\s+(?:a|an|the|\p{L}+ing)\b/iu.test(after)) {
    return feedback(original, "Here the phrase describes a feeling. Keep it to report what that experience was like, and add a specific moment if the listener needs context.");
  }
  if (phrase === "i think" && /^\s+(?:about|of|so)\b/i.test(after)) {
    return feedback(original, "Here the words describe what you are thinking about or refer back to an earlier idea. Keeping them can be natural when that idea is clear.");
  }
  if (before.trim() === "" && (phrase === "i think" || phrase === "in my opinion") && !/[!?]$/.test(original)) {
    const body = after.replace(/^(?:\s*[,–—]\s*|\s+)(?:that\s+)?/i, "").trim();
    if (/^(?:\S+\s+){1,5}(?:should|ought to)\b/i.test(body)) {
      return feedback(original, "You are already stating a position on what should happen. This puts that position first while keeping it framed as your view.", `My view is that ${body}`);
    }
  }
  return ground(context, "This expresses uncertainty, which can be useful. Keep it if it reflects what you know, and ground the claim in something the listener can check.");
}

function crutch(context: PhraseContext, phrase: string): ExpressionFeedback {
  const { original, before, after } = context;
  const separated = /^\s*[,–—]/.test(after);
  if (phrase === "or something" || phrase === "and stuff") {
    return feedback(original, "The listener is left to guess what else you mean. Name one relevant example or finish with the examples you already gave.", withPhrase(context, phrase === "or something" ? "or [specific alternative]" : "and [another relevant example]"), true);
  }
  if (phrase === "kind of" || phrase === "sort of") {
    if (/\b(?:a|the)\s+$/i.test(before)) {
      return feedback(original, "Here this describes a type. Naming the type gives the listener a more useful distinction.", withPhrase(context, "[specific type of]"), true);
    }
    return ground(context, "This softens the description. If the limit matters, name it or explain what produces the effect instead of making the claim stronger.");
  }
  const hesitation = /^(?:um|uh|er)$/.test(phrase);
  const aside = /^(?:you know|i mean|like i said|basically|honestly)$/.test(phrase);
  if (hesitation || (aside && separated && (before.trim() === "" || /[,–—]\s*$/.test(before)))) {
    const suggestion = withoutPhrase(context);
    if (/\p{L}/u.test(suggestion)) {
      return feedback(original, "Here the phrase delays the point that follows. Try taking a short pause and begin with the substance of the answer.", suggestion);
    }
  }
  if (phrase === "you know" || phrase === "i mean") {
    return feedback(original, "These words can carry meaning when you are talking about what someone knows or clarifying a point. Read this sentence in context before deciding whether to keep them.");
  }
  if (phrase === "actually") {
    const alternate = before.trim() === "" && separated && /\p{L}/u.test(after) ? withPhrase(context, "In fact") : original;
    return feedback(original, "“Actually” can signal a correction. “In fact” also leads into the fact that supports the correction. Keep the contrast if it is doing work here.", alternate);
  }
  if (phrase === "literally") {
    return feedback(original, "“Literally” means something is true in the exact sense. Keep it if that distinction matters here. To show scale, give the actual detail.");
  }
  return feedback(original, "The phrase can be useful if it signals a shift, summary, or correction. If you put it in only to buy time, try the rest of the sentence after a short pause.");
}

/** Explain one word-list match in its own sentence. Never infer a missing fact from the mark. */
export function expressionFeedback(segments: readonly Segment[], index: number): ExpressionFeedback | null {
  const segment = segments[index];
  if (!segment?.mark) return null;
  const answer = segments.map(({ text }) => text).join("");
  const start = segments.slice(0, index).reduce((offset, { text }) => offset + text.length, 0);
  const end = start + segment.text.length;
  const sentence = SENTENCES?.segment(answer).containing(start);
  const inside = sentence && end <= sentence.index + sentence.segment.length;
  const context: PhraseContext = {
    original: (inside ? sentence.segment : answer).trim(),
    before: answer.slice(inside ? sentence.index : 0, start),
    after: answer.slice(end, inside ? sentence.index + sentence.segment.length : answer.length),
  };
  if (isQuoted(answer.slice(0, start), answer.slice(end))) {
    return feedback(context.original, "This appears inside a quotation. Keep the quoted wording and explain what it means in your own words if the listener needs context.");
  }
  const phrase = segment.text.toLowerCase().replace(/\s+/g, " ");
  if (segment.mark === "hedge") return hedge(context, phrase);
  if (segment.mark === "vague") return vague(context, phrase);
  return crutch(context, phrase);
}
