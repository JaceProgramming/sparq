# 문구 가이드

화면에 나오는 말의 기준이다. 화면 문구는 영어로만 쓴다([DECISIONS.md](DECISIONS.md) D-013).
연습하는 언어 안에 머물게 하기 위해서다.

시험관이 하는 말은 여기서 다루지 않는다. 고정 문장은 `src/harness/guards.ts`에, 생성되는 문장의
규칙은 [HARNESS_SPEC.md](HARNESS_SPEC.md) 7절에 있다. 화면은 시험관의 문장을 고치거나 덧붙이지 않는다.

## 1. 목소리

화면은 계기처럼 말한다. 무엇이 있고 무슨 일이 일어났는지를 말하고, 평가하지 않는다.

- 쉬운 단어, 짧은 문장, 능동태. 사용자도 비원어민이므로 관용구와 말장난을 쓰지 않는다.
- 사용자는 "you", 시험관은 "the examiner".
- 문장 첫 글자만 대문자. 느낌표와 이모지를 쓰지 않는다.
- 버튼은 누르면 일어나는 일을 그대로 말한다. 같은 행동은 어디서나 같은 이름이다.
- 숫자는 숫자로 쓴다("Turn 4 of 12").
- 하니스가 읽은 것은 읽은 것으로 말한다. "Taken as", "when asked", "as noted"를 붙이고, 학습자가
  무엇을 했다고 단정하지 않는다. 관측은 틀릴 수 있다.

## 2. 쓰지 않는 말

| 종류 | 예 | 이유 |
|---|---|---|
| 칭찬과 격려 | Great, Well done, Good job, Nice work, Awesome, Congratulations, Keep it up | 시험관이 못 하는 칭찬을 화면이 대신하면 규칙이 깨진다 |
| 맞장구 | Okay, Got it, I see, Right | 답에 대한 승인으로 들린다. guards가 시험관에게 무엇을 허용하는지와 상관없이 화면은 쓰지 않는다(D-023) |
| 사과와 완충 | Sorry, Oops, Unfortunately | 오류는 사실과 다음 행동으로 말한다 |
| 수행에 대한 판정 | wrong, bad, failed, mistake, weak, better, tighter, improved | 화면은 판정하지 않고 기록한다 |
| 게임 용어 | streak, level up, score, points, badge | 그런 기능이 없다 |
| 관용구와 비유 | crutch words, off the question, handed back, a way in, the connection dropped | 사용자도 비원어민이다. 뜻을 그대로 쓴다 |

코드의 `weakPoints`는 내부 이름이다. 화면에서는 "Left open"이라고 부른다.

## 3. 용어

코드의 이름과 화면의 이름을 한 곳에서 맞춘다. 화면에 새 문구가 필요하면 이 절이나 4절, 5절의 표에
먼저 더한다.

| 코드 | 화면 | 비고 |
|---|---|---|
| motion | Motion | |
| 세션 | Round | |
| 턴 | Turn 4 of 12 | |
| 시험관, 학습자 | Examiner, You | 화자 표시의 화면 읽기용 이름으로도 쓴다 |
| `ledger.thesis` | Your claim, as noted | 관측기가 옮겨 적은 문장이다. 리포트의 Notes 안에서는 "Your claim" |
| `thesisHistory` | How your claim moved | |
| `definitions` | What you defined | |
| `weakPoints` | Left open | |
| `contradictions` | Two statements set side by side | 시험관이 꺼낸 것만 싣는다. 맞지 않는다고 단정하지 않는다 |
| `stats.crutch` | Filler words | um, you know, basically |
| `stats.hedge` | Hedges | I think, maybe, I guess |
| `stats.vague` | Vague words | good, things, a lot |
| `stats.words` | Words | |
| `stats.wordsPerTurn` | Words per turn | 말이 있는 턴으로 나눈 값 |
| `stats.silentTurns` | Turns with no words | 0이면 싣지 않는다 |
| `stats.flaggedPer100` | Flagged per 100 words | |
| `signals.speechMs`에서 계산 | Words per minute | 텍스트 라운드에는 없다 |
| `signals.silenceMs` | Time to first word | 텍스트 라운드에는 없다 |

화면은 thesis를 "claim"이라고만 부른다. 시험관의 고정 문장은 "claim"과 "position"을 함께 쓰는데,
그것은 시험관의 말이므로 화면이 고치지 않는다.

리포트의 구간 이름:

| 구간 | 화면 | 비고 |
|---|---|---|
| 기록 | Record | 한 말 그대로 |
| 원장에서 온 구간의 묶음 | Notes | 머리말: "What the examiner noted during the round. A note is a reading of your words. It may not match what you meant." |
| 말의 숫자, 턴의 분포 | Counts | |
| 다음에 고칠 한 가지 | One thing for next time | |
| 다시 쓴 문장 (생성 구간) | Your sentence, Rewritten | 두 라벨만 붙인다 |
| 말버릇 표시의 범례 | Filler word, Hedge, Vague word | |
| 표시가 없는 줄의 범례 | Lines without "Taken as" were taken as answers. | |

턴 종류는 리포트에서 "Taken as:" 뒤에 붙인다. 관측은 틀릴 수 있으므로 단정하지 않는다.

| TurnKind | 화면 | 비고 |
|---|---|---|
| `answered` | Taken as: an answer | 분포의 숫자에만 쓴다. 기록의 줄에는 붙이지 않는다 |
| `evaded` | Taken as: not an answer to the question | |
| `asked_back` | Taken as: asking for the examiner's view | |
| `stuck` | Taken as: stuck | 빈 턴이면 아래의 "No words this turn" |
| `repeated` | Taken as: the claim again | |

`TurnKind`에 없는 두 경우:

| 경우 | 화면 | 비고 |
|---|---|---|
| 빈 턴 (`TurnLog`의 `silent`) | No words this turn | 대화록의 `(said nothing)`을 학습자의 말처럼 싣지 않는다 |
| `observerFailed`인 턴 | Not read | `kind`가 `answered`로 적히므로 따로 가린다 |

시험관의 수는 라이브 화면에 보여 주지 않고, 리포트의 기록에서만 일어난 일로 적는다.

| Move | 화면 |
|---|---|
| `open` | Opened the round |
| `lock_claim` | Asked for your claim in one sentence |
| `probe_definition` | Asked what a word means |
| `drill_assumption` | Asked for evidence |
| `stress_counterexample` | Asked for the strongest case against your claim |
| `stress_contradiction` | Set two of your statements side by side |
| `request_synthesis` | Asked for your claim as it is now |
| `redirect` | Asked the same question again |
| `deflect` | Gave no view and asked the same question again |
| `simplify` | Asked a smaller question |
| `scaffold` | 1단계: Offered two options. 2단계: Offered the start of a sentence |
| `close` | Ended the round |

원장의 약점은 화면에서 이렇게 옮긴다. 화면은 문구(`note`)를 해석하지 않고 종류(`kind`)로 고른다.
모두 "그 시점에"를 뜻하고, 기록된 턴 번호를 함께 적는다([HARNESS_SPEC.md](HARNESS_SPEC.md) 4절).

| `kind` | 원장의 문구 | 화면 | 뒤에 닫혔으면 덧붙이는 말 |
|---|---|---|---|
| `no_claim` | `never committed to a one-sentence position` | No one-sentence claim when asked | Claim stated in turn 6 |
| `undefined_term` | `never defined "<term>"` | "<term>": no definition when asked | Defined in turn 6 |
| `no_support` | `offered no concrete support for the position` | No specific evidence when asked | Specific evidence in turn 6 |
| `restated` | `restates the claim instead of supporting it` | The claim again, 2 turns in a row | 닫히지 않는다 |
| `unanswered` | `could not answer: <question>` | Stuck 5 turns in a row on this question: | 닫히지 않는다 |

- `unanswered`는 문구 뒤에 그 질문(`question`)을 시험관의 줄로 싣는다. 따옴표 안에 넣지 않는다.
- 닫힌 항목(`resolvedTurn`이 있는 것)은 "Left open"의 아래쪽에 "Closed later"라는 작은 머리말로 따로
  묶고, 위의 덧붙이는 말을 붙인다. 열린 채 끝난 것과 섞지 않는다. "closed"는 일어난 일을 적은 말이고
  잘했다는 뜻으로 꾸미지 않는다.
- 입장을 끝내 말하지 않아 모션이 대신 선 경우(`thesisHistory`의 `from`이 `motion`)에는 그 문장을
  "Your claim"으로 싣지 않는다. 그 자리에 "No claim stated. The examiner went on with the motion."이라고
  적고 모션을 모션으로 보여 준다.

## 4. 버튼과 상태

| 행동 | 문구 |
|---|---|
| 새 라운드 (설정으로 간다) | New round |
| 다른 모션 고르기 | Choose another motion |
| 라운드 시작 | Start round |
| 턴 끝내기 | Done |
| 막힘 알리기 | Stuck |
| 멈춤, 이어 하기 | Pause, Resume |
| 라운드 끝내기 | End round |
| 실패한 턴 다시 보내기 | Send again |
| 텍스트로 전환 | Switch to text |
| 리포트 열기 | Open report |
| 다시 말하기 | Say it again |
| 생성 구간 다시 만들기 | Try again |
| 테마 | Switch to dark, Switch to light |
| 데이터 | Export my data, Delete this round, Delete all rounds |

| 상태 | 문구 |
|---|---|
| `connecting` | Connecting the microphone |
| `examiner_speaking` | Examiner |
| `listening`, `learner_speaking` | Your turn |
| `thinking` | Reading your turn |
| `thinking`이 3초를 넘김 | Still reading your turn |
| `closing` | Round over |
| `paused` | Paused |
| 마이크의 이름 (화면 읽기용) | Microphone, on / Microphone, off |
| 입력란의 이름 (텍스트 모드) | Your answer |

`thinking`의 문구는 다음 줄이 질문인지 닫는 문장인지 모르는 채로 나온다. 그래서 "next question"이라고
쓰지 않는다.

## 5. 알림, 오류, 빈 화면

세 가지를 순서대로 말한다: 무슨 일이 있었나, 무엇이 남아 있나, 무엇을 할 수 있나.

| 상황 | 문구 | 버튼 |
|---|---|---|
| `mic_blocked` | The microphone is blocked. Your round is kept. Allow the microphone in the browser's site settings, or switch to text. | Switch to text |
| `reconnecting` | The connection was lost. Your round is kept. Reconnecting. | Switch to text |
| `turn_failed` | Your turn did not reach the examiner. Your words are kept. | Send again |
| `error` | The examiner is not available. The round stops here. Your record so far is kept. | Open report |
| 침묵이 이어져 멈춤 | No sound for 2 turns. The round is paused. | Resume, Switch to text |
| 중단된 라운드 | This round stopped at turn 4 of 12. Your record so far is kept. | Open report |
| 침묵이 막힘으로 넘어간다는 안내 | If you say nothing for 4 seconds, the examiner takes it as stuck. | |
| 리포트 일부 실패 | Part of the report could not be made. The record below is complete. | Try again |
| 기록 없음 | No rounds yet. In a round you defend your claim on one motion. The examiner asks one question at a time, about 12 in all. | New round |
| 저장 실패 | This round could not be saved. Export your data now to keep it. | Export my data |

"Something went wrong"처럼 무슨 일인지 말하지 않는 문구를 쓰지 않는다.
문구 안의 숫자(4 seconds, 2 turns, turn 4 of 12)는 설정과 기록에서 가져온다. 글자로 박아 두지 않는다.

## 6. 리포트의 문장

- 센 것을 말하고, 읽은 것은 읽은 것으로 말한다: "3 of 12 turns were taken as not an answer to the question."
- 학습자의 말을 인용해 보여 주고, 그 말에 대한 형용사를 붙이지 않는다. 인용은 대화록에서만 가져온다.
- 변화는 방향 없이 적는다: "Words per turn: 34. Last round: 27." 좋아졌다거나 나빠졌다고 쓰지 않는다.
- 생성 구간의 다시 쓴 문장에는 "Your sentence"와 "Rewritten" 두 라벨만 붙인다.
- 원장에서 온 구간은 Notes 아래에 묶고 그 머리말을 한 번 단다.

## 7. 검사

화면 파일에 2절의 칭찬과 사과 표현이 들어가면 `test/design-tokens.test.ts`가 실패한다.
그 목록은 흔한 표현만 잡으므로, 화면을 검토할 때 이 문서를 기준으로 한 번 더 읽는다.

이 검사는 화면 파일의 모든 글자를 본다. 학습자의 말을 흉내 낸 고정 데이터에 "sorry"나 "great"가
들어 있으면 거기에도 걸린다. 고정 데이터는 화면 코드 파일이 아니라 `.json` 파일에 둔다.
