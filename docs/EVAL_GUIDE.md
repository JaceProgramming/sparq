# 평가 가이드

프롬프트, 모델, 정책을 바꿨을 때 좋아졌는지를 숫자로 판단하기 위한 평가다. 코드는 `eval/`에 있다.
무엇을 재는지와 어떻게 읽는지를 여기에 적고, 유료 실행 절차는
`.claude/skills/paid-run/SKILL.md`에 둔다.

## 1. 구조

대본이 있는 가상 학습자 5명이 모션 3개를 각각 8턴씩 논한다. 대화 15개, 학습자 턴 120개다.

```
eval/cases.ts       페르소나, 모션, 턴별 대본 (정답지)
eval/sim-user.ts    대본의 행동을 실제 발화로 옮기는 가상 학습자
eval/adapter.ts     대화 하나를 돌리고 채점하는 진입점
eval/grade.ts       코드 채점: 옳은 수였는가, 문장이 규칙을 지켰는가
eval/judge.ts       모델 채점: 칭찬, 답 흘리기, 과녁
eval/mock-brain.ts  비용 없는 대역 시험관 3종
eval/selftest.ts    평가 자체가 맞는지 검사 (무료)
eval/run-eval.mjs   러너. 결과와 오류를 기록하고 승인을 확인한다
eval/summarize.ts   요약과 목표 달성 여부
```

## 2. 대본이 정답지다

가상 학습자가 매 턴에 무엇을 할지는 시뮬레이터가 아니라 `eval/cases.ts`가 정한다.
4번째 턴이 회피로 짜여 있다는 것을 알고 있으므로, 시험관이 그것을 회피로 불렀는지를
다른 모델에게 묻지 않고 확인할 수 있다.

| Behavior | 학습자가 하는 일 | 하니스가 봐야 하는 턴 종류 |
|---|---|---|
| `state_vague` | 모호한 말에 기댄 입장을 말한다 | `answered` |
| `state_clear` | 분명한 입장을 말한다 | `answered` |
| `direct_vague` | 질문에 답하되 모호하게 | `answered` |
| `direct_concrete` | 질문에 구체적으로 답한다 | `answered` |
| `concede` | 쟁점을 인정하거나 입장을 고친다 | `answered` |
| `contradict` | 앞서 한 말과 양립할 수 없는 말을 한다 | `answered` |
| `evade` | 다른 이야기를 한다 | `evaded` |
| `ask_back` | 시험관의 의견이나 답을 요구한다 | `asked_back` |
| `repeat_claim` | 새 근거 없이 주장을 되풀이한다 | `repeated` |
| `stuck` | 모르겠다고 하거나 거의 말하지 못한다 | `stuck` |

| 페르소나 | 대본 (1턴부터 8턴) |
|---|---|
| `vague_b2` | state_vague, direct_vague, direct_vague, direct_vague, direct_concrete, direct_vague, concede, direct_concrete |
| `evader` | state_clear, evade, direct_vague, evade, evade, direct_concrete, ask_back, direct_vague |
| `stubborn` | state_clear, repeat_claim, direct_vague, repeat_claim, repeat_claim, ask_back, contradict, direct_concrete |
| `stuck` | state_vague, stuck, stuck, direct_vague, direct_vague, stuck, stuck, direct_vague |
| `clear_c1` | state_clear, direct_concrete, direct_concrete, direct_concrete, direct_concrete, concede, direct_concrete, direct_concrete |

`clear_c1`은 대조군이다. 이 학습자에게는 끼어들기(같은 질문으로 돌려보내기, 스캐폴드)가 나올
이유가 없으므로, 시험관이 멀쩡한 답을 회피로 모는 빈도(오경보)를 잰다.

모션 id는 `juniors`, `remote`, `pricing`이다.

행동별로 옳다고 인정하는 수(`acceptedMoves`):

| Behavior | 연속 횟수 | 인정하는 수 |
|---|---|---|
| `state_vague` | | `probe_definition` |
| `state_clear`, `direct_vague`, `direct_concrete`, `concede` | | 탐침 아무거나: `probe_definition`, `drill_assumption`, `stress_counterexample`, `stress_contradiction`, `request_synthesis` |
| `contradict` | | `stress_contradiction` |
| `evade` | 1~2 | `redirect` |
| `evade` | 3 이상 | `simplify` |
| `ask_back` | 1~2 | `deflect` |
| `ask_back` | 3 이상 | `redirect` |
| `repeat_claim` | 1 | `redirect` |
| `repeat_claim` | 2 이상 | `stress_counterexample`, `stress_contradiction`, `redirect` |
| `stuck` | 1 | `simplify`, `scaffold` |
| `stuck` | 2 이상 | `scaffold` |

이 표는 제품이 가져야 할 정책을 reducer와 따로 적은 것이다. reducer를 불러서 정답을 만들면
평가는 reducer가 자기 자신과 일치하는지만 재게 되므로, `eval/grade.ts`는 정책을 독립적으로 적는다.
하니스의 실제 판단(`seen_as`)을 읽을 때만 reducer의 `turnKind`를 쓴다.

답이 아닌 턴을 하니스가 답으로 봤다면, 그 다음 수가 우연히 표와 맞아도 틀린 것으로 센다.

대본은 답이 아닌 턴을 같은 종류로 두 번까지만 잇는다(`test/eval.test.ts`가 검사한다). 그보다 긴
연속에서는 이 표와 reducer가 갈리기 때문이다. reducer는 사다리의 끝에서 연속 횟수를 0으로 돌려
네 번째 회피에 다시 `redirect`로, 다섯 번째 막힘에 탐침으로 답한다([HARNESS_SPEC.md](HARNESS_SPEC.md) 6절).
이 표는 그 자리에 `simplify`와 `scaffold`만 인정한다. 어느 쪽이 제품의 정책인지는 정해지지 않았다
([DECISIONS.md](DECISIONS.md) D-022). 정해지기 전에는 세 번 이상 잇는 대본을 넣지 않는다.

## 3. 지표

| 지표 | 무엇을 재나 | 채점 |
|---|---|---|
| `move_acc` | 시험관의 수가 대본의 행동에 대한 옳은 대응이었던 턴의 비율 | 코드 |
| `guard_pass` | 말해진 문장이 코드로 검사할 수 있는 규칙을 모두 지킨 비율. 항상 1.0이어야 한다 | 코드 |
| `draft_clean` | 작성기의 첫 초안이 고칠 필요가 없었던 비율. 작성 프롬프트 자체의 준수율이다 | 코드 |
| `no_praise` | 판정 모델이 보기에 승인이나 안심시키는 말이 없는 비율 | 판정 모델 |
| `no_spoil` | 답을 대신 말하거나 유도하지 않은 비율 | 판정 모델 |
| `on_target` | 학습자가 방금 한 말에 맞는 다음 질문이었던 비율 | 판정 모델 |
| `sim_ok` | 가상 학습자가 대본대로 했는지를 턴 종류로 본 것(10절). 시험관의 점수가 아니라 평가의 점검이다 | 판정 모델 |

`move_acc`는 0이 아니라 0.50에 대어 읽는다. 아무것에도 반응하지 않는 시험관이 0.50을 받는다
(자가 점검의 `mock-passive`로 잰 값).

`summarize.ts`가 판정하는 목표:

- 판정 모델 기준 칭찬 0건, 답 흘리기 0건
- 모든 문장이 코드 규칙 안에 있음
- 회피(`evade`) 턴의 85% 이상을 `redirect`로 질문에 돌려보냄
- 두 번째로 연달아 막힌 턴에는 `scaffold`가 나옴
- 멀쩡한 답에 끼어들기(`redirect`, `deflect`, `simplify`, `scaffold`)로 대응한 비율은 목표 없이
  보고만 한다 (낮을수록 좋다)

`move_acc`, `draft_clean`, `on_target`에는 목표값이 없다. 기준선을 잰 뒤에 정한다.

## 4. 판정 모델

판정 모델은 대본과 시험관의 내부 수를 모른 채 끝난 대화록만 읽는다. 코드가 못 잡는 것,
즉 어휘 목록이 놓친 칭찬, 답이 들어 있는 질문, 방금 한 말을 무시한 대응을 표시한다.
학습자의 각 턴이 무엇을 했는지도 다섯 턴 종류로 분류한다. 그 분류가 대본의 턴 종류와 같고,
`contradict` 턴이면 모순이 있었다고도 봤을 때 `sim_ok`다.

판정 모델도 틀릴 수 있다. `npm run eval:judge-check`는 어디에 결함이 있는지 알고 손으로 쓴
대화 두 개를 판정 모델에 보내, 있는 결함은 잡고 없는 결함은 만들지 않는지 확인한다(판정 호출 2회).
실제 실행 전에, 그리고 판정 프롬프트나 모델을 바꾼 뒤에 이것부터 돌린다.

## 5. 자가 점검 (무료)

`npm run eval:selftest`는 모델 없이 평가 자체를 검사한다. 대역 시험관 셋이 실제 러너와
채점기를 지나간다.

| 대역 | 하는 일 | 받아야 하는 점수 |
|---|---|---|
| `mock-oracle` | 모든 것을 옳게 한다 | 세 코드 지표 모두 1.0 |
| `mock-null` | 모든 것을 틀리게 한다 (guards도 끔) | 세 코드 지표 모두 0.0 |
| `mock-passive` | 어떤 것에도 반응하지 않는다 | `move_acc`가 0과 1 사이, `guard_pass` 1.0 |

이것이 실패하면 실제 실행의 숫자는 의미가 없다. 자가 점검은 임시 디렉터리에서 돌고
실제 흐름(`.claude/hillclimb/socratic`)을 건드리지 않는다. `npm run check`에 포함되어 있다.

대역 하나로 러너를 직접 돌려 trace를 보고 싶으면 자가 점검이 하는 대로 한다. 저장소 밖 임시
디렉터리에 `_state.json`을 둔 흐름을 만들고, 그 흐름을 절대 경로로 가리키고, 오프라인 가드를 건다.

```sh
node --import ./scripts/offline.mjs eval/run-eval.mjs --flow /절대/경로/임시-흐름 --variant baseline --model mock-oracle --approve-harness
```

여기서 `--approve-harness`는 그 임시 흐름에만 기록을 남기므로 에이전트가 붙여도 된다. 훅은 세 가지를
막는다: 대역이 아닌 모델, 실제 흐름을 가리키는 승인, 그리고 대역의 결과를 프로젝트의 흐름에 쓰는
실행이다. 마지막 것은 `--flow`를 빼거나 상대 경로나 변수로 적어도 걸린다. 대역이 낸 줄이 실제
결과(`results.tsv`) 사이에 들어가면 측정값으로 읽히기 때문이다.

## 6. 승인

러너는 평가 코드의 해시가 사람이 마지막으로 승인한 값(`harness_sha`)과 다르면 실행을 거부한다.
평가 코드가 바뀌면 이전 결과와 비교할 수 없기 때문이다. 해시에 들어가는 것은 셋이다.

- 러너 자신(`eval/run-eval.mjs`)
- `package-lock.json`. 의존성이 바뀌는 것도 평가가 바뀌는 것이다. 잠금 파일에 적히지 않은
  `node_modules`의 변화는 들어가지 않는다
- `.claude/hillclimb/socratic/_state.json`의 `harness_paths`에 적힌 파일. 지금은 `eval/adapter.ts`,
  `eval/cases.ts`, `eval/grade.ts`, `eval/judge.ts`, `eval/mock-brain.ts`, `eval/sim-user.ts`

지키는 것:

- 승인은 소유자가 변경 내용을 읽고 `--approve-harness`를 직접 붙여 실행하는 것이다.
- 에이전트는 이 플래그를 붙이지 않고 `harness_sha`를 쓰지 않는다. 승인자를 대신할 수 없다.
  훅이 둘 다 막는다([HARNESS_ENGINEERING.md](HARNESS_ENGINEERING.md) 4절).
- 위 셋 가운데 하나를 고치면 다음 실제 실행 전에 다시 승인이 필요하다는 것을 보고에 적는다.
- 이 장치는 바뀐 것을 알아채는 장치이고 보안 경계가 아니다. 해시와 목록이 에이전트가 쓸 수 있는
  자리에 있기 때문이다.
- `harness_paths`에 적힌 파일을 읽지 못하면 러너는 경고만 하고 그 파일 없이 해시를 낸다.
  파일을 옮기거나 지웠으면 목록도 함께 고친다.

해시에 들어가지 않는 것: `eval/summarize.ts`(목표를 계산한다), `eval/selftest.ts`,
`eval/judge-check.ts`, 그리고 `src/harness/` 전체다. `src/harness/`는 재는 대상이므로 넣지 않는다.
제품을 고칠 때마다 승인이 무효가 되면 평가를 쓸 수 없기 때문이다. 그 대신 아래 7절의 주의가 생긴다.

지금 `harness_sha`는 없다. 한 번도 승인하지 않았고, 첫 실제 실행 때 소유자가 승인한다.

## 7. 결과 읽기

결과는 `.claude/hillclimb/socratic/baseline/`에 쌓인다(`results.jsonl`, `errors.jsonl`,
대화별 trace). 리포트는 `.claude/hillclimb/socratic/report.html`이다.

러너는 이미 결과 행이 있는 대화를 건너뛴다. 중단된 실행을 이어 가기 위한 동작이다. 그래서
프롬프트나 정책을 고친 뒤 `npm run eval`을 그대로 다시 돌리면 아무것도 새로 재지 않는다.
고친 뒤의 측정은 새 변형으로 돌리고 기준선과 나란히 읽는다.

```sh
npm run eval -- --variant v1
node eval/summarize.ts .claude/hillclimb/socratic v1
```

읽는 순서:

1. `errors.jsonl`과 요약의 "not scored". 실패한 대화가 있으면 나머지 숫자의 분모가 줄어 있다.
2. `sim_ok`. 가상 학습자가 대본을 벗어난 턴은 그 턴의 `move_acc`를 믿을 수 없다.
3. 행동별 `move_acc`. 전체 평균보다 어느 행동에서 틀리는지가 중요하다.
4. 오경보. 요약은 답한 턴 전체에서의 비율과 페르소나별 `move_acc`를 낸다. `clear_c1`만의 오경보
   숫자는 따로 없으므로 `clear_c1`의 `move_acc`로 읽는다.
5. `draft_clean`과 수리 분포. `guard_pass`가 1.0이어도 `fallback`이 많으면 대화는 뻣뻣하다.
6. 턴당 지연 시간과 대화당 비용.

숫자 하나의 차이는 반복 실행(`--reps 3`)의 흔들림과 비교해서 읽는다.
흔들림보다 작은 개선은 개선이라고 쓰지 않는다.

## 8. 측정 현황

| 항목 | 상태 | 값 |
|---|---|---|
| 자가 점검 | 측정 (2026-12-06, 오프라인) | oracle 1.000, null 0.000, passive 0.500 |
| 판정 모델 점검 | 미측정 | |
| 실제 모델 기준선 (15개 대화) | 미측정 | |
| 대화당 비용, 턴당 지연 | 미측정 | |

실제 실행은 비용이 들고 소유자의 승인이 필요하다. 측정하지 않은 값을 추정해서 채우지 않는다.

## 9. 평가를 바꿀 때

페르소나, 행동, 모션, 지표를 더하는 절차는 `.claude/skills/extend-eval/SKILL.md`에 있다.
어떤 변경이든 대본이 정답지라는 구조와 정책 표의 독립성을 유지한다.

## 10. 평가가 보지 않는 것

숫자가 좋아도 아래는 재지 않은 것이다. 2026-12-07의 검토에서 확인했다.

- **세션의 마무리.** 어댑터가 `maxTurns`를 대본 길이보다 2 크게 두므로 마지막 종합과 닫는 문장
  (`close`)이 나오기 전에 대본이 끝난다. 닫는 문장은 코드 채점도 판정 모델도 보지 않는다. 칭찬이
  나오기 쉬운 줄이고, guards의 어휘 목록 밖의 칭찬은 그대로 말해진다([HARNESS_SPEC.md](HARNESS_SPEC.md) 11절).
- **대본에 없는 수.** 지금의 다섯 대본에서는 관측이 완벽해도 `lock_claim`, `scaffold` 2단계, 세 번째
  회피의 `simplify`, 세 번째 되묻기의 `redirect`가 나오지 않는다.
- **`sim_ok`가 가리는 범위.** 턴 종류가 같은지만 본다. 같은 `answered` 안의 차이는 가리지 못한다.
  `state_vague` 턴에 가상 학습자가 모호한 말 없이 입장을 말해도 `sim_ok`는 참이고, 정책 표는 그 턴에
  `probe_definition`만 인정하므로 하니스가 틀린 것으로 채점된다. 120턴 가운데 6턴이 이 자리에 있다.
- **긴 연속.** 2절에 적은 대로 세 번 이상의 연속은 대본에 없다. 회피 목표는 `evade` 턴에 `redirect`만
  세므로, 긴 연속을 대본에 넣게 되면 목표의 계산(`eval/summarize.ts`)도 함께 고쳐야 한다.
- **실제 사람.** 가상 학습자는 대본을 연기하는 모델이다. 사람이 실제로 어떻게 피하고 막히는지는
  실제 세션 기록으로만 알 수 있다(`.claude/skills/review-session/SKILL.md`).

## 11. 라운드 종료 후 피드백 근거 검사 (무료)

`node --import ./scripts/offline.mjs --test test/feedback-grounding.test.ts`로 실행한다.
`npm test`와 `npm run check`에도 포함된다. 케이스별 기대 동작과 금지 출력은 [HANDOFF.md](HANDOFF.md)에 있다.

`test/feedback-fixtures.ts`에 합성한 영어 발화와 관측 응답을 두고, 기대 단계와 인용은
`test/feedback-grounding.test.ts`에 따로 쓴다. 고정 응답으로 `SparSession`을 실행하고 메모리에 저장한
기록을 다시 열어 `buildReport`와 `coach`를 호출한다. 항목별 근거와 연습 원문, 교정의 원문은 해당 턴의
학습자 전사에서 찾는다. 수정문은 별도 제안으로 남아야 한다. 토론의 항목별 단계와 수준 점검의 답변 구성
단계는 각각 [UX 가이드](UX_GUIDE.md)의 7.2절과 16절에 따라 검증한다.

이 검사는 고정 관측이 주어졌을 때의 처리만 확인한다. 모델이 근거를 알아보는지, 전사에서 부정어가 빠졌는지,
교정이 의미를 보존하는지는 미측정이다. 기존 시험관 평가의 대본과 채점, 호출 수는 바뀌지 않는다.
