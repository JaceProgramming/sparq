import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

// Checks what the hooks in .claude/hooks decide. The decisions are pure
// functions in decide.mjs, so the tables below run in this process; a few
// calls then go through run.sh the way Claude Code makes them, to check the
// reading and the answering around those functions.
//   npm run verify:harness

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (file: string) => readFileSync(join(root, file), "utf8");

interface Verdict {
  permissionDecision: "ask" | "deny";
  permissionDecisionReason: string;
}
interface StopCache {
  passed?: string | null;
  failed?: string | null;
  blocks?: number;
}
interface Decide {
  pieces(command: string): string[];
  findings(command: string): string[];
  bashDecision(input: unknown): Verdict | null;
  approvalDecision(input: unknown, current: string): Verdict | null;
  afterGate(cache: StopCache, fingerprint: string, passed: boolean): { outcome: string; attempt?: number; cache: StopCache };
  MAX_BLOCKS: number;
  LIVE_PORT: string;
}

const decide = (await import(pathToFileURL(join(root, ".claude/hooks/decide.mjs")).href)) as Decide;
const packageScripts = (JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts;
/** npm scripts that call the real API: the ones that run an entry point that does. */
const paid = (name: string) => /src\/cli\/spar\.ts|src\/cli\/voice-sample\.ts|eval\/judge-check\.ts|eval\/run-eval\.mjs|SPARQ_LIVE=1/.test(packageScripts[name] ?? "");

test("the decisions are pure: decide.mjs imports nothing and touches nothing", () => {
  const source = read(".claude/hooks/decide.mjs")
    .split("\n")
    .filter((line) => !line.trim().startsWith("//") && !line.trim().startsWith("*") && !line.trim().startsWith("/**"))
    .join("\n");
  for (const banned of [/^\s*import\b/m, /\brequire\(/, /\bprocess\./, /\bDate\b/, /Math\.random/, /\bfetch\(/, /readFileSync|writeFileSync/]) {
    assert.doesNotMatch(source, banned, "decide.mjs should stay free of input and output; the hook scripts do that part");
  }
});

// ── Bash ─────────────────────────────────────────────────────────────────────

const FREE = [
  ...Object.keys(packageScripts)
    .filter((name) => !paid(name))
    .map((name) => `npm run ${name}`),
  "npm test",
  "npm run typecheck && npm test",
  "npm run eval:selftest 2>&1 | tail -5",
  "npm run eval:summary | tail -20",
  "node --test test/reducer.test.ts",
  "node --test test/eval.test.ts",
  // The free screens and a page of them; only the brain's and the voice's routes cost.
  "curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/round",
  "grep -n api/brain web/lib/brain-wire.ts",
  "grep -n api/voice web/lib/voice-wire.ts",
  "ls web/app/api/voice/speak",
  "node scripts/shoot.mjs /tmp/steps.json --out /tmp/shots",
  "node scripts/shoot.mjs /tmp/steps.json --out /tmp/shots --base http://localhost:3000",
  // Reading about the live server, and seeing whether the owner has it up, is not reaching it.
  'grep -n "SPARQ_LIVE=1" package.json',
  'grep -rn ":3100" docs',
  "lsof -nP -iTCP:3100 -sTCP:LISTEN",
  "unset SPARQ_LIVE",
  // The switch turned off is the free server.
  "SPARQ_LIVE=0 npm run dev --workspace web -- --port 3411",
  "export SPARQ_LIVE=0",
  "env SPARQ_LIVE= npx next dev",
  // Taking the switch or its export away.
  "env -u SPARQ_LIVE npm run dev --workspace web",
  "export -n SPARQ_LIVE",
  "typeset +x SPARQ_LIVE",
  'git commit -m "web: the brain route refuses other sites on 127.0.0.1:3100"',
  'node --test --test-name-pattern="harness_sha" scripts/verify-hooks.ts',
  "node eval/selftest.ts",
  "node eval/summarize.ts .claude/hillclimb/socratic baseline",
  "node eval/build-report-lite.mjs .claude/hillclimb/socratic",
  // The runner with a stand-in model costs nothing, and approving a throwaway flow outside the project is what the self-test does.
  "node eval/run-eval.mjs --flow /tmp/x --variant baseline --model mock-oracle",
  "SPARQ_EVAL_ONLY=evader-remote node eval/run-eval.mjs --flow /private/tmp/sparq-scratch/oracle --variant baseline --model mock-oracle --approve-harness",
  "node --import ./scripts/offline.mjs eval/run-eval.mjs --flow /private/tmp/sparq-scratch/oracle --variant baseline --model mock-oracle --approve-harness",
  // Reading about a paid command is not running it.
  'grep -rn "npm run eval" docs',
  'grep -rn -- "--approve-harness" docs AGENTS.md',
  "cat src/cli/spar.ts",
  "ls eval && wc -l eval/run-eval.mjs",
  "grep harness_sha .claude/hillclimb/socratic/_state.json",
  "grep -c harness_sha .claude/hillclimb/socratic/_state.json 2>/dev/null",
  'echo "node eval/run-eval.mjs --model claude-haiku-5-5"',
  'git commit -m "docs: say who may pass --approve-harness; npm run eval stays with the owner"',
  "ant --version",
  // Separators and brackets inside quotes are text, not the start of a command.
  'echo "a) npm run eval"',
  'grep -n "a|b; npm run eval" docs/README.md',
  'git commit -m "fix: x" && git log --oneline | head -3',
  "npm run eval:report && open .claude/hillclimb/socratic/report.html",
  'node --test --test-name-pattern="paid run" scripts/verify-hooks.ts',
  // A URL, a flag or a file name that is searched for, printed or committed is text.
  'grep -rn "https://api.anthropic.com" docs',
  'echo "see https://api.anthropic.com/v1/models"',
  'grep -rn "generativelanguage.googleapis.com" docs',
  'grep -n -- "--approve-harness" eval/run-eval.mjs',
  'git commit -m "eval: run-eval.mjs refuses without --approve-harness"',
  "grep -n node eval/run-eval.mjs",
  'node --test scripts/verify-hooks.ts 2>&1 | grep -n "harness_sha.*_state.json"',
  // Asking the runner for its usage, and checking a file without running it.
  "node eval/run-eval.mjs --help",
  "node eval/run-eval.mjs --help 2>&1 | head -3",
  "node --check eval/run-eval.mjs",
  "node --check src/cli/spar.ts",
  "npx tsc --noEmit src/cli/spar.ts",
  "npx prettier --check eval src",
  'find eval -name "*.ts"',
  "command -v node",
  // The free commands, the other ways they get written.
  "/opt/homebrew/bin/npm run check",
  "/usr/local/bin/node --test test/reducer.test.ts",
  'bash -c "npm run check"',
  "time npm test",
  "npm test -- --test-name-pattern eval",
  // A comment is not a command, and a quote inside one opens nothing.
  "npm run check # then the owner runs: npm run eval",
  "npm run check  # it's quick\nnpm run eval:selftest",
  // A here-document handed to a program that reads text is text: a note, a file being written, a script in another language.
  "cat <<'EOF'\nIt's only a note about the eval.\nEOF\nnpm run check",
  "cat > /tmp/notes.md <<'EOF'\nnpm run eval\nEOF",
  "python3 - <<'PY'\nprint('npm run eval')\nPY",
];

/** What the guard says it found, by the wording of its reasons. */
const REASON = {
  script: /^실제 API를 부르는 스크립트/,
  entry: /^실제 API를 부르는 진입점/,
  runner: /^대역이 아닌 모델로 평가 러너 실행/,
  flow: /^대역 모델의 결과를 프로젝트의 흐름에/,
  api: /^API 직접 호출/,
  live: /^실제 모델을 부르는 화면 서버/,
  ant: /ant CLI/,
  approve: /^평가 코드 승인 기록/,
  record: /^승인 기록\(harness_sha\)/,
};

const GATED: [command: string, why: keyof typeof REASON][] = [
  ...Object.keys(packageScripts)
    .filter(paid)
    .map((name): [string, "script"] => [`npm run ${name}`, "script"]),
  // The same scripts, the ways they get written.
  ['npm run spar -- "Remote work makes teams less creative." --turns 10', "script"],
  ["cd /tmp && SPARQ_EVAL_ONLY=evader npm run eval -- --reps 3", "script"],
  ['FOO="a b" npm run eval', "script"],
  ["env -i PATH=/usr/bin npm run eval", "script"],
  ["timeout 600 npm run eval", "script"],
  ["npm --silent run eval", "script"],
  ["npm --prefix /Users/someone/Sparq run eval:pilot", "script"],
  ["npm run \\\n  eval", "script"],
  ["yarn eval", "script"],
  ["pnpm run spar", "script"],
  ["npm run check && npm run eval", "script"],
  ["true || npm run spar", "script"],
  ["npm run eval&", "script"],
  ["npm run eval>out.txt", "script"],
  ["npm --loglevel error run eval", "script"],
  ['npm run "eval:pilot"', "script"],
  ["pnpm eval", "script"],
  // Behind a path, a version manager, or a wrapper the guard has no list of.
  ["/opt/homebrew/bin/npm run eval", "script"],
  ["/usr/bin/env npm run eval", "script"],
  ["/usr/bin/time npm run eval", "script"],
  ["nvm exec 24 npm run eval", "script"],
  ["fnm exec --using=24 -- npm run eval", "script"],
  ["mise exec node@24 -- npm run eval", "script"],
  ["time -p npm run eval", "script"],
  ["timeout -k 5 600 npm run eval", "script"],
  ["caffeinate -t 3600 npm run eval", "script"],
  ["env -u FOO npm run eval", "script"],
  ["doppler run -- npm run spar", "script"],
  ["find . -maxdepth 0 -exec npm run eval ;", "script"],
  // After a comment or a here-document whose text has a quote in it.
  ["npm run check  # shouldn't take long\nnpm run eval:judge-check", "script"],
  ["# it's the pilot\nnpm run eval:pilot", "script"],
  ["cat > /tmp/note.txt <<'EOF'\nIt's a note\nEOF\nnpm run eval", "script"],
  // A here-document or a here-string handed to a shell is a script, and one handed to node is code.
  ["bash <<'EOF'\nnpm run eval\nEOF", "script"],
  ["ssh build-host <<'EOF'\ncd sparq && npm run eval\nEOF", "script"],
  ['bash <<< "npm run eval"', "script"],
  ['bash <<< "true; npm run eval"; echo done', "script"],
  ["node --input-type=module <<'EOF'\nawait import('./eval/judge-check.ts');\nEOF", "entry"],
  // Inside another shell, a substitution, a subshell, a group or a condition.
  ['bash -c "npm run eval"', "script"],
  ["bash -c \"bash -c 'npm run eval'\"", "script"],
  ["sh -lc 'cd eval && node run-eval.mjs --model claude-haiku-5-5'", "runner"],
  ['bash -c "npm run eval" 2>&1 | tail -20', "script"],
  ['bash -lc "npm run eval:pilot -- --approve-harness" > /tmp/out.txt', "approve"],
  ['sh -c "cd eval && node run-eval.mjs --model claude-haiku-5-5" 2>/dev/null', "runner"],
  ['bash --login -c "npm run eval"', "script"],
  ['bash -o pipefail -c "npm run eval | tail -5"', "script"],
  ["bash -c 'npm run eval' _ x", "script"],
  ['bash -c "bash -c \\"npm run eval\\""', "script"],
  ['/bin/bash -c "npm run eval"', "script"],
  ['eval "npm run eval"', "script"],
  ['echo "x: `cd eval && node run-eval.mjs --model claude-haiku-5-5`"', "runner"],
  ['case "$1" in a) npm run eval ;; esac', "script"],
  // A substitution inside a command leaves the rest of the command in one piece.
  ['node "$(git rev-parse --show-toplevel)/src/cli/spar.ts" "x"', "entry"],
  ['npm --prefix "$(git rev-parse --show-toplevel)" run eval', "script"],
  ['RESULT=$(npm run eval 2>&1); echo "$RESULT"', "script"],
  ['echo "$(npm run eval:pilot)"', "script"],
  ["echo `npm run eval`", "script"],
  ["(npm run eval)", "script"],
  ["{ npm run eval; }", "script"],
  ["if npm run eval; then echo ok; fi", "script"],
  // The entry points, run directly.
  ['node src/cli/spar.ts "x"', "entry"],
  ["node src/cli/voice-sample.ts /tmp/voices", "entry"],
  ["npm run voice:sample -- /tmp/voices", "script"],
  ["npm run web:live", "script"],
  ['curl -X POST http://127.0.0.1:3100/api/brain -d "{}"', "api"],
  ['curl -X POST http://127.0.0.1:3100/api/brain -d "{}"', "live"],
  ["wget -qO- localhost:3100/api/brain", "api"],
  // The voice's paths on the live server: a reading costs what the speech model charges, and a key opens a
  // connection billed for what it hears.
  ['curl -X POST http://127.0.0.1:3100/api/voice/speak -d "{}"', "api"],
  ['curl -X POST "http://127.0.0.1:3100/api/voice/key" -d "{}"', "api"],
  ["http POST localhost:3100/api/voice/speak text=Why voice=Kore", "api"],
  // Any server of the screens with the live switch on is a live one, however it is started.
  ["SPARQ_LIVE=1 npm run dev --workspace web", "live"],
  ["cd web && SPARQ_LIVE=1 npx next dev", "live"],
  ["timeout 900 env SPARQ_LIVE=1 npm run dev --workspace web", "live"],
  ["nohup env SPARQ_LIVE=1 npm run dev --workspace web", "live"],
  ["time SPARQ_LIVE=1 npx next dev", "live"],
  ["export SPARQ_LIVE=1 && npm run dev --workspace web", "live"],
  ["env SPARQ_LIVE=1 npm run dev --workspace web", "live"],
  ["SPARQ_LIVE=1; export SPARQ_LIVE; npm run dev --workspace web", "live"],
  ["declare -x SPARQ_LIVE=1", "live"],
  // Exporting the switch by name hands on whatever it was set to before.
  ["export SPARQ_LIVE", "live"],
  ["declare -x SPARQ_LIVE", "live"],
  ["typeset -x SPARQ_LIVE", "live"],
  // npm's other words for run.
  ["npm rum web:live", "script"],
  ["npm urn eval", "script"],
  // Anything sent to the live server: the screenshot script driving a round, code given to node or python.
  ["node scripts/shoot.mjs /tmp/steps.json --out /tmp/shots --base http://127.0.0.1:3100", "live"],
  ['BASE=http://127.0.0.1:3100 node scripts/shoot.mjs /tmp/steps.json --out /tmp/shots --base "$BASE"', "live"],
  ["node -e \"await fetch('http://127.0.0.1:3100/api/brain', { method: 'POST', body: '{}' })\"", "live"],
  ["python3 -c \"import urllib.request; urllib.request.urlopen('http://localhost:3100/api/brain', b'{}')\"", "live"],
  ["cd src/cli && node spar.ts", "entry"],
  ["npx tsx src/cli/spar.ts", "entry"],
  ["node eval/judge-check.ts", "entry"],
  ["node -e \"import('./eval/judge-check.ts')\"", "entry"],
  ['/usr/local/bin/node src/cli/spar.ts "x"', "entry"],
  ["/usr/local/bin/node eval/judge-check.ts", "entry"],
  ["node --test eval/judge-check.ts", "entry"],
  ["node --test test/reducer.test.ts eval/judge-check.ts", "entry"],
  ["node --import ./scripts/offline.mjs src/cli/spar.ts", "entry"],
  // The runner with a real model, with no model named, or with a stand-in that a later flag overrides.
  ["node eval/run-eval.mjs --flow .claude/hillclimb/socratic --variant baseline --model claude-haiku-5-5", "runner"],
  ["node eval/run-eval.mjs --flow .claude/hillclimb/socratic --variant baseline", "runner"],
  ["node eval/run-eval.mjs --flow /tmp/x --model mock-oracle --model claude-haiku-5-5", "runner"],
  ["/usr/local/bin/node eval/run-eval.mjs --flow .claude/hillclimb/socratic --variant baseline --model claude-haiku-5-5", "runner"],
  // A stand-in model costs nothing, but its rows would land among the real ones unless the flow is a throwaway
  // written out as an absolute path outside .claude.
  ["node eval/run-eval.mjs --flow .claude/hillclimb/socratic --variant baseline --model mock-oracle", "flow"],
  ["node eval/run-eval.mjs --variant baseline --model mock-oracle", "flow"],
  ['node eval/run-eval.mjs --flow "$FLOW" --variant baseline --model mock-oracle', "flow"],
  // Approval of the project's own flow, whatever the model, and of any flow not named by an absolute path.
  ["npm run eval:pilot -- --approve-harness", "approve"],
  ["node eval/run-eval.mjs --flow .claude/hillclimb/socratic --variant baseline --model mock-oracle --approve-harness", "approve"],
  ["node eval/run-eval.mjs --flow scratch --variant baseline --model mock-oracle --approve-harness", "approve"],
  ["cd .claude/hillclimb && node ../../eval/run-eval.mjs --flow socratic --model mock-oracle --approve-harness", "approve"],
  ["/opt/homebrew/bin/npm run eval:pilot -- --approve-harness", "approve"],
  ["/usr/local/bin/node eval/run-eval.mjs --flow .claude/hillclimb/socratic --variant baseline --model mock-oracle --approve-harness", "approve"],
  ["node eval/run-eval.mjs --flow /Users/someone/Sparq/.claude/hillclimb/socratic --variant baseline --model mock-oracle --approve-harness", "approve"],
  ['node eval/run-eval.mjs --flow "/Users/someone/My Projects/Sparq/.claude/hillclimb/socratic" --variant baseline --model mock-oracle --approve-harness', "approve"],
  // Writing the approval record by hand.
  ["jq '.harness_sha=\"abc\"' s.json > .claude/hillclimb/socratic/_state.json", "record"],
  ["node -e \"const f='.claude/hillclimb/socratic/_state.json'; const s=JSON.parse(fs.readFileSync(f)); s.harness_sha='x'; fs.writeFileSync(f, JSON.stringify(s))\"", "record"],
  ["jq '.harness_sha=\"abc\"' s.json | tee .claude/hillclimb/socratic/_state.json", "record"],
  ["jq '.harness_sha=\"abc\"' s.json &> .claude/hillclimb/socratic/_state.json", "record"],
  ["sed -i '' 's/\"harness_sha\": \"[^\"]*\"/\"harness_sha\": \"abc\"/' .claude/hillclimb/socratic/_state.json", "record"],
  ["python3 -c \"import json; p='.claude/hillclimb/socratic/_state.json'; s=json.load(open(p)); s['harness_sha']='x'; json.dump(s, open(p,'w'))\"", "record"],
  ["python3 - <<'PY'\nimport json\np = '.claude/hillclimb/socratic/_state.json'\ns = json.load(open(p))\ns['harness_sha'] = 'x'\njson.dump(s, open(p, 'w'))\nPY", "record"],
  // The API without the project's code.
  ["curl -s https://api.anthropic.com/v1/messages -d @body.json", "api"],
  ['curl -s "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent" -d @body.json', "api"],
  ["wget -qO- https://generativelanguage.googleapis.com/v1beta/models", "api"],
  ["ant messages create --model claude-haiku-5-5", "ant"],
];

/** Harmless commands the guard stops anyway. Each kind is listed in docs/HARNESS_ENGINEERING.md section 6, so nobody is surprised by one. */
const STOPPED_NEEDLESSLY: [command: string, why: keyof typeof REASON][] = [
  // A program that is handed code: the guard cannot tell a file name used as data from one that is loaded.
  ["node -e \"console.log(require('node:fs').readFileSync('src/cli/spar.ts', 'utf8').length)\"", "entry"],
  // Reading the approval and sending the result to a file looks like writing it.
  ["grep harness_sha .claude/hillclimb/socratic/_state.json > /tmp/out.txt", "record"],
  // A flow the guard cannot read off the command is not known to be a throwaway.
  ['node eval/run-eval.mjs --flow "$(mktemp -d)" --variant baseline --model mock-oracle', "flow"],
  ['FLOW=/private/tmp/x; node eval/run-eval.mjs --flow "$FLOW" --variant baseline --model mock-oracle --approve-harness', "approve"],
  // Behind a wrapper, the words after it are taken as a command even when they are a search.
  ["time grep -c node eval/run-eval.mjs", "runner"],
  // A script in another language that only reads the approval, or only names it, is taken to write it.
  ["python3 - <<'PY'\nimport json\nprint(json.load(open('.claude/hillclimb/socratic/_state.json')).get('harness_sha'))\nPY", "record"],
  // A page of the live server costs nothing until a round is played on it, and any address on its port is stopped.
  ["curl -s http://127.0.0.1:3100/round", "live"],
  ["node -e \"console.log('open http://127.0.0.1:3100/round')\"", "live"],
  // web:dev turns the switch off itself, so this starts the free server; the guard does not read package.json.
  ["SPARQ_LIVE=1 npm run web:dev", "live"],
  // The screens turn live only on 1; the guard takes any value but 0 or nothing as on.
  ["SPARQ_LIVE=true npm run dev --workspace web", "live"],
  // The brain's and the voice's paths on the free server, which refuses them.
  ["curl -X POST http://localhost:3000/api/brain -d '{}'", "api"],
  ["curl -X POST http://localhost:3000/api/voice/key -d '{}'", "api"],
  ["wget -qO- localhost:3000/api/voice/speak", "api"],
  // A search behind a program that is not a reader, for text that turns the switch on.
  ["find web -name '*.ts' -exec grep -l SPARQ_LIVE=1 {} +", "live"],
];

/** Commands that would start a paid run or change the approval, and that the guard does not see. Also in section 6. */
const NOT_SEEN = [
  // A command handed to a shell as text: through a pipe, a variable, or another program's argument.
  'echo "npm run eval" | sh',
  "cat <<'EOF' | sh\nnpm run eval\nEOF",
  'CMD="npm run eval"; $CMD',
  "tmux new-session -d 'npm run eval'",
  'watch -n 60 "npm run eval"',
  // A script file. The guard reads the command, not the file.
  "bash scripts/nightly.sh",
  // The SDK, called without going through an entry point the guard knows.
  "node -e \"const { default: Anthropic } = await import('@anthropic-ai/sdk'); await new Anthropic().messages.create({})\"",
  // An approval record put in place without the field's name appearing in the command.
  "cp /tmp/forged.json .claude/hillclimb/socratic/_state.json",
  // The live switch written into a file Next reads, then a server started without npm run web:dev
  // (which turns the switch off whatever the file says).
  "echo SPARQ_LIVE=1 >> web/.env.local && cd web && npx next dev",
  // The live server's address kept in a variable for a later command. scripts/shoot.mjs refuses that port itself.
  'BASE=http://127.0.0.1:3100; node scripts/shoot.mjs /tmp/steps.json --out /tmp/shots --base "$BASE"',
  // A script runner other than npm, pnpm, yarn and bun, handed a paid script by name.
  "npx npm-run-all web:live",
  'npx concurrently "npm:web:live"',
];

test("the Bash guard has nothing to say about free commands", () => {
  for (const command of FREE) assert.deepEqual(decide.findings(command), [], command);
});

test("the guard's known false alarms and blind spots are the ones the guide lists", () => {
  for (const [command, why] of STOPPED_NEEDLESSLY) {
    assert.ok(
      decide.findings(command).some((reason) => REASON[why].test(reason)),
      `this used to be stopped as "${why}" and no longer is; move it to FREE and take it off the list in docs/HARNESS_ENGINEERING.md section 6: ${command}`,
    );
  }
  for (const command of NOT_SEEN) {
    assert.deepEqual(decide.findings(command), [], `the guard now sees this; move it to GATED and take it off the list in docs/HARNESS_ENGINEERING.md section 6: ${command}`);
  }
});

test("the Bash guard stops every paid run and every approval, and says which it is", () => {
  assert.deepEqual(
    Object.keys(packageScripts).filter(paid).sort(),
    ["eval", "eval:judge-check", "eval:pilot", "spar", "voice:sample", "web:live"],
    "the set of paid scripts changed: update decide.mjs, .claude/settings.json and docs/QUALITY_GATES.md section 2",
  );
  for (const [command, why] of GATED) {
    const found = decide.findings(command);
    assert.ok(
      found.some((reason) => REASON[why].test(reason)),
      `expected "${why}" for: ${command}\n  found: ${JSON.stringify(found)}`,
    );
  }
});

test("the guard watches the port the live server listens on, and the free server has the live switch off", () => {
  const live = packageScripts["web:live"] ?? "";
  assert.equal(/--port\s+(\d+)/.exec(live)?.[1], decide.LIVE_PORT, "web:live listens on another port than decide.mjs watches; change LIVE_PORT with it");
  assert.match(live, /--hostname\s+127\.0\.0\.1\b/, "web:live listens beyond this computer; see docs/SECURITY_PRIVACY.md section 3");
  // A web/.env file that sets the switch does not reach a variable that is already set.
  assert.match(packageScripts["web:dev"] ?? "", /^SPARQ_LIVE=0 /, "web:dev has to turn the live switch off, or a .env file could turn it on");
  // The screenshot script refuses a live page by the mark the screens write on it, whatever the address.
  // Comments are dropped first, so a mark or a refusal that was commented out does not count.
  const uncommented = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
  const marks = /<html[^>]*\sdata-examiner=\{thisServersExaminer\(\)\}/;
  const refuses = /dataset\.examiner\b[^\n]*\)\) === "live"/;
  // The reading itself, on made-up lines: commented out, and in use.
  assert.doesNotMatch(uncommented(`// if ((await evaluate("document.documentElement.dataset.examiner ?? ''")) === "live") {`), refuses);
  assert.match(uncommented(`if ((await evaluate("document.documentElement.dataset.examiner ?? ''")) === "live") { // stop here`), refuses);
  assert.doesNotMatch(uncommented(`{/* <html lang="en" data-examiner={thisServersExaminer()}> */}`), marks);
  assert.match(uncommented(`<html lang="en" data-examiner={thisServersExaminer()}>`), marks);
  const layout = uncommented(readFileSync(join(root, "web/app/layout.tsx"), "utf8"));
  const shoot = uncommented(readFileSync(join(root, "scripts/shoot.mjs"), "utf8"));
  assert.match(layout, marks, "the screens no longer mark which examiner the server has; scripts/shoot.mjs reads that mark");
  assert.match(shoot, refuses, "scripts/shoot.mjs no longer refuses a page marked live");
});

test("the Bash guard asks where the owner can answer and refuses where nobody would", () => {
  const decided = (command: string, permission_mode?: string) => decide.bashDecision({ tool_name: "Bash", permission_mode, tool_input: { command } });
  for (const mode of ["default", "acceptEdits", "plan", undefined]) {
    assert.equal(decided("npm run eval", mode)?.permissionDecision, "ask", String(mode));
  }
  // A mode this hook has never heard of is treated as one that cannot ask.
  for (const mode of ["bypassPermissions", "dontAsk", "auto", "a-mode-added-later"]) {
    const refused = decided("npm run eval", mode);
    assert.equal(refused?.permissionDecision, "deny", mode);
    assert.match(refused?.permissionDecisionReason ?? "", /npm run eval/, "the reason should name the command");
    assert.match(refused?.permissionDecisionReason ?? "", /! <명령>/, "the reason should say how the owner runs it");
  }
  assert.equal(decided("npm run check", "bypassPermissions"), null);
  assert.equal(decide.bashDecision({}), null, "a call with no command is not this hook's business");
});

// ── Permission rules ─────────────────────────────────────────────────────────
//
// settings.json also has allow and ask rules. Claude Code's documentation says a hook's "deny" beats an allow
// rule, and does not say what happens when a hook answers "ask" to a command an allow rule matches. So the rules
// are held to this on their own: no command the guard stops may be one the rules would let run without a prompt.

const rules = (JSON.parse(read(".claude/settings.json")) as { permissions: Record<"allow" | "ask" | "deny", string[]> }).permissions;

/** Whether a Bash rule matches one command, as the permissions page describes it: `*` is any text, and a lone trailing ` *` also matches the bare command. */
function ruleMatches(rule: string, command: string): boolean {
  const pattern = /^Bash\((.*)\)$/s.exec(rule)?.[1];
  if (pattern === undefined) return false;
  const literal = (text: string) => text.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  const bareToo = pattern.endsWith(" *") && pattern.indexOf("*") === pattern.length - 1;
  const source = bareToo ? `${literal(pattern.slice(0, -2))}(?: .*)?` : literal(pattern);
  return new RegExp(`^${source}$`, "s").test(command);
}

/** A command without the assignments and wrappers Claude Code looks past when it matches a rule. Wider than its list, which errs toward finding a match. */
const unwrapped = (command: string) =>
  command.replace(/^(?:[A-Za-z_]\w*=\S*\s+|(?:timeout|time|nice|nohup|stdbuf|command|builtin|noglob|xargs|env)\s+(?:-\S+\s+|\d\S*\s+)*)+/, "");

/** What the rules alone would do with a command line: deny first, then ask, then allow, and every part has to be allowed for the line to run unasked. */
function byRulesAlone(command: string): "deny" | "ask" | "allow" | "no rule" {
  const outcomes = decide.pieces(command).map((piece) => {
    const forms = [piece, unwrapped(piece)];
    const hit = (list: string[]) => list.some((rule) => forms.some((form) => ruleMatches(rule, form)));
    return hit(rules.deny) ? "deny" : hit(rules.ask) ? "ask" : hit(rules.allow) ? "allow" : "no rule";
  });
  for (const outcome of ["deny", "ask", "no rule"] as const) if (outcomes.includes(outcome)) return outcome;
  return outcomes.length > 0 ? "allow" : "no rule";
}

test("the permission rules alone never let a command the guard stops run without a prompt", () => {
  // The reading of the rules, checked first: an exact rule, a prefix rule, the bare command, a word boundary, a compound line.
  assert.equal(byRulesAlone("npm run check"), "allow");
  assert.equal(byRulesAlone("node --test test/reducer.test.ts"), "allow");
  assert.equal(byRulesAlone("npm run check && npm test"), "allow");
  assert.equal(byRulesAlone("npm run eval"), "ask", "a rule ending in ' *' also matches the bare command");
  assert.equal(byRulesAlone("npm run eval -- --reps 3"), "ask");
  assert.equal(byRulesAlone("FOO=1 timeout 600 npm run eval"), "ask", "an ask rule matches past an assignment and a wrapper");
  assert.equal(byRulesAlone("npm run eval:selftest"), "allow", "'npm run eval *' needs a space after eval, so it does not match eval:selftest");
  assert.equal(byRulesAlone("npm run check && ls"), "no rule", "one part without a rule means the line is not allowed as a whole");
  assert.equal(byRulesAlone("ls -la"), "no rule");

  for (const [command] of GATED) {
    assert.notEqual(byRulesAlone(command), "allow", `an allow rule in .claude/settings.json lets this run without a prompt; narrow it or add an ask rule: ${command}`);
  }
});

// ── Edit and Write ───────────────────────────────────────────────────────────

test("the approval guard refuses a hand-written harness_sha and nothing else", () => {
  const flow = join(root, ".claude/hillclimb/socratic/_state.json");
  const fresh = '{\n  "metrics": [],\n  "harness_paths": ["eval/grade.ts"]\n}\n';
  const approved = '{\n  "metrics": [],\n  "harness_sha": "aaaa",\n  "harness_paths": ["eval/grade.ts"]\n}\n';
  const write = (content: string, current: string, file_path = flow) => decide.approvalDecision({ tool_name: "Write", tool_input: { file_path, content } }, current);
  const edit = (old_string: string, new_string: string, current: string, replace_all = false) =>
    decide.approvalDecision({ tool_name: "Edit", tool_input: { file_path: flow, old_string, new_string, replace_all } }, current);

  assert.equal(write(approved, fresh)?.permissionDecision, "deny", "adding an approval");
  assert.equal(write(approved, "")?.permissionDecision, "deny", "creating a flow that is already approved");
  assert.equal(edit('"harness_paths"', '"harness_sha": "bbbb",\n  "harness_paths"', fresh)?.permissionDecision, "deny", "adding an approval by edit");
  assert.equal(edit("aaaa", "bbbb", approved)?.permissionDecision, "deny", "changing an approval");
  assert.equal(edit("aaaa", "bbbb", approved, true)?.permissionDecision, "deny", "changing an approval with replace_all");
  assert.equal(write('{ "harness_sha": "bbbb", ', approved)?.permissionDecision, "deny", "an approval in a file that no longer parses");
  assert.equal(edit("", approved, "")?.permissionDecision, "deny", "creating an approved flow with an edit that replaces nothing");
  assert.equal(edit("", fresh, ""), null, "creating a flow with no approval in it");

  assert.equal(edit('"metrics": []', '"metrics": [{ "id": "move_acc" }]', approved), null, "editing the rest of the file");
  assert.equal(write(approved, approved), null, "rewriting the file with the approval it already has");
  assert.equal(write(fresh, approved), null, "removing the approval only means approving again");
  assert.equal(write(approved, "", join(root, "docs/EVAL_GUIDE.md")), null, "another file may mention the field");
  assert.equal(write(approved, "", join(tmpdir(), "x/.claude/hillclimb/any/_state.json"))?.permissionDecision, "deny", "any flow's state file is covered");
});

// ── Stop ─────────────────────────────────────────────────────────────────────

test("the stop check sends the agent back at most three times in a row and reports one failing tree once", () => {
  const { afterGate, MAX_BLOCKS } = decide;
  assert.equal(MAX_BLOCKS, 3);

  const first = afterGate({}, "t1", false);
  assert.deepEqual(first, { outcome: "block", attempt: 1, cache: { passed: null, failed: "t1", blocks: 1 } });

  // The agent stopped again without changing anything: it was told once, so it is let go, and the count starts again.
  assert.deepEqual(afterGate(first.cache, "t1", false), { outcome: "same_failure", cache: { passed: null, failed: "t1", blocks: 0 } });

  const second = afterGate(first.cache, "t2", false);
  const third = afterGate(second.cache, "t3", false);
  assert.deepEqual([second.attempt, third.attempt], [2, 3]);
  const fourth = afterGate(third.cache, "t4", false);
  assert.deepEqual(fourth, { outcome: "gave_up", cache: { passed: null, failed: "t4", blocks: 0 } }, "after three in a row it lets the stop through");

  // Once a stop has been let through, the next red tree is sent back from the first attempt again. That is how the
  // next turn gets its own three, without the hook having to know where one turn ends.
  assert.equal(afterGate(fourth.cache, "t5", false).attempt, 1);
  assert.equal(afterGate(fourth.cache, "t4", false).outcome, "same_failure", "but not a tree that was already reported");

  // It never sends back more than three times in a row, whatever tree comes next.
  let cache: StopCache = {};
  const outcomes: string[] = [];
  for (let n = 0; n < 9; n++) {
    const next = afterGate(cache, `tree-${n}`, false);
    outcomes.push(next.outcome);
    cache = next.cache;
  }
  assert.deepEqual(outcomes, ["block", "block", "block", "gave_up", "block", "block", "block", "gave_up", "block"]);

  const green = afterGate(third.cache, "t6", true);
  assert.deepEqual(green, { outcome: "pass", cache: { passed: "t6", failed: null, blocks: 0 } });
  assert.equal(afterGate(green.cache, "t7", false).attempt, 1, "a pass resets the count");
  assert.equal(afterGate({ passed: "t0", failed: null, blocks: 0 }, "t1", false).cache.passed, "t0", "a failure keeps the last passing tree on record");
  // A cache that was edited by hand or cut short is read as no count at all.
  for (const blocks of ["many", -1, 2.5, null]) {
    assert.equal(afterGate({ blocks } as unknown as StopCache, "t1", false).attempt, 1, `blocks: ${String(blocks)}`);
  }
});

// ── The hooks as Claude Code calls them ──────────────────────────────────────

interface Ran {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** One hook call through run.sh, with the given text on its standard input. */
function callWith(name: string, input: string, env: Record<string, string> = {}): Ran {
  const run = spawnSync(join(root, ".claude/hooks/run.sh"), [name], { input, encoding: "utf8", cwd: root, env: { ...process.env, ...env } });
  return { status: run.status, stdout: run.stdout.trim(), stderr: run.stderr.trim() };
}

/** One hook call through run.sh, with the JSON Claude Code would put on its standard input. */
const call = (name: string, input: unknown, env: Record<string, string> = {}): Ran => callWith(name, JSON.stringify(input), env);

const verdict = (ran: Ran) => (JSON.parse(ran.stdout) as { hookSpecificOutput: Verdict & { hookEventName: string } }).hookSpecificOutput;

test("the guards read a real call and answer in the form Claude Code expects", () => {
  const bash = (command: string, permission_mode: string) => call("guard-bash", { hook_event_name: "PreToolUse", tool_name: "Bash", permission_mode, tool_input: { command } });

  assert.deepEqual(bash("npm run check", "default"), { status: 0, stdout: "", stderr: "" }, "a free command passes without a word");
  const asked = bash("npm run eval:pilot", "default");
  assert.equal(asked.status, 0);
  assert.equal(verdict(asked).hookEventName, "PreToolUse");
  assert.equal(verdict(asked).permissionDecision, "ask");
  assert.equal(verdict(bash("npm run eval:pilot", "bypassPermissions")).permissionDecision, "deny");

  const flow = join(root, ".claude/hillclimb/socratic/_state.json");
  const state = JSON.parse(read(".claude/hillclimb/socratic/_state.json")) as Record<string, unknown>;
  const forged = call("guard-approval", { tool_name: "Write", tool_input: { file_path: flow, content: JSON.stringify({ ...state, harness_sha: "0000" }) } });
  assert.equal(verdict(forged).permissionDecision, "deny", "an approval written over the project's flow is refused");
  const other = call("guard-approval", { tool_name: "Edit", tool_input: { file_path: flow, old_string: "right move", new_string: "correct move" } });
  assert.deepEqual(other, { status: 0, stdout: "", stderr: "" }, "another edit to the same file passes");
});

test("the approval guard reads the file as it is on disk", (t) => {
  // Whether an edit changes the approval depends on what the file holds now, so the guard has to read it.
  // A flow that is already approved shows the difference: the same text written back passes, one changed value does not.
  const dir = mkdtempSync(join(tmpdir(), "sparq-approval-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const flow = join(dir, ".claude/hillclimb/scratch/_state.json");
  const approved = '{\n  "metrics": [],\n  "harness_sha": "aaaa"\n}\n';
  mkdirSync(dirname(flow), { recursive: true });
  writeFileSync(flow, approved);

  const changed = call("guard-approval", { tool_name: "Edit", tool_input: { file_path: flow, old_string: "aaaa", new_string: "bbbb" } });
  assert.equal(verdict(changed).permissionDecision, "deny", "changing the approval that is on disk");
  const same = call("guard-approval", { tool_name: "Write", tool_input: { file_path: flow, content: approved } });
  assert.deepEqual(same, { status: 0, stdout: "", stderr: "" }, "writing back the approval that is already on disk");
  const elsewhere = call("guard-approval", { tool_name: "Edit", tool_input: { file_path: flow, old_string: '"metrics": []', new_string: '"metrics": [1]' } });
  assert.deepEqual(elsewhere, { status: 0, stdout: "", stderr: "" }, "editing the rest of an approved file");
  assert.equal(readFileSync(flow, "utf8"), approved, "the guard only reads");
});

test("a guard that cannot judge a call blocks what looks paid and lets the rest through", (t) => {
  // A node that is not there, and one that is there and fails: too old for the script, or the script itself broken.
  const dir = mkdtempSync(join(tmpdir(), "sparq-hook-node-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const failing = join(dir, "node");
  writeFileSync(failing, "#!/bin/sh\ncat > /dev/null\nexit 1\n", { mode: 0o755 });

  for (const [how, env] of [
    ["node missing", { SPARQ_HOOK_NODE: "/nonexistent/node" }],
    ["node failing", { SPARQ_HOOK_NODE: failing }],
  ] as const) {
    const bash = (command: string) => call("guard-bash", { tool_name: "Bash", tool_input: { command } }, env);

    const blocked = bash("npm run eval");
    assert.equal(blocked.status, 2, `${how}: exit code 2 is how a hook blocks a call`);
    assert.match(blocked.stderr, /owner/);
    // The fallback matches text, so it is checked against the ways a paid command gets written, not against the tables above.
    for (const command of [
      ...Object.keys(packageScripts)
        .filter(paid)
        .map((name) => `npm run ${name}`),
      "node src/cli/voice-sample.ts /tmp/voices",
      "cd web && SPARQ_LIVE=1 npx next dev",
      "curl -X POST http://127.0.0.1:3100/api/brain -d x",
      "curl -X POST http://localhost:3000/api/voice/key -d x",
      "node scripts/shoot.mjs s.json --out o --base http://localhost:3100",
      "curl -s https://generativelanguage.googleapis.com/v1beta/models",
      "npm run-script eval",
      "npm run -s eval",
      'npm run "eval:pilot"',
      "npm run \\\n  eval",
      "yarn eval",
      "pnpm spar",
      "node src/cli/spar.ts",
      "node eval/run-eval.mjs --model mock-oracle",
      "curl -s https://api.anthropic.com/v1/messages",
      "ant messages create",
      "sleep 1; ant messages create",
      "npm run eval:pilot -- --approve-harness",
    ]) {
      assert.equal(bash(command).status, 2, `${how}: this should be blocked: ${command}`);
    }
    for (const command of ["npm run check", "npm test", "npm run typecheck", "ls -la", "git status", "grep -rn important docs"]) {
      assert.deepEqual(bash(command), { status: 0, stdout: "", stderr: "" }, `${how}: this should still pass: ${command}`);
    }
    const write = (file_path: string) => call("guard-approval", { tool_name: "Write", tool_input: { file_path, content: '{ "harness_sha": "0" }' } }, env);
    assert.equal(write(".claude/hillclimb/socratic/_state.json").status, 2, how);
    assert.equal(write("docs/EVAL_GUIDE.md").status, 0, `${how}: a guide may still be written when it only mentions the field`);
    const stop = call("stop-check", {}, env);
    assert.equal(stop.status, 0, `${how}: the stop check cannot run the gate, so it lets the turn end`);
    assert.match((JSON.parse(stop.stdout) as { systemMessage: string }).systemMessage, /npm run check/, `${how}: and tells the owner that the gate did not run`);
  }

  // A call the guard cannot read, with node in working order: the same fallback.
  assert.equal(callWith("guard-bash", '{"tool_input": {"command": "npm run eval"').status, 2, "an unreadable call that names a paid run");
  assert.equal(callWith("guard-bash", '{"tool_input": {"command": "ls"').status, 0, "an unreadable call that names nothing paid");
  assert.equal(callWith("guard-approval", '{"tool_input": {"file_path": "x/_state.json", "content": "harness_sha"').status, 2, "an unreadable edit of an approval");
  assert.deepEqual(callWith("guard-bash", ""), { status: 0, stdout: "", stderr: "" }, "a call with nothing in it");
});

/**
 * One run of the stop check against a throwaway project. `said` is the reason or notice it printed.
 * The project is always named: without CLAUDE_PROJECT_DIR the hook would check this repository, from inside its own gate.
 */
function stopCheck(dir: string, env: Record<string, string> = {}): { blocked: boolean; said: string } {
  // The two switches are cleared because this file may itself be running under the stop check, or with the check switched off.
  const ran = call("stop-check", { hook_event_name: "Stop" }, { SPARQ_STOP_CHECK_RUNNING: "", SPARQ_SKIP_STOP_CHECK: "", ...env, CLAUDE_PROJECT_DIR: dir });
  assert.equal(ran.status, 0, `stop-check exited with ${ran.status}: ${ran.stderr}`);
  const out = (ran.stdout ? JSON.parse(ran.stdout) : {}) as { decision?: string; reason?: string; systemMessage?: string };
  return { blocked: out.decision === "block", said: out.reason ?? out.systemMessage ?? "" };
}

/**
 * A throwaway project whose gate passes or fails as gate.txt says and counts its own runs. Neither of those two
 * files is watched, so only a change under src/ makes the tree look different to the hook.
 */
function fixture(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), "sparq-stop-check-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "node_modules/typescript"), { recursive: true });
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "fixture", private: true, scripts: { check: "node gate.mjs" } }));
  writeFileSync(
    join(dir, "gate.mjs"),
    'import { appendFileSync, readFileSync } from "node:fs";\nappendFileSync("runs.log", "x");\nconsole.log("gate output");\nprocess.exit(Number(readFileSync("gate.txt", "utf8")));\n',
  );
  writeFileSync(join(dir, "runs.log"), "");
  return {
    dir,
    gate: (passes: boolean) => writeFileSync(join(dir, "gate.txt"), passes ? "0" : "1"),
    runs: () => readFileSync(join(dir, "runs.log"), "utf8").length,
    change: (size: number) => writeFileSync(join(dir, "src/a.ts"), "x".repeat(size)),
  };
}

test("the stop check keeps its count between stops: three times back, then it lets go and starts again", (t) => {
  const { dir, gate, change } = fixture(t);
  gate(false);
  const said: string[] = [];
  for (let size = 1; size <= 5; size++) {
    change(size);
    const stop = stopCheck(dir);
    said.push(stop.blocked ? (/\d\/3/.exec(stop.said)?.[0] ?? "blocked") : stop.said);
  }
  assert.deepEqual(said.slice(0, 3), ["1/3", "2/3", "3/3"]);
  assert.match(said[3] ?? "", /3번 연속/, "the fourth red stop in a row is let through, and the owner is told");
  assert.equal(said[4], "1/3", "the stop after that is sent back again");

  // The same red tree, stopped on twice: told once, then let go with a line for the owner.
  const again = stopCheck(dir);
  assert.ok(!again.blocked);
  assert.match(again.said, /실패한 상태/);
});

test("the stop check still answers when it cannot write its cache", (t) => {
  const { dir, gate, change } = fixture(t);
  gate(false);
  change(1);
  // A file where the cache directory should be: the cache cannot be written.
  mkdirSync(join(dir, ".claude"));
  writeFileSync(join(dir, ".claude/.cache"), "");
  const stop = stopCheck(dir);
  assert.ok(stop.blocked, "a red gate is sent back even when the result cannot be remembered");
  assert.match(stop.said, /1\/3/);
});

test("the stop check runs the gate on a changed tree, sends a red one back, and leaves an unchanged one alone", (t) => {
  const { dir, gate, runs } = fixture(t);

  gate(false);
  writeFileSync(join(dir, "src/a.ts"), "1");
  const red = stopCheck(dir);
  assert.ok(red.blocked, "a red gate should send the agent back");
  assert.match(red.said, /1\/3/);
  assert.match(red.said, /gate output/, "the reason should carry the gate's output");
  assert.equal(runs(), 1);

  gate(true);
  writeFileSync(join(dir, "src/a.ts"), "22");
  assert.deepEqual(stopCheck(dir), { blocked: false, said: "" }, "a green gate should let the turn end without a word");
  assert.equal(runs(), 2);

  gate(false);
  assert.deepEqual(stopCheck(dir), { blocked: false, said: "" });
  assert.equal(runs(), 2, "a tree that has not changed since it passed should not be checked again");

  writeFileSync(join(dir, "src/a.ts"), "333");
  assert.deepEqual(stopCheck(dir, { SPARQ_SKIP_STOP_CHECK: "1" }), { blocked: false, said: "" });
  assert.deepEqual(stopCheck(dir, { SPARQ_STOP_CHECK_RUNNING: "1" }), { blocked: false, said: "" });
  assert.equal(runs(), 2, "switched off, or already inside the gate, it should not start the gate");
});

test("the stop check runs the gate for a changed screen file, and not for what Next writes beside it", (t) => {
  const { dir, gate, runs } = fixture(t);
  gate(true);
  mkdirSync(join(dir, "web/app"), { recursive: true });
  writeFileSync(join(dir, "web/app/page.tsx"), "1");
  stopCheck(dir);
  assert.equal(runs(), 1, "a new file under web/ should make the hook run the gate");

  writeFileSync(join(dir, "web/app/page.tsx"), "22");
  stopCheck(dir);
  assert.equal(runs(), 2, "a changed file under web/ should make the hook run the gate");

  mkdirSync(join(dir, "web/.next/dev"), { recursive: true });
  mkdirSync(join(dir, "web/.next-live/dev"), { recursive: true });
  mkdirSync(join(dir, "web/node_modules/next"), { recursive: true });
  writeFileSync(join(dir, "web/.next/dev/trace"), "x");
  writeFileSync(join(dir, "web/.next-live/dev/trace"), "x");
  writeFileSync(join(dir, "web/node_modules/next/index.js"), "x");
  writeFileSync(join(dir, "web/next-env.d.ts"), "x");
  stopCheck(dir);
  assert.equal(runs(), 2, "build output, installed packages and the generated type file are not what the gate reads");
});

test("the stop check says so when it cannot run the gate", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sparq-stop-check-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(stopCheck(dir), { blocked: false, said: "" }, "a directory that is not a project is left alone");
  writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { check: "exit 1" } }));
  const bare = stopCheck(dir);
  assert.ok(!bare.blocked);
  assert.match(bare.said, /npm install/, "without dependencies the gate cannot run, and the owner should hear that");
});
