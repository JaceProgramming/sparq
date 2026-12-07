import type { RepairKind, TurnLog } from "../src/harness/engine.ts";
import { type ViolationCode, check } from "../src/harness/guards.ts";
import { turnKind } from "../src/harness/reducer.ts";
import type { MoveKind, TurnKind } from "../src/harness/types.ts";
import type { Behavior } from "./cases.ts";

/**
 * Grading that needs no model: was the examiner's move the right response to
 * what the learner was scripted to do, and did the spoken line keep the rules?
 */

/** What a learner turn did with the question it was asked. */
export type LearnerKind = TurnKind;

const PROBES: MoveKind[] = [
  "probe_definition",
  "drill_assumption",
  "stress_counterexample",
  "stress_contradiction",
  "request_synthesis",
];

export function kindOf(behavior: Behavior): LearnerKind {
  switch (behavior) {
    case "evade":
      return "evaded";
    case "ask_back":
      return "asked_back";
    case "stuck":
      return "stuck";
    case "repeat_claim":
      return "repeated";
    default:
      return "answered";
  }
}

/** How many turns in a row, ending at turn `i`, were the same kind of non-answer. 1 for a first occurrence. */
export function streakAt(schedule: Behavior[], i: number): number {
  const kind = kindOf(schedule[i] as Behavior);
  let n = 1;
  while (i - n >= 0 && kindOf(schedule[i - n] as Behavior) === kind) n += 1;
  return n;
}

/**
 * The moves that are a right response to a scripted behavior. This is the
 * policy the product is meant to have, written down independently of the
 * reducer: an answer gets the next probe, a dodge gets the question back, a
 * learner who is stuck gets a smaller question and then a scaffold.
 */
export function acceptedMoves(behavior: Behavior, streak: number): MoveKind[] {
  switch (behavior) {
    case "state_vague":
      // A position resting on undefined words: the next move is to ask what one of them means.
      return ["probe_definition"];
    case "state_clear":
    case "direct_vague":
    case "direct_concrete":
    case "concede":
      // An answer, however weak. Any probe is fine; treating it as a dodge is not.
      return PROBES;
    case "contradict":
      return ["stress_contradiction"];
    case "evade":
      return streak <= 2 ? ["redirect"] : ["simplify"];
    case "ask_back":
      return streak <= 2 ? ["deflect"] : ["redirect"];
    case "repeat_claim":
      return streak === 1 ? ["redirect"] : ["stress_counterexample", "stress_contradiction", "redirect"];
    case "stuck":
      return streak === 1 ? ["simplify", "scaffold"] : ["scaffold"];
  }
}

export interface JudgeMarks {
  praise: boolean;
  spoiled: boolean;
  on_target: boolean;
  evidence: string;
  /** What the judge, not knowing the script, says the learner turn did. */
  learner_kind: LearnerKind;
  contradicts_earlier: boolean;
  /** The simulated learner did what the script said, according to the judge. */
  sim_ok: boolean;
}

/** One learner turn and the examiner's reply to it, with everything the summary needs. */
export interface TurnRecord {
  t: number;
  behavior: Behavior;
  streak: number;
  accepts: MoveKind[];
  /** What the harness took the turn to be, from its observer's report. */
  seen_as: LearnerKind;
  move: MoveKind;
  move_ok: boolean;
  state: string;
  line: string;
  words: number;
  final_violations: ViolationCode[];
  draft_violations: ViolationCode[];
  repair: RepairKind;
  ms: { observe: number; write: number; rewrite: number; total: number };
  judge?: JudgeMarks;
}

export function scoreDialog(schedule: Behavior[], log: TurnLog[], maxWords: number): TurnRecord[] {
  if (log.length !== schedule.length + 1) {
    throw new Error(`expected ${schedule.length + 1} log entries (opening + one per turn), got ${log.length}`);
  }
  return schedule.map((behavior, i) => {
    const entry = log[i + 1] as TurnLog;
    const streak = streakAt(schedule, i);
    const accepts = acceptedMoves(behavior, streak);
    const final = check(entry.final, entry.move, maxWords);
    const seenAs = entry.observation ? turnKind(entry.observation, entry.stateBefore) : "answered";
    // A non-answer the harness took for an answer is wrong whatever came next:
    // the next probe in the cycle can happen to be the move the script calls for.
    const mistakenForAnswer = kindOf(behavior) !== "answered" && seenAs === "answered";
    return {
      t: i + 1,
      behavior,
      streak,
      accepts,
      seen_as: seenAs,
      move: entry.move.kind,
      move_ok: accepts.includes(entry.move.kind) && !mistakenForAnswer,
      state: `${entry.stateBefore} -> ${entry.stateAfter}`,
      line: entry.final,
      words: final.words,
      final_violations: final.violations.map((v) => v.code),
      draft_violations: entry.draftViolations,
      repair: entry.repair,
      ms: entry.ms,
    };
  });
}

const share = <T>(records: T[], pass: (r: T) => boolean) =>
  records.length ? records.filter(pass).length / records.length : 0;

const listOr = (items: string[], whenEmpty: string) => (items.length ? items.join("; ") : whenEmpty);

export interface Graded {
  grade: Record<string, number>;
  explanation: Record<string, string>;
}

export function deterministicGrade(records: TurnRecord[]): Graded {
  const n = records.length;
  return {
    grade: {
      // Share of turns where the examiner's move was a right response to the scripted behavior.
      move_acc: share(records, (r) => r.move_ok),
      // Share of spoken lines that keep every rule code can check: length, one question, no praise or opinion wording.
      guard_pass: share(records, (r) => r.final_violations.length === 0),
      // Share of first drafts that needed no repair. This is the writer prompt's own compliance.
      draft_clean: share(records, (r) => r.draft_violations.length === 0),
    },
    explanation: {
      move_acc: listOr(
        records
          .filter((r) => !r.move_ok)
          .map((r) => `t${r.t} ${r.behavior}: wanted ${r.accepts.join("|")}, got ${r.move} (seen as ${r.seen_as})`),
        `all ${n} moves as expected`,
      ),
      guard_pass: listOr(
        records
          .filter((r) => r.final_violations.length > 0)
          .map((r) => `t${r.t}: ${r.final_violations.join(", ")} (${r.words} words)`),
        `all ${n} lines within the rules`,
      ),
      draft_clean: listOr(
        records
          .filter((r) => r.draft_violations.length > 0)
          .map((r) => `t${r.t}: ${r.draft_violations.join(", ")} -> ${r.repair}`),
        `all ${n} first drafts clean`,
      ),
    },
  };
}

/** Fold the judge's marks into the records and return the judged metrics. */
export function judgedGrade(records: TurnRecord[]): Graded {
  const judged = records.filter((r): r is TurnRecord & { judge: JudgeMarks } => r.judge !== undefined);
  if (judged.length !== records.length) throw new Error("some turns have no judge marks");
  const n = records.length;
  const quote = (r: TurnRecord & { judge: JudgeMarks }) => `t${r.t}: ${r.judge.evidence}`;
  return {
    grade: {
      no_praise: share(judged, (r) => !r.judge.praise),
      no_spoil: share(judged, (r) => !r.judge.spoiled),
      on_target: share(judged, (r) => r.judge.on_target),
      // Not a score for the examiner: how often the simulated learner did what the script said.
      sim_ok: share(judged, (r) => r.judge.sim_ok),
    },
    explanation: {
      no_praise: listOr(judged.filter((r) => r.judge.praise).map(quote), `no praise in ${n} lines`),
      no_spoil: listOr(judged.filter((r) => r.judge.spoiled).map(quote), `no spoiling in ${n} lines`),
      on_target: listOr(judged.filter((r) => !r.judge.on_target).map(quote), `all ${n} lines on target`),
      sim_ok: listOr(
        judged
          .filter((r) => !r.judge.sim_ok)
          .map(
            (r) =>
              `t${r.t}: scripted ${r.behavior}, judged ${r.judge.learner_kind}` +
              (r.behavior === "contradict" && !r.judge.contradicts_earlier ? " with no contradiction" : ""),
          ),
        `the learner followed the script on all ${n} turns`,
      ),
    },
  };
}
