---
name: extend-harness
description: "Sparq 제품 하니스(src/harness/)에 수(Move), 상태(State), 관측 필드, 발화 규칙이나 위반 코드, 기본값을 더하거나 바꿀 때 쓰는 점검표. 한 가지를 바꾸면 타입, reducer, 프롬프트, guards, 평가의 정책 표, 대역 두뇌, 테스트, 명세가 함께 움직여야 하므로 src/harness/를 고치기 전에 읽는다. '수 추가', '되묻기 정책 바꿔줘', '막혔을 때 대응 바꿔줘', '새 위반 코드', '단어 한도 바꿔줘', 'add a move', 'change the stuck ladder', 'new guard rule', 'change maxTurns' 같은 요청에 쓴다."
---

# 제품 하니스 확장

하니스는 한 가지를 바꾸면 여섯 곳이 따라 움직이는 구조다. 타입 검사가 일부를 잡아 주지만
프롬프트의 설명, 평가의 정책 표, 명세는 잡아 주지 않는다. 이 점검표는 그 빈틈을 메운다.

## 시작하기 전에

1. `docs/HARNESS_SPEC.md`에서 바꾸려는 부분을 읽는다.
2. 바꾸려는 것을 한 문장으로 적는다. 예: "되묻기가 세 번 이어지면 `redirect` 대신 `simplify`를 낸다."
3. 그것이 어느 층의 일인지 정한다.

| 바꾸려는 것 | 층 |
|---|---|
| 언제 어떤 수를 내는가 | `reducer.ts` |
| 문장이 무엇을 지켜야 하는가 | `guards.ts` |
| 한 수를 어떤 말로 하는가 | `prompts.ts` |
| 학습자의 턴에서 무엇을 읽어 내는가 | `observation.ts`와 관측기 프롬프트 |

정책을 프롬프트로 풀려는 생각이 들면 멈춘다. 프롬프트로 옮긴 정책은 테스트로 고정되지 않는다.

4. 실패하는 테스트를 먼저 쓴다.

## 수를 더하거나 바꿀 때

| 순서 | 파일 | 할 일 |
|---|---|---|
| 1 | `src/harness/types.ts` | `Move` 유니언에 갈래를 더한다. 끼어들기면 `INTERRUPTS`에도, 그리고 `src/harness/reducer.ts`의 `HELP`에도(같은 목록이고 `test/reducer.test.ts`가 둘을 묶는다) |
| 2 | `src/harness/reducer.ts` | `decide`, `advance`, `enter` 중 그 수를 내는 자리. 걸려 있던 질문을 유지하는 수라면 `commitUtterance`의 조건도 |
| 3 | `src/harness/prompts.ts` | `writerSystem`의 "The moves:"에 한 줄 설명. `writerBrief`에 그 수의 필드 |
| 4 | `src/harness/guards.ts` | `fallbackLine`에 고정 문장. 검사에서 예외가 필요한지(`close`와 `deflect`가 그렇다) |
| 5 | `eval/grade.ts` | `acceptedMoves`의 어느 행동에 대한 옳은 대응인지. 탐침이면 `PROBES`에도 |
| 6 | `eval/mock-brain.ts` | 대역이 그 수의 문장을 낼 수 있는지 |
| 7 | `test/reducer.test.ts`, `test/guards.test.ts` | 그 수를 내는 전이, 고정 문장이 `check`를 통과하는지 |
| 8 | `docs/HARNESS_SPEC.md` 5, 6, 7절 | 수의 표, 규칙 표, 고정 문장 표 |
| 9 | `docs/COPY_GUIDE.md` 3절 | 리포트에 쓰는 그 수의 라벨 |
| 10 | `docs/EVAL_GUIDE.md` 2절 | 정책 표를 바꿨으면 |
| 11 | `scripts/verify-harness.ts` | 수의 개수를 적은 단언(`moveKinds.length`). 고정 문장이 있는 수면 고정 문장 검사의 `fixed` 목록에도 |

4번을 빠뜨리면 타입 검사가 실패한다(`switch`가 모든 갈래를 다뤄야 한다). 3, 5, 8, 9번은 타입 검사가
잡지 못한다. 8번과 9번은 `npm run verify:harness`가 잡는다. 11번의 개수는 빠뜨리면 그 검사가 실패해서
알려 주지만, `fixed` 목록은 빠뜨려도 통과한다. 그러면 새 고정 문장이 명세에 있는지 아무도 보지 않는다.
3번과 5번은 아무것도 잡지 못하므로 직접 확인한다.

## 관측 필드를 더하거나 바꿀 때

| 순서 | 파일 | 할 일 |
|---|---|---|
| 1 | `src/harness/observation.ts` | 스키마와 `describe`, `neutralObservation`의 값 |
| 2 | `src/harness/prompts.ts` | `OBSERVER_SYSTEM`의 필드 정의. 애매할 때 어느 쪽으로 읽는지까지 |
| 3 | `src/harness/reducer.ts` | `turnKind`, `absorb`, `decide` 중 그 사실을 쓰는 자리 |
| 4 | `src/harness/engine.ts` | 침묵 턴의 관측(`silentObservation`)에서 그 필드의 값 |
| 5 | `eval/mock-brain.ts` | 대역이 그 필드를 채우는지 |
| 6 | 테스트 | 그 필드가 수를 바꾸는 경우와 바꾸지 않는 경우 |
| 7 | `docs/HARNESS_SPEC.md` 3절 | 필드 표 |

reducer가 읽지 않는 필드는 더하지 않는다. 관측기는 턴마다 도는 호출이라 필드 하나가 지연과 오분류를 늘린다.

## 상태를 더하거나 바꿀 때

`types.ts`의 `State`, `reducer.ts`의 `advance`와 `enter`, 명세 2절의 표와 그림을 고친다.
한 사이클의 길이가 달라지면 평가 대본(8턴) 안에 그 상태가 들어오는지 확인한다.

## 발화 규칙이나 위반 코드를 더할 때

| 순서 | 파일 | 할 일 |
|---|---|---|
| 1 | `src/harness/guards.ts` | `ViolationCode`, `check`의 조건. 코드로 고칠 수 있으면 `repair`에도 |
| 2 | `test/guards.test.ts` | 걸려야 하는 문장과 걸리면 안 되는 문장. 모든 고정 문장이 새 규칙을 통과하는지 |
| 3 | `src/harness/prompts.ts` | `writerSystem`의 "What a good line looks like"에 같은 규칙을 이유와 함께 |
| 4 | `eval/judge.ts` | 코드로 다 잡지 못하는 규칙이면 판정 항목으로도 잴지 |
| 5 | `docs/HARNESS_SPEC.md` 7절 | 위반 코드 표와 예외 |

규칙이 엄해질수록 고정 문장으로 떨어지는 턴이 늘고 대화가 뻣뻣해진다. 평가의 `draft_clean`과
수리 분포가 그 값을 보여 준다.

## 기본값을 바꿀 때

`src/harness/config.ts`와 명세 10절의 표를 함께 고친다. 평가는 `maxTurns`를 대본 길이에 2를 더한
값으로 덮어쓰므로, 이 기본값을 바꿔도 평가 숫자에는 반영되지 않는다.

`maxWords`는 프롬프트와 엔진이 config에서 받아 쓴다. 그 밖에 숫자 25를 직접 적은 곳이 넷 있고 config를
따라오지 않는다: `eval/mock-brain.ts`(대역이 내는 고정 문장), `test/eval.test.ts`, `test/guards.test.ts`,
`scripts/verify-harness.ts`(고정 문장 검사). 한도를 바꾸면 이 넷도 고친다. 대역의 숫자를 그대로 두면
자가 점검이 config와 다른 한도로 만든 문장을 채점한다.

기본값은 평가 결과로 정한다. 근거가 없으면 보고에 "근거: 없음, 미측정"이라고 적는다.

## 끝내기

1. `npm run check`를 통과시킨다.
2. `eval/` 아래 승인 대상 파일을 고쳤으면 보고에 "다음 실제 실행 전에 재승인 필요"라고 적는다.
3. 실제 모델에서의 효과는 측정하지 않았다고 적는다. 소유자가 원하면 `/paid-run`으로 전후를 비교한다.
4. `invariant-reviewer`에게 변경을 읽게 한다.

## 하지 않는 것

- guards를 끄거나 한도를 올려 실패하는 테스트를 통과시키지 않는다.
- 평가의 정책 표를 reducer의 새 동작에 맞춰 기계적으로 고치지 않는다. 정책 표는 "제품이 이래야
  한다"를 따로 적은 것이다. 둘이 어긋나면 어느 쪽이 맞는지를 먼저 정한다.
