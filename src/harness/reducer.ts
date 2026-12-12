import type { HarnessConfig } from "./config.ts";
import type { Observation } from "./observation.ts";
import type { DialogueDetail, Ledger, Move, MoveKind, State, Support, TurnKind, WeakKind } from "./types.ts";

/**
 * The Socratic state machine. Pure: (ledger, observation) -> (ledger, move),
 * with no model call and no I/O, so every transition is unit-tested and a
 * prompt change can never alter when the examiner redirects, scaffolds or
 * moves on.
 */

const SUPPORT_RANK: Record<Support, number> = { none: 0, anecdote: 1, concrete: 2 };
const norm = (s: string) => s.trim().toLowerCase();
/**
 * The interrupts: moves that deal with a turn that did not answer. They leave
 * the question on record standing. The same list as INTERRUPTS in types.ts,
 * written out here because this file imports types only; a test holds the two together.
 */
const HELP: readonly MoveKind[] = ["redirect", "deflect", "simplify", "scaffold"];

export function createLedger(topic: string): Ledger {
  return {
    topic,
    state: "CLAIM_LOCK",
    thesis: null,
    thesisHistory: [],
    claims: [],
    definitions: [],
    vagueQueue: [],
    probedTerms: [],
    contradictions: [],
    weakPoints: [],
    support: "none",
    notes: [],
    pending: null,
    asked: null,
    lastMove: null,
    finalAsked: false,
    counters: {
      turn: 0,
      lockAttempts: 0,
      probes: 0,
      drills: 0,
      stress: 0,
      cycles: 0,
      stuckStreak: 0,
      evasionStreak: 0,
      deflectStreak: 0,
      repeatStreak: 0,
    },
  };
}

/**
 * What the harness takes a learner turn to be. One label per turn: the first
 * that applies wins, so a learner who is stuck is never also "evading".
 */
export function turnKind(obs: Observation, state: State): TurnKind {
  if (obs.engagement === "stuck") return "stuck";
  // An appended "Do you agree?" does not erase the answer. A bare request for the answer still gets deflected.
  if (obs.asks_examiner_opinion) {
    const supplied = obs.thesis?.trim() || obs.support !== "none" || obs.new_claims.some((c) => c.trim()) ||
      obs.resolved_terms.some((r) => r.term.trim() && r.meaning.trim());
    return supplied && obs.addresses_question !== "no" ? "answered" : "asked_back";
  }
  if (obs.addresses_question === "no") return "evaded";
  // While the claim is still being locked, restating it is what was asked for.
  if (obs.repeats_without_new_support && state !== "CLAIM_LOCK") return "repeated";
  return "answered";
}

/** Keep a bounded set of exact statements. A later statement by the same speaker replaces their previous one. */
function remember(L: Ledger, speaker: DialogueDetail["speaker"], text: string): void {
  const dialogue = L.dialogue;
  if (!dialogue) return;
  const mode = L.training?.mode;
  const turn = L.counters.turn;
  for (const sentence of text.split(/(?<=[.!?])\s+/).slice(0, 6)) {
    const quote = sentence.trim();
    if (!quote || quote.length > 180 || quote.includes("?") || /^(?:what|when|how|who|why|where|can you|could you|would you|do you|if)\b/i.test(quote))
      continue;
    // Returning the learner's words to them does not turn them into the other party's requirement.
    if (speaker === "examiner" && (!/^(?:I|we|my|our)\b/i.test(quote) || /["“”]/.test(quote))) continue;
    let topic: DialogueDetail["topic"] | undefined;
    if (mode === "Simulation") {
      if (/\b(?:budget|costs?|price|spend|afford|dollars?|pounds?|euros?)\b|[$£€]\d/i.test(quote)) topic = "budget";
      else if (/\b(?:deadline|by (?:\d+|next|tomorrow|noon|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|schedule|due|time limit)\b/i.test(quote)) topic = "deadline";
      else if (/\b(?:cannot|can't|must|limited|only have|need to)\b/i.test(quote)) topic = "constraint";
      else if (/\b(?:agree|agreed|settled|confirmed|let's|we will|we'll)\b/i.test(quote)) topic = "agreement";
    } else if (mode === "Conversation") {
      if (/\b(?:eventually|finally|as a result|in the end|ended up|since then)\b/i.test(quote)) topic = "outcome";
      else if (!dialogue.details.some((d) => d.topic === "event") || /^(actually|correction|I meant|I mean)\b/i.test(quote)) topic = "event";
    } else if (mode === "Speech" && turn === 1 && !dialogue.details.length) topic = "message";
    if (!topic || dialogue.details.some((d) => d.speaker === speaker && d.quote === quote)) continue;
    dialogue.details = dialogue.details.filter((d) => d.speaker !== speaker || d.topic !== topic);
    dialogue.details.push({ speaker, turn, topic, quote });
  }
}

/** Prefer a useful unanswered angle, then return to the remaining prompts in order. */
function followUp(L: Ledger, questions: string[], last: boolean, evidence?: string): Move {
  const dialogue = L.dialogue!;
  let preferred: string | undefined;
  if (L.training?.mode === "Simulation") {
    const latest = dialogue.details.findLast((d) => d.speaker === "learner" && d.turn === L.counters.turn);
    switch (latest?.topic) {
      case "budget": preferred = "Which option would stay within that budget?"; break;
      case "deadline": preferred = "What could we deliver before that deadline?"; break;
      case "constraint": preferred = "Which part of the plan could change to meet that constraint?"; break;
      case "agreement": preferred = "Who would take the first step?"; break;
    }
  } else if (L.training?.mode === "Conversation" && evidence) {
    if (dialogue.details.some((d) => d.topic === "outcome" && d.turn === L.counters.turn))
      preferred = "How has your view changed since then?";
    else if (/\b(?:because|due to|led to)\b/i.test(evidence)) preferred = "How did that affect you?";
    else if (/\b(?:felt|worried|surprised|disappointed|excited)\b/i.test(evidence)) preferred = "How did you react then?";
  }
  const final = questions.at(-1)!;
  const prompt = last ? final : [preferred, ...questions.slice(0, -1)].find((q) => q && !dialogue.prompts.includes(q)) ?? final;
  dialogue.prompts.push(prompt);
  return { kind: "follow_up", prompt };
}

/** Advance one learner turn. Returns a new ledger; the input is not modified. */
export function step(prev: Ledger, obs: Observation, cfg: HarnessConfig, clarification = false, evidence?: string): { ledger: Ledger; move: Move } {
  const L = structuredClone(prev);
  L.counters.turn += 1;
  const training = L.training;
  if (training && training.mode !== "Debate" && training.mode !== "Level Test") {
    L.dialogue ??= { details: [], prompts: [] };
    if (clarification || turnKind(obs, L.state) !== "answered" || obs.addresses_question !== "yes") evidence = undefined;
    if (evidence) remember(L, "learner", evidence);
  }
  if (clarification) {
    // Clarification spends one exchange, but is never evidence of evasion.
    L.notes.push({ turn: L.counters.turn, summary: "Requested clarification." });
    Object.assign(L.counters, { stuckStreak: 0, deflectStreak: 0, evasionStreak: 0, repeatStreak: 0 });
  } else absorb(L, obs);
  let move: Move;
  const turn = L.counters.turn;
  if (turn >= cfg.maxTurns || L.state === "DONE") {
    L.state = "DONE";
    move = { kind: "close" };
  } else if (training && training.mode !== "Debate") {
    const mode = training.mode;
    const last = turn === cfg.maxTurns - 1;
    if (mode === "Level Test") {
      const questions = [
        "What happened next, and how did you respond?",
        "What is your position on the statement shown above?",
        "What example might challenge your position?",
        "In a ninety-second talk, how would you persuade a new audience to act on this issue?",
        "What would you say to someone who cannot afford that change?",
      ];
      move = { kind: "follow_up", prompt: questions[turn - 1] ?? "How would you sum up your recommendation?" };
    } else if (mode !== "Speech" && (clarification || obs.engagement === "stuck")) {
      move = { kind: "simplify", pending: L.pending ?? L.topic };
    } else {
      const guided = training.difficulty === "Guided";
      const challenge = training.difficulty === "Challenge";
      const questions =
        mode === "Speech"
          ? [
              obs.engagement === "stuck" || clarification
                ? "What one message should the audience remember?"
                : guided
                  ? "Can you give one example?"
                  : challenge
                    ? "Which assumption could undermine your recommendation?"
                    : "Which detail best supports your main message?",
              obs.engagement === "stuck" || clarification
                ? "What one action would you ask the audience to take?"
                : "What should the audience do next?",
            ]
          : mode === "Simulation"
            ? [
                guided
                  ? "What can we do first?"
                  : challenge
                    ? "Which trade-off would you ask me to consider?"
                    : "What would you need to know before recommending an option?",
                "What would that involve for me?",
                "What alternative can you offer?",
                "How would we handle a delay?",
                "Which part could we try first?",
                "Who would be responsible for that?",
                "How would we know it was working?",
                "What if I need to change the plan?",
                "Which part takes the most time?",
                "What would you need from me?",
                "Who else needs to be involved?",
                "How soon could you update me?",
                "What might we have overlooked?",
                "How would you explain our options to someone else?",
                "What should we agree on today?",
              ]
            : [
                guided ? "What happened first?" : challenge ? "What did you expect to happen instead?" : "What led you to that?",
                "How did that affect you?",
                "What happened next?",
                "What surprised you about that?",
                "Who saw it differently?",
                "What did they say?",
                "How did you react then?",
                "Which part was hardest to explain?",
                "What would a friend have noticed?",
                "How has your view changed since then?",
                "When have you felt something similar?",
                "What made that time different?",
                "Which detail do you still remember?",
                "What would you ask someone in the same situation?",
                "How would you handle it now?",
              ];
      move = followUp(L, questions, last, evidence);
    }
  } else if (clarification && turn !== cfg.maxTurns - 1) {
    move = { kind: "simplify", pending: L.pending ?? L.topic };
  } else {
    move = decide(L, obs, cfg);
    if (move.kind === "request_synthesis" && !move.final && turn === cfg.maxTurns - 2) {
      L.state = "STRESS_TEST";
      move = { kind: "stress_counterexample", attempt: ++L.counters.stress, boundary: true };
    }
    if (L.thesisHistory.at(-1)?.from === "motion" && (move.kind === "drill_assumption" || move.kind === "stress_counterexample")) {
      move = { ...move, neutral: true };
    }
  }
  L.lastMove = move;
  return { ledger: L, move };
}

/** Record which question is on the table once the examiner's line is final. */
export function commitUtterance(prev: Ledger, move: Move, text: string): Ledger {
  const L = structuredClone(prev);
  if (L.training?.mode === "Simulation" && move.kind === "follow_up") remember(L, "examiner", text);
  if (move.kind === "close") {
    L.pending = null;
    L.asked = null;
  } else {
    // A redirect or deflect re-asks the question that was already pending.
    if (move.kind !== "redirect" && move.kind !== "deflect") L.pending = text;
    // Only a move that is not an interrupt puts a new question to the learner. Help with a question is still about that question.
    if (!HELP.includes(move.kind)) L.asked = text;
  }
  L.lastMove = move;
  return L;
}

/** Note something the learner has not done. One open note of each wording at a time. */
function weak(L: Ledger, kind: WeakKind, note: string, about: { term?: string; question?: string } = {}): void {
  if (L.weakPoints.some((w) => w.resolvedTurn === null && w.note === note)) return;
  L.weakPoints.push({
    kind,
    note,
    turn: L.counters.turn,
    term: about.term ?? null,
    question: about.question ?? null,
    resolvedTurn: null,
  });
}

/** The learner did it after all. The note stays, with the turn at which it stopped being true. */
function resolve(L: Ledger, kind: WeakKind, term?: string): void {
  for (const w of L.weakPoints) {
    if (w.kind !== kind || w.resolvedTurn !== null) continue;
    if (term !== undefined && norm(w.term ?? "") !== norm(term)) continue;
    w.resolvedTurn = L.counters.turn;
  }
}

function addClaim(L: Ledger, text: string, turn: number): void {
  const t = text.trim();
  if (!t || L.claims.some((c) => norm(c.text) === norm(t))) return;
  L.claims.push({ id: `c${L.claims.length + 1}`, text: t, turn });
}

function absorb(L: Ledger, obs: Observation): void {
  const c = L.counters;
  const turn = c.turn;
  L.notes.push({ turn, summary: obs.summary });

  const kind = turnKind(obs, L.state);
  c.stuckStreak = kind === "stuck" ? c.stuckStreak + 1 : 0;
  c.deflectStreak = kind === "asked_back" ? c.deflectStreak + 1 : 0;
  c.evasionStreak = kind === "evaded" ? c.evasionStreak + 1 : 0;
  c.repeatStreak = kind === "repeated" ? c.repeatStreak + 1 : 0;
  // A story, a role-play question or a speech opening is not a debate position.
  if (L.training && L.training.mode !== "Debate") return;

  // A contradiction is worth keeping even from a turn that dodged the question.
  if (obs.contradiction) {
    const claim = L.claims.find((x) => x.id === obs.contradiction?.claim_id);
    if (claim && !L.contradictions.some((x) => x.claimId === claim.id)) {
      L.contradictions.push({
        claimId: claim.id,
        earlier: claim.text,
        why: obs.contradiction.why,
        turn,
        raised: false,
      });
    }
  }

  // Only a responsive turn adds to the argument. Content from a dodge would pollute the ledger.
  if (kind === "stuck" || kind === "asked_back" || kind === "evaded") return;

  const thesis = obs.thesis?.trim();
  // The motion standing in for a claim is not theirs. The first claim they state replaces it.
  const standIn = L.thesisHistory.at(-1)?.from === "motion";
  const mayChange = L.thesis === null || standIn || obs.stance === "revises" || obs.stance === "concedes";
  // Said in the motion's own words it is still the first claim that is theirs.
  if (thesis && mayChange && (standIn || norm(thesis) !== norm(L.thesis ?? ""))) {
    L.thesis = thesis;
    L.thesisHistory.push({ turn, text: thesis, from: "learner" });
    addClaim(L, thesis, turn);
    resolve(L, "no_claim");
  }
  for (const claim of obs.new_claims.slice(0, 2)) addClaim(L, claim, turn);

  for (const r of obs.resolved_terms) {
    const term = r.term.trim();
    if (!term) continue;
    L.definitions.push({ term, meaning: r.meaning.trim(), turn });
    L.vagueQueue = L.vagueQueue.filter((t) => norm(t) !== norm(term));
    resolve(L, "undefined_term", term);
  }
  for (const raw of obs.vague_terms.slice(0, 3)) {
    const term = raw.trim();
    if (!term) continue;
    const known =
      L.vagueQueue.some((t) => norm(t) === norm(term)) ||
      L.probedTerms.includes(norm(term)) ||
      L.definitions.some((d) => norm(d.term) === norm(term));
    if (!known && L.vagueQueue.length < 6) L.vagueQueue.push(term);
  }

  if (SUPPORT_RANK[obs.support] > SUPPORT_RANK[L.support]) L.support = obs.support;
  if (obs.support === "concrete") resolve(L, "no_support");
}

function decide(L: Ledger, obs: Observation, cfg: HarnessConfig): Move {
  const c = L.counters;

  // Session budget comes first: the drill ends on a synthesis, whatever state it is in.
  if (L.state === "DONE" || L.finalAsked || c.turn >= cfg.maxTurns) {
    L.state = "DONE";
    return { kind: "close" };
  }
  if (c.turn === cfg.maxTurns - 1) {
    L.finalAsked = true;
    L.state = "SYNTHESIS";
    return { kind: "request_synthesis", final: true };
  }

  const pending = L.pending ?? `What is your position on this: ${L.topic}`;

  // Interrupts. The turn did not answer, so the cycle stays where it is.
  if (c.stuckStreak >= 1) {
    // First time: the same question, made smaller. Then an either/or choice, then a sentence to finish.
    if (c.stuckStreak === 1) return { kind: "simplify", pending };
    if (c.stuckStreak >= 5) {
      // Four attempts to help did not work. Stop pressing this question and move the drill on.
      c.stuckStreak = 0;
      // The question they could not answer is the one the probe asked, not the last line of help with it.
      const question = L.asked ?? pending;
      weak(L, "unanswered", `could not answer: ${question}`, { question });
      return advance(L, obs, cfg);
    }
    return { kind: "scaffold", level: c.stuckStreak === 2 ? 1 : 2, pending };
  }
  if (c.deflectStreak >= 1) {
    if (c.deflectStreak <= 2) return { kind: "deflect", pending };
    return { kind: "redirect", cause: "evasion", pending };
  }
  if (c.evasionStreak >= 1) {
    if (c.evasionStreak <= 2) return { kind: "redirect", cause: "evasion", pending };
    // Three dodges in a row: the question is not landing. Shrink it instead of repeating it.
    c.evasionStreak = 0;
    return { kind: "simplify", pending };
  }
  if (c.repeatStreak >= 1) {
    if (c.repeatStreak === 1) return { kind: "redirect", cause: "repetition", pending };
    // Repeating twice: stop circling and put a hard case to the claim instead.
    c.repeatStreak = 0;
    weak(L, "restated", "restates the claim instead of supporting it");
    if (L.thesis) {
      L.state = "STRESS_TEST";
      c.stress += 1;
      return { kind: "stress_counterexample", attempt: c.stress };
    }
  }

  // A contradiction outranks whatever probe was next.
  const open = L.contradictions.find((x) => !x.raised);
  if (open && L.thesis) {
    open.raised = true;
    L.state = "STRESS_TEST";
    c.stress += 1;
    return { kind: "stress_contradiction", earlier: open.earlier, now: open.why };
  }

  return advance(L, obs, cfg);
}

/** The learner gave a usable answer (or we are giving up on the question): what does the cycle do next? */
function advance(L: Ledger, obs: Observation, cfg: HarnessConfig): Move {
  const c = L.counters;
  switch (L.state) {
    case "CLAIM_LOCK": {
      if (!L.thesis && c.lockAttempts < cfg.maxLockAttempts) {
        c.lockAttempts += 1;
        return { kind: "lock_claim", attempt: c.lockAttempts };
      }
      if (!L.thesis) {
        // They never committed. The drill goes on against the motion itself. The observer's summary of
        // the turn is its own sentence about the learner, so it is never treated as their claim.
        L.thesis = L.topic;
        L.thesisHistory.push({ turn: c.turn, text: L.topic, from: "motion" });
        weak(L, "no_claim", "never committed to a one-sentence position");
      }
      return enter(L, "DEFINITION_PROBE", cfg);
    }
    case "DEFINITION_PROBE":
      return enter(L, "DEFINITION_PROBE", cfg);
    case "ASSUMPTION_DRILL":
      return enter(L, "ASSUMPTION_DRILL", cfg);
    case "STRESS_TEST": {
      const moved = obs.stance === "revises" || obs.stance === "concedes";
      return enter(L, moved ? "SYNTHESIS" : "STRESS_TEST", cfg);
    }
    case "SYNTHESIS": {
      // The synthesis is in. Start another cycle on the position as it now stands.
      c.cycles += 1;
      c.probes = 0;
      c.drills = 0;
      c.stress = 0;
      L.support = obs.support;
      return enter(L, "DEFINITION_PROBE", cfg);
    }
    case "DONE":
      return { kind: "close" };
  }
}

/** Enter a state and return its next probe. A state with no budget left hands over to the next one. */
function enter(L: Ledger, state: State, cfg: HarnessConfig): Move {
  const c = L.counters;
  L.state = state;
  switch (state) {
    case "DEFINITION_PROBE": {
      const term = L.vagueQueue.find((t) => !L.probedTerms.includes(norm(t)));
      if (term && c.probes < cfg.maxProbes) {
        c.probes += 1;
        L.probedTerms.push(norm(term));
        return { kind: "probe_definition", term };
      }
      for (const t of L.vagueQueue) {
        if (L.probedTerms.includes(norm(t))) weak(L, "undefined_term", `never defined "${t}"`, { term: t });
      }
      return enter(L, "ASSUMPTION_DRILL", cfg);
    }
    case "ASSUMPTION_DRILL": {
      if (L.support !== "concrete" && c.drills < cfg.maxDrills) {
        c.drills += 1;
        return { kind: "drill_assumption", attempt: c.drills };
      }
      if (L.support !== "concrete") weak(L, "no_support", "offered no concrete support for the position");
      return enter(L, "STRESS_TEST", cfg);
    }
    case "STRESS_TEST": {
      if (c.stress < cfg.maxStress) {
        c.stress += 1;
        return { kind: "stress_counterexample", attempt: c.stress };
      }
      return enter(L, "SYNTHESIS", cfg);
    }
    case "SYNTHESIS":
      return { kind: "request_synthesis", final: false };
    case "CLAIM_LOCK":
      c.lockAttempts += 1;
      return { kind: "lock_claim", attempt: c.lockAttempts };
    case "DONE":
      return { kind: "close" };
  }
}
