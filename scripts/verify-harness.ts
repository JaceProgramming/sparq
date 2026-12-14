import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PERSONAS, TOPICS } from "../eval/cases.ts";
import { defaultConfig } from "../src/harness/config.ts";
import { fallbackLine } from "../src/harness/guards.ts";
import { ObservationSchema } from "../src/harness/observation.ts";
import type { Move } from "../src/harness/types.ts";

// Checks the development harness: the guides, rules, skills, agents and
// settings an agent works from. A guide that names a file that is gone, or a
// spec that lists a default the code no longer has, would mislead the next
// session, so each fails here. What the hooks decide is checked in
// verify-hooks.ts.
//   npm run verify:harness

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (file: string) => readFileSync(join(root, file), "utf8");
const exists = (file: string) => existsSync(join(root, file));
const list = (dir: string) => (exists(dir) ? readdirSync(join(root, dir)).sort() : []);

/** README.md in other languages. They are read as guides, so their links, paths and commands are checked too. */
const TRANSLATIONS = list("docs/readme")
  .filter((f) => f.endsWith(".md"))
  .map((f) => `docs/readme/${f}`);

const GUIDES = [
  "AGENTS.md",
  "CLAUDE.md",
  "README.md",
  ...TRANSLATIONS,
  ...list("docs")
    .filter((f) => f.endsWith(".md"))
    .map((f) => `docs/${f}`),
  ...list(".claude/rules").map((f) => `.claude/rules/${f}`),
  ...list(".claude/skills").map((d) => `.claude/skills/${d}/SKILL.md`),
  ...list(".claude/agents").map((f) => `.claude/agents/${f}`),
];

/** Directories the guides describe as planned. They may be named before they exist. */
const PLANNED = ["src/critic/", "src/store/"];
/** Files that a run produces. They may be named while absent. */
const GENERATED = [/^\.claude\/hillclimb\/[^/]+\/(?:report\.html|[^/]+\/.*)$/, /^\.claude\/\.cache\//, /^sessions\//, /^\.claude\/settings\.local\.json$/];

const scripts = Object.keys((JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts);

// ── Paths, links and commands ────────────────────────────────────────────────

test("the guides exist", () => {
  for (const file of ["AGENTS.md", "CLAUDE.md", "docs/README.md", "docs/HARNESS_SPEC.md", "docs/EVAL_GUIDE.md", "docs/DECISIONS.md"]) {
    assert.ok(exists(file), `${file} is missing`);
  }
  for (const guide of GUIDES) assert.ok(exists(guide), `${guide} is missing`);
});

test("every link and file path in the guides points at something that exists", () => {
  const problems: string[] = [];
  for (const guide of GUIDES) {
    const text = read(guide);
    for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = (m[1] ?? "").split("#")[0] ?? "";
      if (!target || /^[a-z]+:/i.test(target)) continue;
      if (!existsSync(resolve(join(root, dirname(guide)), target))) problems.push(`${guide}: link to ${target}`);
    }
    for (const m of text.matchAll(/`([^`\s]+)`/g)) {
      const path = m[1] ?? "";
      const inRepo = /^(?:\.claude|src|eval|test|scripts|docs|design-system|sessions|web)\/[\w./-]*$/.test(path);
      const atRoot = /^(?:[A-Z_]+\.md|package\.json|tsconfig\.json|\.gitignore)$/.test(path);
      if (!inRepo && !atRoot) continue;
      if (PLANNED.some((p) => path.startsWith(p)) || GENERATED.some((g) => g.test(path))) continue;
      if (!exists(path)) problems.push(`${guide}: \`${path}\``);
    }
  }
  assert.deepEqual(problems, [], "fix the path, or add it to PLANNED or GENERATED in scripts/verify-harness.ts if it is meant to be absent");
});

test("every npm command the guides mention is a script in package.json", () => {
  const problems: string[] = [];
  for (const guide of GUIDES) {
    for (const m of read(guide).matchAll(/npm run ([a-z][\w:-]*)/g)) {
      if (!scripts.includes(m[1] ?? "")) problems.push(`${guide}: npm run ${m[1]}`);
    }
  }
  assert.deepEqual(problems, []);
});

test("every decision the guides cite is in docs/DECISIONS.md, and its summary matches its sections", () => {
  const decisions = read("docs/DECISIONS.md");
  const sections = [...decisions.matchAll(/^## (D-\d{3}) /gm)].map((m) => m[1]);
  const summary = [...decisions.matchAll(/^\| (D-\d{3}) \|/gm)].map((m) => m[1]);
  assert.deepEqual(summary, sections, "the summary table and the sections of docs/DECISIONS.md list different decisions");
  for (const guide of GUIDES) {
    for (const m of read(guide).matchAll(/\bD-\d{3}\b/g)) {
      assert.ok(sections.includes(m[0]), `${guide} cites ${m[0]}, which docs/DECISIONS.md does not have`);
    }
  }
});

// ── The README in other languages ────────────────────────────────────────────

/** What a README tells a reader to run and what it shows: the lines of its `sh` blocks without their comments, and its pictures by file name. */
function readmeFacts(text: string): { commands: string[]; pictures: string[] } {
  const commands = [...text.matchAll(/^```sh\n([\s\S]*?)^```/gm)]
    .flatMap((m) => (m[1] ?? "").split("\n"))
    .map((line) => line.replace(/(?:^|\s+)#.*$/, "").trim())
    .filter(Boolean);
  const pictures = [...text.matchAll(/(?:\]\(|src=")([^)"\s]+\.png)/g)].map((m) => basename(m[1] ?? ""));
  return { commands, pictures };
}

test("each translated README has the commands and the pictures of README.md", () => {
  // The reading, checked first: a comment may be translated, a command may not, and a picture counts in either syntax.
  const one = readmeFacts('```sh\nnpm install\nnpm run check   # types and tests\n```\n![a](docs/readme/img/a.png)\n<img src="docs/readme/img/b.png">');
  const other = readmeFacts('```sh\n# 설치\nnpm install\nnpm run check   # 타입과 테스트\n```\n![가](img/a.png)\n<img src="img/b.png">\n```text\nnpm run eval\n```');
  assert.deepEqual(one, { commands: ["npm install", "npm run check"], pictures: ["a.png", "b.png"] });
  assert.deepEqual(other, one, "a translated comment or a path from another folder was read as a difference");
  assert.notDeepEqual(readmeFacts("```sh\nnpm run test\n```").commands, one.commands, "a different command was not read as a difference");

  const source = readmeFacts(read("README.md"));
  assert.ok(source.commands.length > 5 && source.pictures.length > 3, "the commands and pictures of README.md were not parsed");
  assert.ok(TRANSLATIONS.length > 0, "docs/readme/ has no translated README");
  for (const file of TRANSLATIONS) {
    const facts = readmeFacts(read(file));
    assert.deepEqual(facts.commands, source.commands, `${file}: the sh blocks differ from README.md's; change both in the same commit`);
    assert.deepEqual(facts.pictures, source.pictures, `${file}: the pictures differ from README.md's`);
    assert.ok(read("README.md").includes(`](${file})`), `README.md does not link to ${file}`);
  }
  for (const picture of source.pictures) assert.ok(exists(`docs/readme/img/${picture}`), `docs/readme/img/${picture} is missing`);
});

// ── The spec's vocabulary and defaults against the code ──────────────────────

/** The string literals of a `export type Name = "a" | "b";` declaration. */
function union(file: string, name: string): string[] {
  const m = new RegExp(`export type ${name} =([^;]+);`).exec(read(file));
  assert.ok(m?.[1], `${file} has no type ${name}`);
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1] ?? "");
}

const moveKinds = [...read("src/harness/types.ts").matchAll(/\{ kind: "([a-z_]+)"/g)].map((m) => m[1] ?? "");
const quoted = (doc: string, word: string) => read(doc).includes(`\`${word}\``);

function assertAllIn(doc: string, words: string[], what: string): void {
  const missing = words.filter((w) => !quoted(doc, w));
  assert.deepEqual(missing, [], `${doc} does not mention these ${what} (write each in backticks)`);
}

test("the harness spec names every state, move, turn kind, violation, repair kind and observation field", () => {
  const spec = "docs/HARNESS_SPEC.md";
  assert.equal(moveKinds.length, 13, "the Move union was not parsed; update this check if its layout changed");
  assertAllIn(spec, union("src/harness/types.ts", "State"), "states");
  assertAllIn(spec, moveKinds, "moves");
  assertAllIn(spec, union("src/harness/types.ts", "TurnKind"), "turn kinds");
  assertAllIn(spec, union("src/harness/guards.ts", "ViolationCode"), "violation codes");
  assertAllIn(spec, union("src/harness/engine.ts", "RepairKind"), "repair kinds");
  assertAllIn(spec, Object.keys(ObservationSchema.shape), "observation fields");
});

test("the copy guide has a label for every move and turn kind", () => {
  assertAllIn("docs/COPY_GUIDE.md", moveKinds, "moves");
  assertAllIn("docs/COPY_GUIDE.md", union("src/harness/types.ts", "TurnKind"), "turn kinds");
});

test("the weak points the reducer records are the ones the spec and the copy guide list", () => {
  const calls = [...read("src/harness/reducer.ts").matchAll(/weak\(L, "([a-z_]+)", (["`])(.+?)\2[,)]/g)];
  const notes = calls.map((m) => (m[3] ?? "").split("${")[0] ?? "");
  const kinds = union("src/harness/types.ts", "WeakKind");
  assert.ok(notes.length >= 5, "the reducer's weak() calls were not parsed");
  assert.deepEqual([...new Set(calls.map((m) => m[1] ?? ""))].sort(), [...kinds].sort(), "the reducer does not record every WeakKind, or records one the type does not have");
  for (const doc of ["docs/HARNESS_SPEC.md", "docs/COPY_GUIDE.md"]) {
    const missing = notes.filter((note) => !read(doc).includes(note.trim()));
    assert.deepEqual(missing, [], `${doc} does not list these weak points`);
    assertAllIn(doc, kinds, "weak point kinds");
  }
});

test("the fixed lines in the spec are the ones the guards speak", () => {
  const spec = read("docs/HARNESS_SPEC.md");
  const fixed: Move[] = [
    { kind: "follow_up", prompt: "What happened next?" },
    { kind: "drill_assumption", attempt: 1, neutral: true },
    { kind: "stress_counterexample", attempt: 1, neutral: true },
    { kind: "stress_counterexample", attempt: 1, boundary: true },
    { kind: "lock_claim", attempt: 1 },
    { kind: "drill_assumption", attempt: 1 },
    { kind: "drill_assumption", attempt: 2 },
    { kind: "stress_counterexample", attempt: 1 },
    { kind: "request_synthesis", final: false },
    { kind: "simplify", pending: "x?" },
    { kind: "scaffold", level: 1, pending: "x?" },
    { kind: "scaffold", level: 2, pending: "x?" },
    { kind: "close" },
  ];
  const missing = fixed.map((move) => fallbackLine(move, "A motion.", 25)).filter((line) => !spec.includes(line));
  assert.deepEqual(missing, [], "docs/HARNESS_SPEC.md section 7 is out of date with fallbackLine()");
});

test("the defaults table in the spec matches defaultConfig()", () => {
  const cfg = defaultConfig() as unknown as Record<string, unknown>;
  const rows = new Map(
    [...read("docs/HARNESS_SPEC.md").matchAll(/^\| `([\w.]+)` \| ([^|]+?) \|/gm)].map((m) => [m[1] ?? "", (m[2] ?? "").trim()]),
  );
  const at = (key: string): unknown => key.split(".").reduce<unknown>((value, part) => (value as Record<string, unknown> | undefined)?.[part], cfg);
  // Every key, one level into the per-role settings: a default nobody wrote down is a default nobody reviews.
  const keys = Object.keys(cfg).flatMap((key) => {
    const value = cfg[key];
    return typeof value === "object" && value !== null ? Object.keys(value).map((inner) => `${key}.${inner}`) : [key];
  });
  assert.ok(keys.includes("observer.timeoutMs"), "the per-role settings were not walked");
  for (const key of keys) {
    assert.equal(rows.get(key), String(at(key)), `docs/HARNESS_SPEC.md section 10 gives ${key} as ${rows.get(key)}; the code has ${String(at(key))}`);
  }
});

test("the eval guide names every behavior, persona, motion and metric", () => {
  const guide = "docs/EVAL_GUIDE.md";
  const state = JSON.parse(read(".claude/hillclimb/socratic/_state.json")) as { metrics: { id: string }[] };
  assertAllIn(guide, union("eval/cases.ts", "Behavior"), "behaviors");
  assertAllIn(
    guide,
    PERSONAS.map((p) => p.id),
    "personas",
  );
  assertAllIn(
    guide,
    TOPICS.map((t) => t.id),
    "motions",
  );
  assertAllIn(
    guide,
    state.metrics.map((m) => m.id),
    "metrics",
  );
  const text = read(guide);
  // The persona table, from its header row to the blank line after it. A behavior and a persona can share a name.
  const table = /^\| 페르소나 \|.*\n(?:\|.*\n)+/m.exec(text)?.[0] ?? "";
  for (const persona of PERSONAS) {
    const row = table.split("\n").find((line) => line.startsWith(`| \`${persona.id}\` |`)) ?? "";
    const schedule = (row.split("|")[2] ?? "").split(",").map((behavior) => behavior.trim());
    assert.deepEqual(schedule, [...persona.schedule], `the schedule for ${persona.id} in ${guide} section 2 is not the one in eval/cases.ts`);
  }
  assert.ok(text.includes(`대화 ${PERSONAS.length * TOPICS.length}개`), `${guide} should give the number of dialogs as ${PERSONAS.length * TOPICS.length}`);
});

// ── Instruction files ────────────────────────────────────────────────────────

/** The frontmatter of a markdown file: scalars and lists, which is all these files use. */
function frontmatter(file: string): { data: Record<string, string | string[]>; body: string } {
  const text = read(file);
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  assert.ok(m, `${file} has no frontmatter`);
  const data: Record<string, string | string[]> = {};
  let key = "";
  for (const line of (m[1] ?? "").split("\n")) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    const pair = /^([\w-]+):\s*(.*)$/.exec(line);
    const unquote = (s: string) => s.trim().replace(/^(["'])(.*)\1$/, "$2");
    if (item && key) {
      const items = data[key];
      assert.ok(Array.isArray(items), `${file}: a list item follows the scalar ${key}`);
      items.push(unquote(item[1] ?? ""));
    } else if (pair) {
      key = pair[1] ?? "";
      const value = pair[2] ?? "";
      assert.doesNotMatch(value, /^[>|]/, `${file}: write ${key} on one line; block scalars are not parsed here`);
      data[key] = value === "" ? [] : unquote(value);
    } else {
      assert.equal(line.trim(), "", `${file}: cannot parse frontmatter line "${line}"`);
    }
  }
  return { data, body: m[2] ?? "" };
}

function repoFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      if (["node_modules", ".git", "sessions"].includes(entry.name)) continue;
      const path = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path);
      else out.push(path);
    }
  };
  walk("");
  return out;
}

function globToRegExp(glob: string): RegExp {
  const pattern = glob
    .replace(/[.+^$()|[\]\\]/g, "\\$&")
    .replace(/\{([^}]+)\}/g, (_, alts: string) => `(?:${alts.split(",").join("|")})`)
    .replace(/\*\*\/?/g, "\u0000")
    .replace(/\*/g, "[^/]*")
    .replace(/\u0000/g, ".*");
  return new RegExp(`^${pattern}$`);
}

test("CLAUDE.md imports AGENTS.md, and both stay short enough to be read whole", () => {
  const claude = read("CLAUDE.md");
  assert.ok(claude.startsWith("# CLAUDE.md\n\nThis file provides guidance to Claude Code (claude.ai/code) when working with code in this repository."));
  assert.match(claude, /^@AGENTS\.md$/m, "CLAUDE.md should import AGENTS.md on a line of its own");
  for (const file of ["AGENTS.md", "CLAUDE.md"]) {
    const lines = read(file).split("\n").length;
    assert.ok(lines <= 200, `${file} is ${lines} lines; keep it under 200 and move detail into docs/`);
  }
});

test("every rule has a paths list, and each path matches a file", () => {
  const files = repoFiles();
  const rules = list(".claude/rules");
  assert.ok(rules.length > 0, "no rules found");
  for (const name of rules) {
    const file = `.claude/rules/${name}`;
    const { data, body } = frontmatter(file);
    assert.deepEqual(Object.keys(data), ["paths"], `${file}: the only frontmatter key a rule uses is paths`);
    const paths = data.paths;
    assert.ok(Array.isArray(paths) && paths.length > 0, `${file}: paths should be a list`);
    for (const glob of paths) {
      if (PLANNED.some((p) => glob.startsWith(p))) continue;
      assert.ok(files.some((f) => globToRegExp(glob).test(f)), `${file}: no file matches ${glob}`);
    }
    assert.ok(body.trim().length > 0, `${file} is empty`);
  }
});

const SKILL_KEYS = ["name", "description", "when_to_use", "argument-hint", "disable-model-invocation", "user-invocable", "allowed-tools", "model", "context", "agent"];

test("every skill has a name that matches its directory and a description that says when to use it", () => {
  const skills = list(".claude/skills");
  assert.ok(skills.length > 0, "no skills found");
  for (const dir of skills) {
    const file = `.claude/skills/${dir}/SKILL.md`;
    const { data, body } = frontmatter(file);
    assert.equal(data.name, dir, `${file}: name should be ${dir}`);
    const unknown = Object.keys(data).filter((key) => !SKILL_KEYS.includes(key));
    assert.deepEqual(unknown, [], `${file}: unknown frontmatter keys`);
    const listing = `${String(data.description ?? "")}${String(data.when_to_use ?? "")}`;
    assert.ok(listing.length >= 40, `${file}: the description is how the skill gets picked; say what it does and when`);
    assert.ok(listing.length <= 1536, `${file}: description and when_to_use are cut off at 1536 characters in the listing`);
    assert.ok(body.split("\n").length <= 500, `${file}: keep the body under 500 lines`);
  }
});

test("every review agent has a name and a description", () => {
  for (const name of list(".claude/agents")) {
    const file = `.claude/agents/${name}`;
    const { data } = frontmatter(file);
    assert.equal(data.name, basename(name, ".md"), `${file}: name should match the file name`);
    assert.ok(String(data.description ?? "").length >= 40, `${file}: the description decides when the agent is used`);
  }
});

// ── Section numbers ──────────────────────────────────────────────────────────

/** What a guide is called when another guide cites one of its sections without a link or a path. */
const SHORT_NAMES: [RegExp, (m: RegExpExecArray) => string][] = [
  [/명세/g, () => "docs/HARNESS_SPEC.md"],
  [/평가 가이드/g, () => "docs/EVAL_GUIDE.md"],
  [/문구 가이드/g, () => "docs/COPY_GUIDE.md"],
  [/`([\w-]+)` 스킬/g, (m) => `.claude/skills/${m[1]}/SKILL.md`],
];

/** The numbered headings of a guide: "## 4. 훅" is section 4, "### 5.2 상태" is section 5.2. */
const sectionsOf = (file: string) => new Set([...read(file).matchAll(/^#{2,4} (\d+(?:\.\d+)*)\.? /gm)].map((m) => m[1] ?? ""));

/**
 * Every "N절" in a guide, with the guide it points into. A citation belongs to the last guide named before it in
 * the same sentence or table cell, by link, by path or by short name, and to its own guide when none is named.
 */
function citations(guide: string, source = read(guide)): { doc: string; section: string }[] {
  const text = source.replace(/\n\s*\n/g, " | ").replace(/\n/g, " ");
  const out: { doc: string; section: string }[] = [];
  for (const m of text.matchAll(/(\d+(?:\.\d+)?(?:(?:, ?|·)\d+(?:\.\d+)?)*)절/g)) {
    const before = text.slice(0, m.index);
    const sentence = [...before.matchAll(/[.!?]\s/g)].at(-1)?.index ?? -1;
    const scope = before.slice(Math.max(before.lastIndexOf("|"), sentence) + 1);
    let doc = guide;
    let at = -1;
    const named = (index: number, file: string) => {
      if (index > at) [at, doc] = [index, file];
    };
    for (const link of scope.matchAll(/\]\(([^)\s#]+\.md)(?:#[^)]*)?\)/g)) named(link.index, relative(root, resolve(join(root, dirname(guide)), link[1] ?? "")));
    for (const path of scope.matchAll(/`((?:docs|\.claude)\/[^`\s]+\.md|[A-Z_]+\.md)`/g)) named(path.index, path[1] ?? "");
    for (const [pattern, file] of SHORT_NAMES) for (const short of scope.matchAll(pattern)) named(short.index, file(short));
    for (const section of (m[1] ?? "").split(/, ?|·/)) out.push({ doc, section });
  }
  return out;
}

test("every section a guide cites by number is a numbered heading in the guide it points into", () => {
  assert.deepEqual([...sectionsOf("docs/UX_GUIDE.md")].slice(0, 3), ["1", "2", "3"], "the numbered headings were not parsed");
  assert.ok(sectionsOf("docs/UX_GUIDE.md").has("5.2"), "the numbered sub-headings were not parsed");
  // The reading of a citation, checked first: by path, by link, by short name, and with no guide named.
  assert.deepEqual(
    citations("docs/README.md", "먼저 `docs/UX_GUIDE.md` 5.2절과 10절을 읽는다. 명세 6, 7절과\n[평가](EVAL_GUIDE.md) 3절도 본다. 이 문서의 2절.\n\n| 표 | `build-screen` 스킬 6절 |"),
    [
      { doc: "docs/UX_GUIDE.md", section: "5.2" },
      { doc: "docs/UX_GUIDE.md", section: "10" },
      { doc: "docs/HARNESS_SPEC.md", section: "6" },
      { doc: "docs/HARNESS_SPEC.md", section: "7" },
      { doc: "docs/EVAL_GUIDE.md", section: "3" },
      { doc: "docs/README.md", section: "2" },
      { doc: ".claude/skills/build-screen/SKILL.md", section: "6" },
    ],
  );
  const cited = GUIDES.flatMap((guide) => citations(guide).map((c) => ({ guide, ...c })));
  assert.ok(cited.length > 40, "the citations were not parsed");
  const problems = cited.filter((c) => !exists(c.doc) || !sectionsOf(c.doc).has(c.section)).map((c) => `${c.guide}: ${c.doc} ${c.section}절`);
  assert.deepEqual(problems, [], "these section numbers are not headings in the guide they point into: a section was renumbered, or the guide is not named in the same sentence");
});

// ── Settings and hooks ───────────────────────────────────────────────────────

interface Settings {
  env?: Record<string, string>;
  permissions: { allow: string[]; ask: string[]; deny: string[] };
  hooks: Record<string, { matcher?: string; hooks: { type: string; command: string; timeout?: number }[] }[]>;
}

const settings = JSON.parse(read(".claude/settings.json")) as Settings;
const packageScripts = (JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts;
/** npm scripts that call the real API. Anything that runs one of these four entry points with a real model, or starts the screens with the live examiner. */
const paidScripts = Object.keys(packageScripts).filter((name) => /src\/cli\/spar\.ts|src\/cli\/voice-sample\.ts|eval\/judge-check\.ts|eval\/run-eval\.mjs|SPARQ_LIVE=1/.test(packageScripts[name] ?? ""));

/** Each hook, where it is wired and what it runs. docs/HARNESS_ENGINEERING.md section 4 describes these three. */
const HOOKS = [
  { event: "PreToolUse", matcher: "Bash", script: "guard-bash" },
  { event: "PreToolUse", matcher: "Edit|Write", script: "guard-approval" },
  { event: "Stop", matcher: undefined, script: "stop-check" },
];

const wired = Object.entries(settings.hooks).flatMap(([event, groups]) => groups.flatMap((group) => group.hooks.map((hook) => ({ event, matcher: group.matcher, ...hook }))));

test("settings.json wires each hook to its event and its tools, and wires nothing else", () => {
  assert.deepEqual(
    wired.map(({ event, matcher, type, command }) => ({ event, matcher, type, command })),
    HOOKS.map(({ event, matcher, script }) => ({ event, matcher, type: "command", command: `"$CLAUDE_PROJECT_DIR"/.claude/hooks/run.sh ${script}` })),
    "a guard on the wrong event or the wrong tool never runs, and nothing says so",
  );
  for (const { script } of HOOKS) assert.ok(exists(`.claude/hooks/${script}.mjs`), `.claude/hooks/${script}.mjs is missing`);
  accessSync(join(root, ".claude/hooks/run.sh"), constants.X_OK);
});

test("the stop check is given longer than the gate it runs, and nothing in settings.json switches it off", () => {
  const gate = Number((/timeout: ([\d_]+)/.exec(read(".claude/hooks/stop-check.mjs"))?.[1] ?? "").replaceAll("_", ""));
  assert.ok(gate >= 30_000, "stop-check.mjs should give npm run check a time limit in milliseconds");
  const stop = wired.find((hook) => hook.event === "Stop");
  // If Claude Code ended the hook first, the red gate would never be reported.
  assert.ok((stop?.timeout ?? 0) * 1000 >= gate + 10_000, `the Stop hook's timeout (${stop?.timeout}s) should leave at least 10 seconds over the gate's (${gate / 1000}s)`);
  for (const hook of wired.filter((h) => h.event === "PreToolUse")) assert.ok((hook.timeout ?? 0) > 0, "a guard should have a timeout of its own");
  assert.equal(settings.env?.SPARQ_SKIP_STOP_CHECK, undefined, "the stop check is switched off per session by the owner, not in the project's settings");
});

test("permission rules name real scripts, never allow a paid one, and ask for each paid one", () => {
  const named = (rules: string[]) => rules.flatMap((rule) => [.../^Bash\(npm run ([\w:-]+)/.exec(rule)?.slice(1) ?? []]);
  for (const name of [...named(settings.permissions.allow), ...named(settings.permissions.ask)]) {
    assert.ok(name in packageScripts, `settings.json names npm run ${name}, which package.json does not have`);
  }
  assert.deepEqual(paidScripts.sort(), ["eval", "eval:judge-check", "eval:pilot", "spar", "voice:sample", "web:live"], "the set of paid scripts changed; update the guard, settings.json and docs/QUALITY_GATES.md");
  for (const name of paidScripts) {
    assert.ok(!named(settings.permissions.allow).includes(name), `npm run ${name} is paid and must not be allowed without a prompt`);
    assert.ok(named(settings.permissions.ask).includes(name), `npm run ${name} is paid and should be in permissions.ask`);
  }
  // Which commands the allow rules would let through unasked is checked against the guard's table in verify-hooks.ts.
});

test("only the owner can start the paid-run skill, and the review agents have no tool that edits", () => {
  for (const dir of list(".claude/skills")) {
    const { data } = frontmatter(`.claude/skills/${dir}/SKILL.md`);
    assert.equal(data["disable-model-invocation"] === "true", dir === "paid-run", `${dir}: disable-model-invocation belongs on paid-run and nowhere else`);
  }
  const READ_ONLY = ["Read", "Grep", "Glob", "Bash"];
  for (const name of list(".claude/agents")) {
    const file = `.claude/agents/${name}`;
    const tools = String(frontmatter(file).data.tools ?? "")
      .split(",")
      .map((tool) => tool.trim())
      .filter(Boolean);
    assert.ok(tools.length > 0, `${file}: an agent with no tools line is given every tool, the editing ones included`);
    assert.deepEqual(
      tools.filter((tool) => !READ_ONLY.includes(tool)),
      [],
      `${file}: a reviewer reads and runs the free checks; it does not edit`,
    );
  }
});

/**
 * Top-level entries the gate does not read, so a change to one cannot turn it red: installed packages, session
 * records, the license texts, and dot-files other than the watched ones (version control, the editor's and the
 * machine's own files).
 */
const NOT_WATCHED = [/^node_modules$/, /^sessions$/, /^LICENSE$/, /^NOTICE$/, /^\./];

test("the stop check watches every top-level entry the gate reads", () => {
  const source = /const WATCHED = \[([\s\S]*?)\];/.exec(read(".claude/hooks/stop-check.mjs"));
  assert.ok(source?.[1], "stop-check.mjs has no WATCHED list");
  const watched = [...source[1].matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? "");
  for (const name of watched) assert.ok(exists(name), `stop-check.mjs watches ${name}, which does not exist`);
  const unsorted = readdirSync(root).filter((name) => !watched.includes(name) && !NOT_WATCHED.some((pattern) => pattern.test(name)));
  assert.deepEqual(
    unsorted,
    [],
    "new at the top of the repository: add each to WATCHED in .claude/hooks/stop-check.mjs if npm run check reads it, or to NOT_WATCHED in scripts/verify-harness.ts if it does not",
  );
  assert.ok(read(".gitignore").includes(".claude/.cache/"), "the stop check's cache should be ignored by git");
});

// ── The free gate is offline ─────────────────────────────────────────────────

const OFFLINE = pathToFileURL(join(root, "scripts/offline.mjs")).href;

test("each part of the free gate starts node with the offline guard", () => {
  for (const name of ["test", "verify:harness", "eval:selftest"]) {
    assert.ok((packageScripts[name] ?? "").startsWith("node --import ./scripts/offline.mjs "), `npm run ${name} should start with: node --import ./scripts/offline.mjs`);
  }
  assert.equal(packageScripts.check, "npm run typecheck && npm test && npm run verify:harness && npm run eval:selftest");
  // The self-test starts the runner as a process of its own, which is not handed the flag unless the self-test passes it.
  assert.match(read("eval/selftest.ts"), /\["--import", offline, "eval\/run-eval\.mjs"/, "eval/selftest.ts should start the runner with the offline guard");
  // When npm started this file, the guard has to be here, in the process the test runner made for it.
  if (["test", "verify:harness"].includes(process.env.npm_lifecycle_event ?? "")) {
    assert.throws(() => fetch("http://127.0.0.1:9/"), /offline guard/, "the gate is running without the offline guard");
  }
});

test("under the offline guard a test file cannot fetch, and the SDK cannot send a request", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sparq-offline-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // Run without the marker node:test leaves in the environment of the files it runs, or the inner runner would not start.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const node = (...args: string[]) => spawnSync(process.execPath, ["--import", OFFLINE, ...args], { cwd: root, env, encoding: "utf8" });

  // node --test starts a process for each file. The flag has to reach it.
  const file = join(dir, "reach.test.mjs");
  writeFileSync(file, 'import { test } from "node:test";\ntest("the network", async () => {\n  await fetch("http://127.0.0.1:9/");\n});\n');
  const ran = node("--test", file);
  assert.equal(ran.status, 1, "a test that fetches should fail");
  assert.match(ran.stdout, /offline guard/, "and fail on the guard, not on the connection");

  // The SDK, with a key that is not one and an address nothing listens on, so that a guard that failed would still reach nobody.
  const probe = [
    'import { GoogleGenAI } from "@google/genai";',
    'const client = new GoogleGenAI({ apiKey: "not-a-key", httpOptions: { baseUrl: "http://127.0.0.1:9", retryOptions: { attempts: 1 } } });',
    "try {",
    '  await client.models.generateContent({ model: "none", contents: "x" });',
    '  console.log("SENT");',
    "} catch (error) {",
    "  console.log(String(error?.cause?.message ?? error?.message));",
    "}",
  ].join("\n");
  const sent = node("--input-type=module", "-e", probe);
  assert.equal(sent.status, 0, sent.stderr);
  assert.match(sent.stdout, /offline guard/, "the SDK's request should stop at the guard");
});

