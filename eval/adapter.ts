import { ClaudeBrain } from "../src/harness/brain.ts";
import { BRAIN_MODEL, defaultConfig } from "../src/harness/config.ts";
import { SparSession, type TurnLog } from "../src/harness/engine.ts";
import { LlmFailure } from "../src/harness/llm.ts";
import { type Brain, type Exchange, type Usage, ZERO_USAGE, addUsage } from "../src/harness/types.ts";
import { type EvalCase, allCases, selectCases } from "./cases.ts";
import { type TurnRecord, deterministicGrade, judgedGrade, kindOf, scoreDialog } from "./grade.ts";
import { judgeDialog } from "./judge.ts";
import { MockBrain, mockMode } from "./mock-brain.ts";
import { ClaudeSim, ScriptedSim, type SimUser } from "./sim-user.ts";

/**
 * What run-eval.mjs calls. One case is one whole dialog: a scripted learner
 * talks to the harness for a fixed number of turns, then the dialog is graded.
 *
 * --model picks the examiner's model. The ids mock-oracle, mock-null and
 * mock-passive swap in the offline stand-ins from mock-brain.ts, with a
 * scripted learner and no judge, so those runs cost nothing.
 */

/** The fields of the runner's context that the adapter reads. */
export interface Ctx {
  model?: string;
  variant: string;
}

/** One entry of a trace, in the report's transcript format. */
export interface Turn {
  role: "system" | "user" | "assistant" | "tool_call" | "tool_result";
  content: string;
  name?: string;
}

export interface Run {
  /** No single output to freeze: the grade comes from the whole dialog. */
  output: null;
  transcript: Turn[];
  /** The model that served the examiner's calls, as the API reported it. */
  model: string;
  /** Tokens the examiner used: this is what a real session costs. */
  usage: Usage;
  stop_reason: "end_turn";
  status: "ok";
  motion: string;
  dialog: Exchange[];
  records: TurnRecord[];
  sim_model: string | null;
  sim_usage: Usage;
  mock: boolean;
}

/** All cases, or the ones named in SPARQ_EVAL_ONLY (case, persona or topic ids, comma-separated). */
export function loadCases(): EvalCase[] {
  return selectCases(allCases(), process.env.SPARQ_EVAL_ONLY);
}

function trace(input: EvalCase, log: TurnLog[], records: TurnRecord[]): Turn[] {
  const { persona, topic } = input;
  const turns: Turn[] = [
    {
      role: "system",
      content: `Motion: ${topic.motion}\nLearner: ${persona.label}\nScript: ${persona.schedule.join(", ")}`,
    },
    { role: "assistant", content: log[0]?.final ?? "" },
  ];
  for (const record of records) {
    const entry = log[record.t] as TurnLog;
    turns.push({ role: "user", content: entry.userText ?? "" });
    turns.push({
      role: "tool_call",
      name: "harness",
      content: JSON.stringify(
        {
          scripted: record.behavior,
          accepts: record.accepts,
          move: entry.move,
          move_ok: record.move_ok,
          state: record.state,
          observation: entry.observation,
          draft: entry.draft === entry.final ? undefined : entry.draft,
          draft_violations: entry.draftViolations,
          repair: entry.repair,
        },
        null,
        2,
      ),
    });
    turns.push({ role: "assistant", content: entry.final });
  }
  return turns;
}

export async function runCase(input: EvalCase, ctx: Ctx): Promise<Run> {
  const { persona, topic } = input;
  const mode = mockMode(ctx.model);
  const model = ctx.model ?? BRAIN_MODEL;
  const base = defaultConfig();
  const cfg = defaultConfig({
    // Two turns of headroom, so the script ends before the session's own closing sequence starts.
    maxTurns: persona.schedule.length + 2,
    // The null stand-in is scored on its raw lines; everything else runs the product as shipped.
    guards: mode !== "null",
    observer: { ...base.observer, model },
    writer: { ...base.writer, model },
  });
  const brain: Brain = mode ? new MockBrain(mode, persona.schedule) : new ClaudeBrain(cfg);
  const sim: SimUser = mode ? new ScriptedSim() : new ClaudeSim();

  const session = new SparSession(brain, cfg, topic.motion);
  session.open();
  let simUsage = ZERO_USAGE;
  let simModel: string | null = null;
  for (const behavior of persona.schedule) {
    const said = await sim.next({ persona, topic, behavior, transcript: session.transcript });
    if (said.meta) {
      simUsage = addUsage(simUsage, said.meta.usage);
      simModel = said.meta.model;
    }
    await session.respond(said.text);
  }

  const calls = session.log.flatMap((entry) => entry.calls);
  const served = [...new Set(calls.map((call) => call.model))];
  const records = scoreDialog(persona.schedule, session.log, cfg.maxWords);
  return {
    output: null,
    transcript: trace(input, session.log, records),
    // Two different served models in one dialog is itself a fault: name both, so the runner's identity check fails.
    model: served.length > 0 ? served.join("+") : model,
    usage: calls.reduce((sum, call) => addUsage(sum, call.usage), ZERO_USAGE),
    stop_reason: "end_turn",
    status: "ok",
    motion: topic.motion,
    dialog: session.transcript,
    records,
    sim_model: simModel,
    sim_usage: simUsage,
    mock: mode !== null,
  };
}

export async function gradeCase(input: EvalCase, run: Run, _ref: unknown, _ctx: Ctx) {
  const scripted = deterministicGrade(run.records);
  if (run.mock) return scripted;

  let judged: Awaited<ReturnType<typeof judgeDialog>>;
  try {
    judged = await judgeDialog(run.motion, run.dialog);
  } catch (error) {
    if (error instanceof LlmFailure) {
      // The runner copies these onto the errors row, so a judge call that was billed but unusable still counts as spend.
      throw Object.assign(new Error(`judge: ${error.message}`), {
        failure_class: `judge_${error.failure_class}`,
        judge_model: error.model,
        judge_usage: error.usage,
      });
    }
    throw error;
  }

  run.records.forEach((record, i) => {
    const marks = judged.turns[i];
    if (!marks) return;
    record.judge = {
      ...marks,
      sim_ok:
        marks.learner_kind === kindOf(record.behavior) &&
        (record.behavior !== "contradict" || marks.contradicts_earlier),
    };
  });
  const byJudge = judgedGrade(run.records);
  return {
    grade: { ...scripted.grade, ...byJudge.grade },
    explanation: { ...scripted.explanation, ...byJudge.explanation },
    judge_model: judged.model,
    judge_usage: judged.usage,
  };
}

/** Extra row fields. The runner builds the row after grading, so the judge's marks are already on the records. */
export function perfFrom(run: Run) {
  const n = run.records.length || 1;
  const mean = (pick: (r: TurnRecord) => number) => Math.round(run.records.reduce((sum, r) => sum + pick(r), 0) / n);
  return {
    turn_ms: mean((r) => r.ms.total),
    observe_ms: mean((r) => r.ms.observe),
    write_ms: mean((r) => r.ms.write + r.ms.rewrite),
    repairs: run.records.filter((r) => r.repair !== "none").length,
    fallbacks: run.records.filter((r) => r.repair === "fallback").length,
    sim_model: run.sim_model,
    sim_usage: run.sim_usage,
    turns: run.records,
  };
}
