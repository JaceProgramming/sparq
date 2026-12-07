---
paths:
  - "test/**"
  - "scripts/**"
---

# 테스트와 검사를 고칠 때

- `node:test`와 `node:assert/strict`를 쓴다. 네트워크와 실제 모델을 쓰지 않는다. 세션이 필요하면
  대역 두뇌를 쓴다. 무료 게이트는 `scripts/offline.mjs`와 함께 돌아서 `fetch`를 부르는 테스트는 그
  자리에서 실패한다. 테스트가 node 프로세스를 따로 띄우면 그 프로세스에도 같은 파일을 건다
  (`eval/selftest.ts`가 그렇게 한다).
- 테스트 이름은 동작을 문장으로 적는다("a second stuck turn gets a level-1 scaffold").
  실패 메시지는 무엇을 고쳐야 하는지 말한다.
- 전이 하나에 테스트 하나. 어휘 검사는 걸려야 하는 예와 걸리면 안 되는 예를 함께 둔다.
- **통과시키려고 테스트를 약하게 만들거나 지우지 않는다.** 테스트가 틀렸다고 판단하면 고치되,
  왜 틀렸는지를 보고에 적는다.
- **구조 테스트의 허용 목록은 규칙이다.** `test/architecture.test.ts`의 `SDK_FILES`, `MODEL_ID_FILES`,
  `ANSWER_KEY`, `KEY_TAKES`나 `scripts/verify-harness.ts`의 `PLANNED`, `GENERATED`, `HOOKS`,
  `NOT_WATCHED`에 항목을 더하거나 빼는 것은 규칙을 바꾸는 일이다. 그 규칙을 적은 문서
  (`docs/ARCHITECTURE.md` 3절, `docs/HARNESS_ENGINEERING.md` 3절과 7절)를 같은 변경에서 고친다.
- **글자를 읽는 검사는 자기 자신부터 확인한다.** import, 순수성, 절 인용, 권한 규칙처럼 파일의 글자를
  읽어 판단하는 검사는 읽는 법이 틀리면 아무것도 잡지 못한 채 통과한다. 걸려야 하는 지어낸 예와
  걸리면 안 되는 예를 같은 테스트 안에 둔다.
- 사람이 기억해야 지켜지는 규칙을 발견하면 여기에 검사로 옮긴다. 검사는 수 초 안에 끝나야 한다.
  느린 검사는 돌리지 않게 된다.
- `scripts/verify-hooks.ts`는 훅의 판단을 표로 확인한다. 유료 명령을 더하거나 훅을 고치면 통과해야
  하는 예와 막아야 하는 예를 그 표에 함께 더한다. 훅이 어떻게 판단하는지 궁금할 때도 명령을 직접
  실행해 보지 않고 이 표에 넣어 본다. 훅이 잡지 못하는 예(`NOT_SEEN`)와 잘못 막는 예
  (`STOPPED_NEEDLESSLY`)도 표에 있고, `docs/HARNESS_ENGINEERING.md` 6절의 두 목록과 함께 움직인다.
- 이 파일과 훅의 시험 표처럼 유료 명령의 이름이 글자로 든 파일은 Bash의 스크립트가 아니라 편집
  도구로 고친다. Bash로 고치면 훅이 그 명령을 유료 실행으로 읽고 막는다.
