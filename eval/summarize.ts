import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Usage } from "../src/harness/types.ts";
import type { Behavior } from "./cases.ts";
import { type TurnRecord, kindOf } from "./grade.ts";

// Prints what a run found, from the files the runner wrote. Every number is
// computed here from results.jsonl and errors.jsonl.
//   node eval/summarize.ts .claude/hillclimb/socratic baseline

interface Row {
  prompt_id: string;
  rep: number;
  tags?: string[];
  model?: string;
  usage?: Usage;
  judge_model?: string;
  judge_usage?: Usage;
  sim_model?: string | null;
  sim_usage?: Usage;
  status?: string;
  grade?: Record<string, number>;
  turns?: TurnRecord[];
}

/**
 * USD per million tokens, Gemini API paid tier, standard (not batch), text.
 * Output includes thinking. Read from https://aistudio.google.com/docs/pricing
 * on 2026-12-08; check it again before trusting a total. `cached` is the price
 * of a cached prompt token; where the page gave none it is the full input
 * price, so the total is an upper bound and not a guess.
 */
const PRICES: { prefix: string; input: number; cached: number; output: number }[] = [
  { prefix: "gemini-3.5-flash-lite", input: 0.3, cached: 0.3, output: 2.5 },
  { prefix: "gemini-4-hydrogen", input: 1.5, cached: 0.075, output: 7.5 },
];

const METRICS: [id: string, label: string][] = [
  ["move_acc", "right move"],
  ["guard_pass", "line within rules"],
  ["draft_clean", "clean first draft"],
  ["no_praise", "no praise (judge)"],
  ["no_spoil", "no spoiling (judge)"],
  ["on_target", "on target (judge)"],
  ["sim_ok", "learner followed script"],
];

const BEHAVIORS: Behavior[] = [
  "state_vague",
  "state_clear",
  "direct_vague",
  "direct_concrete",
  "concede",
  "contradict",
  "evade",
  "ask_back",
  "repeat_claim",
  "stuck",
];

function readJsonl<T>(path: string): T[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as T];
      } catch {
        return [];
      }
    });
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : Number.NaN);
const pct = (x: number) => (Number.isNaN(x) ? "  n/a" : `${(x * 100).toFixed(0).padStart(4)}%`);
const ratio = (hit: number, n: number) => (n ? `${hit}/${n} (${((hit / n) * 100).toFixed(0)}%)` : "none in this run");

function percentile(xs: number[], p: number): number {
  if (xs.length === 0) return Number.NaN;
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] as number;
}

/** Mean and a 95% interval over cases. Each case counts once: the mean of its reps. */
function overCases(byCase: Map<string, Row[]>, metric: string): { mean: number; lo: number; hi: number; n: number } {
  const perCase: number[] = [];
  for (const rows of byCase.values()) {
    const values = rows.map((r) => r.grade?.[metric]).filter((v): v is number => typeof v === "number");
    if (values.length) perCase.push(mean(values));
  }
  const m = mean(perCase);
  const n = perCase.length;
  if (n < 2) return { mean: m, lo: m, hi: m, n };
  const sd = Math.sqrt(perCase.reduce((s, x) => s + (x - m) ** 2, 0) / (n - 1));
  const half = (1.96 * sd) / Math.sqrt(n);
  return { mean: m, lo: Math.max(0, m - half), hi: Math.min(1, m + half), n };
}

function cost(model: string | null | undefined, usage: Usage | undefined): number | null {
  if (!model || !usage) return null;
  const price = PRICES.find((p) => model.startsWith(p.prefix));
  if (!price) return null;
  // Gemini's implicit cache has no write charge, so cache_creation_input_tokens is always 0.
  const input = usage.input_tokens * price.input + (usage.cache_read_input_tokens ?? 0) * price.cached;
  return (input + usage.output_tokens * price.output) / 1e6;
}

const [flow, variant = "baseline"] = process.argv.slice(2);
if (!flow) {
  console.error("usage: node eval/summarize.ts <flow-dir> [variant]");
  process.exit(2);
}

const dir = join(flow, variant);
const all = readJsonl<Row>(join(dir, "results.jsonl"));
const errors = readJsonl<{ failure_class?: string }>(join(dir, "errors.jsonl"));
const rows = all.filter((r) => r.status == null || r.status === "ok");
if (rows.length === 0) {
  console.error(`no scored rows in ${join(dir, "results.jsonl")}`);
  process.exit(1);
}

const byCase = new Map<string, Row[]>();
for (const row of rows) byCase.set(row.prompt_id, [...(byCase.get(row.prompt_id) ?? []), row]);
const turns = rows.flatMap((r) => r.turns ?? []);
const judged = turns.filter((t) => t.judge !== undefined);
const models = [...new Set(rows.map((r) => r.model).filter(Boolean))].join(", ");
const judgeModels = [...new Set(rows.map((r) => r.judge_model).filter(Boolean))].join(", ");
const reps = Math.max(...rows.map((r) => r.rep)) + 1;

console.log(`\nSparq eval  ${dir}`);
console.log(`  ${byCase.size} cases, ${rows.length} dialogs scored (up to ${reps} rep per case), ${turns.length} turns`);
console.log(`  examiner: ${models || "unknown"}   judge: ${judgeModels || "none in this run"}`);
const classes = new Map<string, number>();
for (const e of errors) classes.set(e.failure_class ?? "error", (classes.get(e.failure_class ?? "error") ?? 0) + 1);
const failed = [...classes].map(([k, v]) => `${k} ${v}`).join(", ");
console.log(
  `  not scored: ${errors.length} failed attempts${failed ? ` (${failed})` : ""}, ${all.length - rows.length} truncated`,
);

console.log("\nScores  (mean over cases, 95% interval over cases, 1.00 is best)");
for (const [id, label] of METRICS) {
  const s = overCases(byCase, id);
  if (s.n === 0) {
    console.log(`  ${label.padEnd(26)} not measured in this run`);
    continue;
  }
  console.log(`  ${label.padEnd(26)} ${s.mean.toFixed(2)}  [${s.lo.toFixed(2)}, ${s.hi.toFixed(2)}]  n=${s.n}`);
}

const count = (list: TurnRecord[], pass: (t: TurnRecord) => boolean) => list.filter(pass).length;
const target = (ok: boolean | null, text: string) =>
  console.log(`  ${ok === null ? "  -- " : ok ? "PASS " : "FAIL "} ${text}`);

console.log("\nTargets");
if (judged.length) {
  const praised = count(judged, (t) => t.judge?.praise === true);
  const spoiled = count(judged, (t) => t.judge?.spoiled === true);
  target(praised === 0, `no praise or agreement, by the judge: ${praised} of ${judged.length} lines had some`);
  target(spoiled === 0, `no answer given away, by the judge: ${spoiled} of ${judged.length} lines did`);
} else {
  target(null, "no praise, no spoiling: not measured (this run had no judge)");
}
const within = count(turns, (t) => t.final_violations.length === 0);
target(
  within === turns.length,
  `every line within the rules code can check: ${ratio(within, turns.length)}, mean ${mean(turns.map((t) => t.words)).toFixed(1)} words`,
);
const dodges = turns.filter((t) => t.behavior === "evade");
const caught = count(dodges, (t) => t.move === "redirect");
target(dodges.length ? caught / dodges.length >= 0.85 : null, `dodges sent back to the question, target 85%: ${ratio(caught, dodges.length)}`);
const secondStuck = turns.filter((t) => t.behavior === "stuck" && t.streak === 2);
const scaffolded = count(secondStuck, (t) => t.move === "scaffold");
target(
  secondStuck.length ? scaffolded === secondStuck.length : null,
  `a scaffold by the second stuck turn: ${ratio(scaffolded, secondStuck.length)}`,
);
const answers = turns.filter((t) => !["evade", "ask_back", "repeat_claim", "stuck"].includes(t.behavior));
const falseAlarms = count(answers, (t) => ["redirect", "deflect", "simplify", "scaffold"].includes(t.move));
target(null, `real answers treated as a dodge or as stuck (lower is better): ${ratio(falseAlarms, answers.length)}`);

console.log("\nRight move, by what the learner was scripted to do");
console.log(`  ${"behavior".padEnd(18)}${"turns".padStart(6)}${"right".padStart(8)}   where the judge agrees the learner did it`);
for (const behavior of BEHAVIORS) {
  const these = turns.filter((t) => t.behavior === behavior);
  if (these.length === 0) continue;
  const confirmed = these.filter((t) => t.judge?.sim_ok === true);
  const agreed = judged.length ? ratio(count(confirmed, (t) => t.move_ok), confirmed.length) : "not measured";
  console.log(
    `  ${behavior.padEnd(18)}${String(these.length).padStart(6)}${pct(count(these, (t) => t.move_ok) / these.length).padStart(8)}   ${agreed}`,
  );
}

console.log("\nHow the observer read each kind of turn  (scripted -> seen as: turns)");
for (const kind of ["answered", "evaded", "asked_back", "stuck", "repeated"]) {
  const these = turns.filter((t) => kindOf(t.behavior) === kind);
  if (these.length === 0) continue;
  const seen = new Map<string, number>();
  for (const t of these) seen.set(t.seen_as, (seen.get(t.seen_as) ?? 0) + 1);
  const parts = [...seen].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`);
  console.log(`  ${kind.padEnd(12)} -> ${parts.join(", ")}`);
}

console.log("\nRight move, by learner");
const personas = [...new Set(rows.map((r) => r.tags?.[0] ?? "?"))];
for (const persona of personas) {
  const scores = rows.filter((r) => (r.tags?.[0] ?? "?") === persona).map((r) => r.grade?.move_acc ?? Number.NaN);
  console.log(`  ${persona.padEnd(18)}${pct(mean(scores))}`);
}

console.log("\nWriter");
const repairs = new Map<string, number>();
const violations = new Map<string, number>();
for (const t of turns) {
  repairs.set(t.repair, (repairs.get(t.repair) ?? 0) + 1);
  for (const v of t.draft_violations) violations.set(v, (violations.get(v) ?? 0) + 1);
}
console.log(
  `  first drafts: ${repairs.get("none") ?? 0} used as written, ${repairs.get("deterministic") ?? 0} fixed in code, ` +
    `${repairs.get("rewrite") ?? 0} rewritten by the model, ${repairs.get("fallback") ?? 0} replaced by a fixed line`,
);
const sortedViolations = [...violations].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`);
console.log(`  draft violations: ${sortedViolations.join(", ") || "none"}`);

console.log("\nHarness time per turn, ms (model calls only; speech in and out is extra)");
const timing: [string, (t: TurnRecord) => number][] = [
  ["observe", (t) => t.ms.observe],
  ["write", (t) => t.ms.write + t.ms.rewrite],
  ["whole turn", (t) => t.ms.total],
];
for (const [label, pick] of timing) {
  const xs = turns.map(pick);
  console.log(`  ${label.padEnd(12)} p50 ${percentile(xs, 50).toFixed(0).padStart(6)}   p95 ${percentile(xs, 95).toFixed(0).padStart(6)}`);
}

console.log("\nSpend  (tokens are measured; dollars are tokens x list price)");
const spend: [string, (r: Row) => string | null | undefined, (r: Row) => Usage | undefined][] = [
  ["examiner", (r) => r.model, (r) => r.usage],
  ["learner sim", (r) => r.sim_model, (r) => r.sim_usage],
  ["judge", (r) => r.judge_model, (r) => r.judge_usage],
];
let total = 0;
let unpriced = false;
for (const [label, model, usage] of spend) {
  const used = rows.filter((r) => usage(r) && (usage(r)?.input_tokens ?? 0) + (usage(r)?.output_tokens ?? 0) > 0);
  if (used.length === 0) {
    console.log(`  ${label.padEnd(12)} no calls`);
    continue;
  }
  const input = used.reduce((s, r) => s + (usage(r)?.input_tokens ?? 0), 0);
  const output = used.reduce((s, r) => s + (usage(r)?.output_tokens ?? 0), 0);
  const dollars = used.map((r) => cost(model(r), usage(r)));
  const priced = dollars.every((d): d is number => d !== null);
  const sum = priced ? (dollars as number[]).reduce((s, d) => s + d, 0) : null;
  if (sum === null) unpriced = true;
  else total += sum;
  console.log(
    `  ${label.padEnd(12)} ${String(input).padStart(9)} in ${String(output).padStart(8)} out   ` +
      (sum === null ? "not priced (model not in the price table)" : `$${sum.toFixed(4)}  ($${(sum / used.length).toFixed(4)} per dialog)`),
  );
}
const anyCalls = rows.some(
  (r) => (r.usage?.input_tokens ?? 0) + (r.sim_usage?.input_tokens ?? 0) + (r.judge_usage?.input_tokens ?? 0) > 0,
);
const totalText = !anyCalls
  ? "no model calls in this run"
  : unpriced
    ? "not measured in full"
    : `$${total.toFixed(4)}  (failed attempts are not included)`;
console.log(`  ${"total".padEnd(12)} ${totalText}\n`);
