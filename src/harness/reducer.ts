import type { HarnessConfig } from "./config.ts";
import type { Observation } from "./observation.ts";
import type { Ledger, Move, MoveKind, State, Support, TurnKind, WeakKind } from "./types.ts";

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
  if (obs.asks_examiner_opinion) return "asked_back";
  if (obs.addresses_question === "no") return "evaded";
  // While the claim is still being locked, restating it is what was asked for.
  if (obs.repeats_without_new_support && state !== "CLAIM_LOCK") return "repeated";
  return "answered";
}

/** Advance one learner turn. Returns a new ledger; the input is not modified. */
export function step(prev: Ledger, obs: Observation, cfg: HarnessConfig): { ledger: Ledger; move: Move } {
  const L = structuredClone(prev);
  L.counters.turn += 1;
  absorb(L, obs);
  const move = decide(L, obs, cfg);
  L.lastMove = move;
  return { ledger: L, move };
}

/** Record which question is on the table once the examiner's line is final. */
export function commitUtterance(prev: Ledger, move: Move, text: string): Ledger {
  const L = structuredClone(prev);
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
