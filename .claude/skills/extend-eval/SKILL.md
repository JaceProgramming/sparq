---
name: extend-eval
description: "Sparq 평가(eval/)에 페르소나, 행동(Behavior), 모션, 지표를 더하거나 채점 기준과 판정 프롬프트를 바꿀 때 쓰는 절차. 대본이 정답지라는 구조와 정책 표의 독립성을 지키고, 자가 점검과 가이드와 승인 상태까지 함께 맞추기 위해 eval/을 고치기 전에 읽는다. '평가 케이스 추가', '페르소나 추가', '새 지표', '채점 기준 바꿔줘', 'judge 프롬프트 수정', 'add a persona', 'new metric', 'change the grader' 같은 요청에 쓴다."
---

# 평가 확장

평가는 "좋아졌는가"를 숫자로 답하는 장치다. 평가가 틀리면 그 위의 모든 판단이 틀리므로,
평가를 고칠 때는 제품을 고칠 때보다 조심한다. 기준 문서는 `docs/EVAL_GUIDE.md`다.

## 지키는 것

- **대본이 정답지다.** 턴마다의 행동은 `eval/cases.ts`가 정한다.
- **정책 표는 reducer와 따로 적는다.** `acceptedMoves`는 "제품이 이래야 한다"이고 reducer는
  "제품이 이렇게 한다"다. 하나에서 다른 하나를 만들어 내지 않는다.
- **채점을 느슨하게 해서 숫자를 올리지 않는다.**
- **자가 점검이 계속 구별해야 한다.** `mock-oracle` 1.0, `mock-null` 0.0, `mock-passive`는 그 사이.

## 페르소나를 더할 때

1. `eval/cases.ts`의 `PERSONAS`에 id, 라벨, 말투(`voice`), 대본 8턴을 더한다.
2. 대본을 짤 때:
   - 재려는 것을 먼저 정한다. 그 페르소나가 없으면 무엇을 모르는가.
   - 같은 종류의 답 아닌 턴을 두 번 잇대어 넣으면 사다리의 둘째 칸(막힘 뒤의 스캐폴드)을 잰다. 세 번
     이상은 넣지 않는다. 그 길이에서는 정책 표와 reducer가 갈리고(`docs/DECISIONS.md` D-022),
     `test/eval.test.ts`가 거부한다.
   - 첫 턴은 입장을 말하는 행동(`state_vague`나 `state_clear`)이어야 한다.
   - 대조군(`clear_c1`)에는 답 아닌 턴을 넣지 않는다. 오경보를 재는 자리다.
3. `eval/sim-user.ts`가 그 말투와 행동을 연기할 수 있는지 본다.
4. `docs/EVAL_GUIDE.md` 2절의 페르소나 표와 1절의 대화 수를 고친다.
5. 파일럿이 쓰는 케이스 id(`package.json`의 `eval:pilot`)를 바꿀지 본다.

## 행동을 더할 때

| 순서 | 파일 | 할 일 |
|---|---|---|
| 1 | `eval/cases.ts` | `Behavior` 유니언 |
| 2 | `eval/grade.ts` | `kindOf`(하니스가 봐야 하는 턴 종류), `acceptedMoves`(옳은 대응) |
| 3 | `eval/sim-user.ts` | 그 행동을 연기하게 하는 지시, 대본형 가상 학습자의 문장 |
| 4 | `eval/mock-brain.ts` | 대역들이 그 행동에 반응하는 방식 |
| 5 | `test/eval.test.ts` | 그 행동의 옳은 수와 틀린 수 |
| 6 | `docs/EVAL_GUIDE.md` 2절 | 행동 표와 정책 표 |

새 턴 종류가 필요한 행동이면 먼저 `extend-harness`로 하니스에 그 턴 종류를 더한다.

## 지표를 더할 때

1. 코드로 잴 수 있으면 `eval/grade.ts`의 `deterministicGrade`에, 판단이 필요하면 `eval/judge.ts`의
   스키마와 프롬프트, `eval/grade.ts`의 `judgedGrade`에 더한다.
2. `.claude/hillclimb/socratic/_state.json`의 `metrics`에 더한다. `harness_sha` 줄은 건드리지 않는다.
3. 코드 지표면 `eval/selftest.ts`의 지표 목록과 기대값에도 더한다.
4. `eval/summarize.ts`에 라벨과, 목표가 있으면 목표를 더한다.
5. `docs/EVAL_GUIDE.md` 3절.

지표를 더하기 전에 묻는다: 이 숫자가 달라지면 무엇을 다르게 할 것인가. 답이 없으면 더하지 않는다.

## 모션을 더할 때

`eval/cases.ts`의 `TOPICS`에 더하고 가이드를 고친다. 대화 수는 페르소나 수와 모션 수의 곱이므로
모션 하나가 실제 실행의 비용을 그만큼 늘린다.

## 판정 프롬프트나 가상 학습자 프롬프트를 고칠 때

`tune-prompts` 스킬을 함께 따른다. 판정 프롬프트를 고치면 `eval/judge-check.ts`의 손으로 쓴 대화에
그 변화를 드러내는 예를 더하고, 소유자가 판정 모델 점검을 다시 돌려야 한다고 보고한다.

## 끝내기

1. `npm run check`를 통과시킨다. 자가 점검의 세 줄을 눈으로 확인한다.
2. 보고에 적는다:
   - 무엇이 달라졌고 이전 결과와 비교할 수 있는지. 케이스나 채점이 바뀌면 이전 숫자와 비교할 수 없다.
   - 승인이 무효가 되었으니 다음 실제 실행 전에 소유자의 재승인이 필요하다는 것.
   - 실제 실행의 대화 수와 판정 호출 수가 어떻게 달라졌는지.
3. `invariant-reviewer`에게 변경을 읽게 한다.
