# 제품 하니스 명세

`src/harness/`가 지켜야 하는 동작의 기준이다. 코드와 이 문서가 다르면 둘 중 하나가 버그다.
동작을 바꿀 때는 코드, 테스트, 이 문서를 한 변경에 담는다. `npm run verify:harness`가
이 문서의 용어와 기본값이 코드와 어긋나면 실패한다.

"하니스"는 두 가지를 가리킨다. 이 문서는 **제품 하니스**(모델을 둘러싼 런타임)를 다룬다.
에이전트가 이 저장소에서 일하는 방식을 잡아 주는 **개발 하니스**는
[HARNESS_ENGINEERING.md](HARNESS_ENGINEERING.md)에 있다.

## 훈련별 적용 범위 (D-034)

아래 상태 순환은 토론 규칙이다. 웹의 선택 항목은 원장의 선택 필드 `training`에 둔다. 입력 방식과 도움 여부는 턴의 신호로 남긴다.
`follow_up`은 코드가 정한 질문 의도를 전달하는 수다. 대화에서는 경험을 이어 묻고, 역할 연습에서는 제약을 확인하며, 발표에서는 발화 종료 뒤 두 번 묻는다. 수준 점검에서는 도입과 후속 다섯 질문을 고정해 작성기를 건너뛴다.
재질문만 있는 발화는 `clarifying`으로 분류해 회피 이력을 늘리지 않는다. `isClarification`은 다시 들려 달라는 문장과 짧은 표현의 뜻을 묻는 문장을 인식한다. 질문 뒤에 실제 답이 이어지면 전체를 관측기로 보낸다. 일반 훈련은 한 턴을 사용하며 마지막 종합과 종료가 우선한다. 웹의 발표와 수준 점검은 단독 재질문을 제출 전에 인식해 같은 과제를 유지하며 도움으로 표시한다.
발표에서 사용자가 명시적으로 건너뛰거나 제출한 발화가 막힘으로 관측되면 그 턴을 사용하고, 남은 청중 질문은 발표의 요점과 행동을 하나씩 쉽게 묻는다. 첫 발화와 청중 질문 두 번이라는 길이는 유지한다.
대화는 원인·감정·결과에 맞춰 다음에 물을 내용을 고른다. 역할 연습은 방금 제시한 예산·기한·제약·합의에 관한 질문을 우선한다. 이미 고른 의도는 뒤로 미루고 마지막에는 대화를 마무리할 질문을 남긴다. 의도 선택은 코드가 담당한다. 고정 질문을 바탕으로 작성기가 문맥에 맞는 표현을 고른다.
도입도 길이와 발화 규칙을 검사한다. 토론에서는 모션이 대신 들어간 주장을 학습자에게 귀속하지 않으며, 마지막 종합 직전의 중복 종합은 한계 질문으로 바꾼다. 실제로 얼마나 자연스러운지는 미측정이다.

무료 자가 점검은 `node --import ./scripts/offline.mjs --test test/learning-core.test.ts`로 실행한다. `npm run check`에도 포함된다. 대화의 사건 정정, 역할 연습의 기한 변경과 예산, 발표 시간과 청중 질문, 토론의 회피와 반복, 수준 점검의 여섯 과제를 각각 별도 대본으로 끝까지 확인한다. 각 질문의 기대 동작은 대본에 직접 적어 두며 실제 모델의 평가와 구분한다.

## 1. 한 턴의 파이프라인

```
학습자 발화 ─> observe (모델)  사실만 보고한다: 답했는가, 막혔는가, 모호한 말, 모순
            ─> reduce  (코드)  사실과 원장으로 다음 수(Move)를 고른다
            ─> write   (모델)  그 수 하나를 질문 한 문장으로 쓴다
            ─> guards  (코드)  규칙 검사. 코드로 고침 -> 모델 재작성 1회 -> 고정 문장
            ─> 시험관 발화
```

| 단계 | 파일 | 하는 일 | 하지 않는 일 |
|---|---|---|---|
| observe | `src/harness/prompts.ts`, `src/harness/brain.ts` | 학습자 턴을 `Observation`으로 보고 | 다음에 무엇을 할지 정하지 않는다 |
| reduce | `src/harness/reducer.ts` | `(Ledger, Observation) -> (Ledger, Move)` | 모델 호출, I/O, 시간, 난수 |
| write | `src/harness/prompts.ts`, `src/harness/brain.ts` | 정해진 수를 문장으로 옮김 | 다른 수를 고르지 않는다 |
| guards | `src/harness/guards.ts` | 문장이 규칙을 지키는지 검사하고 고침 | 모델 호출 |
| 조립 | `src/harness/engine.ts` | 위 넷을 한 턴으로 묶고 `TurnLog`를 남김 | 전송 수단(터미널, 음성)을 알지 못한다 |

이렇게 나눈 이유는 두 가지다. 첫째, 언제 다시 묻고 언제 넘어갈지를 프롬프트가 아닌 코드가
정하면 전이 하나하나를 단위 테스트로 고정할 수 있고, 프롬프트를 고쳐도 정책이 흔들리지
않는다. 둘째, 말해지는 문장을 코드가 마지막으로 검사하면 "칭찬하지 않는다"가 부탁이 아니라
보장이 된다.

## 2. 상태 (State)

한 사이클은 다섯 단계를 순서대로 지나고, 종합이 끝나면 지금의 입장으로 다음 사이클을 시작한다.

| State | 무엇을 하는 단계인가 | 이 단계의 수 |
|---|---|---|
| `CLAIM_LOCK` | 방어할 입장을 한 문장으로 고정 | `lock_claim` |
| `DEFINITION_PROBE` | 논증을 떠받치는 모호한 말의 뜻을 묻는다 | `probe_definition` |
| `ASSUMPTION_DRILL` | 근거와 메커니즘을 요구한다 | `drill_assumption` |
| `STRESS_TEST` | 반례와 모순으로 입장을 시험한다 | `stress_counterexample`, `stress_contradiction` |
| `SYNTHESIS` | 지금의 입장을 두 문장으로 다시 말하게 한다 | `request_synthesis` |
| `DONE` | 세션 종료 | `close` |

```mermaid
stateDiagram-v2
  [*] --> CLAIM_LOCK
  CLAIM_LOCK --> DEFINITION_PROBE: 입장이 섰거나 시도 한도 소진
  DEFINITION_PROBE --> ASSUMPTION_DRILL: 물을 말이 없거나 한도 소진
  ASSUMPTION_DRILL --> STRESS_TEST: 구체적 근거가 나왔거나 한도 소진
  STRESS_TEST --> SYNTHESIS: 입장을 고치거나 물러섬, 또는 한도 소진
  SYNTHESIS --> DEFINITION_PROBE: 다음 사이클
  SYNTHESIS --> DONE: 마지막 종합 뒤
```

그림은 평범한 답이 이어질 때의 순서다. 두 가지가 이 순서를 건너뛴다(6절).

- 모순이 잡혔거나 같은 주장을 두 번 연달아 되풀이하면, 입장이 서 있는 한 어느 단계에서든
  `STRESS_TEST`로 간다. 그 사이클에서는 건너뛴 단계(정의, 근거)를 지나지 않는다.
- `maxTurns - 1`번째 턴에는 어느 단계에서든 `SYNTHESIS`로 가서 마지막 종합을 묻는다.

끼어들기(`redirect`, `deflect`, `simplify`, `scaffold`)는 상태를 바꾸지 않는다. 턴이 질문에
답하지 않았으므로 사이클은 그 자리에 머문다.

## 3. 관측과 턴 종류

관측기는 `src/harness/observation.ts`의 `ObservationSchema` 필드를 채운다.

| 필드 | 값 | reducer가 쓰는 곳 |
|---|---|---|
| `summary` | 한 문장 | 원장 `notes`. 관측기가 학습자에 대해 쓴 문장이므로 thesis나 주장으로 쓰지 않는다 |
| `addresses_question` | `yes` `partly` `no` | `no`이면 회피 |
| `engagement` | `engaged` `stuck` | `stuck`이면 막힘 |
| `asks_examiner_opinion` | boolean | 답변을 대신해 시험관의 의견이나 답을 요구했는지 |
| `repeats_without_new_support` | boolean | 반복 |
| `stance` | `none` `states` `holds` `revises` `concedes` | thesis 변경 허용, 스트레스 테스트 종료 |
| `thesis` | 문장 또는 null | 원장 `thesis` |
| `support` | `none` `anecdote` `concrete` | 근거 드릴 종료 조건 |
| `vague_terms` | 최대 3개 | `vagueQueue` |
| `resolved_terms` | `{term, meaning}` | `definitions`, 큐에서 제거 |
| `new_claims` | 최대 2개 | `claims` |
| `contradiction` | `{claim_id, why}` 또는 null | `contradictions` |

한 턴은 턴 종류(TurnKind) 하나로 분류한다. 위에서부터 먼저 맞는 것이 이긴다.

| 순서 | TurnKind | 조건 |
|---|---|---|
| 1 | `stuck` | `engagement`가 `stuck` |
| 2 | `asked_back` | `asks_examiner_opinion`이 true이고 아래의 혼합 답변에 해당하지 않음 |
| 3 | `evaded` | `addresses_question`이 `no` |
| 4 | `repeated` | `repeats_without_new_support`가 true이고 상태가 `CLAIM_LOCK`이 아님 |
| 5 | `answered` | 그 밖의 모든 턴. 약하거나 틀린 답도 답이다 |

혼합 답변은 입장이나 사례를 말한 뒤 “Do you agree?”를 덧붙인 경우다. 질문에 답한 부분이 있고(`yes` 또는 `partly`), 입장 문장·근거·새 주장·정의가 하나라도 관측됐으면 의견 요청 표시가 함께 와도 `answered`로 읽고 근거를 보존한다. 시험관은 자기 의견을 말하지 않는다. 막힘이 관측되면 표의 1번이 우선이다.

관측기 프롬프트는 애매할 때 학습자에게 덜 불리한 쪽을 고르게 한다(`no`보다 `yes`, `stuck`보다
`engaged`, 모순보다 null). 답한 사람을 회피했다고 몰아세우는 비용이 회피 하나를 놓치는 비용보다
크기 때문이다.

빈 턴(말 없음)은 관측기를 부르지 않고 `stuck`으로 처리한다. 음성 계층은 침묵을 빈 턴으로 보고한다.
빈 턴은 대화록과 `TurnLog`의 `userText`에 `(said nothing)`이라는 글자(`SILENT_TURN`)로 남고,
`TurnLog`의 `silent`가 true다. 이 글자는 하니스의 표시이지 학습자의 말이 아니다. 빈 턴인지는 글자가
아니라 `silent`로 가린다. 학습자가 같은 글자를 직접 쳤다면 그것은 말이다. 말의 집계는 빈 턴을 세지
않는다(8절).

## 4. 원장 (Ledger)

원장은 하니스가 논증에 대해 기억하는 전부다. 작은 텍스트이고, 그 가운데 thesis와 주장과 정의와
걸려 있는 질문이 프롬프트에 다시 들어가므로(9절) 음성 모델이 자기 오디오 문맥을 자르거나 엔진이
바뀌어도 살아남는다.

원장의 글은 학습자가 한 말 그대로가 아니다. thesis, 주장, 정의의 뜻, 턴 요약, 모순의 이유는
관측기가 학습자의 어휘로 옮겨 적은 문장이다. 발화의 원본은 대화록(`transcript`)과 턴 기록에 있다.

대화·역할 연습·발표에서는 선택 필드 `dialogue`에 그 라운드에서만 참조할 인용과 질문 의도를 둔다. 토론 이외의 모드에서는 토론의 주장·모순·정의 목록을 쌓지 않는다.

- `details`는 발화자, 턴 번호, 주제와 원문 인용을 묶는다. 학습자의 경우 관측에 성공한 직접 답변에서만 고른다. 침묵, 재질문, 불확실한 받아쓰기(`transcriptUncertain`), 관측 실패는 인용 후보에서 제외한다. 최근 대화 네 줄은 그대로 전달한다.
- 발화 앞 여섯 문장에서 180자 이내의 짧은 진술을 찾는다. 대화의 사건과 결과, 발표 첫 턴의 요점, 역할 연습의 예산·기한·제약·합의를 구분한다. 같은 발화자의 같은 항목이 갱신되면 앞선 인용을 교체한다. 대화의 사건은 첫 진술을 유지하고 명시적 정정 표현이 있으면 바꾼다. 역할극 상대의 조건은 발화 검사를 마친 실제 문장에서 자신의 조건을 밝힌 부분만 별도로 기록한다. 질문과 상대 발화의 인용은 조건으로 채택하지 않는다. 짧은 구절과 영어 표지어에 기대므로 문맥에 따라 누락이나 오분류가 있을 수 있다.
- `prompts`에 선택한 고정 질문을 남겨 같은 의도의 재선택을 줄인다. 정해진 여섯 과제의 수준 점검은 이 기록을 쓰지 않는다.
- 웹 대역은 확인한 원문 중 정해진 낱말·짧은 구절·금액·요일만 고정 문구에 넣고 검사한다. 알 수 없는 예산과 일정을 지어내지 않는다. D-040의 네 가지 실무 상황에서는 주제와 상대역이 모두 일치할 때만 미리 작성한 해당 상대의 조건을 쓸 수 있다. 예산·기한 질문에 해당 조건이 아직 없을 때만 기존 후속 질문 앞에 한 문장을 붙이고 전체 발화 검사를 통과해야 한다. 대역의 반응은 실력 측정에 쓰지 않는다.

턴을 받아들이는 규칙(`absorb`):

- `notes`와 연속 횟수 카운터는 항상 갱신한다. 한 턴은 한 종류이므로 다른 종류의 연속 횟수는 0이 된다.
- 모순은 회피한 턴에서 나온 것도 기록한다. 단, 원장에 있는 주장 id를 가리킬 때만, 주장 하나당 한 번만.
- 내용(thesis, 주장, 정의, 모호한 말, 근거)은 `answered`와 `repeated` 턴에서만 받아들인다.
  회피한 턴의 내용을 넣으면 원장이 오염된다.
- thesis는 아직 없거나 `stance`가 `revises` 또는 `concedes`일 때만 바뀐다. 바뀐 thesis는 주장
  목록에도 들어가고, 이전 thesis는 주장으로 남는다. 모션이 thesis 자리를 대신하고 있을 때(6절)는
  학습자가 처음 말한 thesis가 `stance`와 상관없이 그 자리를 차지한다.
- `thesisHistory`의 항목마다 `from`이 있다. 학습자가 말한 것은 `learner`, 입장을 끝내 말하지 않아
  모션이 대신 선 것은 `motion`이다. `motion`인 항목은 학습자의 말이 아니므로 주장 목록에 넣지 않는다.
- 새 주장은 턴당 2개까지, 모호한 말은 턴당 3개까지 받고 큐는 6개를 넘지 않는다.
- 뜻이 정해진 말은 큐에서 빠진다. `support`는 사이클 안에서 본 가장 좋은 것을 유지한다.

`weakPoints`는 학습자가 그 시점까지 하지 못한 일의 목록이고 세션 리포트의 재료다. 항목(`WeakPoint`)은
종류(`kind`), 문구(`note`), 기록된 턴(`turn`), 대상 낱말(`term`), 대상 질문(`question`), 닫힌 턴
(`resolvedTurn`)을 가진다. 항목은 지워지지 않는다. 학습자가 뒤에 그 일을 하면 `resolvedTurn`에 그 턴이
적히고, 그때까지 null인 항목이 라운드가 끝날 때까지 열려 있던 것이다. 같은 문구의 열린 항목은 하나만
둔다. 닫힌 뒤에 같은 일이 다시 생기면 새 항목이 된다.

| `kind` | 코드가 쓰는 문구 | 기록되는 때 | 닫히는 때 |
|---|---|---|---|
| `no_claim` | `never committed to a one-sentence position` | 입장 고정 시도를 다 쓰고도 thesis가 없을 때 | 학습자가 thesis를 말한 턴 |
| `undefined_term` | `never defined "<term>"` | 정의 단계를 떠날 때, 물었는데 아직 뜻이 정해지지 않은 말마다. `term`에 그 말 | 그 말의 뜻이 정해진 턴 |
| `no_support` | `offered no concrete support for the position` | 근거 단계를 떠날 때 그 사이클의 근거가 `concrete`가 아니면 | 근거가 `concrete`인 턴 |
| `restated` | `restates the claim instead of supporting it` | 같은 주장을 두 번 연달아 되풀이했을 때 | 닫히지 않는다 |
| `unanswered` | `could not answer: <question>` | 다섯 번 연달아 막혔을 때. `question`에 그 질문 | 닫히지 않는다 |

닫는 것도 내용을 받아들이는 턴(`answered`, `repeated`)에서만 한다. 회피한 턴에서 나온 정의나 근거는
아무것도 닫지 않는다.

`unanswered`의 `<question>`은 끼어들기가 아닌 수가 마지막으로 던진 질문(`asked`)이다. 탐침의 질문일
때가 많지만 여는 문장과 `lock_claim`의 질문도 여기에 든다. 여는 문장에서 다섯 번 막히면 모션을 읽어 준
그 여는 문장 전체가 기록된다. 끼어들기 넷은 `asked`를 바꾸지 않는다. 그 가운데 막힌 학습자를 돕는
문장(`simplify`, `scaffold`)은 `pending`을 바꾸고, 되묻는 문장(`redirect`, `deflect`)은 `pending`도
그대로 둔다. 그래서 근거 질문에서 다섯 번 막히면 기록되는 것은 그 근거 질문이지 마지막 스캐폴드 문장이
아니다. `close`는 둘 다 비운다. `asked`가 비어 있으면(여는 문장 없이 `step`만 돌린 경우) `pending`을
대신 적는다. `SparSession`은 항상 여는 문장으로 시작하므로 이 경로에 닿지 않는다.

정의 질문에서 다섯 번 막히면 같은 턴에 `unanswered`(그 질문)와 `undefined_term`(그 말)이 함께 기록된다.
한 가지 일이 두 항목이 되므로, 하나를 고르는 화면은 이것을 알고 골라야 한다.

모순이나 되풀이로 `STRESS_TEST`로 건너뛴 사이클에서는 정의와 근거의 두 문구가 기록되지 않는다.

## 5. 수 (Move)

| Move | 필드 | 뜻 |
|---|---|---|
| `open` | | 모션을 제시하고 입장을 묻는다. 고정 문장, 모델 호출 없음 |
| `lock_claim` | `attempt` | 방어할 입장 하나를 한 문장으로 요구 |
| `probe_definition` | `term` | 그 말을 어떤 뜻으로 썼는지 묻는다 |
| `follow_up` | `prompt` | 대화·역할 연습·발표·수준 점검의 다음 질문 |
| `drill_assumption` | `attempt` | 근거를 요구. 2회차는 이름이나 숫자가 있는 사례 하나 |
| `stress_counterexample` | `attempt` | 반례를 들이댄다. 2회차 이후는 극단 사례 |
| `stress_contradiction` | `earlier`, `now` | 양립할 수 없는 두 말을 나란히 놓고 어느 쪽을 지킬지 묻는다. `earlier`는 원장의 그 주장, `now`는 관측기가 적은 충돌의 이유다 |
| `request_synthesis` | `final` | 지금의 입장을 두 문장, 결론 먼저 |
| `redirect` | `cause`, `pending` | 답하지 않았음을 짧게 말하고 같은 질문을 다시 |
| `deflect` | `pending` | 시험관의 의견 요청을 거절하고 질문을 돌려준다 |
| `simplify` | `pending` | 같은 질문을 더 작고 구체적으로 |
| `scaffold` | `level`, `pending` | 1단계는 둘 중 하나 고르기, 2단계는 문장 첫머리 주기 |
| `close` | | 끝났음을 한 문장으로. 질문 없음, 평가 없음 |

앞의 일곱은 사이클을 앞으로 미는 수다. `open`과 `lock_claim`은 입장을 세우고, 나머지 다섯이 선
입장을 파고드는 탐침이다. `redirect` `deflect` `simplify` `scaffold`는 끼어들기(`INTERRUPTS`)다.

`redirect`와 `deflect`는 걸려 있던 질문(`pending`)을 유지한다. `simplify`와 `scaffold`의 문장은
새로 걸려 있는 질문이 된다. 그래서 그 뒤의 끼어들기는 원래 질문이 아니라 줄인 질문을 다시 묻는다.
약점 기록은 원래 질문(`asked`)을 가리킨다(4절). `scaffold`는 재료를 건네도 되는 유일한 수이며, 어느 쪽이 더 나은지 암시하지 않는다.

## 6. 다음 수를 고르는 규칙

위에서부터 먼저 맞는 규칙을 쓴다.

| 순서 | 조건 | 결과 |
|---|---|---|
| 1 | 상태가 `DONE`, 마지막 종합을 이미 물었음, 또는 `turn >= maxTurns` | `close`, 상태 `DONE` |
| 2 | `turn == maxTurns - 1` | `request_synthesis` (`final: true`), 상태 `SYNTHESIS` |
| 3 | 막힘 연속 1회 | `simplify` |
| 3 | 막힘 연속 2회 | `scaffold` 1단계 |
| 3 | 막힘 연속 3~4회 | `scaffold` 2단계 |
| 3 | 막힘 연속 5회 | 약점으로 기록하고 그 질문을 내려놓는다. 사이클 진행. 연속 횟수는 0으로 돌아간다 |
| 4 | 되묻기 연속 1~2회 | `deflect` |
| 4 | 되묻기 연속 3회 이상 | `redirect` (`cause: evasion`) |
| 5 | 회피 연속 1~2회 | `redirect` (`cause: evasion`) |
| 5 | 회피 연속 3회 | `simplify`. 질문이 닿지 않는 것이므로 반복하지 않고 줄인다. 연속 횟수는 0으로 돌아간다 |
| 6 | 반복 연속 1회 | `redirect` (`cause: repetition`) |
| 6 | 반복 연속 2회 | 약점으로 기록. thesis가 있으면 `STRESS_TEST`로 가서 `stress_counterexample`. 연속 횟수는 0으로 돌아간다 |
| 7 | 아직 꺼내지 않은 모순이 있고 thesis가 있음 | `stress_contradiction`, 상태 `STRESS_TEST` |
| 8 | 그 밖 | 사이클 진행 (아래) |

사다리는 끝에서 되감긴다. 막힘, 회피, 반복은 마지막 칸에서 연속 횟수를 0으로 돌리므로, 같은 종류의
턴이 더 이어지면 첫 칸부터 다시 탄다. 여섯 번째 막힘은 다시 `simplify`, 네 번째 회피는 다시
`redirect`다. 되묻기만 되감기지 않아서 세 번째부터는 계속 `redirect`다. 평가의 정책 표는 긴 연속에서
이와 다르게 적혀 있고, 어느 쪽이 제품의 정책인지는 정해지지 않았다([DECISIONS.md](DECISIONS.md) D-022).

세션 예산이 먼저다. 어떤 상태에 있든 세션은 종합 질문으로 끝난다. `maxTurns`가 1 이하일 때만 종합 없이 닫는다.

`maxStress`는 사이클이 스스로 고르는 `stress_counterexample`의 한도다. 모순(7번)과 반복 2회(6번)로
나가는 스트레스 수는 한도를 보지 않고 나가며, 사이클의 스트레스 횟수에는 들어간다.

회피한 턴에서 잡힌 모순은 그 턴에 꺼내지 않는다. 끼어들기가 먼저이므로, 그 뒤 7번 규칙에 처음 닿는
턴(보통 다음에 답한 턴)에 꺼낸다.

사이클 진행:

- `CLAIM_LOCK`: thesis가 없고 시도가 `maxLockAttempts` 미만이면 `lock_claim`. 한도를 쓰고도 없으면
  모션 문장을 thesis 자리에 세우고(`thesisHistory`에 `from: motion`) 약점을 기록한 뒤
  `DEFINITION_PROBE`로 간다. 드릴은 모션을 겨누고 이어진다. 관측기의 요약은 thesis로 쓰지 않는다.
  학습자가 하지 않은 말을 학습자의 주장으로 삼게 되기 때문이다. 모션은 주장 목록에 넣지 않는다.
- `DEFINITION_PROBE`: 아직 묻지 않은 모호한 말이 있고 `maxProbes` 미만이면 `probe_definition`.
  아니면 `ASSUMPTION_DRILL`로 간다.
- `ASSUMPTION_DRILL`: 근거가 `concrete`가 아니고 `maxDrills` 미만이면 `drill_assumption`.
  아니면 `STRESS_TEST`로 간다.
- `STRESS_TEST`: 학습자가 입장을 고치거나 물러서면 `SYNTHESIS`로 간다. 아니고 `maxStress` 미만이면
  `stress_counterexample`, 한도를 썼으면 `SYNTHESIS`로 간다.
- `SYNTHESIS`: `request_synthesis`. 답이 오면 사이클 카운터를 0으로 돌리고 `DEFINITION_PROBE`부터 다시.

## 7. 발화 규칙 (guards)

시험관의 한 줄이 지켜야 하는 것:

1. 질문 하나. 물음표는 하나이고 문장의 끝에 온다.
2. `maxWords` 단어 이하.
3. 학습자의 답에 대한 판정이 없다. 칭찬, 동의, 감사, 안심시키는 말 모두 해당한다.
4. 시험관 자신의 의견이 없다.
5. 소리 내어 읽을 수 없는 기호, 서식, 이모지가 없다.
6. `close`는 반대로 질문이 없어야 한다.

칭찬을 막는 이유는 승인이 긴장을 풀기 때문이다. 방금 한 답이 충분했는지 알 수 없어야 드릴이 된다.

이 여섯은 규칙이고, 아래 표는 그 가운데 코드가 실제로 검사하는 범위다. 둘은 같지 않다. 3번과 4번은
어휘 목록으로만 보므로 목록 밖의 표현은 통과한다(아래 "검사의 예외와 세부", 11절).

| ViolationCode | 조건 |
|---|---|
| `empty` | 단어가 없다 |
| `too_long` | `maxWords` 초과 |
| `no_question` | 물음표가 없다 (`close` 제외) |
| `multi_question` | 물음표가 둘 이상 |
| `not_final_question` | 질문 뒤에 말이 이어진다 |
| `question_in_close` | `close`인데 질문이 있다 |
| `praise` | 문장이나 절의 첫머리에 온 판정어와 칭찬구, 문장 안의 승인 표현, 안심시키는 말 |
| `opinion` | "I think", "in my view" 같은 자기 의견 표지 (`deflect` 제외) |
| `markup` | `*` `#` 백틱 `~`, 목록 기호, 이모지 |

검사의 예외와 세부:

- 따옴표 안의 말은 학습자의 말을 되돌려 준 것이므로 칭찬과 의견 검사에서 뺀다.
- "If that's true, ..."처럼 가정이나 학습자의 주장을 옮긴 절은 칭찬으로 보지 않는다.
- "Good for whom?"처럼 판정어 뒤에 구두점이 없으면 판정이 아니다.
- 한 낱말 판정어("Right.", "Good.", "Exactly.")는 문장의 첫머리에 있을 때만 잡는다. 문장 안에서는
  나열의 낱말일 수 있어서다("Is it good, fair, or cheap?").
- 칭찬구("good point", "nice job")와 두 낱말 이상의 판정어("well done", "thanks", "I see", "got it")는
  절의 첫머리에서도 잡는다. 절은 쉼표, 쌍반점, 쌍점, 줄표로 나뉜다. "That is time, good work today."가
  여기에 걸린다. 문장 안의 절에서는 "a good one"이나 "good work"가 시험관이 묻고 있는 나열의 한 항목일
  때가 많다("..., a good one and a bad one: which ...?"). 그래서 뒤쪽 절의 칭찬구는 판정의 모양일 때만
  잡는다: 학습자의 턴만 될 수 있는 것을 가리킬 때("good point", "good answer". 뒤에 but이나 so가 와도
  잡는다), "that was"나 "it is"가 앞에 올 때, 서술문을 끝낼 때("nice job."), 그 자리를 두고 말할 때
  ("good work today"). and로 이은 나열과 쉼표 사이의 항목("good work, fair pay, or ...")은 통과한다.
  값: 나열의 항목이 "a good answer"처럼 턴을 가리키는 낱말이면 여전히 잘못 걸린다.
- "Okay", "Alright", "So", "Well", "Hmm" 같은 군말은 판정으로 보지 않는다. "Okay. What is your
  evidence?"는 통과한다. 화면 문구에서는 같은 말을 금지하고 있어 기준이 갈린다(D-023).
- 안심시키는 말("Take your time.", "No rush, ...", "Don't worry ...", "It's okay to guess.", "You're
  doing fine.", "That's a tough one.")은 절의 첫머리에 있을 때 `praise`로 잡는다. 같은 낱말이 주제를
  묻는 질문 안에 있으면 통과한다("Is there no rush to hire?", "Managers don't worry about that; why?").
  "whenever you're ready"는 자리와 상관없이 잡는다. 뒤에 to나 for가 오면 주제에 대한 말이므로
  통과한다("Whenever you are ready to hire, ..."). 학습자의 말을 되돌려 주는 절은 안심이 아니다. 사실로
  서술한 꼴("there is no pressure", "it is okay to ...")은 so 뒤에서는 잡지 않고("So there is no
  pressure, then who ships?"), 옆 절이 "you said"처럼 출처를 밝히면 잡지 않는다("It is okay to charge
  more, you said; ..."). "Do not rush to the conclusion"은 논증에 대한 지시라 통과하고 "Don't rush."는
  잡는다. 위반의 설명은 판정과 다르게 적힌다(`reassures the learner`). 재작성 요청에 그 설명이 들어간다.
- 칭찬만 있는 문장처럼 안심시키는 말만 있는 문장도 코드로 지운다. 질문이 든 문장 안의 안심시키는
  말("No rush, what is your evidence?")은 코드로 고치지 않고 모델에 다시 쓰게 한다.
- `deflect`는 내놓지 않는 의견을 언급해야 하므로("My view is not the subject here.") 의견 검사를 하지
  않는다. 그래서 이 수에서는 실제 의견이 섞여도 코드가 잡지 못한다.
- 여는 문장도 `check`를 거친다. 웹에서는 평서문 한 개, 최대 14단어와 160자, 모션을 넣은 전체 문장의 발화 규칙을 검사한다. 기본 틀이 검사에 걸리면 `Where do you stand on the motion shown here?`를 사용한다.

칭찬 어휘 목록은 그물이지 증명이 아니다. 흔한 표현을 잡고 의심스러우면 거부한다.
목록이 놓친 것은 평가의 판정 모델이 잰다([EVAL_GUIDE.md](EVAL_GUIDE.md)).

규칙을 어긴 초안의 처리 순서와 그 결과로 `TurnLog`에 남는 RepairKind:

| RepairKind | 무엇을 했나 |
|---|---|
| `none` | 초안이 그대로 통과. `guards: false`로 검사를 끈 실행에서는 위반이 있어도 `none`이다 |
| `deterministic` | 코드로 고침: 첫머리 판정어 제거, 칭찬만 있는 문장 삭제, 첫 질문 뒤 잘라내기 |
| `rewrite` | 거부 사유를 붙여 모델에 한 번 다시 쓰게 함. 다시 쓴 문장을 코드로 한 번 더 고친 경우도 여기에 든다 |
| `fallback` | 그 수의 고정 문장으로 대체. 작성 호출 자체가 실패했을 때도 같고, 이때 초안은 비어 있으며 초안의 위반은 `empty`로 남는다 |

고정 문장은 `fallbackLine`에 있다. 그래서 시험관은 침묵하지도, 거부된 문장을 말하지도 않는다.
토론의 대체 문장은 미리 검증한 문구를 사용한다. 수준 점검의 고정 문장은 실행 시에도 검사한다. 기본 한도(25단어)에서 모든 고정 문장이
`check`를 통과한다는 것을 `test/guards.test.ts`가 확인한다. 가장 긴 고정 문장이 20단어이므로
`maxWords`를 20 아래로 내리면 고정 문장이 한도를 넘은 채 말해진다.

| Move | 고정 문장 |
|---|---|
| `open` | `Here is the motion: <motion>. Where do you stand, in one sentence?` |
| `lock_claim` | `What is the one claim you are prepared to defend here?` |
| `probe_definition` | `What exactly do you mean by "<term>"?` |
| `follow_up` | 훈련 모드별 고정 질문. 예시는 `What happened next?`다. |
| `drill_assumption` | 입장 미확정 `What evidence would help you decide whether the motion holds?` / 1회차 `What evidence makes you confident in that claim?` / 2회차 `What is one specific case, with a name or a number, that shows it?` |
| `stress_counterexample` | 입장 미확정 `When might the motion fail?` / 마지막 종합 직전 `Where would you draw the limit of that argument?` / 기본 `What is the strongest case against your claim, and why does your claim survive it?` |
| `stress_contradiction` | `Earlier you said "<earlier>". How does that fit with what you just said?` |
| `request_synthesis` | `What is your position now, in two sentences, conclusion first?` |
| `redirect` | `That did not answer the question. <pending>` / `You repeated your claim. <pending>` |
| `deflect` | `My view is not the subject here. <pending>` |
| `simplify` | `Try a smaller version: what is one thing you are sure of here?` |
| `scaffold` | 1단계 `Which matters more to your position: what it costs, or who it affects?` / 2단계 `Can you finish this sentence: "The main reason is..."?` |
| `close` | `That is time. We stop here.` |

걸려 있던 질문이 앞의 말과 합쳐 한도를 넘거나, 물음표가 하나가 아니거나, 물음표로 끝나지 않으면
`<pending>` 자리에 `What is your answer to the question I asked?`가 들어간다.

`stress_contradiction`의 고정 문장은 "what you just said"라고 말하지만, 회피한 턴에서 잡힌 모순은
한 턴 뒤에 꺼내므로 그 말이 방금 한 말이 아닐 수 있다(11절).

## 8. 세션 (engine)

`SparSession`은 전송 수단을 모른다. 텍스트를 받고 시험관의 한 줄을 돌려줄 뿐이어서
터미널, 음성, 평가가 같은 세션 로직을 쓴다.

- `open()`은 고정된 여는 문장을 돌려준다. 모델 호출이 없다.
- `respond(userText, signals)`는 한 턴을 처리한다. `signals`(`silenceMs`, `speechMs`)는 전달
  지표용으로 기록만 하고 수를 바꾸지 않는다.
- 모델에 넘기는 최근 대화는 최대 네 줄이다. 이보다 앞선 주제와 제약은 원장이 나른다.
- 세션 상태는 문장이 확정된 뒤에만 바뀐다. API 오류가 나면 예외를 던지고 세션은 그대로이므로
  같은 턴을 다시 보낼 수 있다.
- `LlmFailure`는 호출이 돌아왔지만 쓸 수 없는 응답이라는 뜻이다(`src/harness/failure.ts`): 거절
  (`refusal`: 안전 필터나 프롬프트 차단으로 멈췄거나, 글 없이 `OTHER`로 멈춘 응답), 출력 한도
  (`maxOutputTokens`, 생각 포함)에서 잘린 글(`truncated`), 글이 없는 응답(`empty`), JSON이 아니거나 스키마와
  맞지 않는 구조화 출력(`unparsed`). 실패에는 그 호출의 모델과 토큰이 함께 남는다. 이 파일은 SDK를
  불러오지 않으므로 세션은 SDK 없이 돌아간다([ARCHITECTURE.md](ARCHITECTURE.md) 3절).
- 관측 호출이 `LlmFailure`로 실패하면 `resilient`가 켜진 경우에만 중립 관측으로 계속한다. 기본값은
  꺼짐이고 CLI(`src/cli/spar.ts`)가 켠다. 평가에서는 꺼 두어 실패가 조용한 통과로 숨지 않게 한다.
  중립 관측으로 넘어간 턴은 `TurnLog`에 `observerFailed`로 남고 턴 종류는 `answered`가 된다.
- 구조화 출력은 `src/harness/llm.ts`의 `structuredResult`가 읽는다. 멈춘 이유를 먼저 보고 글을 나중에
  읽으므로, 토큰 한도에서 잘린 JSON은 `truncated`이고 끝까지 왔는데 읽히지 않는 글은 `unparsed`다.
  요청 자체가 실패한 경우(자격 증명, 네트워크, API 오류)는 SDK의 오류 그대로 올라가고 `LlmFailure`가
  되지 않는다.
- 작성 호출이 `LlmFailure`로 실패하면 고정 문장을 쓴다. 평가에서도 같다.
- guards는 `guards: false`일 때만 꺼지고, 이는 작성 프롬프트의 맨 성능을 재는 실험에서만 쓴다.

턴마다 `TurnLog`가 남는다: 턴 번호, 전후 상태, 학습자 발화, 빈 턴인지(`silent`), 턴 종류(`kind`),
`signals`, 관측, `observerFailed`, 수, 초안과 최종 문장, 초안의 위반, RepairKind, 단계별 소요 시간,
호출별 모델과 토큰. 초안은 `tidy`로 한 줄로 다듬은 문장이다. `kind`는 `turnKind(observation,
stateBefore)`의 값이고 여는 문장에서는 null이다. 관측이 실패해 중립 관측으로 넘어간 턴의 `kind`는
`answered`이므로, 읽지 못한 턴은 `observerFailed`로 가린다. 평가는 이 기록으로 채점하고 CLI의
`--debug`가 이것을 보여 준다. UI의 디버그 화면도 같은 기록을 쓴다.

말의 집계(`src/harness/stats.ts`)는 모델 없이 학습자의 말에서 센다.

- `speechMarks(text)`는 한 턴에서 말버릇 목록에 걸린 구절을 위치(`start`, `end`), 종류(`crutch`,
  `hedge`, `vague`), 구절과 함께 말한 순서대로 돌려준다. 한 자리의 글자는 한 구절에만 속하고, 겹치면
  긴 구절이 이긴다. "or something"은 `crutch` 하나이고 그 안의 "something"을 따로 세지 않는다.
- `speechStats(turns)`는 그 표시를 턴별로 세어 합친다. 턴마다 글자열 하나를 받고, 빈 턴은 빈 글자열로
  받는다(`sessionRecord`가 `TurnLog`의 `silent`를 보고 그렇게 넘긴다). 빈 턴은 `silentTurns`에만 들어가고 단어 수와
  말버릇 수에 들어가지 않는다. `wordsPerTurn`은 말이 있는 턴으로 나눈 값이다.

끝난 라운드는 `src/harness/record.ts`의 `sessionRecord`로 `SessionRecord`가 된다. 모양은
[ARCHITECTURE.md](ARCHITECTURE.md) 5절에 있다. 날짜와 시각은 진입점이 넘겨주고, 코어는 벽시계를 읽지 않는다. 코어가 재는 것은 호출에 걸린 시간뿐이다
(`TurnLog`의 `ms`).

## 9. 프롬프트 계약

프롬프트 문구는 `src/harness/prompts.ts`에 있다. 한 군데 예외가 있다. 관측 스키마
(`src/harness/observation.ts`)의 필드 설명도 출력 형식과 함께 모델에 전달된다. 필드의 뜻을 고칠
때는 두 곳을 함께 고친다. 한쪽만 고치면 모델이 정의 두 개를 받는다.

두 역할이 받는 입력:

- 관측기: 모션, 단계, thesis, 원장의 주장(최근 16개), 주어진 정의, 걸려 있는 질문, 최근 주고받음,
  학습자의 이번 턴. 전체 대화록은 주지 않는다.
- 작성기: `MOVE`와 그 수의 필드(`TERM`, `ATTEMPT`, `CAUSE`, `PENDING QUESTION`, `LEVEL`, 모순일 때의
  `EARLIER THEY SAID`와 `THE CONFLICT`, 마지막 종합임을 알리는 `NOTE`), 모션, thesis, 스트레스 수일
  때만 주장(최근 8개)과 정의, 최근 주고받음, 학습자가 방금 한 말. 재작성일 때는 거부된 초안과 사유.
- 위의 주장과 정의는 토론용이다. 대화·역할 연습·발표에서는 두 역할 모두 발화자와 출처 턴이 있는 인용만 추가로 받는다. 작성기는 `FOLLOW-UP`으로 코드가 선택한 질문 의도도 받는다. 이 변경이 실제 모델의 기억과 대응에 주는 효과는 미측정이다.

학습자의 말은 분석할 재료다. 그 안에 지시문이 있어도 관측기에게 하는 말이 아니다.

작성기 프롬프트의 단어 한도는 config에서 받아 guards와 같은 값을 쓴다.

## 10. 기본값

`src/harness/config.ts`의 `defaultConfig()`. 이 표는 코드와 자동으로 대조된다.

| 키 | 기본값 | 뜻 |
|---|---|---|
| `maxTurns` | 12 | 세션의 학습자 턴 수. 마지막 턴 앞에서 최종 종합을 묻는다 |
| `maxWords` | 25 | 시험관 한 줄의 단어 한도. 20 아래로 내리면 고정 문장이 한도를 넘는다(7절) |
| `maxLockAttempts` | 2 | 입장 고정 시도 |
| `maxProbes` | 2 | 사이클당 정의 질문 |
| `maxDrills` | 2 | 사이클당 근거 질문 |
| `maxStress` | 2 | 사이클이 스스로 고르는 반례 질문의 한도(6절) |
| `stuckSilenceMs` | 4000 | 음성 계층이 침묵을 빈 턴으로 보고하기까지 기다리는 시간. 화면의 실제 음성은 말이 글자로 오기까지의 여유 1초를 더해 기다린다([UX_GUIDE.md](UX_GUIDE.md) 5.5절) |
| `guards` | true | 발화 검사 |
| `resilient` | false | 관측 실패 시 중립 관측으로 계속할지. CLI는 켠다 |
| `observer.model` | gemini-3.5-flash-lite | 관측기 모델 |
| `observer.thinking` | minimal | 생각을 거의 끈 단계. 지연 시간을 예측 가능하게 한다 |
| `observer.maxTokens` | 1024 | |
| `observer.timeoutMs` | 30000 | 호출 하나의 제한 시간(ms) |
| `writer.model` | gemini-3.5-flash-lite | 작성기 모델 |
| `writer.thinking` | minimal | |
| `writer.maxTokens` | 300 | |
| `writer.timeoutMs` | 30000 | |

이 값들은 감으로 고치지 않고 평가 결과로 고친다. 실제 API로 잰 근거는 아직 없다
([EVAL_GUIDE.md](EVAL_GUIDE.md)의 측정 현황). 설정값의 범위를 검사하는 코드는 없다.

## 11. 한계와 알려진 문제

### 한계

설계상 코드가 보지 않는 것이다.

- 칭찬과 안심시키는 말의 검사는 어휘 기반이라 돌려 말한 승인("Now that you've defined it properly, ...")과
  목록에 없는 위로를 놓칠 수 있다. 문장 가운데의 한 낱말 판정어("..., good.")도 잡지 않는다(7절).
- 답을 흘리는 유도 질문("Isn't that because ...?")은 코드로 검사하지 않는다. 판정 모델만 잰다.
- 관측기의 분류가 틀리면 reducer는 틀린 사실 위에서 옳게 움직인다. 평가의 `seen_as`가 이것을 드러낸다.
- 모든 수치와 한도는 실제 학습자로 검증되지 않았다.

### 알려진 문제

2026-12-07의 검토에서 찾았다. 코드가 이렇게 동작하고, 그 동작이 제품의 규칙이나 불변조건과 맞지
않는다. 무엇을 언제 고칠지는 [DECISIONS.md](DECISIONS.md) D-024에 있다. 고칠 때는 재현하는 테스트부터
쓰고, 고친 항목은 이 목록에서 지운다. 번호는 다른 문서가 가리키는 이름이므로 다시 매기지 않는다.
실제 모델에서 얼마나 자주 나는지는 모두 미측정이다.

| # | 문제 | 드러나는 예 |
|---|---|---|
| 7 | 설정값을 검사하지 않는다 | `maxWords` 16이면 `stress_contradiction`의 고정 문장(20단어)이 그대로 말해진다. `maxTurns` 1이면 종합 없이 닫는다 |
| 10 | 늦게 꺼낸 모순의 고정 문장이 맞지 않는다 | 회피한 턴에서 잡힌 모순을 한 턴 뒤에 꺼내면서 "what you just said"라고 말한다 |
| 11 | 실패한 호출의 토큰이 기록되지 않는다 | 작성 호출이 `LlmFailure`로 끝나면 `TurnLog`의 호출 목록에 그 호출이 없다. `resilient`에서 관측 호출이 `LlmFailure`로 끝난 턴(읽히지 않는 구조화 출력, 잘린 JSON 포함)도 같다. 비용 집계에서 빠진다 |

확인이 필요한 것. 모두 실제 모델로 봐야 안다.

- 고친 thesis 뒤에도 이전 thesis가 주장으로 남으므로, 관측기가 그 뒤의 말을 이전 thesis와의 모순으로
  보고할 수 있다.
- 입장을 끝내 말하지 않은 학습자에게는 모션이 thesis 자리에 선다. 작성기가 그 모션을 학습자의 주장처럼
  말하는지("your claim that ..."), 그리고 안심시키는 말의 검사가 멀쩡한 질문을 얼마나 거부하는지는
  미측정이다.
- 관측기 프롬프트는 thesis를 처음 말하거나 바꾼 턴에만 적으라고 한다. 모션이 주어져 있으면
  뒤늦게 입장을 말한 턴에 관측기가 thesis를 비워 둘 수 있고, 그러면 `no_claim`이 닫히지 않는다.
- 약점은 낱말의 표기가 같을 때만 닫힌다. 큐에는 "more efficient", 관측기의 `resolved_terms`에는
  "efficient"로 오면 뜻은 `definitions`에 들어가고 `undefined_term`은 열린 채 남는다.
- 판정 호출은 구조화 출력의 베타 값을 요청에 직접 적는다. SDK의 `parse`가 붙이던 값과 같은 요청이
  되도록 맞춘 것이고, 그 값이 지금도 필요한지는 첫 판정 모델 점검에서 확인한다.

## 12. 바꾸는 법

수, 관측 필드, 위반 코드를 더하거나 바꾸면 여러 파일이 함께 움직인다. 빠뜨리기 쉬우므로
`.claude/skills/extend-harness/SKILL.md`의 점검표를 따른다.
