import type { SessionRecord } from "../../src/harness/record.ts";
import type { PracticeReview } from "./practice-review.ts";
import { goals } from "./goals.ts";
import { speechMarks } from "../../src/harness/stats.ts";

export const modes = ["Conversation", "Debate", "Speech", "Simulation", "Level Test"] as const;
export const notes = {
  Conversation: "Tell a story. Ask a question back. Follow one detail at a time.",
  Debate: "Defend one claim, test it against objections and restate it.",
  Speech: "Give an uninterrupted talk, then answer two audience questions.",
  Simulation: "Play the adviser. Ask about a constraint, then negotiate a next step.",
  "Level Test": "Six prompts across conversation, argument and a short talk. This is a practice profile, not a certified language exam.",
};
export function source(r: SessionRecord) {
  return r.ledger.training?.source ?? (r.log.some((t) => t.calls?.some((c) => c.model === "stand-in")) ? "demo" : "legacy");
}
export const modeOf = (r: SessionRecord) => r.ledger.training?.mode ?? "Debate";
/** Exclusion only affects derived results. Keep the exact transcript available to the learner. */
export function withheld(t: SessionRecord["log"][number]) {
  return Boolean(t.excluded || t.signals?.transcriptUncertain);
}

/** The report, History and Progress explain the same decision in the same words. */
export function comparisonReason(r: SessionRecord): string | null {
  if (source(r) === "demo") return "Demo rounds count as practice. Only live rounds enter comparisons.";
  if (source(r) !== "live") return "This older record has no verified training settings.";
  if (r.ended !== "closed") return "The round ended early.";
  if (r.log.length <= 1) return "No answers were recorded.";
  for (const t of r.log) {
    if (!t.turn) continue;
    const turn = `Turn ${t.turn}`;
    if (t.signals?.transcriptUncertain) return `${turn} has an uncertain transcript.`;
    if (t.excluded) return `${turn} was excluded from assessment.`;
    if (t.silent || t.kind === "stuck") return `${turn} was skipped or marked as stuck.`;
    if (t.kind === "clarifying") return `${turn} was a request for clarification.`;
    if (t.observerFailed || !t.observation) return `${turn} could not be read by the examiner.`;
    if (t.signals?.input && t.signals.input !== r.input) return `${turn} used a different input method.`;
    if (t.signals?.assisted) return `${turn} included a pause, replay or help.`;
  }
  return null;
}

export function comparable(r: SessionRecord) {
  return comparisonReason(r) === null;
}
export function group(r: SessionRecord) {
  return [modeOf(r), r.input, r.ledger.training?.difficulty ?? "Standard", r.settings.maxTurns, r.ledger.training?.minutes ?? 0].join(
    " · ",
  );
}

export const selfReview = [
  "Did I say when the change happened and why?",
  "Did I describe my response and its outcome?",
  "Did I state a position in the first sentence?",
  "Did I give a specific case against my position?",
  "Did I link an opening, an example and a request?",
  "Did I address the cost concern directly?",
];

const rules: [RegExp, string, string][] = [
  [/\b(he|she|it) don['’]t\b/i, "$1 doesn't", "Use does with a third-person singular subject."],
  [/\b(we|they|you) was\b/i, "$1 were", "Check subject and verb agreement."],
  [/\b(I|we|they|you) has\b/i, "$1 have", "Check the form of have after this subject."],
  [/^(he|she|it) have\b/i, "$1 has", "Check the singular form of have."],
  [/\b(did|didn't) went\b/i, "$1 go", "Use the base verb after did."],
  [/^((?:I|we|they|you|he|she|it) (?:can|should|must|could|would)) to (\w+)\b/i, "$1 $2", "Use a base verb after a modal."],
  [/\bdiscuss about(?= (?:the|our|my|this|that|their|your)\b)/i, "discuss", "Discuss takes a direct object."],
  [/\binformations\b/i, "information", "Information usually has no plural form."],
  [/\bmore easier\b/i, "easier", "Use one comparative form."],
  [/\bin order to\b/i, "to", "Try a shorter purpose clause."],
  [/\bvery good\b/i, "[specific benefit]", "Name the benefit and who receives it."],
  [/\ba lot of\b/i, "[amount or range]", "Give an amount only if you know it."],
];
export function wording(text: string) {
  // A short local pattern cannot tell an inverted question, quotation or subjunctive
  // from a statement. Limit checks to the sentence they actually matched.
  const sentences = text.trim().split(/(?<=[.!?])\s+/);
  if (/["“”‘]|(?:^|\s)'\w/.test(text)) return [];
  return sentences.flatMap((sentence) => {
    if (sentence.includes("?")) return [];
    return rules.flatMap(([pattern, replacement, reason]) => {
      const match = sentence.match(pattern);
      if (!match) return [];
      const revision = sentence.replace(pattern, replacement);
      return [{ original: sentence, revision: revision.replace(/^[a-z]/, (c) => c.toUpperCase()), reason, phrase: match[0] }];
    });
  });
}

/** Only carry an authored practice cue across rounds, never a previous transcript or free-form model text. */
export function carryGoal(review: PracticeReview) {
  if (review.headline !== "Revise one expression") return review.headline;
  return rules.find(([, , reason]) => reason === review.diagnosis)?.[2] ?? "Rehearse the corrected phrase before you answer.";
}

const request = /\b(?:please|let['’]s|ask you to|I urge|I invite|could you|we should|we need to|I recommend|I propose)\b/i;
const constraint = /\b(?:deadline|budget|cost|before|by|available|afford|limit|requirement|constraint|due)\b|[$€£]\d/i;
const optionalPhrases = /^(?:in order to|very good|a lot of)$/i;

export function goalReview(r: SessionRecord) {
  const goal = r.ledger.training?.focus;
  if (!goal) return null;
  const personal = goals.find((g) => g.cue === goal);
  if (personal) return personal.check;
  const check = rules.find(([, , reason]) => reason === goal);
  const rows = coach(r).rows;
  if (!rows.length) return "No included answers to compare.";
  if (goal === "Follow a detail with a question") {
    const question = rows.find((t) => t.userText!.includes("?"));
    return question
      ? "Read the question in turn " + question.turn + ". Which earlier detail did it follow?"
      : "Which detail could you turn into a follow-up question?";
  }
  if (goal === "Confirm a constraint before you recommend") {
    const mention = rows.find((t) => constraint.test(t.userText!));
    return mention
      ? "Check turn " + mention.turn + ". Did you confirm the constraint before suggesting a solution?"
      : "Which constraint would change your recommendation?";
  }
  if (goal === "Connect your opening to a final request") {
    const opening = rows.find((t) => t.turn === 1);
    if (!opening) return "No included opening to compare.";
    return request.test(opening.userText!)
      ? "Check the request in turn 1 against your opening point."
      : "Read the end of turn 1. What action do you want the audience to take?";
  }
  if (!check) return "Read your new answer once. Where did you apply this goal?";
  const hits = rows.filter((t) => wording(t.userText!).some((edit) => edit.reason === goal)).map((t) => t.turn);
  return hits.length
    ? "The same wording pattern appeared again in turn " + hits.join(", ") + "."
    : "This pattern did not appear in the included replies. Try using the revised wording in another context.";
}

export function coach(r: SessionRecord) {
  const rows = r.log.filter(
    (t) => t.turn && !t.silent && !withheld(t) && t.kind !== "clarifying" && t.kind !== "stuck" && t.userText?.trim(),
  );
  const edits = rows.flatMap((t) => {
    const suggestion = t.suggestion;
    const checks = wording(t.userText!).map((e) => ({ ...e, turn: t.turn }));
    if (!suggestion || t.observerFailed || !t.userText!.includes(suggestion.original)) return checks;
    const revised = t.userText!.replace(suggestion.original, () => suggestion.revision);
    if (/\b(?:does|did|can|could|will|would|should|must)\s+(?:he|she|it)\s+has\b/i.test(revised)) return checks;
    return [
      { ...suggestion, phrase: suggestion.original, turn: t.turn },
      ...checks.filter((c) => !c.original.includes(suggestion.original) && !suggestion.original.includes(c.phrase)),
    ];
  });
  const text = rows.map((t) => t.userText).join(" ");
  const words = text.toLowerCase().match(/[a-z]+(?:['’][a-z]+)?/g) ?? [];
  const links = text.match(/\b(because|however|although|therefore|whereas|for example|instead|as a result|so that)\b/gi) ?? [];
  const observed = rows.filter((t) => !t.observerFailed && t.observation && source(r) === "live");
  const directly = observed.filter((t) => t.observation?.addresses_question === "yes");
  const supported = directly.filter((t) => t.observation?.support === "concrete");
  const timed = rows.filter((t) => t.signals?.input === "voice" && (t.signals.speechMs ?? 0) > 1000);
  const duration = timed.reduce((n, t) => n + t.signals.speechMs!, 0);
  const wpm =
    duration >= 10000 ? Math.round((timed.reduce((n, t) => n + t.userText!.trim().split(/\s+/).length, 0) * 60000) / duration) : null;
  const talk = rows.find((t) => t.turn === (modeOf(r) === "Level Test" ? 5 : 1))?.userText;
  const sentences = talk?.split(/(?<=[.!?])\s+/) ?? [];
  const enough = modeOf(r) === "Level Test" && comparable(r) && observed.length === 6 && words.length >= 80;
  const reason = comparisonReason(r);
  const requirements = [
    [observed.length === 6, "Answer all six tasks in a live round."],
    [words.length >= 80, "Use at least 80 words in total."],
    [directly.length >= 5, "Start each reply with a direct answer."],
    [supported.length > 0, "Support a point with one specific example."],
    [links.length >= 2, "Connect two ideas with a reason or contrast."],
  ] as const;
  const nextStep =
    source(r) === "demo"
      ? "Review your answers and try one again in your own words."
      : (reason ?? requirements.find(([met]) => !met)?.[1] ?? "Try the same structure on an unfamiliar topic.");
  const level = !enough
    ? null
    : directly.length >= 5 && supported.length && links.length >= 2
      ? "3 · Connected responses"
      : directly.length >= 3
        ? "2 · Developing responses"
        : "1 · Focus on direct answers";
  const cards = [
    [
      "Fluency",
      wpm
        ? "About " + wpm + " words/min across timed replies. Transcription delay can affect this estimate."
        : "No reliable speaking rate. Use a longer voice sample.",
    ],
    [
      "Grammar and phrasing",
      edits.length
        ? edits.length + " wording checks. Review context before changing an expression."
        : "No pattern flagged by the available checks. Accuracy is unverified.",
    ],
    [
      "Vocabulary",
      new Set(words).size + " distinct word forms in " + words.length + " words. " + speechMarks(text).length + " word-list matches.",
    ],
    ["Pronunciation", "Not measured. Listen back for stressed words, pauses and clear final consonants."],
    [
      "Coherence",
      links.length ? "Links heard in the text: " + [...new Set(links)].join(", ") : "Try naming a cause and its result in one answer.",
    ],
    [
      "Interaction",
      rows.filter((t) => t.userText!.includes("?")).length +
        " replies contain a question mark. Check the transcript before drawing conclusions.",
    ],
    [
      "Clarity",
      observed.length
        ? directly.length + " of " + observed.length + " observed replies addressed the question directly."
        : "Directness needs live observations.",
    ],
    [
      "Argumentation",
      observed.length ? supported.length + " replies were marked direct with concrete support." : "Support needs live observations.",
    ],
    [
      "Speech delivery",
      talk && (modeOf(r) === "Speech" || modeOf(r) === "Level Test")
        ? "Opening: “" +
          sentences[0]!.slice(0, 180) +
          "”" +
          (sentences.length > 1 ? " Closing: “" + sentences.at(-1)!.slice(-180) + "”" : "") +
          " Listen for a clear request at the end."
        : "Use Speech to review your opening and closing.",
    ],
  ];
  return { cards, edits, level, nextStep, rows, words: words.length, links: links.length, wpm };
}

/** Reuse the same assignment on Home and in the report. */
export function assignment(r: SessionRecord, base: PracticeReview): PracticeReview {
  const mode = modeOf(r);
  const { edits, rows } = coach(r);
  const selected = goals.find((g) => g.cue === r.ledger.training?.focus);
  const vague = rows.find((t) => speechMarks(t.userText!).some((m) => m.kind === "vague"));
  const target = selected?.name === "Precision" ? (vague ?? rows[0]) : selected ? rows[0] : vague;
  const detail =
    target &&
    rows
      .filter((t) => t.turn !== target.turn)
      .flatMap((t) => t.userText!.split(/(?<=[.!?])\s+/).map((s) => ({ turn: t.turn, quote: s.trim() })))
      .find((s) => s.quote.length <= 240 && /\d|\bfor (example|instance)\b/i.test(s.quote));
  // A number is a reading cue. Never assert that two answers support each other.
  const goal = selected ?? (mode === "Conversation" && detail && !edits.some((e) => !optionalPhrases.test(e.phrase)) ? goals[1] : null);
  if (goal && target && mode !== "Level Test") {
    const turn = target.turn;
    const quote = target.userText!.slice(0, 300);
    const evidence = { turn, quote };
    const example = detail && (goal.name === "Precision" || goal.name === "Reasoning") ? detail : undefined;
    return {
      ...base,
      headline: goal.cue,
      evidence,
      detail: example,
      diagnosis: "",
      exercises: [goal.task, goal.check],
      vocabulary: [],
      sentences: [],
      rehearsal: {
        prompt: goal.task,
        pattern: null,
        checks: [goal.check, "Did I keep my intended meaning?"],
        example: { turn, original: quote, revision: quote, needsDetail: false },
      },
    };
  }
  // Keep optional wording changes behind recurring patterns and the purpose of the task.
  const substantive = edits.filter((e) => !optionalPhrases.test(e.phrase));
  const repeated = substantive.find((e) => substantive.some((other) => other.turn !== e.turn && other.reason === e.reason));
  const opening = rows.find((t) => t.turn === (mode === "Level Test" ? 5 : 1));
  const revisitPurpose =
    ((mode === "Speech" || mode === "Level Test") && opening && !request.test(opening.userText!)) ||
    (mode === "Simulation" && !rows.some((t) => constraint.test(t.userText!)));
  const edit = repeated ?? substantive[0] ?? (revisitPurpose ? undefined : edits[0]);
  if (
    mode === "Debate" &&
    (!r.ledger.training ||
      r.log.some((t) => !withheld(t) && t.kind === "evaded") ||
      !edit ||
      r.ledger.weakPoints.some((w) => w.resolvedTurn === null && r.log[w.turn] && !withheld(r.log[w.turn]!)))
  )
    return base;
  const row = opening ?? rows[0];
  const task = edit?.turn ?? row?.turn ?? 0;
  const talk = mode === "Speech" || (mode === "Level Test" && task >= 5);
  const debate = mode === "Debate" || (mode === "Level Test" && (task === 3 || task === 4));
  const headline = edit
    ? "Revise one expression"
    : debate
      ? "Support your position with a specific case"
      : talk
        ? "Connect your opening to a final request"
        : mode === "Simulation"
          ? "Confirm a constraint before you recommend"
          : "Follow a detail with a question";
  const pattern = debate
    ? "I support [position] because [reason]. For example, [case]."
    : talk
      ? "My main point is [message]. For example, [case]. Please [action]."
      : mode === "Simulation"
        ? "Given [constraint], I suggest [option]. Would [next step] work?"
        : "What was your experience with [detail]?";
  const prompt = edit
    ? "How would you say this again in your own words?"
    : debate
      ? "Which example would test your position?"
      : talk
        ? "What should your audience remember and do?"
        : mode === "Simulation"
          ? "What would you ask before offering a solution?"
          : "How would you invite the other person into the conversation?";
  const original = edit?.original ?? row?.userText?.slice(0, 300);
  const evidence = original ? { turn: edit?.turn ?? row!.turn, quote: original } : null;
  const exercises = [edit?.reason ?? "Use one detail from the original exchange.", "Speak without looking at the draft. Listen back once."];
  return {
    ...base,
    headline,
    diagnosis: edit?.reason ?? (row ? "" : "No assessable answer yet. Try the question below."),
    evidence,
    exercises,
    vocabulary:
      mode === "Conversation"
        ? []
        : [
            talk
              ? { text: "takeaway", meaning: "The point to remember.", example: "The main takeaway is that timing matters." }
              : { text: "priority", meaning: "What needs attention first.", example: "Which of these is your priority?" },
          ],
    sentences:
      mode === "Conversation"
        ? []
        : [
            {
              pattern,
              example: talk
                ? "The deadline has moved. Please confirm your availability today."
                : mode === "Simulation"
                  ? "Given the deadline, I suggest a short trial. Could we start tomorrow?"
                  : debate
                    ? "I favour a trial because demand is uncertain. Only two teams signed up."
                    : "Which detail would you ask about next?",
            },
          ],
    rehearsal: {
      prompt,
      pattern,
      checks: [
        "Did I keep my intended meaning?",
        debate ? "Did I support the claim?" : talk ? "Did I name the next action?" : "Did I leave room for a reply?",
      ],
      example: evidence
        ? {
            turn: evidence.turn,
            original: evidence.quote,
            revision: edit?.revision ?? pattern,
            needsDetail: !edit || edit.revision.includes("["),
          }
        : null,
    },
  };
}
