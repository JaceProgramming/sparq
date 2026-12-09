// Stop hook.
//
// Before the agent ends its turn, run the free gate (`npm run check`) if the
// project changed since the gate last passed. A red gate sends the agent back
// with the failure, so "done" is not said over failing checks.
//
// When to send it back, and when to stop doing so, is decided by afterGate in
// decide.mjs. SPARQ_SKIP_STOP_CHECK=1 turns the hook off for a session.
//
// The hook reads nothing from the session: what it does depends on the tree
// and on what it did last time, which it keeps in .claude/.cache.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MAX_BLOCKS, afterGate } from "./decide.mjs";

const root = process.env.CLAUDE_PROJECT_DIR || resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const cacheFile = join(root, ".claude/.cache/stop-check.json");

/**
 * What the gate reads, apart from the installed dependencies. A change to one of these may turn it red, so a
 * change to one of these is what makes the hook run it. scripts/verify-harness.ts fails when the repository
 * gains a top-level entry that is neither here nor on its own list of things the gate does not read.
 */
const WATCHED = [
  "src",
  "eval",
  "test",
  "scripts",
  "docs",
  "design-system",
  "web",
  ".claude",
  "AGENTS.md",
  "CLAUDE.md",
  "README.md",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  ".gitignore",
];

const say = (output) => process.stdout.write(JSON.stringify(output));

function skipped(path, isDir) {
  const rel = relative(root, path);
  if (rel === ".claude/.cache" || rel.startsWith("node_modules")) return true;
  // What Next writes while it builds or serves. The gate reads none of it.
  if (rel === "web/.next" || rel === "web/.next-live" || rel === "web/node_modules" || rel === "web/next-env.d.ts") return true;
  // Eval output changes on every paid run and is not part of the gate. The flow's own settings are.
  if (rel.startsWith(".claude/hillclimb/") && !isDir) return !rel.endsWith("_state.json");
  return false;
}

/** A digest of every watched file's path, size and modification time. */
function fingerprint() {
  const entries = [];
  const visit = (path) => {
    let stat;
    try {
      stat = statSync(path);
    } catch {
      return;
    }
    if (skipped(path, stat.isDirectory())) return;
    if (stat.isDirectory()) {
      for (const name of readdirSync(path).sort()) visit(join(path, name));
    } else {
      entries.push(`${relative(root, path)}:${stat.size}:${Math.round(stat.mtimeMs)}`);
    }
  };
  for (const name of WATCHED) visit(join(root, name));
  return createHash("sha1").update(entries.join("\n")).digest("hex");
}

function readJson(read) {
  try {
    return JSON.parse(read()) ?? {};
  } catch {
    return {};
  }
}

if (process.env.SPARQ_SKIP_STOP_CHECK === "1") process.exit(0);
// The gate is already running above this process. Starting it again from inside itself would never end.
if (process.env.SPARQ_STOP_CHECK_RUNNING === "1") process.exit(0);
if (!existsSync(join(root, "package.json"))) process.exit(0);
if (!existsSync(join(root, "node_modules/typescript"))) {
  say({ systemMessage: "Sparq: 의존성이 설치되지 않아 종료 전 검사를 건너뜁니다. npm install 후 npm run check 를 돌리세요." });
  process.exit(0);
}

const cache = readJson(() => readFileSync(cacheFile, "utf8"));
const tree = fingerprint();
if (cache.passed === tree) process.exit(0);

// npm sits beside node; a hook's PATH may not include either.
const path = [dirname(process.execPath), process.env.PATH ?? ""].join(delimiter);
const run = spawnSync("npm", ["run", "check", "--silent"], {
  cwd: root,
  encoding: "utf8",
  timeout: 100_000,
  env: { ...process.env, PATH: path, SPARQ_STOP_CHECK_RUNNING: "1" },
});

const step = afterGate(cache, tree, run.status === 0);
try {
  mkdirSync(dirname(cacheFile), { recursive: true });
  writeFileSync(cacheFile, `${JSON.stringify(step.cache, null, 2)}\n`);
} catch {
  // Without the cache the next stop starts from nothing: the gate runs again and a red tree is sent back again.
  // That is the safe side, and the answer below still has to be given.
}

if (step.outcome === "same_failure") {
  // This failing tree was already reported and the agent chose to stop without changing it. Let it.
  say({ systemMessage: "Sparq: npm run check 가 실패한 상태로 턴이 끝났습니다." });
} else if (step.outcome === "gave_up") {
  say({ systemMessage: `Sparq: npm run check 가 ${MAX_BLOCKS}번 연속 실패했습니다. 더 막지 않습니다. 직접 확인이 필요합니다.` });
} else if (step.outcome === "block") {
  const output = `${run.stdout ?? ""}\n${run.stderr ?? ""}`.trim() || String(run.error ?? "no output");
  const tail = output.split("\n").slice(-40).join("\n");
  say({
    decision: "block",
    reason:
      `npm run check 가 실패했습니다 (종료 전 검사, ${step.attempt}/${MAX_BLOCKS}).\n\n${tail}\n\n` +
      "원인을 고친 뒤 npm run check 를 다시 돌리세요. 검사를 끄거나 테스트를 약하게 만들어 통과시키지 마세요. " +
      "지금 고칠 수 없는 이유가 있으면, 검사가 실패한 상태라는 것과 그 이유를 사용자에게 분명히 알리고 멈추세요.",
  });
}
