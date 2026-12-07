import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { allCases } from "./cases.ts";

// Checks the eval itself, with no model and no cost. Three stand-in examiners
// go through the real runner and grader: one that does everything right has to
// score 100%, one that does everything wrong has to score 0%, and one that
// never reacts shows the floor. If these fail, a real run's numbers mean
// nothing.
//   npm run eval:selftest
//
// Each stand-in gets its own throwaway flow directory under the system temp
// directory, approved with --approve-harness. The real flow in
// .claude/hillclimb/ is not touched, and approving it stays a human's call.

const root = dirname(dirname(fileURLToPath(import.meta.url)));
// The runner is a process of its own, so it gets the offline guard by name: a stand-in that turned out to
// call a real model would fail there, not spend anything.
const offline = pathToFileURL(join(root, "scripts/offline.mjs")).href;
const scratch = mkdtempSync(join(tmpdir(), "sparq-selftest-"));
const expected = allCases().length;

const STATE = {
  metrics: [
    { id: "move_acc", label: "right move", kind: "float", scale: 1 },
    { id: "guard_pass", label: "line rules", kind: "float", scale: 1 },
    { id: "draft_clean", label: "clean draft", kind: "float", scale: 1 },
  ],
  harness_paths: ["eval/adapter.ts", "eval/cases.ts", "eval/grade.ts", "eval/judge.ts", "eval/mock-brain.ts", "eval/sim-user.ts"],
};

interface Row {
  grade: Record<string, number>;
}

function run(mode: string): { rows: Row[]; errors: number; flow: string; exit: number | null; stderr: string } {
  const flow = join(scratch, mode);
  mkdirSync(flow, { recursive: true });
  writeFileSync(join(flow, "_state.json"), `${JSON.stringify(STATE, null, 2)}\n`);
  const env = { ...process.env };
  delete env.SPARQ_EVAL_ONLY;
  const child = spawnSync(
    process.execPath,
    ["--import", offline, "eval/run-eval.mjs", "--flow", flow, "--variant", "baseline", "--model", `mock-${mode}`, "--timeout-s", "60", "--approve-harness"],
    { cwd: root, env, encoding: "utf8" },
  );
  const read = (name: string) => {
    const path = join(flow, "baseline", name);
    return existsSync(path)
      ? readFileSync(path, "utf8")
          .split("\n")
          .filter((line) => line.trim())
      : [];
  };
  return {
    rows: read("results.jsonl").map((line) => JSON.parse(line) as Row),
    errors: read("errors.jsonl").length,
    flow,
    exit: child.status,
    stderr: child.stderr,
  };
}

const mean = (rows: Row[], metric: string) =>
  rows.length ? rows.reduce((sum, row) => sum + (row.grade[metric] ?? Number.NaN), 0) / rows.length : Number.NaN;

const failures: string[] = [];
const must = (ok: boolean, what: string) => {
  if (!ok) failures.push(what);
};

console.log(`${"stand-in".padEnd(10)}${"dialogs".padStart(8)}${"right move".padStart(12)}${"line rules".padStart(12)}${"clean draft".padStart(13)}`);
const results = new Map<string, ReturnType<typeof run>>();
for (const mode of ["oracle", "null", "passive"]) {
  const r = run(mode);
  results.set(mode, r);
  const [move, rules, draft] = ["move_acc", "guard_pass", "draft_clean"].map((m) => mean(r.rows, m)) as [number, number, number];
  console.log(
    `${mode.padEnd(10)}${String(r.rows.length).padStart(8)}${move.toFixed(3).padStart(12)}${rules.toFixed(3).padStart(12)}${draft.toFixed(3).padStart(13)}`,
  );
  must(r.exit === 0, `${mode}: the runner exited with ${r.exit}\n${r.stderr.trim()}`);
  must(r.rows.length === expected && r.errors === 0, `${mode}: ${r.rows.length} of ${expected} dialogs scored, ${r.errors} errors`);
  if (mode === "oracle") must(move === 1 && rules === 1 && draft === 1, "oracle: a perfect examiner did not score 1.0 on every metric");
  if (mode === "null") must(move === 0 && rules === 0 && draft === 0, "null: an examiner that gets everything wrong did not score 0 on every metric");
  if (mode === "passive") must(move > 0 && move < 1 && rules === 1, "passive: an examiner that never reacts should score between 0 and 1 on moves");
}

// The report builder has to accept the rows the runner wrote.
const oracle = results.get("oracle");
if (oracle) {
  const report = spawnSync(process.execPath, ["eval/build-report-lite.mjs", oracle.flow], { cwd: root, encoding: "utf8" });
  must(report.status === 0 && existsSync(join(oracle.flow, "report.html")), `report builder failed: ${report.stderr.trim()}`);
}

rmSync(scratch, { recursive: true, force: true });

if (failures.length) {
  console.log(`\nFAIL\n${failures.map((f) => `  ${f}`).join("\n")}`);
  process.exit(1);
}
console.log("\nPASS  the runner and grader score a perfect examiner at 1.0 and a wrong one at 0.0, and the report builds.");
