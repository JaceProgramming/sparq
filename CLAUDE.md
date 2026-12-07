# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

지도, 불변조건, 명령, 작업별 참조는 `AGENTS.md`에 있고 아래 줄이 그것을 불러온다.
이 파일에는 Claude Code에서만 해당하는 것을 적는다.

@AGENTS.md

## Claude Code에서 달라지는 것

### 규칙

`.claude/rules/`의 규칙은 해당 경로의 파일을 읽거나 고칠 때 자동으로 들어온다.

| 규칙 | 경로 |
|---|---|
| `harness-core.md` | `src/harness/` |
| `prompts.md` | `src/harness/prompts.ts`, `src/harness/observation.ts`, `eval/judge.ts`, `eval/sim-user.ts` |
| `eval.md` | `eval/` |
| `tests.md` | `test/`, `scripts/` |
| `ui.md` | `design-system/`, 이후 `web/` |
| `docs.md` | `docs/`, `AGENTS.md`, `CLAUDE.md`, `.claude/`의 지침 파일 |

### 스킬

여러 파일이 함께 움직이는 작업은 스킬의 점검표를 따른다: `extend-harness`, `extend-eval`,
`tune-prompts`, `build-screen`, `decide`, `review-session`. `paid-run`은 소유자가 `/paid-run`으로
직접 부를 때만 실행된다.

### 검토 에이전트

`src/harness/`나 `eval/`을 바꾼 뒤에는 `invariant-reviewer`에게, 화면이나 화면 문구를 바꾼 뒤에는
`ux-reviewer`에게 변경을 읽게 한다. 둘 다 읽기만 한다.

### 훅

`.claude/settings.json`이 세 가지 훅을 건다. 동작과 한계는 `docs/HARNESS_ENGINEERING.md`에 있다.

- **Bash 실행 전**: 실제 API를 부르는 명령, `--approve-harness`, 대역의 결과를 실제 평가 흐름에 쓰는
  실행은 소유자에게 묻는다. 물을 수 없는 권한 모드에서는 거부한다.
- **Edit, Write 전**: 평가 흐름의 `_state.json`에 `harness_sha`를 써 넣는 편집을 거부한다.
- **턴을 끝낼 때**: 저장소가 바뀌었으면 `npm run check`를 돌리고, 실패하면 그 출력과 함께 되돌려 보낸다.

훅이 막으면 그것은 소유자의 뜻이다. 명령을 쪼개거나 다른 도구로 같은 일을 다시 시도하지 않는다.
무엇이 막혔는지 말하고, 소유자가 직접 실행할 명령을 알려 준다. 실행하려던 것이 아니라 유료 명령의
이름이 글자로 든 파일을 Bash로 고치려다 막힌 것이면 편집 도구로 고친다
(`docs/HARNESS_ENGINEERING.md` 6절).

### 실제 모델이 필요해 보일 때

대부분은 필요하지 않다. 하니스의 배관은 `eval/mock-brain.ts`의 대역으로, 화면은 고정된 세션
기록으로 확인한다. 실제 모델의 행동을 봐야만 답할 수 있는 질문이면 그렇게 말하고 소유자에게
`/paid-run`을 권한다.
