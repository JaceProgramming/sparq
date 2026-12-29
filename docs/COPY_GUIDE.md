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
| motion | Topic, Your topic | 훈련에서 고르는 주제다. 토론에서 논제로 제시하는 문장은 Motion으로도 부른다 |
| 세션 | Round | |
| 턴 | Turn 4 of 12 | |
| 시험관, 학습자 | Examiner, You | 화자 표시의 화면 읽기용 이름으로도 쓴다 |
| `ledger.thesis` | Your claim, as noted | 관측기가 옮겨 적은 문장이다. 리포트의 Examiner notes 안에서는 "Your claim" |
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

화면 이름과 훈련 설정은 다음과 같이 쓴다(D-034, D-035).

| 자리 | 화면 | 비고 |
|---|---|---|
| 내비게이션 | Home, Round, History, Progress, Settings | 리포트를 볼 때는 History가 현재 위치다 |
| 홈의 오늘 연습 | Today’s practice, Next topic, Practice focus | 복습 제안이 먼저 나오면 새 주제는 Next topic으로 부른다 |
| 홈의 지난 답 | From your last round · Turn 2, Practise this answer | 실제로 제출한 말과 목표를 함께 보여 주고 해당 리포트의 초안으로 연결한다 |
| 홈의 입력·전송 안내 | Demo · Word rules and local practice. / Live · Google receives your text. / Live · Google receives your voice and text. | 현재 입력 방식과 시험관에 맞춰 한 가지만 표시한다 |
| 홈의 저장 안내 | History stays in this browser. / Report only. | 저장 불가, 읽을 수 없는 기록, 일회성 보관 설정이면 Report only를 쓴다 |
| 홈의 난도 제안 | Difficulty suggested from your last two comparable rounds. | 제안이 있을 때만 쓴다. 숫자 점수나 승급 표현은 피한다 |
| 훈련 종류 | Training modes, Conversation, Debate, Speech, Simulation, Level Test | 대역의 홈에서는 Level Test · preview로 쓴다 |
| 설정의 제목과 목표 | New round, Training mode, Carry forward | 이전 라운드에서 이어 갈 목표가 있을 때만 보여 준다 |
| 주제 선택 | Change topic · 120 topics, Search topics, All areas, Favourite, Unsave, Favourites, Hide recent, Shuffle, Use current topic | 전체 개수는 주제 목록에서 가져온다 |
| 직접 입력 | Write your own topic, One statement, up to 14 words. Avoid personal details. | 글자와 단어 한도는 오류 문구에도 쓴다 |
| 난도·길이 | Difficulty, Guided, Standard, Challenge, Turns, Talk length, 1 min + Q&A | 발표에서는 턴 수 대신 분과 질의응답을 표시한다 |
| 발표와 역할 연습 | Audience, Your counterpart | 진행 중에는 Audience, Counterpart로 쓴다 |
| 수준 점검 | Response structure · About 8 minutes, Six replies including a 90-second talk. Aim for at least 80 words overall. | 실제 시험관과 대역의 차이는 8절에 있다 |
| 입력 방식 | Text, Voice, Voice stand-in | 서버에서 제공하는 선택지만 쓴다. 대역에는 Type to simulate speech. No microphone is used.를 붙인다 |
| 입력 방식의 접근성 설명 | Text. You type each answer. / Voice. You say each answer aloud. | 각 선택지에 연결한다. 음성 대역은 위의 모의 입력 설명을 사용한다 |
| 실제 음성 전송 | What you say is sent to Google to be written down, and the examiner's lines are sent to Google to be read aloud. | 시험관의 줄도 학습자의 말을 인용할 수 있으므로 시작 전에 밝힌다 |
| 음성 자동 전송 | Auto-send after a finished transcript and 3 quiet seconds | 대화·토론·역할 연습에서만 선택 가능하다. 발표와 수준 점검에서는 Press Done when ready.를 쓴다 |
| 이번 라운드의 보관 | Report only · skip history | 리포트에서 Report only. Leaving discards this round.로 다시 알린다 |
| Settings | Theme, Turns in a new round, Silence, Examiner's voice, Your rounds, Examiner | 음성 설정은 사용 가능한 것만 표시한다 |
| 침묵 허용 시간 | If you say nothing for this long after a question, the examiner takes it as stuck. | 선택지는 4 seconds처럼 쓴다. 적용 범위는 [UX_GUIDE.md](UX_GUIDE.md) 5.5절에 있다 |
| 시험관 목소리 | The voice that reads the examiner's lines in a voice round. | 실제 음성에서만 제공한다. 이름에 성격이나 성별을 덧붙이지 않는다 |
| 보관 기간 | Round retention, Until deleted, 7 days, 30 days, Report only | Report only leaves previous rounds in place.로 기존 기록이 남음을 알린다 |

화면은 thesis를 "claim"이라고만 부른다. 시험관의 고정 문장은 "claim"과 "position"을 함께 쓰는데,
그것은 시험관의 말이므로 화면이 고치지 않는다.

리포트의 구간 이름:

| 구간 | 화면 | 비고 |
|---|---|---|
| 기록 | Transcript | 원문과 시험관의 해석을 구별한다 |
| 원장에서 온 구간의 묶음 | Examiner notes | What the examiner noted during the round. A note is a reading of your words. It may not match what you meant. |
| 말의 숫자, 턴의 분포 | Counts | |
| 다음에 고칠 한 가지 | Revise one expression, Follow a detail with a question 등 | 이번 라운드의 내용으로 목표 하나를 고른다 |
| 다시 쓴 문장 (생성 구간) | Your sentence, Rewritten | 두 라벨만 붙인다 |
| 말버릇 표시의 범례 | Filler word, Hedge, Vague word | |
| 표시가 없는 줄의 범례 | Your words were taken as an answer unless the line below them says otherwise. | "Not read"나 "No words this turn"이 붙은 줄은 답으로 읽힌 줄이 아니므로 "Taken as"가 없는 줄이라고 쓰지 않는다. 밑줄 범례 바로 아래에 서므로 "under"라는 말도 쓰지 않는다 |
| 기록의 머리말 | What you and the examiner said, word for word. | |
| 숫자의 머리말 | Counted from your words in the record. Word lists do the counting, so some flagged words are not habits. | 낱말 목록이 센다는 것을 숨기지 않는다 |
| 턴의 분포 | How your turns were taken | |
| 리포트 머리의 한 줄 | 5 Dec 2026, 17:30. 8 of 12 turns. | 날짜는 보는 사람의 시간대로 |
| 리포트 상세 | Speaking profile and wording checks, Words and sentence examples, Answer charts, Transcript, Examiner notes, Counts, Voice timing | 관련 기록이 있을 때만 보인다. 추이도 있으면 Answer charts and study trends로 쓴다 |
| 토론의 항목별 관측 | Round levels, Level 2 of 3, Not observed, Level criteria | 대역을 제외한 토론에 한정한다. 턴 번호와 제출한 답에서 근거를 확인할 수 있다 |

리포트의 작은 라벨. 원장에서 온 글에는 "as noted"를, 대화록에서 온 글에는 "you said"를 붙여 둘을 가른다.

| 자리 | 화면 | 비고 |
|---|---|---|
| 턴 번호 | Turn 4 | |
| 약점에 붙이는 학습자의 말 | What you said in turn 4 | 대화록에서 온다 |
| 나란히 놓인 두 말의 앞의 것 | Earlier, as noted | 원장의 `earlier` |
| 나란히 놓은 이유 | Why the examiner set them side by side, as noted | 원장의 `why` |
| 다시 연습할 원문 | From turn 4 | 바로 아래에 연습 질문과 Practice draft를 둔다 |
| 입장이 한 번도 없었을 때 | No claim stated. | 모션이 대신 선 경우의 문장은 아래에 있다 |
| 열린 채 끝난 것이 없을 때 | Nothing was left open when the round ended. | 토론 원장에서만 쓴다 |
| 학습자가 답하기 전에 끝난 마지막 질문 | No reply. The round ended here. | 일찍 끝낸 라운드의 마지막 줄 |
| 보냈지만 읽히지 않은 채 끝난 말 | Not read. The round ended here. | 그 말을 학습자의 줄로 그대로 싣고 그 아래에 붙인다. 말버릇 밑줄은 긋지 않는다. 숫자가 이 말을 세지 않기 때문이다. 턴이 실패했거나, 처리 중에 라운드가 끝났거나, 음성 라운드에서 Done을 누른 뒤 마지막 말을 기다리던 중에 끝난 경우다. "No reply"라고 쓰지 않는다. 학습자가 답을 내놓았기 때문이다 |
| 화면에 실리기 전에 라운드가 끝난 마지막 질문 | The round ended before this question was shown. | 멈춘 동안 도착한 줄이다. 학습자가 본 적 없는 질문에 "No reply"라고 쓰지 않는다 |

턴 종류는 리포트에서 "Taken as:" 뒤에 붙인다. 관측은 틀릴 수 있으므로 단정하지 않는다.

| TurnKind | 화면 | 비고 |
|---|---|---|
| `answered` | Taken as: an answer | 분포의 숫자에만 쓴다. 기록의 줄에는 붙이지 않는다 |
| `evaded` | Taken as: not an answer to the question | |
| `asked_back` | Taken as: asking for the examiner's view | |
| `stuck` | Taken as: stuck | 빈 턴이면 아래의 "No words this turn" |
| `repeated` | Taken as: the claim again | |
| `clarifying` | Asked for clarification | 도움을 요청한 사실만 적는다 |

`TurnKind`에 없는 두 경우:

| 경우 | 화면 | 비고 |
|---|---|---|
| 빈 턴 (`TurnLog`의 `silent`) | No words this turn | 대화록의 `(said nothing)`을 학습자의 말처럼 싣지 않는다 |
| `observerFailed`인 턴 | Not read | `kind`가 `answered`로 적히므로 따로 가린다 |

시험관의 수는 라이브 화면에 보여 주지 않고, 리포트의 기록에서만 일어난 일로 적는다.

| Move | 화면 |
|---|---|
| `open` | Opened the round |
| `follow_up` | Asked a follow-up |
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
- 두 문구의 숫자(2, 5)는 reducer의 규칙이다. reducer가 그 수에 이름을 붙여 두지 않아서 `web/lib/copy.ts`의
  `REPEATS_NOTED`와 `STUCK_TURNS_NOTED`가 들고 있고, `test/web-round.test.ts`가 세션을 돌려 reducer의 동작과
  같은지 본다. 따옴표 안의 낱말(`term`)은 원장이 옮겨 적은 것이라 학습자가 쓴 글자와 다를 수 있다.
- 닫힌 항목(`resolvedTurn`이 있는 것)은 "Left open"의 아래쪽에 "Closed later"라는 작은 머리말로 따로
  묶고, 위의 덧붙이는 말을 붙인다. 열린 채 끝난 것과 섞지 않는다. "closed"는 일어난 일을 적은 말이고
  잘했다는 뜻으로 꾸미지 않는다.
- 입장을 끝내 말하지 않아 모션이 대신 선 경우(`thesisHistory`의 `from`이 `motion`)에는 그 문장을
  "Your claim"으로 싣지 않는다. 그 자리에 "No claim stated. The examiner went on with the motion."이라고
  적고 모션을 모션으로 보여 준다.

## 4. 버튼과 상태

| 행동 | 문구 |
|---|---|
| 홈에서 바로 시작 | Start a 3-turn round, Start a 1-minute talk, Opening round… |
| 주제 변경, 설정 조정 | Change topic, Adjust |
| 새 라운드 설정, 시작 | New round, Start round |
| 답변 제출 | Done, Enter to send · Shift + Enter for a new line |
| 같은 질문 다시 보기·듣기 | Ask again, Same question. Your draft is kept. / Same question. No turn used. |
| 턴 넘기기 | Skip turn |
| 재생을 멈추고 답하기, 직전 문답 보기 | Take the floor, Previous exchange |
| 자기 차례에 생각할 시간 요청, 그 외 일시 정지, 이어 하기 | Thinking time, Pause, Resume |
| 라운드 끝내기 | End round |
| 실패한 턴 다시 보내기 | Send again |
| 텍스트로 전환 | Switch to text |
| 기기 내 받아쓰기 | Dictate on device, Cancel, Stop dictation |
| 소리 내어 연습하기 | Record and listen |
| 마이크 다시 요청, 연결 다시 시도 | Try again |
| 리포트 열기 | Open report. 텍스트의 정상 종료 시 자동으로 연다 |
| 연습한 답 비교 | Save and compare, Compare in this tab |
| 대화록에서 선택한 문장 반영 | Use in practice, Add to draft, Replace draft, Keep current draft, Return to round prompt |
| 다음 연습 | Try on a new topic, Repeat this round, Try the level test again, Repeat with the same settings |
| 홈에서 진행 기록 보기 | View progress |
| 테마 | Switch to dark, Switch to light |
| 데이터 | Export my data, Import rounds, Delete this round, Delete all rounds |
| 삭제 여부 확인 | Keep, Delete |

| 상태 | 문구 |
|---|---|
| `connecting` | Connecting the microphone / Preparing audio |
| `examiner_speaking` | Examiner (화자 표시의 화면 읽기용 이름) / Examiner speaking (음성 재생 중 상태) |
| `listening`, `learner_speaking` | Your turn |
| `thinking`과 음성 답변의 마무리 | 텍스트 Reading your turn / 음성 Finishing transcription, Preparing the reply, Preparing audio |
| 처리 대기가 길어짐 | Still reading your turn / Still preparing the reply / Still preparing audio |
| `closing` | Round over |
| `paused` | Paused |
| 마이크의 이름 (화면 읽기용) | Microphone, on / Microphone, off (off는 소리를 보내지 않는다는 뜻이다. 브라우저는 라운드 내내 마이크를 쥐고 있어서 사용 중 표시가 남는다. 학습자의 차례가 아닐 때와 Done 뒤에는 off로 읽힌다) |
| 음성 입력과 받아쓰기 | Mic on / Mic off / Mic idle / Input level / Transcription waiting / Transcription off / Connecting transcription / Reconnecting transcription / Listening for speech / Speech detected / Words received |
| 입력란의 이름 (텍스트 모드) | Your answer (`error`에서 입력란이 사라진 뒤 남겨 보여 주는 보낸 말의 라벨로도 쓴다) |
| `error`에 남은, 보내지 않은 글의 라벨 | Not sent |
| 라이브 화면의 제목 (화면 읽기용) | Round |
| 머리의 내비게이션 묶음의 이름 (화면 읽기용) | Main |
| 검색 결과와 탭에 실리는 설명 | Practise English conversation, debate, role-play and public speaking. |
| History의 한 줄 | 5 Dec 2026, 17:30. 8 turns. 1 left open. |
| Settings의 라운드 수 | 3 rounds kept. |
| 저장할 두 번째 답 | Save one answer in up to 3 sentences. Compare it with turn 4. |
| 일회성 비교 | Compare up to 3 sentences with turn 4. Leaving clears the comparison. |
| 비교의 제목과 안내 | Your answer again / One second answer is kept with this round. / This comparison lasts until you leave. |
| 두 답의 라벨 | In the round, turn 4 / After the round / Read full answer |
| 원래 턴을 찾을 수 없음 | The original turn was not recorded with this answer. |
| History 검색과 분류 | Search topics and replies, All modes, All rounds, To practise, Reviewed, Ended early, Comparable |
| History의 상태 | Second answer saved, Included in Progress |
| Progress의 주간 요약 | Last 7 days · Practice in this browser, Rounds, Words, Second answers, Comparable live rounds |
| 주간 복습 안내 | You practised a second answer in 2 of 3 completed rounds. |
| 표현 복습 | Your phrasebook, Possible wording, Review turn 4 |
| 음성 응답 시간 | Voice response time, Done to playback, excluding openings. Median, 95th percentile |
| 실제 라운드 비교 | Live comparisons, Mode · input · difficulty · turns · talk minutes, Response structure · last five attempts |
| Progress의 세 숫자 | Words per turn / Flagged per 100 words / Turns taken as an answer, of every 100 |
| Progress의 표 | Every round. 칸: Round, Started, Words per turn, Flagged per 100 words, Taken as an answer (7 of 8). 말이 없던 라운드의 칸은 No words |
| Progress의 표 아래 | Word lists do the counting, so some flagged words are not habits. How a turn was taken is the examiner's reading of it. |
| 차트의 이름 (화면 읽기용) | Words per turn, by round. The table below has every value. |
| 표를 감싼 영역의 이름 (화면 읽기용) | Every round, as a table |

`thinking`의 문구는 다음 줄이 질문인지 닫는 문장인지 모르는 채로 나온다. 그래서 "next question"이라고
쓰지 않는다.

## 5. 알림, 오류, 빈 화면

세 가지를 순서대로 말한다: 무슨 일이 있었나, 무엇이 남아 있나, 무엇을 할 수 있나.

| 상황 | 문구 | 버튼 |
|---|---|---|
| `mic_blocked` | The microphone cannot be used. Your round is kept. Check that it is connected and allowed for this site, then try again, or switch to text. | Try again, Switch to text. 거부, 마이크 없음, 다른 앱이 쓰는 중, 연결이 끊김을 브라우저가 가려 주지 않을 때가 있어서 하나의 문장으로 쓰고, 원인을 짐작해 하나만 말하지 않는다. Try again이 마이크를 다시 묻고, 받으면 라운드가 멈춘 자리에서 이어진다. 사이트 설정을 바꾼 뒤 새로 고치면 라운드가 멈추므로 새로 고치라고 하지 않는다 |
| `mic_blocked`에서 Try again이 다시 거절됨 | The microphone still cannot be used. Your round is kept. Check that it is connected and allowed for this site, then try again, or switch to text. | Try again, Switch to text. 위 줄 대신 싣는다. 브라우저가 묻지도 않고 바로 거절하면 화면이 그대로여서 누른 것이 듣지 않은 것처럼 보이므로, 한 낱말로 다시 거절되었다는 것을 보인다. 몇 번째인지는 세지 않는다 |
| `reconnecting` | The connection was lost. Your round is kept. Reconnecting. | Switch to text |
| `reconnecting`, 다시 만들지 못함 | The connection could not be restored. Your round is kept. Try again, or switch to text. | Try again, Switch to text. 다시 받을 수 없는 키의 실패이거나 몇 번 시도해도 열리지 않을 때 싣는다. 끝없이 "Reconnecting"이라고 하지 않는다 |
| `turn_failed` | Your turn did not reach the examiner. Your words are kept. | Send again. Skip turn으로 보낸 빈 턴이 실패했으면 둘째 문장을 뺀다. 남아 있다고 할 말이 없다 |
| `error` | The examiner is not available. The round stops here. Your record so far is kept. | Open report |
| 침묵이 이어져 멈춤 | No sound for 2 turns. The round is paused. | Resume, Switch to text |
| 도중에 떠난 라운드 | The round you left stopped at turn 4 of 12. Your record so far is kept. | Open report. 라운드 도중에 다른 화면으로 갔을 때 모든 화면의 위에 싣고, 그 리포트를 열거나 새 라운드를 시작하면 내린다. 다른 라운드의 리포트 위에도 뜨므로 "This round"라고 쓰지 않는다 |
| 중단된 라운드의 리포트 머리 | This round stopped at turn 4 of 12. | |
| 직접 쓴 주제의 형식 또는 길이 오류 | Choose a topic or write one neutral statement without a question mark. / Use at most 14 words and 160 characters. | 입력란으로 이동한다 |
| 저장소에 없는 리포트를 엶 | This round is not in this browser. Rounds are kept in this browser only. | New round |
| 라운드가 이 브라우저에만 있다는 안내 | Rounds are kept in this browser only. | History의 머리말. Settings에서는 대역이면 "Nothing is sent anywhere.", 실제 모델이면 "During a round, each turn is sent to Google's Gemini model, with the motion, the examiner's notes and the last few lines of the record."와 "In a voice round, what you say is sent to Google to be written down, and the examiner's lines are sent to Google to be read aloud."를 덧붙인다. 대화록은 화면에서 Record라고 부른다. 호출마다 원장과 대화록의 마지막 네 줄이 함께 가므로 기록이 가지 않는다고 쓰지 않는다. 시험관의 줄은 학습자의 말을 인용할 수 있으므로 읽게 보내는 것도 적는다 |
| 대역 시험관이라는 표시 | Stand-in examiner: it reads your turns with simple word rules and asks fixed questions. No model is called. | 라이브 화면과 Settings에 싣는다. 설정에서는 Demo · Word rules and local practice. No model is called.로 줄인다 |
| 실제 모델의 시험관이라는 표시 | Gemini examiner: Google's Gemini model reads your turns and helps write the questions. Each turn is sent to Google. | 대역의 표시와 같은 자리. "Live"는 사람 시험관으로 읽힐 수 있고 "Model examiner"는 모범이 되는 시험관으로 읽힐 수 있어 쓰지 않는다. 시험관은 답하지 않고 묻는다. 여는 질문과 검사를 통과하지 못한 초안 대신 나가는 줄은 하니스의 고정 문장이므로 "writes the questions"라고 하지 않고 "helps write"라고 한다. 비율을 재지 않았으므로 "most"도 쓰지 않는다 |
| 침묵이 막힘으로 넘어간다는 안내 | If you say nothing for 4 seconds, the examiner takes it as stuck. | 대화·토론·역할 연습의 음성에만 쓴다. 초는 Settings의 Silence에서 가져온다 |
| Done을 눌렀는데 들린 말이 없음 | No words were heard. Say your answer, or press Skip turn. | 버튼 없음. 아무것도 보내지 않고 턴이 이어진다. 들은 것이 없다는 사실만 말하고, 마이크나 학습자를 탓하지 않는다 |
| 마이크를 끈 채 Done을 눌렀고 들린 말이 없음 | The microphone is off, so no words were heard. Switch it on to answer, or press Skip turn. | 버튼 없음. 위 줄 대신 싣는다. 꺼진 마이크로는 다시 말해도 들리지 않으므로 무엇을 하면 되는지 말한다 |
| 시험관의 목소리를 틀지 못함 | The examiner's voice could not be played. The words are shown above. | 질문을 글로 읽을 시간을 추가한다. Ask again은 준비한 소리만 다시 쓴다. 추가 읽기 호출은 없다 |
| 답변을 넘기거나 중단함 | Skip this turn and discard your unfinished answer? / End round and discard the unsent draft? / Leave this round? Unsent words will be discarded. | 버리는 대상이 현재 초안임을 명시한다 |
| 기록 없음 | No rounds yet. Choose a topic for conversation, debate or role-play (3 turns by default), give a speech or take a level test. | New round. 기본 턴 수는 설정에서 가져온다 |
| 저장 실패 | The browser did not store your last change. What you see is in this tab only, until it is closed or reloaded. | Export my data. 모든 화면의 위에 싣는다. 남기려던 것이 거부됐을 때도, 지운 것이 저장소에 남았을 때도 같은 문장이어서 라운드가 아니라 변경을 말한다 |
| 라운드 하나를 지울지 다시 물음 | Delete this round? It cannot be brought back. | Keep, Delete |
| 전부 지울지 다시 물음 | Delete all 3 rounds kept in this browser? They cannot be brought back. | Keep, Delete. 하나뿐이면 "Delete the 1 round kept in this browser? It cannot be brought back." |
| 다시 말한 답이 세 문장을 넘게 읽힘 | 3 sentences at most. This reads as 4. | 입력란 아래에 싣는다. 세는 법이 거칠어서 읽힌 수라고 쓴다 |
| Progress, 라운드가 하나 | One round so far. The charts start with the second. | |
| Progress, 비교할 기록이 없음 | Demo practice has no live assessment. / No comparable rounds yet. | Review your answers, Start practising |
| History 검색 결과 없음 | No matching rounds. Try a different word or filter. | 검색이나 필터 변경 |
| 시작 전에 저장할 수 없음 | Storage is unavailable. Keep this tab open. | Report only · skip history |
| 기존 기록 일부를 읽지 못함 | Some records are unreadable. Export the readable rounds before clearing this browser. | Export my data |
| 짧은 보관 기간으로 변경 | Remove 3 saved round(s) older than 7 days? Cancel to export them first. | 개수와 기간은 현재 기록과 선택한 값으로 표시한다 |
| 가져오기 안내 | Import a Sparq JSON export up to 5 MB. Duplicates and expired rounds are skipped. Choose a retention period to import. | Import rounds |
| 가져오기 진행과 결과 | Checking the export in this browser… / Imported 3 rounds. / No new rounds within your storage period. | 추가된 수만 쓴다 |
| 가져오기 오류 | Choose a Sparq export of 5 MB or less. / This export contains an unreadable round or uses a different format. / No rounds imported. Check the space available in this browser. | 실제 원인에 맞춰 하나만 쓴다 |
| 미확정 받아쓰기 | Uncertain transcript. This turn is outside the assessment and counts. | 원문은 남긴다 |
| 두 번째 답이 비었거나 미완성임 | Write your answer to compare it. / Replace the brackets with your own detail. | 비교할 수 있을 때까지 이유를 보여 준다 |

"Nothing is sent anywhere."는 대역의 연습 내용에만 적용한다. 실제 시험관에서는 글과 소리의 전송 대상을
시작 전에 밝힌다. Report only는 브라우저의 기록 보관에 관한 표현이다. 실제 시험관으로 보내는 내용이
달라진다고 쓰지 않는다([ARCHITECTURE.md](ARCHITECTURE.md) 6절).

개발용 빌드에만 보이는 것(턴 기록, 대역의 읽기를 바꾸는 도구, 견본 라운드, 상태 모음 페이지, 음성 대역)의 글은
학습자에게 가는 문구가 아니어서 이 표에 싣지 않는다. 그 글도 금지 문구 검사는 받는다.

"Something went wrong"처럼 무슨 일인지 말하지 않는 문구를 쓰지 않는다.
문구 안의 숫자(4 seconds, 2 turns, turn 4 of 12)는 설정과 기록에서 가져온다. 글자로 박아 두지 않는다.
reducer의 규칙에서 오는 숫자는 3절의 약점 표 아래에 적은 대로 테스트가 묶는다.

## 6. 리포트의 문장

- 주제와 진행한 턴 수를 먼저 밝힌다. 대역은 Demo · practice only, 실제 모델의 기록은 Included in live comparisons
  또는 Outside live comparisons와 그 이유를 표시한다. 이전 설정을 확인할 수 없으면 Older record라고 쓴다.
- 목표 하나를 먼저 보여 주고 근거를 From turn 4처럼 표시한다. Practice draft에서 바로 다시 쓴다.
  편집과 비교를 위해 같은 답을 두 번 요구하지 않는다. Use original text는 초안이 비었을 때 제공한다.
  직접 확인할 항목은 Self-check에서 펼친다.
- 대화록의 밑줄을 열면 표현의 역할을 설명한다. 필요하면 Original과 Revision을 나란히 둔다.
  쓰던 초안이 있으면 같은 턴은 Add this transcript revision to your draft?, 다른 턴은
  Replace your draft with the revision from turn 4?로 묻는다. 두 경우 모두 Keep current draft를 제공한다.
- 녹음은 Start recording, Stop recording, Record again, Delete recording으로 조작한다.
  Unsaved edits and audio disappear when you leave.로 화면을 떠날 때 없어지는 내용을 밝힌다.
- Your answers에서는 턴별 단어 수와 읽힌 방식을 보여 준다. Marked expressions의 분모는 표시된
  전체 표현이다. 표시된 답의 비율은 말을 제출한 답이 분모다. Study trends는 같은 조건의 라운드를 비교한다.
- "3 of 12 turns were taken as not an answer to the question."처럼 수치와 관측을 구분한다.
  "Words per turn: 34. Last round: 27."처럼 변화를 기록하고 방향을 평가하지 않는다.
  원문을 인용할 때는 대화록에서만 가져온다. 관측기가 남긴 메모에는 출처를 밝힌다.
- 연습 자료 인쇄는 Print practice review다.

- Voice timing은 Opening question, After turn N, Closing line after turn N으로 줄을 부른다. 수치는 Done to playback, Finish transcription, Prepare question, Prepare audio, Server time to first audio, Server reading, Audio generated, Audio sent for transcription이다. 잰 수치만 표시한다.
- 음성 줄의 상태는 Playback started, Text shown, Shown without audio, Line ready, not shown, Ended while preparing audio, Ended before the next line was ready, Ended before transcription was complete, Ended before the microphone was ready, No words were heard, Question unavailable을 쓴다.

## 7. 검사

화면 파일에 2절의 칭찬과 사과 표현이 들어가면 `test/design-tokens.test.ts`가 실패한다.
그 목록은 흔한 표현만 잡으므로, 화면을 검토할 때 이 문서를 기준으로 한 번 더 읽는다.

이 검사는 화면 파일의 모든 글자를 본다. 학습자의 말을 흉내 낸 고정 데이터에 "sorry"나 "great"가
들어 있으면 거기에도 걸린다. 고정 데이터는 화면 코드 파일이 아니라 `.json` 파일에 둔다.

## 8. 훈련별 안내 (D-034, D-035)

| 상황 | 화면 | 쓸 때 |
|---|---|---|
| 발표와 수준 점검의 발표 과제 | Speak until you finish. The timer is a guide. | 시간이 다 됐다고 턴을 넘기지 않는다 |
| 실제 수준 점검 설정 | Use one input method. Replay, help, skipping or thinking time makes this a self-review only. | 시작 전에 조건을 알린다 |
| 대역 수준 점검 설정 | This preview includes a self-review. Levels require six unaided live replies. | 대역에서 등급을 약속하지 않는다 |
| 수준 점검 과제 | Describe a change, Tell the outcome, State a position, Test your reasoning, Give a short talk, Answer the audience | Task 번호와 함께 한 과제만 보인다 |
| 연습용 전환 | Practice only · Help was used. You can finish and review your answers. | 해당 사유에 따라 Input changed. / A task was skipped. / A transcript was incomplete. / A reply could not be assessed.를 쓴다 |
| 수준 점검 리포트 | Response structure, Not measured, Review your six answers, How this level is calculated, Next attempt | 여섯 과제에 대한 연습 기준이다. CEFR과 발음 점수는 제공하지 않는다 |
| 상세 검토 | Review nine speaking skills, Wording checks, Exclude from assessment | 원문을 남기고 평가에서만 뺄 수 있음을 알린다 |
| 기기 내 받아쓰기 | Waiting for microphone permission. / Listening on this device. Stop to edit your answer. / Finishing dictation. / Check the words before you send. | 기기 내 처리를 확인한 뒤에만 해당 버튼을 제공한다 |
| 기기 내 받아쓰기 중단 | No words heard. Type or try again. / Dictation stopped. You can keep typing. / Draft limit reached. Shorten your answer to continue. | 현재 초안은 남긴다. 자동 제출하지 않는다 |

## 9. 개인 연습 (D-040)

| 위치 | 영어 문구 | 뜻 |
|---|---|---|
| 홈 | Daily practice, Practice steps, Start today’s routine | 시간은 About 15 min으로 안내한다 |
| 목표 | Choose a practice goal, Clarity, Precision, Fluency, Reasoning, Interaction, Persuasion | 난도와 별개다 |
| 역할 | Work scenario, Your role, Your counterpart | School consultation, Contract renewal, Delayed launch, Refund request |
| 리포트 | Could this detail help?, Before · Turn 1, After · Second answer, Only in your first answer | 차이를 나타내고 평가하지 않는다 |
| 복습 | Answer from memory, Save and reveal, Apply it in 2 minutes, Back to practice | 원문은 제출 뒤에 보인다 |
| 녹음 | Record and listen, Keep audio when I submit this turn, Keep audio with my saved answer, Delete saved audio | 브라우저 보관과 내보내기 제외를 구분한다 |
| 진행 | Your phrasebook, Find a phrase, Read the exchange, Then and now, Repeat a topic | 대역 기록은 Demo self-review로 표시한다 |
