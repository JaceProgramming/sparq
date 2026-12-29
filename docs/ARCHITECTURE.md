# 아키텍처

코드가 어떻게 나뉘어 있고 어느 방향으로만 의존하는지를 적는다. 규칙 중 기계로 검사할 수 있는
것은 `test/architecture.test.ts`가 검사한다.

## 1. 한 문장 요약

코어(`src/harness/`)는 텍스트를 받아 시험관의 한 줄을 돌려주는 순수한 세션 로직이고,
모델, 음성, 저장소, 화면은 모두 코어 바깥에서 꽂는 어댑터다. 그래서 **모델 연결은 마지막에
꽂는 어댑터**이고, 화면과 나머지 시스템은 모델 없이 먼저 만들고 검사할 수 있다.

## 2. 현재 구조

```
src/harness/        코어. 전송 수단과 화면을 모른다
  types.ts          State, Move, Ledger, Brain 등 공용 타입
  observation.ts    관측 스키마 (zod)
  reducer.ts        상태 기계. 순수 함수
  guards.ts         발화 검사와 고정 문장. 순수 함수
  prompts.ts        프롬프트 문구와 입력 조립
  engine.ts         SparSession: 한 턴을 조립하고 TurnLog를 남긴다
  record.ts         끝난 라운드를 SessionRecord로 만든다
  config.ts         역할별 모델 설정과 한도
  stats.ts          학습자 발화의 말버릇 표시와 집계
  failure.ts        LlmFailure: 호출은 돌아왔지만 쓸 수 없는 응답. SDK를 모른다
  llm.ts            Gemini SDK를 부르는 유일한 코어 파일
  brain.ts          Brain의 실제 구현 (ModelBrain)
src/voice/          음성의 서버 쪽. voice.ts가 시험관의 줄을 읽고, 받아쓰기 연결의 짧게 사는 키를 만든다
src/cli/            진입점. 터미널 세션(spar), 자격 점검(doctor)
eval/               평가. 코어를 쓰지만 코어는 평가를 모른다
test/               단위 테스트와 구조 테스트
scripts/            개발 하니스 검사, 무료 게이트의 오프라인 가드
design-system/      디자인 토큰과 미리보기
web/                화면. Next.js App Router, 자체 package.json을 가진 npm 워크스페이스
  app/              페이지와 스타일. theme.css는 Tailwind의 테마를 토큰으로만 채우고, ui.css는 구성 요소의 클래스다
    api/            서버 경로. brain(두뇌의 두 호출), voice/speak(읽기), voice/key(받아쓰기의 짧게 사는 키)
    round/          라운드 화면. voice.ts(마이크, 받아쓰기 연결, 시험관의 목소리), voice-standin.ts(음성 대역)
  components/       화면 조각. live-view.tsx(라이브 라운드), report-view.tsx(리포트)
  lib/              React를 모르는 로직: round-machine.ts(상태 기계), round-driver.ts(상태 기계가 정한 일을 세션과
                    목소리로 실행), report-model.ts(리포트의 계산 구간),
                    standin-brain.ts(대역 두뇌), voice-standin.ts(음성 대역의 순수한 부분),
                    hearing.ts(받아쓰기 연결의 메시지와 들은 것에 대한 판단), pcm.ts(소리를 숫자로),
                    voice-wire.ts(음성 경로와 주고받는 모양), brain-wire.ts(두뇌 경로와 주고받는 모양),
                    copy.ts(코어의 이름을 화면 문구로), rounds.ts(브라우저 안의 저장)
  fixtures/         지어낸 세션 기록 셋. scripts/make-fixtures.ts가 쓴다
docs/               내부 가이드
```

## 3. 의존 방향

```
진입점 (src/cli, web/)  ─>  어댑터 (brain, voice, 이후 store, critic)  ─>  코어 (reducer, guards, engine, types)
eval/ , test/  ─────────────────────────────────────────────────────────────>  코어
```

- 코어는 진입점, 평가, 테스트를 import하지 않는다. 음성 어댑터(`src/voice/`)도 불러오지 않는다.
- `reducer.ts`와 `guards.ts`는 타입 외에는 아무것도 import하지 않고, 비동기 코드, 시간, 난수,
  파일, 네트워크, 환경 변수를 쓰지 않는다. 호출이 끝난 뒤에도 남는 상태를 두지 않는다: 모듈 맨 위에
  다시 대입할 수 있는 변수를 두지 않고, 위치를 기억하는 정규식(`g`, `y` 플래그)은 `replace`나
  `match`처럼 매번 처음부터 읽는 호출 안에서만 쓴다. 같은 입력에 같은 출력이 나와야 전이를 테스트로
  고정할 수 있다.
- 평가의 정답지(`eval/cases.ts`, `eval/grade.ts`, `eval/mock-brain.ts`)는 실행될 때 reducer를 불러오지
  않는다. 다른 모듈을 거쳐서도 그렇다. `engine.ts`처럼 reducer를 쓰는 모듈을 불러오는 것도 여기에
  든다. 하나뿐인 예외는 `eval/grade.ts`가 가져오는 `turnKind`다. 이유는 [EVAL_GUIDE.md](EVAL_GUIDE.md) 2절.
- 모델 SDK(`@google/genai`, D-027)는 `src/harness/llm.ts`와 진입점(`src/cli/spar.ts`, `src/cli/doctor.ts`,
  `eval/judge-check.ts`)에서만 import한다. 모델 호출 방식이 한 곳에 있어야 바꾸기 쉽다.
- 세션과 그 기록(`src/harness/engine.ts`, `src/harness/record.ts`, `src/harness/stats.ts`)은 실행될 때
  SDK와 Node의 모듈을 불러오지 않는다. 다른 모듈을 거쳐서도 그렇고, 불러오는 패키지는 `zod`뿐이다.
  화면이 브라우저에서 같은 세션 로직을 돌리기 때문이다. 그래서 `LlmFailure`는 `llm.ts`가 아니라
  `src/harness/failure.ts`에 있고, `engine.ts`는 `Brain`을 인자로 받을 뿐 `brain.ts`를 불러오지 않는다.
- 화면(`web/app`, `web/components`, `web/lib`, 서버 경로인 `web/app/api/`는 빼고)은 코어에서 세션(`engine.ts`),
  기록(`record.ts`, `stats.ts`), 고정 문장(`guards.ts`), 관측의 모양(`observation.ts`), 실패의 종류(`failure.ts`),
  설정과 타입만 불러온다.
  SDK, `llm.ts`, `brain.ts`, Node의 모듈, `src/cli`, `eval/`은 다른 모듈을 거쳐서도 불러오지 않는다. 페이지가
  불러오는 것은 전부 브라우저로 가기 때문이다.
  두뇌 자리에는 `web/lib/standin-brain.ts`나, 서버가 모델을 부르도록 켜졌을 때 `web/lib/remote-brain.ts`가 선다.
- 서버 경로(`web/app/api/`)는 서버에서만 돌고, 화면 가운데 소유자의 키로 모델을 부르는 유일한 곳이다(D-026).
  셋이 있다. `web/app/api/brain/route.ts`는 `brain.ts`를 거쳐 두뇌의 두 호출을 한다.
  `web/app/api/voice/speak/route.ts`와 `web/app/api/voice/key/route.ts`는 `src/voice/voice.ts`를 거쳐 시험관의
  줄을 읽고 받아쓰기 연결의 키를 만든다(D-029). 어느 경로도 SDK를 직접 불러오지 않고, `llm.ts`와 `prompts.ts`도
  직접 부르지 않는다. `src/voice/voice.ts`는 두뇌와 프롬프트와 세션을 불러오지 않는다. 읽을 줄을 받을 뿐 짓지
  않는다(D-005). 화면은 서버 경로를 불러오지 않고 HTTP로만 부른다. `test/architecture.test.ts`가 이것들을 검사한다.
- 화면이 Google에 직접 여는 것은 받아쓰기 연결 하나다(`web/lib/hearing.ts`). 서버가 만든 짧게 사는 키로 열고,
  키에 모델과 받아쓰기 설정이 잠겨 있다. 브라우저는 SDK 없이 WebSocket으로 붙는다. SDK를 화면에 실으면 위의
  규칙이 깨지고 브라우저에 갈 필요가 없는 코드가 함께 간다. 그래서 연결의 주소와 메시지를 SDK의 웹 빌드에서 읽어
  옮겼고(D-029), SDK를 올릴 때 이 파일을 다시 본다. 이 밖의 화면 파일은 Google의 주소를 적지 않는다.
  `test/architecture.test.ts`가 검사한다. 검사는 주석까지 파일의 글자 전체를 읽는다. 템플릿 문자열로 이어 붙인 주소는
  주석을 걷어 내는 읽기에서 주석처럼 보여 빠질 수 있기 때문이다.
- 브라우저와 서버가 주고받는 모양은 `web/lib/brain-wire.ts`와 `web/lib/voice-wire.ts`에 있다. 서버 경로가
  요청을 받아 답하는 일도(`answerCall`, `answerSpeak`, `answerKey`) 이 파일들에 있고 모델을 부르는 함수를 인자로
  받는다. 그래서 테스트가 네트워크와 키 없이 그 일을 돌린다. 다른 사이트에서 온 요청은 세 경로 모두
  `foreignRequest` 하나로 거부한다.
  경로 파일은 스위치를 읽고 `brain.ts`의 두뇌를 만들어 넘길 뿐이다. 실패는 두 가지로 건너간다. 모델이 쓸 수
  없는 응답을 돌려준 것(`LlmFailure`)은 그대로 건너가 브라우저의 세션이 서버에서와 똑같이 처리한다. 그 밖의
  실패는 같은 턴을 다시 보내면 풀릴지를 함께 보낸다. 그 판단은 `src/harness/failure.ts`의 `passingFault`
  하나가 하고, 터미널 세션(`src/cli/spar.ts`)도 같은 것을 쓴다.
- 서버 경로의 두뇌는 `defaultConfig()`로 만들고, 브라우저의 세션은 자기 설정으로 guards를 돈다. 지금은 단어
  한도가 같다. 화면이 단어 한도를 바꾸게 되면 그 값을 요청에 실어 두 쪽이 같은 한도를 쓰게 한다.
- 화면의 판단은 React 밖의 순수 함수에 둔다. 라이브 화면의 전이는 `web/lib/round-machine.ts`의
  `transition`, 리포트에 실을 것은 `web/lib/report-model.ts`의 `buildReport`가 정하고 컴포넌트는 그 결과를
  그린다. 그래야 화면의 동작을 브라우저 없이 `node --test`로 고정할 수 있다. 상태 기계가 정한 일(여는 문장, 턴
  보내기, 목소리 멈추기)을 세션과 목소리에 실행하는 것은 `web/lib/round-driver.ts`의 `runEffect`이고, 테스트가 같은
  함수로 라운드를 걷는다. 음성 라운드에서 틀 줄은 `web/lib/hearing.ts`의 `lineToSpeak`만 정한다.
  `web/app/round/voice.ts`는 어떤 줄도 직접 읽지 않고(`view.line`도, 그것을 꺼내는 구조 분해도),
  `web/app/round/use-round.ts`는 세션을 직접 부르지 않고 효과를 `runEffect`로 보낸다(D-005).
  `test/architecture.test.ts`가 둘을 검사한다.
- 모델 id 문자열은 `src/harness/config.ts`, `src/cli/doctor.ts`, `eval/judge.ts`, `eval/sim-user.ts`,
  그리고 가격표가 있는 `eval/summarize.ts`에만 둔다. `package.json`의 평가 스크립트가 `--model`로 적는
  값은 `config.ts`의 `BRAIN_MODEL`과 같아야 한다.
- 요청에 `temperature`, `topP`, `topK`, `thinkingBudget`을 넣지 않는다. 모델의 행동은 생각의 단계
  (`thinkingLevel`, 설정의 `thinking`)와 프롬프트로 조정하고, 일관되어야 하는 부분은 샘플링 값이 아니라
  코드(reducer, guards)가 맡는다. Gemini 3 이후의 모델은 토큰 수가 아니라 단계로 생각의 양을 정한다.
- 구조화된 출력은 같은 zod 스키마를 JSON Schema로 바꿔 API에 주고, 돌아온 글을 다시 zod로 검사한다.
  API가 스키마를 지켰다고 믿지 않는다.
- 상대 경로 import는 `.ts` 확장자까지 적는다. 빌드 단계 없이 Node가 타입을 벗겨 바로 실행한다.

## 4. 포트

코어가 바깥 세계에 요구하는 인터페이스다. 코어의 타입으로 있는 것은 `Brain`뿐이다.

| 포트 | 상태 | 역할 | 구현 |
|---|---|---|---|
| `Brain` | 있음 (`src/harness/types.ts`) | `observe`, `write`. 하니스가 언어 모델을 필요로 하는 두 지점 | `ModelBrain`, 평가용 `MockBrain` |
| `Transport` | 진입점 안에 있음. 코어의 타입은 없다 | 학습자의 말을 텍스트로 들여오고 시험관의 한 줄을 내보낸다 | 터미널(`spar.ts` 안), 화면의 텍스트 입력, 화면의 음성(`web/app/round/voice.ts`)과 음성 대역 |
| `Store` | 계획 | 세션 기록을 저장하고 불러온다 | 지금은 `sessions/`의 JSON 파일 |
| `Critic` | 계획 | 세션이 끝난 뒤 리포트의 생성 구간을 만든다 | 모델 구현, 화면 개발용 고정 응답 |

음성 계층은 `Transport`다. 시험관의 문장을 새로 짓지 않고, guards를 통과한 텍스트를 소리로
전달만 한다. 그래야 평가가 잰 것과 실제로 말해지는 것이 같다. 화면의 음성은 세션이 돌려준 줄을 그대로 서버의
읽기 경로에 보내고, 돌아온 소리를 그대로 튼다. 읽게 보내는 줄은 라운드 운전기(`web/lib/round-driver.ts`)가 세션의
`final`로 만든 사건의 줄이고, 트는 줄은 `lineToSpeak`가 화면에서 찾은 줄이다. `test/web-voice.test.ts`가 그 두 코드를
그대로 돌려, 읽게 보낸 문장과 튼 문장이 `TurnLog`의 `final`과 글자 그대로 같은지 본다. 음성 계층이 코어에 넘기는 것은 받아쓴 텍스트와 `Signals`(침묵 시간, 발화 시간)이고,
침묵이 `stuckSilenceMs`를 넘으면 빈 턴을 넘긴다. 같은 일을 하는 상태 기계(`web/lib/round-machine.ts`)를 음성
대역과 실제 음성이 함께 쓰고, 들은 것에 대한 판단은 `web/lib/hearing.ts`의 순수 함수에 있다.

말의 시작은 받아쓰기가 알린다(D-010). 음성 계층이 지킬 것은 셋이고, 지금은 이렇게 지킨다.

- 말했는지 애매하면 말한 것으로 본다. 작게 말한 사람을 침묵으로 읽으면 막힘으로 처리되어 벌이 된다. 받아쓰기가
  글자를 하나라도 보내거나 말의 시작을 알리면 말한 것이다. 침묵은 허용 시간에 1초를 더 기다린 뒤에야 정한다.
- 소리가 없던 턴은 받아쓴 글이 아니라 빈 턴으로 넘긴다. 받아쓰기 엔진은 무음에서 없는 말을 지어낼 수 있다.
  학습자의 차례에는 말이 없는 구간도 보내므로(D-010), 지어낸 말이 있으면 말의 시작으로 읽혀 침묵이 막힘으로
  넘어가지 않는다. 그런 일이 있는지는 미측정이다.
- 말의 앞머리가 잘린 채 받아쓰기에 가지 않는다. 학습자의 차례가 시작된 때부터의 소리를 탭의 메모리에 두었다가
  연결이 들을 수 있게 되면 순서대로 보낸다.

셋 다 실제 엔진으로는 확인하지 않았다.

## 5. 세션 기록

끝난 라운드는 `src/harness/record.ts`의 `sessionRecord`가 `SessionRecord`로 만든다. `npm run spar`는
그것을 `sessions/<시각>.json`에 저장하고, 화면과 리포트는 이 모양을 입력으로 삼는다. JSON으로 왕복되는
값만 담는다.

| 키 | 내용 |
|---|---|
| `version` | 기록의 모양. 지금은 1. 칸의 뜻이 바뀌면 올린다 |
| `motion` | 모션 문장 |
| `input` | 학습자의 턴이 들어온 방식: `text` 또는 `voice` |
| `startedAt`, `endedAt` | ISO 8601 시각. 진입점이 넘겨준다 |
| `ended` | `closed`는 하니스가 닫는 문장을 말한 라운드, `stopped`는 그 전에 끝난 라운드다. 학습자가 끝냈거나, 풀리지 않는 오류로 더 갈 수 없었다 |
| `settings` | 그 라운드의 `maxTurns`, `maxWords`, `stuckSilenceMs` |
| `ledger` | 끝났을 때의 원장: thesis와 그 변천, 주장, 정의, 약점, 모순 |
| `transcript` | `{speaker, text}`의 배열 |
| `log` | 턴별 `TurnLog` |
| `stats` | `speechStats` 결과: 턴 수, 빈 턴 수, 단어 수, 턴당 단어, 말버릇 집계 |

이 파일은 학습자 본인의 발화를 담는다. git에 올리지 않는다([SECURITY_PRIVACY.md](SECURITY_PRIVACY.md)).
웹 음성 라운드의 `voiceTimings`는 코어의 세션 기록을 바꾸지 않고 브라우저 저장 항목에 붙는다.
`web/lib/voice-diagnostics.ts`의 줄 번호, 단계별 시간, 종료 시점의 상태만 담고, 값이 없는 이전 라운드도 열 수 있다.

## 6. 화면을 모델 없이 만드는 법

화면 작업은 실제 모델을 부르지 않는다.

- 리포트, 기록, 진행 화면은 저장된 세션 기록 모양의 고정 데이터로 만든다. 고정 데이터는
  `web/fixtures/`의 세 파일이고, `node scripts/make-fixtures.ts`가 대본대로 `SparSession`을 돌려 쓴다.
  `test/fixtures.test.ts`가 파일이 그 결과와 같은지 본다. 개발용 빌드에서만 화면에 나온다.
- 라운드 화면은 `Brain` 대역(`web/lib/standin-brain.ts`)으로 `SparSession`을 돌린다. 대역은 낱말 규칙으로
  턴을 읽고 하니스의 고정 문장으로 답한다. 상태 전이와 발화 규칙은 실제와 같고 비용이 없다.
  `npm run web:dev`로 연 화면은 늘 대역을 쓴다. 이 스크립트는 `SPARQ_LIVE=0`으로 서버를 띄우므로 `web/`의
  `.env` 파일이 스위치를 켜지 못한다. 서버 경로가 모델을 부르는 것은 소유자가 `npm run web:live`로 연
  서버뿐이고(`SPARQ_LIVE=1`), 그 서버는 이 컴퓨터의 3100번에서만 열린다. 화면이 어느 두뇌를 쓰는지는
  서버가 켜질 때 `web/next.config.ts`가 같은 스위치에서 정해 화면의 코드에 적는다(`web/lib/examiner.ts`).
  그래서 화면은 그리기 전에 알고, 서버에 묻지 않는다. 서버 경로는 스위치를 호출마다 서버에서 다시 읽는다.
  실제 모델의 서버는 빌드 폴더를 따로 쓴다(`web/next.config.ts`의 `distDir`). Next는 한 폴더에 개발 서버를 하나만 허락하므로,
  폴더가 같으면 나중에 띄운 서버가 멈추며 먼저 뜬 서버의 주소와 그것을 끄는 명령을 알려 준다. 폴더를 나누어
  `web:dev`가 실제 모델의 서버 옆에서 그대로 뜨게 했다. 화면 작업과 찍기는 `npm run web:dev`의 서버로만 한다.
  화면은 `<html>`의 `data-examiner`에 서버의 시험관을 적고, `scripts/shoot.mjs`는 주소와 상관없이 그 값이
  `live`인 페이지를 거부한다. 3100번도 거부한다.
  `eval/mock-brain.ts`를 쓰지 않는 것은 그것이 평가의 대본을 받아 움직이는 대역이기 때문이다.
- 끝낸 라운드는 `web/lib/rounds.ts`가 브라우저의 로컬 저장소에 둔다(D-017). 도중에 떠난 라운드도 거기에 남고,
  탭을 닫거나 새로 고칠 때 진행 중이던 라운드도 그때 남긴다. 세션 기록에 없는 것(보냈지만 읽히지 않은 말,
  다시 말한 답)은 기록 옆에 따로 둔다. 저장된 글을 읽을 때는 세션 기록의 모양인 것만 받는다
  (`web/lib/record-check.ts`). 브라우저가 쓰기를 거부하면 라운드는 탭의 메모리에 남고 화면이 그렇게 알린다.
  테마와 새 라운드의 턴 수도 같은 저장소에 있다(`web/lib/settings.ts`).
- Progress의 숫자는 `web/lib/progress-model.ts`가 저장된 기록에서 만든다. 리포트가 쓰는 숫자 그대로다.
- 리포트의 생성 구간은 `Critic` 포트 뒤에 두고, 화면은 고정 응답으로 만든다.
- 실제 음성은 소유자의 실제 모델 서버에서만 돈다(D-029). `web/app/round/voice.ts`가 마이크와 받아쓰기 연결과
  시험관의 목소리를 맡고, 음성 대역과 같은 사건을 상태 기계에 넣는다. 마이크를 얻은 라운드의 기록은 `input`을
  `voice`로 적는다. 무료 서버에서는 음성을 대역(키 입력을 발화로, 타이머를 침묵으로)으로 흉내 낸다.
  `web/lib/voice-standin.ts`와 `web/app/round/voice-standin.ts`가 그것이고 개발용 빌드의 설정에서만 고를 수 있다.
  듣거나 말하지 않으므로 그 라운드의 기록은 `input`을 `text`로 적는다. 턴이 모두 타이핑된 것이기 때문이다.

화면이 코어의 타입을 그대로 쓰면 코어가 바뀔 때 타입 검사가 화면의 어긋남을 잡는다.
화면 쪽에서 `Move`나 `State`의 문자열을 다시 선언하지 않는다.

## 7. 계획된 구조

그 단계의 결정([DECISIONS.md](DECISIONS.md))이 난 뒤에 만든다.

```
src/critic/    Critic 구현. D-018
src/store/     Store 구현. 화면의 저장은 `web/lib/rounds.ts`에 있다(D-017). 서버 저장이 생기면 여기에 둔다
```

## 8. 실행 환경

- Node 24 이상. TypeScript 파일을 빌드 없이 실행한다. 그래서 `enum`, `namespace`, 생성자 매개변수
  속성처럼 지워지지 않는 문법은 쓸 수 없다(`erasableSyntaxOnly`).
- 테스트는 `node --test`, 타입 검사는 `tsc --noEmit`.
- 런타임 의존성은 `@google/genai`와 `zod` 둘이다. 의존성을 더하는 일은 결정 사항이다.
- `web/`은 따로 빌드한다(`npm run web:build`). 그 의존성(Next.js, React, Tailwind, 두 글자체 패키지)은
  `web/package.json`에 있고 루트의 것이 아니다(D-011). 화면은 코어를 빌드된 패키지가 아니라 소스로
  불러오고, 그래서 Next의 작업 디렉터리 뿌리를 저장소 맨 위로 잡는다(`web/next.config.ts`).
- 자격 증명은 SDK가 찾는다(`client()`는 인자 없이 만든다). 코드가 키를 읽거나 넘기지 않는다.
  읽기 모델은 v1beta API에만 있어서 `speak()`는 API 버전만 다른 클라이언트를 따로 둔다. 받아쓰기 연결의 짧게
  사는 키를 만드는 `liveKey()`도 `LIVE_API_VERSION`(`src/harness/config.ts`)의 클라이언트를 따로 둔다. 키는 어느
  쪽도 SDK가 찾는다. 짧게 사는 키를 만드는 것은 모델을 부르지 않는다. 그 호출에 비용이 드는지는 확인하지 않았다. 그 키로 연 연결이 들은
  소리에 비용이 든다.
- `speak()`는 흘려 받은 소리를 모아 한 덩어리로 돌려준다(`collectSpeech`). 읽기가 끝나지 않은 채 끝났다고
  알린 스트림(`failed`, `cancelled`, `incomplete`, `budget_exceeded`)은 받은 소리가 있어도 통째로
  `LlmFailure`(`truncated`, 소리가 하나도 없었으면 `empty`)가 된다. 줄의 일부만 말하지 않기 위해서다(D-005).
  `requires_continuation`은 도중에는 끝이 아니다. SDK가 같은 읽기를 스스로 이어 받는다. 스트림이 닫힐 때의 마지막
  상태가 그것이면 SDK가 잇지 못한 것이므로 끝나지 않은 읽기로 실패한다. 스트림의 오류 사건은 모델의 응답이 아니라
  API의 오류이므로 [HARNESS_SPEC.md](HARNESS_SPEC.md) 8절처럼 오류 그대로 던진다. 화면의 음성은 끝나지 않은 읽기와
  빈 읽기(`LlmFailure`)를 한 번 더 부를 만한 것으로 보고, API의 오류는 두뇌처럼 `passingFault`로 가린다
  (`web/lib/voice-wire.ts`의 `speechRetryable`, D-029). 읽기가 실패해도 라운드가 그 줄에 걸리지 않으므로 한 번은
  더 부른다. 실제 API가 어떤 끝 상태를 얼마나 자주 보내는지 보고 다시 정한다(미측정).
  끝을 알리지 않고 멈춘 스트림은 `speak()`가 잡지 않고, 마지막 상태를 `ended`에 남겨 `npm run voice:sample`이
  출력한다. 화면에 소리를 보내는 읽기 경로는 `ended`가 `completed`가 아닌 읽기를 모두 끝나지 않은 읽기로
  거절한다(`answerSpeak`). 줄의 일부일 수 있는 소리는 틀지 않는다. 화면의 음성은 한 줄의 읽기를 20초까지
  기다리고, 실패한 읽기를 그 줄이 화면에 오를 때 다시 부르지 않는다. 실제 API가 끝에 무엇을 보내는지는 미측정이다.

## 훈련 경로 (D-034)

웹에서 선택한 훈련은 세션의 원장에 들어간다. 다음 수는 reducer가 고르고, 수준 점검의 고정 과제와 웹의 종료 문구는 작성기를 건너뛴다. 웹의 실제 모델 경로는 본문과 호출량을 제한한다. 관측 응답의 선택 교정은 원문 일치를 검사해 턴 옆에 기록하고 수 선택에는 사용하지 않는다. 브라우저의 `web/lib/coach.ts`가 리포트와 홈, 진행 화면에 쓰는 근거를 계산한다.

## 개인 연습과 공개 정적 빌드 (D-035, D-036)

- `web/lib/study.ts`는 저장된 라운드에서 다음 연습과 최근 일주일의 통계를 구한다. 홈과 무료 리포트에서 직접 시작을 누른 경우에만 탭 메모리에 일회용 시작 요청을 둔다. 새로고침, 붙여 넣은 주소, 30초 지난 요청은 설정 화면으로 들어간다. 라운드의 원문은 주소에 넣지 않는다.
- `web/lib/round-machine.ts`가 명시적 되묻기와 무응답, 기기 중단과 요청한 도움을 구분한다. 발표와 질의응답 및 수준 점검은 위의 침묵 타이머에서 제외한다. `web/lib/local-dictation.ts`는 무료 화면의 선택적 텍스트 입력 보조이며, 학습자가 확인 후 제출한 글만 세션에 전달한다.
- `npm run build:cloudflare`는 `scripts/build-cloudflare.mjs`를 통해 별도 빌드 디렉터리를 만든다. Next.js 정적 내보내기에서 서버 경로, 개발 화면과 예시 기록을 제외하고, 각 문서에 대역이 지정됐는지 확인한다. 기존 로컬 앱의 개발 설정은 바꾸지 않는다.
- `web/wrangler.json`은 정적 파일만 가리킨다. 대상 계정을 명시한 뒤 `npm run deploy:cloudflare`로 빌드와 배포를 수행한다. 배포 후 여섯 페이지를 직접 열고 API와 개발 주소가 404인지 확인한다.

## 브라우저 복습 (D-040)

- `web/lib/goals.ts`는 연습 목표와 역할 연습용 고정 상황, `web/lib/practice-cycle.ts`는 복습일, 표현 목록과 같은 조건 대조를 계산한다. 모두 브라우저 기록에서 읽으며 별도 모델 호출이 없다.
- `web/lib/rounds.ts`의 라운드에 선택 필드로 복습 답과 기기 전용 녹음을 둔다. `web/components/local-clip.tsx`가 선택한 녹음만 변환하고 재생에 쓰는 임시 주소를 해제한다. 소리의 보관과 삭제는 [보안과 개인정보](SECURITY_PRIVACY.md)를 따른다.
