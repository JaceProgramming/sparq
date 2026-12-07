import { mkdirSync, writeFileSync } from "node:fs";
import { stdin, stdout } from "node:process";
import readline from "node:readline/promises";
import { parseArgs } from "node:util";
import { ApiError } from "@google/genai";
import { ModelBrain } from "../harness/brain.ts";
import { defaultConfig } from "../harness/config.ts";
import { SparSession, type TurnLog } from "../harness/engine.ts";
import { sessionRecord } from "../harness/record.ts";

// Text sparring in the terminal: you type the learner's turns.
//   npm run spar -- "Remote work makes teams less creative." --turns 10 --debug

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    turns: { type: "string", default: "12" },
    debug: { type: "boolean", default: false },
  },
});

const motion = positionals.join(" ").trim();
const turns = Number(values.turns);
if (!motion || !Number.isInteger(turns) || turns < 3) {
  console.error('usage: npm run spar -- "<a motion you will defend>" [--turns N (3 or more)] [--debug]');
  process.exit(2);
}

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;

function debugLine(entry: TurnLog): string {
  const o = entry.observation;
  const facts = o
    ? `answers=${o.addresses_question} ${o.engagement} stance=${o.stance} support=${o.support}` +
      (o.asks_examiner_opinion ? " asks-back" : "") +
      (o.repeats_without_new_support ? " repeats" : "") +
      (o.contradiction ? ` contradicts=${o.contradiction.claim_id}` : "")
    : "";
  const guard = entry.repair === "none" ? "" : ` | guard: ${entry.draftViolations.join(",")} -> ${entry.repair}`;
  const ms = ` | ${Math.round(entry.ms.observe)}+${Math.round(entry.ms.write + entry.ms.rewrite)}ms`;
  return dim(`  [${entry.stateBefore} -> ${entry.stateAfter}] ${entry.move.kind} | ${facts}${guard}${ms}`);
}

/** The key was missing or refused. The Gemini API answers a missing or invalid key with 400, 401 or 403. */
const KEY_STATUS = new Set([400, 401, 403]);

/** No answer came back at all: the SDK's fetch failed before any status. */
const unreachable = (error: unknown) => error instanceof TypeError && /fetch failed/i.test(error.message);

/** The SDK gave up waiting: it aborts an attempt after `timeoutMs` and throws the abort. */
const timedOut = (error: unknown) => error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");

function explain(error: unknown): string {
  if (error instanceof ApiError && KEY_STATUS.has(error.status) && /key/i.test(error.message)) {
    return "No working Gemini API key. Set GEMINI_API_KEY to a key from a project with billing on, then `npm run doctor`.";
  }
  if (error instanceof ApiError && error.status === 429) return "Rate limited by the API. Wait a moment and send the turn again.";
  if (unreachable(error)) return "Could not reach the API. Check the network and try again.";
  if (timedOut(error)) return "The model did not answer in time. Send the turn again.";
  if (error instanceof ApiError) return `API error ${error.status}: ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}

const cfg = defaultConfig({ maxTurns: turns, resilient: true });
const session = new SparSession(new ModelBrain(cfg), cfg, motion);
const rl = readline.createInterface({ input: stdin, output: stdout });
const startedAt = new Date().toISOString();
let debug = values.debug;

console.log(dim(`${turns} turns. Commands: /debug toggles the harness trace, /quit ends early.\n`));
console.log(`${bold("Examiner:")} ${session.open().final}\n`);

while (!session.done) {
  let said: string;
  try {
    said = (await rl.question(`${bold("You:")} `)).trim();
  } catch {
    break; // stdin closed
  }
  if (!said) continue;
  if (said === "/quit") break;
  if (said === "/debug") {
    debug = !debug;
    console.log(dim(`  trace ${debug ? "on" : "off"}`));
    continue;
  }
  try {
    const entry = await session.respond(said);
    if (debug) console.log(debugLine(entry));
    console.log(`\n${bold("Examiner:")} ${entry.final}\n`);
  } catch (error) {
    console.error(`\n${explain(error)}\n`);
    // The session is unchanged after a failed turn, so a passing fault can be retried by typing the turn again.
    const passing = unreachable(error) || timedOut(error) || (error instanceof ApiError && (error.status === 429 || error.status >= 500));
    if (!passing) break;
  }
}
rl.close();

if (session.ledger.counters.turn > 0) {
  const endedAt = new Date();
  const record = sessionRecord(session, { input: "text", startedAt, endedAt: endedAt.toISOString() });
  const { ledger, stats } = record;
  const list = (pairs: [string, number][]) => pairs.map(([w, n]) => `${w} x${n}`).join(", ") || "none";
  console.log(bold("\nSession"));
  for (const t of ledger.thesisHistory) {
    console.log(`  position (turn ${t.turn}): ${t.text}${t.from === "motion" ? " (the motion; no position was stated)" : ""}`);
  }
  for (const d of ledger.definitions) console.log(`  defined "${d.term}": ${d.meaning}`);
  for (const c of ledger.contradictions) console.log(`  contradiction with "${c.earlier}": ${c.why}`);
  for (const w of ledger.weakPoints) {
    const closed = w.resolvedTurn === null ? "" : ` (until turn ${w.resolvedTurn})`;
    console.log(`  weak point (turn ${w.turn}): ${w.note}${closed}`);
  }
  console.log(bold("\nYour words"));
  const silent = stats.silentTurns > 0 ? `, ${stats.silentTurns} with no words` : "";
  console.log(`  ${stats.words} words over ${stats.turns} turns${silent} (${stats.wordsPerTurn.toFixed(0)} per turn with words)`);
  console.log(`  crutch words: ${list(stats.crutch)}`);
  console.log(`  hedges: ${list(stats.hedge)}`);
  console.log(`  vague words: ${list(stats.vague)}`);
  console.log(`  flagged per 100 words: ${stats.flaggedPer100.toFixed(1)}`);

  mkdirSync("sessions", { recursive: true });
  const file = `sessions/${endedAt.toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(file, JSON.stringify(record, null, 2));
  console.log(dim(`\nSaved to ${file}`));
}
