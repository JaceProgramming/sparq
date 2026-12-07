---
paths:
  - "eval/**"
---

# 평가를 고칠 때

기준 문서는 `docs/EVAL_GUIDE.md`다. 페르소나, 행동, 지표를 더하는 절차는 `extend-eval` 스킬에 있다.

- **대본이 정답지다.** 가상 학습자가 턴마다 무엇을 하는지는 `eval/cases.ts`가 정한다. 시뮬레이터나
  판정 모델에게 "이 턴이 회피였는가"를 묻는 구조로 바꾸지 않는다.
- **정책 표는 reducer와 따로 적는다.** `eval/grade.ts`의 `acceptedMoves`를 reducer를 불러서 만들면
  평가는 reducer가 자기 자신과 같은지만 재게 된다. 정답지 세 파일(`eval/cases.ts`, `eval/grade.ts`,
  `eval/mock-brain.ts`)은 reducer를 불러오지 않는다. `engine.ts`처럼 reducer를 쓰는 모듈을 거쳐서도
  그렇다. `eval/grade.ts`가 가져오는 `turnKind` 하나만 예외다(`test/architecture.test.ts`가 검사한다.
  규칙은 `docs/ARCHITECTURE.md` 3절).
- **숫자를 좋게 만들려고 채점을 느슨하게 하지 않는다.** 채점 기준을 바꿔야 하면 왜 이전 기준이
  틀렸는지를 보고에 적는다.
- **실패는 드러나야 한다.** 평가에서는 `resilient`를 켜지 않고, 실패한 호출을 조용한 대체값으로
  덮지 않는다.
- **대역 두뇌를 맞춰 둔다.** 수나 행동을 더하면 `eval/mock-brain.ts`도 고친다. 자가 점검에서
  `mock-oracle`은 1.0, `mock-null`은 0.0이 나와야 한다.
- **러너와 리포트 빌더는 가져온 코드다.** `eval/run-eval.mjs`와 `eval/build-report-lite.mjs`는
  Anthropic의 `claude-api` 스킬에서 복사했고, 우리 것은 러너 맨 위의 연결부뿐이다. 구조를 고치지 않는다.

승인:

- `_state.json`의 `harness_paths`에 있는 파일, 러너, `package-lock.json` 중 하나라도 바뀌면 소유자의
  승인이 무효가 된다. 바꿨으면 보고에 "다음 실제 실행 전에 재승인 필요"라고 적는다.
- `--approve-harness`를 붙이지 않고 `harness_sha`를 쓰지 않는다. 훅이 막는다.
- 실제 모델을 부르는 실행은 소유자가 `/paid-run`으로 시작한다. 무료로 확인하는 길은
  `npm run eval:selftest`다. 대역 모델로 러너를 직접 돌려야 하면 `docs/EVAL_GUIDE.md` 5절을 따른다.
