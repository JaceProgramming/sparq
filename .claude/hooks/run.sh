#!/bin/sh
# Runs one of the hook scripts in this directory with node.
#   run.sh guard-bash | guard-approval | stop-check
#
# Claude Code starts hooks with whatever PATH it was launched with, so node is
# looked up in the usual places too.
#
# A guard that cannot do its job must not wave the call through. When node is
# not found, or the script does not end with a decision (a node too old for it,
# a call it cannot read, a broken file), the guard falls back to a plain text
# match: it blocks anything that looks like a paid run or an approval, and lets
# everything else through. The match is wide on purpose: without a working node
# nothing in this project runs, so a free command stopped here costs nothing.
# The stop check has nothing to fall back to. When it cannot run the gate, it
# says so.
#
# SPARQ_HOOK_NODE names the one node to use. The checks point it at a path that
# does not exist, and at a program that fails, to exercise the fallback.

dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
name=$1
input=$(cat)

if [ -n "${SPARQ_HOOK_NODE:-}" ]; then
  set -- "$SPARQ_HOOK_NODE"
else
  set -- "$(command -v node 2>/dev/null)" /usr/local/bin/node /opt/homebrew/bin/node
fi

for candidate in "$@"; do
  if [ -n "$candidate" ] && [ -x "$candidate" ]; then
    printf '%s' "$input" | "$candidate" "$dir/$name.mjs"
    status=$?
    # 0: the script ran, and answered or had nothing to say. 2: it blocked the call.
    # Anything else: it did not get as far as a decision.
    case "$status" in
      0 | 2) exit "$status" ;;
    esac
    break
  fi
done

block() {
  echo "Sparq hook: this call could not be checked (node was not found, or the hook script failed), and it looks like a paid run or an eval approval. The owner has to run it." >&2
  exit 2
}

case "$name" in
  guard-bash)
    case "$input" in
      *spar.ts* | *run-eval.mjs* | *judge-check* | *approve-harness* | *harness_sha* | *api.anthropic.com*) block ;;
      *voice-sample* | *voice:sample* | *generativelanguage.googleapis.com*) block ;;
      *web:live* | *SPARQ_LIVE* | *:3100* | *api/brain* | *api/voice*) block ;;
      *"run spar"* | *"run eval"* | *run-script* | *"run -"* | *'run \'* | *"yarn eval"* | *"yarn spar"* | *"pnpm eval"* | *"pnpm spar"* | *"bun eval"* | *"bun spar"*) block ;;
      *'"ant '* | *' ant '*) block ;;
    esac
    ;;
  guard-approval)
    case "$input" in
      *_state.json*harness_sha* | *harness_sha*_state.json*) block ;;
    esac
    ;;
  stop-check)
    printf '%s' '{"systemMessage":"Sparq: 종료 전 검사(npm run check)를 돌리지 못했습니다. node를 찾지 못했거나 훅 스크립트가 실패했습니다. 직접 돌려 확인하세요."}'
    ;;
esac
exit 0
