// PreToolUse hook for Edit and Write.
//
// Refuses an edit that adds or changes `harness_sha` in an eval flow's
// _state.json: that value is the owner's approval of the eval code. The rule
// is in decide.mjs.

import { existsSync, readFileSync } from "node:fs";
import { approvalDecision, isFlowState } from "./decide.mjs";

let input = {};
try {
  input = JSON.parse(readFileSync(0, "utf8") || "{}");
} catch {
  // Not readable, so not judged here: run.sh falls back to matching the text on any exit code other than 0 and 2.
  process.exit(3);
}

const path = String(input?.tool_input?.file_path ?? "");
if (!isFlowState(path)) process.exit(0);

const decision = approvalDecision(input, existsSync(path) ? readFileSync(path, "utf8") : "");
if (decision) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", ...decision } }));
