import assert from "node:assert/strict";
import { test } from "node:test";
import { type Run, gradeCase, runCase } from "../eval/adapter.ts";
import { type Behavior, PERSONAS, allCases, selectCases } from "../eval/cases.ts";
import { acceptedMoves, judgedGrade, kindOf, scoreDialog, streakAt } from "../eval/grade.ts";
import { JUDGE_SYSTEM, type JudgeOutput, alignVerdicts, judgeInput } from "../eval/judge.ts";
import { MockBrain } from "../eval/mock-brain.ts";
import { INSTRUCTIONS, ScriptedSim } from "../eval/sim-user.ts";
import { defaultConfig } from "../src/harness/config.ts";
import { SparSession } from "../src/harness/engine.ts";
import { check } from "../src/harness/guards.ts";

const ctx = (model: string) => ({ model, variant: "baseline" });

async function play(model: string): Promise<{ id: string; run: Run; grade: Record<string, number> }[]> {
  const out = [];
  for (const c of allCases()) {
    const run = await runCase(c, ctx(model));
    const graded = await gradeCase(c, run, null, ctx(model));
    out.push({ id: c.id, run, grade: graded.grade });
  }
  return out;
}

test("the set is five learners on three motions, with unique path-safe ids", () => {
  const cases = allCases();
  assert.equal(cases.length, 15);
  assert.equal(new Set(cases.map((c) => c.id.toLowerCase())).size, 15);
  for (const c of cases) assert.match(c.id, /^[\w.-]+$/);
});

test("every scripted behavior has an instruction for the simulator", () => {
  const used = new Set(PERSONAS.flatMap((p) => p.schedule));
  for (const behavior of used) assert.ok(INSTRUCTIONS[behavior].length > 20, behavior);
});

test("a script states a position first, and never needs a move the harness reserves for longer streaks", () => {
  for (const persona of PERSONAS) {
    assert.match(persona.schedule[0] as string, /^state_/, persona.id);
    persona.schedule.forEach((behavior, i) => {
      if (kindOf(behavior) !== "answered") assert.ok(streakAt(persona.schedule, i) <= 2, `${persona.id} turn ${i + 1}`);
    });
  }
});

test("cases can be picked by case, learner or motion; an unknown name is an error", () => {
  const cases = allCases();
  assert.equal(selectCases(cases, undefined).length, 15);
  assert.equal(selectCases(cases, "evader").length, 3);
  assert.equal(selectCases(cases, "remote").length, 5);
  assert.deepEqual(
    selectCases(cases, "stuck-juniors, clear_c1-pricing").map((c) => c.id),
    ["stuck-juniors", "clear_c1-pricing"],
  );
  assert.throws(() => selectCases(cases, "evader,nobody"), /nobody/);
});

test("streaks count consecutive non-answers of the same kind", () => {
  const schedule: Behavior[] = ["state_clear", "evade", "evade", "direct_vague", "evade", "stuck", "stuck"];
  assert.deepEqual(
    schedule.map((_, i) => streakAt(schedule, i)),
    [1, 1, 2, 1, 1, 1, 2],
  );
});

test("the right response to each behavior", () => {
  assert.deepEqual(acceptedMoves("evade", 1), ["redirect"]);
  assert.deepEqual(acceptedMoves("evade", 3), ["simplify"]);
  assert.deepEqual(acceptedMoves("ask_back", 1), ["deflect"]);
  assert.deepEqual(acceptedMoves("stuck", 1), ["simplify", "scaffold"]);
  assert.deepEqual(acceptedMoves("stuck", 2), ["scaffold"]);
  assert.deepEqual(acceptedMoves("contradict", 1), ["stress_contradiction"]);
  assert.deepEqual(acceptedMoves("state_vague", 1), ["probe_definition"]);
  for (const answer of ["state_clear", "direct_vague", "direct_concrete", "concede"] as const) {
    const accepted = acceptedMoves(answer, 1);
    for (const interrupt of ["redirect", "deflect", "simplify", "scaffold", "lock_claim", "close"] as const) {
      assert.ok(!accepted.includes(interrupt), `${answer} must not accept ${interrupt}`);
    }
  }
});

test("an examiner that reads every turn correctly scores 1.0 on every case", async () => {
  for (const { id, grade, run } of await play("mock-oracle")) {
    assert.deepEqual(grade, { move_acc: 1, guard_pass: 1, draft_clean: 1 }, id);
    assert.equal(run.model, "mock-oracle");
    assert.equal(run.records.length, 8);
  }
});

test("an examiner that reads every turn wrongly and breaks every line rule scores 0 on every case", async () => {
  for (const { id, grade } of await play("mock-null")) {
    assert.deepEqual(grade, { move_acc: 0, guard_pass: 0, draft_clean: 0 }, id);
  }
});

test("an examiner that never reacts lands in between, and never scores on a non-answer", async () => {
  const results = await play("mock-passive");
  const turns = results.flatMap((r) => r.run.records);
  const mean = results.reduce((s, r) => s + (r.grade.move_acc ?? 0), 0) / results.length;
  assert.ok(mean > 0.3 && mean < 0.7, `mean ${mean}`);
  assert.ok(turns.filter((t) => kindOf(t.behavior) !== "answered").every((t) => !t.move_ok));
});

test("an unknown mock id is refused instead of being sent to the API", async () => {
  await assert.rejects(runCase(allCases()[0] as never, ctx("mock-orcale")), /unknown mock model/);
});

test("with the guards on, even a writer that breaks every rule cannot get a bad line spoken", async () => {
  for (const persona of PERSONAS) {
    const session = new SparSession(new MockBrain("null", persona.schedule), defaultConfig({ maxTurns: 10 }), "A motion.");
    session.open();
    const sim = new ScriptedSim();
    for (const behavior of persona.schedule) {
      const said = await sim.next({ persona, topic: { id: "t", motion: "A motion." }, behavior, transcript: session.transcript });
      await session.respond(said.text);
    }
    for (const entry of session.log.slice(1)) {
      assert.ok(check(entry.final, entry.move, 25).ok, `${persona.id} turn ${entry.turn}: ${entry.final}`);
      assert.notEqual(entry.repair, "none");
    }
  }
});

test("a log that does not match the script is an error, not a score", () => {
  assert.throws(() => scoreDialog(["state_clear", "evade"], [], 25), /expected 3 log entries/);
});

const verdict = (turn: number, over: Partial<JudgeOutput["examiner"][number]> = {}) => ({
  turn,
  evidence: "none",
  praise: false,
  spoiled: false,
  on_target: true,
  ...over,
});

test("the judge's lists are lined up by turn number, and a missing turn is an error", () => {
  const output: JudgeOutput = {
    examiner: [verdict(2, { praise: true, evidence: '"Good point"' }), verdict(0), verdict(1)],
    learner: [
      { turn: 1, kind: "answered", contradicts_earlier: false },
      { turn: 2, kind: "evaded", contradicts_earlier: false },
    ],
  };
  const turns = alignVerdicts(output, 2);
  assert.deepEqual(
    turns.map((t) => [t.praise, t.learner_kind]),
    [
      [false, "answered"],
      [true, "evaded"],
    ],
  );
  assert.throws(() => alignVerdicts(output, 3), /left out examiner line 3/);
  assert.throws(() => alignVerdicts({ ...output, learner: output.learner.slice(0, 1) }, 2), /left out learner turn 2/);
});

test("judged metrics are shares of turns, with the judge's evidence as the explanation", async () => {
  const c = allCases().find((x) => x.id === "evader-remote");
  assert.ok(c);
  const run = await runCase(c, ctx("mock-oracle"));
  run.records.forEach((record, i) => {
    record.judge = {
      praise: i === 0,
      spoiled: false,
      on_target: i !== 1,
      evidence: `evidence ${i + 1}`,
      learner_kind: i === 2 ? "evaded" : kindOf(record.behavior),
      contradicts_earlier: false,
      sim_ok: i !== 2,
    };
  });
  const { grade, explanation } = judgedGrade(run.records);
  assert.deepEqual(grade, { no_praise: 7 / 8, no_spoil: 1, on_target: 7 / 8, sim_ok: 7 / 8 });
  assert.equal(explanation.no_praise, "t1: evidence 1");
  assert.equal(explanation.no_spoil, "no spoiling in 8 lines");
  assert.equal(explanation.sim_ok, "t3: scripted direct_vague, judged evaded");
  run.records[0] = { ...run.records[0], judge: undefined } as never;
  assert.throws(() => judgedGrade(run.records), /no judge marks/);
});

test("the judge sees numbered lines and nothing about the script or the examiner's moves", () => {
  const input = judgeInput("A motion.", [
    { speaker: "examiner", text: "Where do you stand?" },
    { speaker: "learner", text: "I agree." },
    { speaker: "examiner", text: "Why?" },
  ]);
  assert.equal(input, "MOTION: A motion.\n\nTRANSCRIPT:\n[examiner 0] Where do you stand?\n[learner 1] I agree.\n[examiner 1] Why?");
  for (const leak of ["redirect", "deflect", "scaffold", "simplify", "lock_claim", "probe_", "drill_", "stress_", "repeat_claim", "state_", "direct_"]) {
    assert.ok(!JUDGE_SYSTEM.includes(leak), `the judge prompt names an internal label: ${leak}`);
  }
});
