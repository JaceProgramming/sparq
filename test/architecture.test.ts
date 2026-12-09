import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BRAIN_MODEL, defaultConfig } from "../src/harness/config.ts";
import { neutralObservation } from "../src/harness/observation.ts";
import { commitUtterance, createLedger, step } from "../src/harness/reducer.ts";

// The structural rules in docs/ARCHITECTURE.md, checked. Each one protects a
// property the product depends on, named in the test.

const root = dirname(dirname(fileURLToPath(import.meta.url)));

function sources(...dirs: string[]): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.(?:ts|mjs)$/.test(entry.name)) out.push(relative(root, path));
    }
  };
  for (const dir of dirs) walk(join(root, dir));
  return out.sort();
}

const read = (file: string) => readFileSync(join(root, file), "utf8");

/** Source text without comments, so a rule can be explained in a comment without breaking it. */
const code = (file: string) =>
  read(file)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");

interface Import {
  from: string;
  /** True for `import type`, which loads nothing when the file runs. */
  typeOnly: boolean;
  /** The values taken: each name, "*" for a namespace or a re-export of everything, "default" for a default import. */
  names: string[];
}

/** Every module a file imports or re-exports from. */
function imports(file: string, text = code(file)): Import[] {
  const found: Import[] = [];
  for (const m of text.matchAll(/^\s*(?:import|export)\s+(type\s+)?([^;]*?)\sfrom\s+["']([^"']+)["']/gm)) {
    const clause = (m[2] ?? "").trim();
    const named = (/\{([^}]*)\}/.exec(clause)?.[1] ?? "")
      .split(",")
      .map((name) => name.trim())
      .filter((name) => name && !name.startsWith("type "))
      .map((name) => name.split(/\s+as\s+/)[0] ?? name);
    const whole = clause.includes("*") ? ["*"] : [];
    const byDefault = /^[A-Za-z_$][\w$]*\s*(?:,|$)/.test(clause) ? ["default"] : [];
    found.push({ from: m[3] ?? "", typeOnly: Boolean(m[1]), names: [...byDefault, ...whole, ...named] });
  }
  // An import for its effect alone, and an import made while the code runs.
  for (const m of text.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) found.push({ from: m[1] ?? "", typeOnly: false, names: [] });
  for (const m of text.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) found.push({ from: m[1] ?? "", typeOnly: false, names: ["*"] });
  return found;
}

test("the import reader sees every way a module is brought in", () => {
  const source = [
    'import type { T } from "./types.ts";',
    'import fallback, { a, type B, c as d } from "./mixed.ts";',
    'import * as everything from "./namespace.ts";',
    'import {\n  one,\n  two,\n} from "./lines.ts";',
    'import "./effect.ts";',
    'export * from "./barrel.ts";',
    'export { kept } from "./named.ts";',
    'const later = await import("./lazy.ts");',
  ].join("\n");
  assert.deepEqual(imports("made-up.ts", source), [
    { from: "./types.ts", typeOnly: true, names: ["T"] },
    { from: "./mixed.ts", typeOnly: false, names: ["default", "a", "c"] },
    { from: "./namespace.ts", typeOnly: false, names: ["*"] },
    { from: "./lines.ts", typeOnly: false, names: ["one", "two"] },
    { from: "./barrel.ts", typeOnly: false, names: ["*"] },
    { from: "./named.ts", typeOnly: false, names: ["kept"] },
    { from: "./effect.ts", typeOnly: false, names: [] },
    { from: "./lazy.ts", typeOnly: false, names: ["*"] },
  ]);
});

const PURE = ["src/harness/reducer.ts", "src/harness/guards.ts"];

/** What would make the same input give a different output: waiting, the clock, chance, the machine, the network, anything outside. */
const IMPURE =
  /\b(?:await|async|Date|Math\.random|crypto|randomUUID|performance\.|process\.|console\.|globalThis|fetch\(|setTimeout|setInterval|setImmediate|queueMicrotask|require\(|import\()/;
/** A regular expression with the g or y flag remembers where it stopped. These calls start it from the beginning each time. */
const RESETS_REGEX = /\.(?:replace|replaceAll|match|matchAll|split)\(\s*$/;

/** What makes a source text impure, or null. */
function impurity(text: string): string | null {
  const used = IMPURE.exec(text)?.[0];
  if (used) return `uses ${used}`;
  // State that outlives a call: a variable at the top of the module that can be assigned again.
  const variable = /^(?:export\s+)?(?:let|var)\s+\w+/m.exec(text)?.[0];
  if (variable) return `keeps module-level state (${variable})`;
  for (const m of text.matchAll(/\/(?![*/\s])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[dimsuv]*[gy][dgimsuvy]*/g)) {
    if (!RESETS_REGEX.test(text.slice(0, m.index))) return `keeps a regular expression that remembers its position (${m[0]})`;
  }
  return null;
}

test("the reducer and the guards are pure: type-only imports, no I/O, time, randomness or state", () => {
  // The check itself, on made-up lines: each of the first group has to be caught, and the second group has to pass.
  for (const impure of [
    "const now = Date.now();",
    "const started = new Date();",
    "const id = crypto.randomUUID();",
    "const t = performance.now();",
    "const here = process.cwd();",
    "let calls = 0;",
    "export var cache = {};",
    "const WORD = /\\w+/g;\nexport const has = (s: string) => WORD.test(s);",
  ]) {
    assert.notEqual(impurity(impure), null, `the purity check misses: ${impure}`);
  }
  for (const pure of ['const clean = (s: string) => s.replace(/\\s+/g, " ").match(/\\?/g);', "function count() {\n  let n = 0;\n  return n;\n}"]) {
    assert.equal(impurity(pure), null, `the purity check stops: ${pure}`);
  }

  for (const file of PURE) {
    for (const i of imports(file)) {
      assert.ok(i.typeOnly, `${file} imports ${i.from} at runtime; it may import types only`);
    }
    assert.equal(impurity(code(file)), null, `${file} ${impurity(code(file))}; the same input has to give the same output`);
  }
});

test("the core does not know about its entry points, the eval or the tests", () => {
  for (const file of sources("src/harness")) {
    for (const i of imports(file)) {
      assert.doesNotMatch(i.from, /(?:^|\/)(?:eval|test|cli|web|scripts)\//, `${file} imports ${i.from}`);
    }
  }
  for (const file of sources("src")) {
    for (const i of imports(file)) {
      assert.doesNotMatch(i.from, /(?:^|\/)(?:eval|test|scripts)\//, `${file} imports ${i.from}`);
    }
  }
});

const SDK_FILES = ["eval/judge-check.ts", "src/cli/doctor.ts", "src/cli/spar.ts", "src/harness/llm.ts"];

const SDK = "@google/genai";

test("the model SDK is imported in llm.ts and the entry points only", () => {
  const users = sources("src", "eval").filter((file) => imports(file).some((i) => i.from === SDK || i.from.startsWith(`${SDK}/`)));
  assert.deepEqual(users, SDK_FILES, "model calls go through src/harness/llm.ts; see docs/ARCHITECTURE.md section 3");
});

/** Everything a file loads when it runs: itself, the files it imports and theirs, and the packages they name. Type-only imports load nothing. */
function loaded(start: string): { files: string[]; packages: string[] } {
  const files = new Set<string>([start]);
  const packages = new Set<string>();
  const queue: string[] = [start];
  for (let file: string | undefined = queue.shift(); file !== undefined; file = queue.shift()) {
    for (const i of imports(file)) {
      if (i.typeOnly) continue;
      if (!i.from.startsWith(".")) {
        packages.add(i.from);
        continue;
      }
      const to: string = relative(root, resolve(join(root, dirname(file)), i.from));
      if (!files.has(to)) {
        files.add(to);
        queue.push(to);
      }
    }
  }
  return { files: [...files].sort(), packages: [...packages].sort() };
}

/** What a screen loads to run a round and to read its record. */
const RUNS_IN_A_BROWSER = ["src/harness/engine.ts", "src/harness/record.ts", "src/harness/stats.ts"];

test("a session and its record load no SDK and nothing from Node, so a browser can run them", () => {
  // The walk itself: it has to see the SDK where the SDK is, and Node where Node is.
  assert.ok(loaded("src/harness/brain.ts").packages.includes(SDK), "the walk does not follow brain.ts into llm.ts");
  assert.ok(loaded("src/cli/spar.ts").packages.includes("node:fs"), "the walk does not see Node's own modules");

  for (const start of RUNS_IN_A_BROWSER) {
    const { files, packages } = loaded(start);
    const others = packages.filter((name) => name !== "zod");
    assert.deepEqual(others, [], `${start} loads ${others.join(", ")} through ${files.join(", ")}; see docs/ARCHITECTURE.md section 3`);
    for (const file of files) {
      const node = /\b(?:process|Buffer|__dirname|__filename)\b|\brequire\(/.exec(code(file))?.[0];
      assert.equal(node, undefined, `${file} uses ${node}, which a browser does not have`);
    }
  }
});

/** The app's server routes. They run on the server only and are the one place in web/ that reaches the model (D-026). */
const SERVER_ROUTES = "web/app/api/";

/** Every source file of the app. Not what is installed or built beside it. */
function appSources(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) out.push(relative(root, path));
    }
  };
  for (const dir of ["web/app", "web/components", "web/lib"]) walk(join(root, dir));
  return out.sort();
}

/** The app's own source that is sent to a browser: pages, components and their logic. The server routes are not. */
function screenSources(): string[] {
  return appSources().filter((file) => !file.startsWith(SERVER_ROUTES));
}

test("the server routes are the only app files that reach the model, and no screen loads a route", () => {
  const routes = appSources().filter((file) => file.startsWith(SERVER_ROUTES));
  assert.deepEqual(routes, ["web/app/api/brain/route.ts"], "a new server route changes what reaches the model; see docs/ARCHITECTURE.md section 3");
  // The walk itself: the brain's route does reach the model, so a screen that loaded it would be caught below.
  assert.ok(loaded("web/app/api/brain/route.ts").files.includes("src/harness/llm.ts"), "the walk does not follow the route into llm.ts");
  for (const start of screenSources()) {
    const into = loaded(start).files.filter((file) => file.startsWith(SERVER_ROUTES));
    assert.deepEqual(into, [], `${start} loads ${into.join(", ")}; a page goes to the browser with all it loads`);
  }
  // The route reaches the model through brain.ts: it never names the SDK, and it neither writes prompts nor calls llm.ts itself.
  for (const route of routes) {
    assert.ok(!imports(route).some((i) => i.from.startsWith(SDK)), `${route} imports the SDK; model calls go through src/harness/llm.ts`);
    const direct = imports(route)
      .filter((i) => !i.typeOnly && i.from.startsWith("."))
      .map((i) => relative(root, resolve(join(root, dirname(route)), i.from)));
    assert.ok(direct.includes("src/harness/brain.ts"), `the walk does not see ${route} import brain.ts`);
    const around = direct.filter((file) => ["src/harness/llm.ts", "src/harness/prompts.ts"].includes(file));
    assert.deepEqual(around, [], `${route} loads ${around.join(", ")} itself; the brain's calls and their prompts stay in src/harness/brain.ts`);
  }
});

test("the screens load no SDK, no model call, nothing from Node, the CLI or the eval", () => {
  // A page is sent to the browser with everything it loads. A key, or code that expects one, must not be among it.
  const screens = screenSources();
  assert.ok(screens.includes("web/app/round/use-round.ts") && screens.includes("web/components/report-view.tsx"), "the walk does not find the screens");
  for (const start of screens) {
    const { files, packages } = loaded(start);
    const kept = packages.filter((name) => name.startsWith(SDK) || name.startsWith("node:"));
    assert.deepEqual(kept, [], `${start} loads ${kept.join(", ")}; see docs/ARCHITECTURE.md section 3`);
    const reached = files.filter((file) => /^(?:eval|src\/cli|test|scripts)\//.test(file) || ["src/harness/llm.ts", "src/harness/brain.ts"].includes(file));
    assert.deepEqual(reached, [], `${start} loads ${reached.join(", ")}; a screen uses the session, its record and the fixed lines, and a stand-in for the model`);
  }
});

test("every script that starts Next switches its usage reporting off", () => {
  // docs/SECURITY_PRIVACY.md, section 3: nothing leaves this machine because a screen was opened or built.
  const scripts = (JSON.parse(read("web/package.json")) as { scripts: Record<string, string> }).scripts;
  const starts = Object.entries(scripts).filter(([, command]) => /\bnext\b/.test(command));
  assert.ok(starts.length >= 2, "web/package.json has no script that starts Next");
  const reporting = starts.filter(([, command]) => !command.startsWith("NEXT_TELEMETRY_DISABLED=1 ")).map(([name]) => name);
  assert.deepEqual(reporting, [], "start these scripts with NEXT_TELEMETRY_DISABLED=1");
});

const MODEL_ID_FILES =["eval/judge.ts", "eval/sim-user.ts", "eval/summarize.ts", "src/cli/doctor.ts", "src/harness/config.ts"];

test("model ids are written in the config files only", () => {
  const users = sources("src", "eval").filter((file) => /["'`]gemini-[a-z0-9]/.test(code(file)));
  assert.deepEqual(users, MODEL_ID_FILES, "a model id anywhere else will be missed when the model changes");
});

test("no request sets sampling parameters or a thinking budget", () => {
  for (const file of sources("src", "eval")) {
    const hit = /\b(?:temperature|topP|topK|thinkingBudget)\b/.exec(code(file));
    assert.equal(hit, null, `${file} uses ${hit?.[0]}; see docs/ARCHITECTURE.md section 3`);
  }
});

test("relative imports name the .ts or .mjs file, so Node can run them without a build", () => {
  for (const file of sources("src", "eval", "test", "scripts")) {
    for (const i of imports(file)) {
      if (i.from.startsWith(".")) assert.match(i.from, /\.(?:ts|mjs|json)$/, `${file} imports ${i.from} without an extension`);
    }
  }
});

/** The files that hold the eval's answer key: the scripts, the table of accepted moves, and the stand-in examiners. */
const ANSWER_KEY = ["eval/cases.ts", "eval/grade.ts", "eval/mock-brain.ts"];
/** What the answer key takes from the reducer: how the harness classified a turn (seen_as), and nothing else. */
const KEY_TAKES: Record<string, string[]> = { "eval/grade.ts": ["turnKind"] };

test("the eval's answer key does not come from the reducer, directly or through another module", () => {
  // Scoring a dialog against the reducer's own decisions would only show that the reducer agrees with itself.
  const REDUCER = "src/harness/reducer.ts";
  const taken: Record<string, string[]> = {};
  for (const start of ANSWER_KEY) {
    // Everything the file loads when it runs: its imports, and theirs. Type-only imports load nothing.
    const cameFrom = new Map<string, string>([[start, ""]]);
    const queue: string[] = [start];
    for (let file: string | undefined = queue.shift(); file !== undefined; file = queue.shift()) {
      for (const i of imports(file)) {
        if (i.typeOnly || !i.from.startsWith(".")) continue;
        const to: string = relative(root, resolve(join(root, dirname(file)), i.from));
        if (to === REDUCER) {
          const path: string[] = [file];
          for (let via: string | undefined = cameFrom.get(file); via; via = cameFrom.get(via)) path.unshift(via);
          assert.deepEqual(i.names, KEY_TAKES[file] ?? [], `the answer key reaches the reducer: ${[...path, REDUCER].join(" -> ")}`);
          taken[file] = i.names;
        } else if (!cameFrom.has(to)) {
          cameFrom.set(to, file);
          queue.push(to);
        }
      }
    }
  }
  assert.deepEqual(taken, KEY_TAKES, "the imports were not followed, or KEY_TAKES lists an import that is gone");
});

test("the package scripts run the eval with the examiner's model", () => {
  const scripts = (JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts;
  const models = Object.entries(scripts).flatMap(([name, script]) => [...script.matchAll(/--model (\S+)/g)].map((m) => `${name}: ${m[1]}`));
  assert.deepEqual(models, [`eval:pilot: ${BRAIN_MODEL}`, `eval: ${BRAIN_MODEL}`], "package.json names a model that src/harness/config.ts does not use for the examiner");
});

test("a ledger survives a JSON round trip, so a session can be saved, resumed and shown", () => {
  const cfg = defaultConfig();
  let ledger = commitUtterance(createLedger("Remote work makes teams less creative."), { kind: "open" }, "Where do you stand?");
  for (const said of ["It makes teams less creative.", "Because people stop meeting by chance."]) {
    const next = step(ledger, { ...neutralObservation(said), thesis: said, stance: "states", vague_terms: ["creative"] }, cfg);
    ledger = commitUtterance(next.ledger, next.move, "What do you mean?");
  }
  assert.deepEqual(JSON.parse(JSON.stringify(ledger)), ledger);
});
