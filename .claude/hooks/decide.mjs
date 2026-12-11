// What the three hooks decide, as pure functions. Nothing is read or written
// here: guard-bash.mjs, guard-approval.mjs and stop-check.mjs do that, and
// scripts/verify-hooks.ts runs these functions against tables of cases.
//
// Two things in this project belong to the owner and not to the agent:
// starting a run that calls the real API (it costs money), and recording that
// the eval code was reviewed (--approve-harness, harness_sha).
//
// The hooks are a tripwire for honest mistakes, not a sandbox. A command built
// to get around them will. docs/HARNESS_ENGINEERING.md section 6 lists what
// they miss and what they stop needlessly.

// ── Bash: paid runs and approvals ────────────────────────────────────────────
//
// A command line is cut into the commands a shell would run one after another
// (pieces), each command into the words the shell would hand to the program
// (words), and the words are then read for a program that starts a paid run.

/** The npm scripts that call the real API. eval:selftest, eval:summary and eval:report are free. */
const PAID_SCRIPTS = new Set(["spar", "eval", "eval:pilot", "eval:judge-check", "voice:sample", "web:live"]);
/** The files that call the real API when they are run. */
const PAID_ENTRIES = ["spar.ts", "judge-check.ts", "voice-sample.ts"];
/** The eval runner. It calls the real API unless its one model is an offline stand-in. */
const RUNNER = "run-eval.mjs";

const PACKAGE_MANAGERS = new Set(["npm", "pnpm", "yarn", "bun"]);
const RUNTIMES = new Set(["node", "bun", "deno", "tsx", "ts-node"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish"]);
const HTTP_CLIENTS = new Set(["curl", "wget", "http", "https", "xh"]);
/** Model APIs the owner's keys open. The examiner runs on Gemini (D-027); the Anthropic host stays because the owner has an account there too. */
const API_HOSTS = ["generativelanguage.googleapis.com", "api.anthropic.com"];
/**
 * The screens' routes that call the model when the owner's live server is up (npm run web:live): the brain's, and
 * the voice's reading and keys. A request to one costs what the call costs. A key costs nothing to make, but it opens
 * a connection that is billed for what it hears.
 */
const LIVE_PATHS = ["/api/brain", "/api/voice"];
/**
 * The port of the owner's live server, as package.json's web:live gives it.
 * Whatever is sent there is a round with the model. scripts/verify-hooks.ts
 * checks that the two say the same port.
 */
export const LIVE_PORT = "3100";
/** The variable that makes the screens' server call the model, when it is 1 (web/next.config.ts, the brain's route). */
const LIVE_SWITCH = "SPARQ_LIVE";
/** A word that may turn the live switch on: any value but 0 or nothing, so that a value the screens would also read as on is not missed. */
const SWITCHED_ON = new RegExp(`^${LIVE_SWITCH}\\+?=(?!0?$)`);
/** Programs that set a variable for the commands after them. */
const SETTERS = new Set(["export", "declare", "typeset", "readonly", "local", "env"]);
/** Programs that are handed code in a language of their own. What that code does with a file cannot be read off the command. */
const INTERPRETERS = new Set([...RUNTIMES, "python", "python3", "perl", "ruby", "php", "osascript"]);
/**
 * Programs whose arguments are text to print, search, move or store, never a
 * command to run. A paid command named after one of these is being read about,
 * not started.
 */
const DATA = new Set([
  ...["grep", "egrep", "fgrep", "rg", "ag", "ack", "cat", "bat", "head", "tail", "less", "more", "wc", "nl", "echo", "printf"],
  ...["ls", "tree", "stat", "file", "du", "df", "diff", "cmp", "comm", "sort", "uniq", "cut", "tr", "column", "sed", "awk", "jq", "yq"],
  ...["git", "gh", "cd", "pushd", "popd", "pwd", "mkdir", "rmdir", "touch", "cp", "mv", "rm", "ln", "chmod", "open", "which", "whereis"],
  ...["type", "hash", "alias", "export", "unset", "set", "local", "declare", "readonly", "read", "test", "[", "[[", "true", "false", ":"],
  ...["sleep", "basename", "dirname", "realpath", "readlink", "man", "tee", "kill", "pkill", "pgrep", "ps", "lsof", "code", "vim", "vi"],
  ...["nano", "sips", "shasum", "md5", "xxd", "strings", "pbcopy", "pbpaste", "tar", "zip", "unzip"],
]);
/** Options of npm, pnpm and yarn whose value is the next word. */
const VALUE_FLAGS = new Set(["--prefix", "--cwd", "--dir", "-C", "-w", "--workspace", "--filter", "-F", "--userconfig"]);
/** Options of a shell whose value is the next word. */
const SHELL_VALUE_FLAGS = new Set(["-o", "+o", "-O", "+O", "--rcfile", "--init-file"]);

const ASSIGNMENTS = /^(?:[A-Za-z_]\w*\+?=(?:"[^"]*"|'[^']*'|\\.|[^\s"'\\])*\s+)*/;
const LEAD = /^(?:[{!]\s*|(?:then|do|else|elif|if|while|until)\s+)+/;
/** Where the output of a $( ) or a pair of backticks would go. */
const SUBSTITUTED = "$(…)";
const HERE_DOCUMENT = /^<<(-?)[ \t]*(?:'([^'\n]*)'|"([^"\n]*)"|\\?([A-Za-z_][\w.-]*))/;
/** Redirections that write nothing anyone keeps. */
const NOISE = /\d*>&\d+|&?\d*>>?\s*\/dev\/null/g;
const WRITES = /(?:>|\btee\b|\bsed\s+(?:-\w+\s+)*-\w*i|\bmv\b|\bcp\b|\bdd\b|\binstall\b|\brsync\b)/;

const REASONS = {
  script: "실제 API를 부르는 스크립트",
  entry: "실제 API를 부르는 진입점",
  runner: "대역이 아닌 모델로 평가 러너 실행",
  flow: "대역 모델의 결과를 프로젝트의 흐름에 쓰는 평가 러너 실행",
  api: "API 직접 호출",
  live: "실제 모델을 부르는 화면 서버를 켜거나 그 서버에 요청",
  ant: "소유자의 계정으로 동작하는 ant CLI",
  approve: "평가 코드 승인 기록 (--approve-harness)",
};

/** The name a program is run by, without the directory it sits in. */
const base = (word) => word.slice(word.lastIndexOf("/") + 1);

/**
 * The words of one command as a shell would hand them to the program: cut at
 * blanks outside quotes, with the quotes and backslashes taken off. A
 * redirection is not a word, and neither is the file it names.
 */
export function words(piece) {
  const out = [];
  let word = null;
  let quote = "";
  let redirected = false;
  const end = () => {
    if (word === null) return;
    if (!redirected) out.push(word);
    redirected = false;
    word = null;
  };
  for (let i = 0; i < piece.length; i++) {
    const c = piece[i];
    const next = piece[i + 1] ?? "";
    if (quote === "'") {
      if (c === "'") quote = "";
      else word += c;
    } else if (quote === '"') {
      if (c === '"') quote = "";
      else if (c === "\\" && next !== "" && '"\\$`'.includes(next)) {
        word += next;
        i++;
      } else word += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      word ??= "";
    } else if (c === "\\") {
      word = (word ?? "") + next;
      i++;
    } else if (c === "<" || c === ">") {
      // In `2>` the number belongs to the redirection.
      if (word !== null && /^\d+$/.test(word)) word = null;
      end();
      while (i + 1 < piece.length && "<>&|".includes(piece[i + 1])) i++;
      redirected = true;
    } else if (/\s/.test(c)) {
      end();
    } else {
      word = (word ?? "") + c;
    }
  }
  end();
  return out;
}

/** Who reads the text fed to a command on its standard input: a program that takes it as text, as code, or as shell commands. */
function reader(command) {
  const all = words(command.trim().replace(LEAD, "").replace(ASSIGNMENTS, "")).map(base);
  if (DATA.has(all[0] ?? "")) return "text";
  if (all.some((word) => SHELLS.has(word))) return "shell";
  if (all.some((word) => INTERPRETERS.has(word))) return "code";
  // A program this file has no list for, such as ssh. What it does with the text is unknown, so the text is read as commands.
  return "shell";
}

/**
 * The commands a shell would run one after another: the line cut at ; | & and
 * newlines, and at command substitutions and subshells. Separators inside
 * quotes are text, except that $( ) and backticks run even in double quotes;
 * the command around a substitution stays in one piece, with a mark where the
 * output would go. A comment is dropped. A here-document is not part of the
 * command it is fed to: its lines come back as commands when a shell reads
 * them, as one quoted argument when a program reads them as code, and not at
 * all when the program only reads text.
 */
export function pieces(command) {
  const out = [];
  const extra = [];
  /** One frame for the line itself and one for each ( ), $( ) or pair of backticks that is open. */
  const frames = [{ kind: "line", piece: "", quote: "" }];
  /** Here-documents announced on the current line. Their text starts on the next one. */
  const announced = [];
  const cut = () => {
    out.push(frames[frames.length - 1].piece);
    frames[frames.length - 1].piece = "";
  };
  const open = (kind) => frames.push({ kind, piece: "", quote: "" });
  const close = () => {
    cut();
    frames.pop();
  };
  const feed = (to, text) => {
    const who = reader(to);
    if (who === "shell") for (const line of text.split("\n")) extra.push(...pieces(line));
    if (who === "code") out.push(`${to} '${text.replace(/'/g, "'\\''")}'`);
  };

  for (let i = 0; i < command.length; i++) {
    const frame = frames[frames.length - 1];
    const c = command[i];
    const next = command[i + 1] ?? "";
    if (frame.quote === "'") {
      frame.piece += c;
      if (c === "'") frame.quote = "";
    } else if (c === "\\") {
      frame.piece += c + next;
      i++;
    } else if (c === "$" && next === "(") {
      open("substitution");
      i++;
    } else if (c === "`") {
      if (frame.kind === "backticks") {
        close();
        frames[frames.length - 1].piece += SUBSTITUTED;
      } else open("backticks");
    } else if (c === '"') {
      frame.piece += c;
      frame.quote = frame.quote ? "" : '"';
    } else if (frame.quote) {
      frame.piece += c;
    } else if (c === "'") {
      frame.piece += c;
      frame.quote = "'";
    } else if (c === "#" && (frame.piece === "" || /\s$/.test(frame.piece))) {
      // A comment runs to the end of its line, and a quote inside it opens nothing.
      while (i + 1 < command.length && command[i + 1] !== "\n") i++;
    } else if (c === "<" && next === "<" && command[i + 2] === "<") {
      // A here-string: the next word is the command's input.
      feed(frame.piece, words(command.slice(i + 3).split("\n")[0] ?? "")[0] ?? "");
      frame.piece += "<<<";
      i += 2;
    } else if (c === "<" && next === "<" && HERE_DOCUMENT.test(command.slice(i, i + 200))) {
      const m = HERE_DOCUMENT.exec(command.slice(i, i + 200));
      announced.push({ to: frame.piece, end: m[2] ?? m[3] ?? m[4] ?? "", tabs: m[1] === "-" });
      frame.piece += m[0];
      i += m[0].length - 1;
    } else if (c === "(") {
      cut();
      open("group");
    } else if (c === ")" && frame.kind === "substitution") {
      close();
      frames[frames.length - 1].piece += SUBSTITUTED;
    } else if (c === ")" && frame.kind === "group") {
      close();
    } else if (c === "\n") {
      cut();
      while (announced.length > 0) {
        const doc = announced.shift();
        const lines = [];
        for (;;) {
          const stop = command.indexOf("\n", i + 1);
          const line = command.slice(i + 1, stop < 0 ? command.length : stop);
          i = stop < 0 ? command.length - 1 : stop;
          if ((doc.tabs ? line.replace(/^\t+/, "") : line) === doc.end) break;
          lines.push(line);
          if (stop < 0) break;
        }
        feed(doc.to, lines.join("\n"));
      }
    } else if (c === ";" || c === "|" || c === "&") {
      cut();
    } else {
      frame.piece += c;
    }
  }
  while (frames.length > 0) close();
  return [...out.map((p) => p.trim().replace(LEAD, "")).filter(Boolean), ...extra];
}

/** True when one of the words names the file as something to run or load: a word of its own, the end of a path, or quoted inside code. */
function names(texts, file) {
  const shape = new RegExp(`(?:^|[\\s/"'=(])${file.replace(/\./g, "\\.")}(?=$|[\\s"'\`),;])`);
  return texts.some((text) => shape.test(text));
}

/** The values given for one option, written `--name value` or `--name=value`. */
function valuesOf(texts, name) {
  const out = [];
  texts.forEach((text, k) => {
    if (text === name) out.push(texts[k + 1] ?? "");
    else if (text.startsWith(`${name}=`)) out.push(text.slice(name.length + 1));
  });
  return out;
}

/**
 * True when a program that sets variables turns the live switch on: with a
 * value, or by exporting the name alone, which hands on whatever the switch was
 * set to before. Taking the switch or its export away (`env -u`, `export -n`,
 * `typeset +x`) does not.
 */
function setsSwitch(program, args) {
  if (!SETTERS.has(program)) return false;
  if (args.some((word) => SWITCHED_ON.test(word))) return true;
  if (!args.includes(LIVE_SWITCH)) return false;
  const flags = args.filter((word) => /^[-+]/.test(word));
  if (program === "export") return !flags.some((flag) => /^-\w*n/.test(flag));
  if (program === "declare" || program === "typeset") return flags.some((flag) => /^-\w*x/.test(flag));
  return false;
}

/** The words npm takes for running a script: run and its aliases. */
const RUN_WORDS = new Set(["run", "run-script", "rum", "urn"]);

/** True when the words after a package manager name one of the paid scripts. */
function runsPaidScript(manager, rest) {
  const plain = [];
  for (let k = 0; k < rest.length && rest[k] !== "--"; k++) {
    if (VALUE_FLAGS.has(rest[k])) k++;
    else if (!rest[k].startsWith("-")) plain.push(rest[k]);
  }
  const run = plain.findIndex((word) => RUN_WORDS.has(word));
  // npm runs a script only after "run". pnpm, yarn and bun also run one by its bare name.
  const script = run >= 0 ? plain[run + 1] : manager === "npm" ? undefined : plain[0];
  return PAID_SCRIPTS.has(script ?? "");
}

/**
 * What one command starts, as keys of REASONS, and any text it hands to a shell to run.
 *
 * The first word is the program, unless it only reads its arguments as data.
 * Any later word may be a program too, because the first may be a wrapper this
 * file has no list for (a version manager, a secrets manager, timeout, env).
 */
function inspect(piece) {
  const leading = words(ASSIGNMENTS.exec(piece)?.[0] ?? "");
  const all = words(piece.replace(ASSIGNMENTS, ""));
  const reasons = new Set();
  const nested = [];
  // The live switch turned on for one command, for the commands after it, or as a variable of the shell.
  if (leading.some((word) => SWITCHED_ON.test(word)) || setsSwitch(base(all[0] ?? ""), all.slice(1))) reasons.add("live");
  // The live server's address handed to the command in a variable set in front of it.
  if (leading.some((word) => word.includes(`:${LIVE_PORT}`))) reasons.add("live");
  if (all.length === 0 || DATA.has(base(all[0]))) return { reasons, nested };
  for (let i = 0; i < all.length; i++) {
    const program = base(all[i]);
    const rest = all.slice(i + 1);
    /** A paid file given as the command itself, which runs it if it is executable. */
    const direct = i === 0 && (PAID_ENTRIES.includes(program) || program === RUNNER);
    let throwaway = false;

    if (PACKAGE_MANAGERS.has(program) && runsPaidScript(program, rest)) reasons.add("script");

    if (RUNTIMES.has(program) || direct) {
      const args = direct ? all : rest;
      const firstPlain = args.findIndex((word) => !word.startsWith("-"));
      const own = firstPlain < 0 ? args : args.slice(0, firstPlain);
      // node --check reads a file for syntax errors and does not run it.
      const checkOnly = program === "node" && own.some((word) => word === "--check" || word === "-c");
      if (!checkOnly) {
        if (PAID_ENTRIES.some((file) => names(args, file))) reasons.add("entry");
        if (names(args, RUNNER)) {
          const after = args.slice(args.findIndex((word) => names([word], RUNNER)) + 1);
          const helpOnly = after.length === 1 && (after[0] === "--help" || after[0] === "-h");
          // The runner is free only with one of the offline stand-ins as its one and only model.
          const models = valuesOf(args, "--model");
          const mock = models.length === 1 && /^mock-[a-z]/.test(models[0]);
          // A flow written out as an absolute path outside any .claude directory cannot be the project's own flow.
          const flows = valuesOf(args, "--flow");
          const scratch = flows.length === 1 && /^\/[^$`]*$/.test(flows[0]) && !flows[0].includes(".claude");
          throwaway = mock && scratch;
          if (!helpOnly && !mock) reasons.add("runner");
          // A stand-in's rows in the project's flow would be read as measurements.
          if (!helpOnly && mock && !scratch) reasons.add("flow");
        }
      }
    }

    // Approving a throwaway flow for a stand-in model is what the self-test does, and it records nothing about the real flow.
    const launches = PACKAGE_MANAGERS.has(program) || RUNTIMES.has(program) || direct;
    if (launches && rest.some((word) => /--approve-harness\b/.test(word)) && !throwaway) reasons.add("approve");

    if (SHELLS.has(program)) {
      let takesCommand = false;
      for (let k = 0; k < rest.length; k++) {
        if (SHELL_VALUE_FLAGS.has(rest[k])) k++;
        else if (/^-[A-Za-z]*c[A-Za-z]*$/.test(rest[k])) takesCommand = true;
        else if (!/^[-+]/.test(rest[k])) {
          if (takesCommand) nested.push(rest[k]);
          break;
        }
      }
    }
    if (i === 0 && program === "eval") nested.push(rest.join(" "));

    if (program === "ant" && /^[a-z]/.test(rest[0] ?? "")) reasons.add("ant");
    if (HTTP_CLIENTS.has(program) && rest.some((word) => [...API_HOSTS, ...LIVE_PATHS].some((host) => word.includes(host)))) reasons.add("api");
    // Any program sent to the live server: an HTTP client, code given to node or python, the screenshot script.
    if (rest.some((word) => word.includes(`:${LIVE_PORT}`))) reasons.add("live");
    // The live switch behind a wrapper (timeout, nohup, time, env), for the program that follows it.
    if (SWITCHED_ON.test(all[i]) || setsSwitch(program, rest)) reasons.add("live");
  }
  return { reasons, nested };
}

/** Why the owner has to see this command, one line per reason. Empty when it is free to run. */
export function findings(command, depth = 0) {
  const line = String(command).replace(/\\\n/g, " ");
  const all = pieces(line);
  const found = [];
  for (const piece of all) {
    const { reasons, nested } = inspect(piece);
    for (const key of reasons) found.push(`${REASONS[key]}: ${piece}`);
    // A shell inside a shell is followed two levels down.
    if (depth < 2) for (const inner of nested) found.push(...findings(inner, depth + 1));
  }
  if (depth === 0 && /harness_sha/.test(line) && /_state\.json/.test(line)) {
    // Written by a redirection or a tool that edits files, or by code that names either the field or the file.
    const byCode = all.some((piece) => /harness_sha|_state\.json/.test(piece) && words(piece.replace(ASSIGNMENTS, "")).some((word) => INTERPRETERS.has(base(word))));
    if (byCode || WRITES.test(line.replace(NOISE, " "))) found.push("승인 기록(harness_sha)을 직접 쓰는 명령");
  }
  return [...new Set(found)];
}

/** Modes in which a permission prompt reaches the owner. In the others nothing would stop the command. */
const ASKING_MODES = ["default", "acceptEdits", "plan"];

/** The PreToolUse decision for a Bash call, or null when the hook has nothing to say. */
export function bashDecision(input) {
  const found = findings(String(input?.tool_input?.command ?? ""));
  if (found.length === 0) return null;
  const mode = String(input?.permission_mode ?? "default");
  const canAsk = ASKING_MODES.includes(mode);
  const list = found.map((f) => `- ${f}`).join("\n");
  return {
    permissionDecision: canAsk ? "ask" : "deny",
    permissionDecisionReason: canAsk
      ? `Sparq: 소유자의 승인이 필요한 명령입니다.\n${list}\n비용이 들거나, 평가 승인을 남기거나, 실제 평가 결과에 대역의 결과를 섞습니다. 의도한 실행일 때만 허용하세요.`
      : `Sparq 훅이 이 명령을 거부했습니다.\n${list}\n` +
        `실제 API 호출과 평가 승인은 소유자만 합니다(AGENTS.md의 불변조건). 지금 권한 모드(${mode})에서는 소유자에게 물을 수 없습니다. ` +
        "이 명령을 다른 형태로 다시 시도하지 말고, 소유자가 프롬프트에 `! <명령>`으로 직접 실행하도록 명령을 그대로 알려 주세요. " +
        "실행하려던 것이 아니라 이 이름들이 글자로 든 파일을 고치려던 것이면 Bash 대신 편집 도구로 고치세요. " +
        "무료 검사는 npm run check 입니다.",
  };
}

// ── Edit and Write: the approval record ──────────────────────────────────────

/** True for an eval flow's _state.json, the file that holds the owner's approval. */
export function isFlowState(path) {
  return /(?:^|[\\/])\.claude[\\/]hillclimb[\\/].*_state\.json$/.test(String(path ?? ""));
}

/** The approval recorded in a _state.json text, or null. Falls back to a text match when the JSON does not parse. */
function approval(text) {
  try {
    const value = JSON.parse(text)?.harness_sha;
    return value == null ? null : String(value);
  } catch {
    return /"harness_sha"\s*:\s*"([^"]*)"/.exec(text)?.[1] ?? null;
  }
}

/**
 * The PreToolUse decision for an Edit or Write to a flow's _state.json, given
 * the file's current text. `harness_sha` is the record that the owner read the
 * eval code and approved it; the runner writes it when the owner passes
 * --approve-harness. An edit that adds or changes it by hand would put the
 * owner's approval on code the owner has not seen. Everything else in the file
 * can be edited, and removing the approval only means approving again.
 */
export function approvalDecision(input, current) {
  const args = input?.tool_input ?? {};
  if (!isFlowState(args.file_path)) return null;
  let next = current;
  if (input?.tool_name === "Write") {
    next = String(args.content ?? "");
  } else if (input?.tool_name === "Edit") {
    const from = String(args.old_string ?? "");
    const to = String(args.new_string ?? "");
    if (from) next = args.replace_all ? current.split(from).join(to) : current.replace(from, () => to);
    // An edit with nothing to replace, on a file that is not there yet, would create the file with the new text.
    else if (current === "") next = to;
  }
  const before = approval(current);
  const after = approval(next);
  if (after === null || after === before) return null;
  return {
    permissionDecision: "deny",
    permissionDecisionReason:
      "Sparq 훅이 이 편집을 거부했습니다. harness_sha는 소유자가 평가 코드를 읽고 승인했다는 기록이라 손으로 쓰지 않습니다. " +
      "이 값은 소유자가 --approve-harness를 붙여 러너를 실행할 때만 기록됩니다(docs/EVAL_GUIDE.md 6절). " +
      "파일의 다른 부분을 고치려면 harness_sha 줄은 그대로 두고 고치세요.",
  };
}

// ── Stop: the free gate ──────────────────────────────────────────────────────

/** How many times in a row one turn is sent back before the hook gives up and tells the owner. */
export const MAX_BLOCKS = 3;

/**
 * What the stop check does once the gate has run on a changed tree.
 *
 * `cache` is what the last run left behind: the fingerprint that last passed,
 * the one last reported as failing, and how many times in a row the agent has
 * been sent back since this hook last let a stop through.
 *
 * It cannot loop, whatever the session tells it: one failing tree is reported
 * once, so an agent that stops without changing anything is let go, and the
 * agent is sent back at most MAX_BLOCKS times in a row. Every stop that is let
 * through starts the count again, so the next turn gets its own attempts.
 */
export function afterGate(cache, fingerprint, passed) {
  if (passed) return { outcome: "pass", cache: { passed: fingerprint, failed: null, blocks: 0 } };
  const letGo = { passed: cache.passed ?? null, failed: fingerprint, blocks: 0 };
  if (cache.failed === fingerprint) return { outcome: "same_failure", cache: letGo };
  const counted = Number(cache.blocks);
  const blocks = Number.isInteger(counted) && counted > 0 ? counted : 0;
  if (blocks >= MAX_BLOCKS) return { outcome: "gave_up", cache: letGo };
  return { outcome: "block", attempt: blocks + 1, cache: { ...letGo, blocks: blocks + 1 } };
}
