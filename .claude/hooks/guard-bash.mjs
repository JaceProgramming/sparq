// PreToolUse hook for Bash.
//
// When a command would start a paid run or record an eval approval, this puts
// it in front of the owner: it asks where the session can ask, and refuses
// where it cannot. What counts is decided in decide.mjs.

import { readFileSync } from "node:fs";
import { bashDecision } from "./decide.mjs";

let input = {};
try {
  input = JSON.parse(readFileSync(0, "utf8") || "{}");
} catch {
  // A call that cannot be read cannot be judged. run.sh takes any exit code other than 0 and 2 to mean that,
  // and falls back to matching the text.
  process.exit(3);
}

const decision = bashDecision(input);
if (decision) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", ...decision } }));
