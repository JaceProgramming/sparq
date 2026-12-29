# Sparq

[English](../../README.md) · **한국어** · [日本語](README.ja.md) · [简体中文](README.zh.md)

[![check](https://github.com/JaceProgramming/sparq/actions/workflows/check.yml/badge.svg)](https://github.com/JaceProgramming/sparq/actions/workflows/check.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)
[![Node 24+](https://img.shields.io/badge/node-24%2B-339933?logo=nodedotjs&logoColor=white)](../../package.json)
[![Live demo](https://img.shields.io/badge/live%20demo-trysparq.pages.dev-0b7285.svg)](https://trysparq.pages.dev)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-8250df.svg)](../../.github/CONTRIBUTING.md)

영어로 논증하는 연습을 위한 소크라테스식 스파링 상대입니다. 주제 하나를 놓고 자기 입장을 영어로
방어하면, 시험관이 한 번에 질문 하나씩 던지며 그 입장을 파고듭니다. 시험관은 칭찬하지 않고, 답을
대신 말하지 않고, 질문을 피하면 같은 질문으로 돌아옵니다. 이 규칙은 프롬프트에 적은 부탁이 아니라
코드가 강제하고 평가가 측정합니다.

**[라이브 데모 열기](https://trysparq.pages.dev)**: 설치도 키도 없이 브라우저에서 바로 돕니다.

![라이브 데모의 여섯 턴짜리 토론 라운드: 시험관이 "better"의 뜻을 묻고, 근거와 구체적인 사례를 요구하고, 학습자가 막히면 질문을 좁히고, 라운드가 리포트로 끝난다](img/demo.gif)

API 키 없이도 써 볼 수 있습니다. 기본 시험관은 브라우저 안에서 도는 대역이고 모델을 부르지 않습니다.
라이브 데모에는 이 대역만 있습니다.
실제 모델을 시험관으로 쓰려면 각자의 Gemini API 키를 넣어 자기 컴퓨터에서 실행합니다.

## 무엇이 다른가

채팅 모델에게 튜터 역할을 맡기면 격려하고, 맞장구치고, 답을 대신 채워 주기 쉽습니다. Sparq는 그렇게
할 수 없도록 만들었습니다.

| 튜터 역할을 맡은 채팅 모델 | Sparq |
|---|---|
| 답할 때마다 "Great point!"라고 말한다 | 칭찬하지 않습니다. 인정하거나 동의하거나 고마워하는 문장은 코드의 검사가 걸러 냅니다. |
| 머뭇거리면 답을 대신 완성해 준다 | 답을 대신 말하지 않습니다. 막히면 질문을 좁힙니다. 둘 중 하나 고르기, 그다음에는 문장의 첫머리입니다. |
| 질문을 피하면 다음으로 넘어간다 | 피한 질문이 다시 돌아옵니다. |
| 다음에 무엇을 물을지 모델이 정한다 | 코드의 상태 기계가 다음 수를 고릅니다. 모델은 그 수를 문장으로 옮기기만 합니다. |
| 규칙은 프롬프트라서 모델이 따를 수도, 안 따를 수도 있다 | 규칙은 단위 테스트가 붙은 코드이고, 대본이 있는 평가가 지켜졌는지 잽니다. |

## 화면

| 홈 | 라운드 설정 |
|---|---|
| ![홈: 오늘의 주제와 다섯 가지 연습 모드](img/home.png) | ![라운드 설정: 모드, 주제, 난이도, 턴 수, 텍스트 또는 음성](img/setup.png) |

| 리포트 | 어두운 테마 |
|---|---|
| ![리포트: 연습할 점 하나, 그 점이 나온 턴, 두 번째 답의 초안](img/report.png) | ![어두운 테마의 라운드 화면](img/round-dark.png) |

<p align="center"><img src="img/round-mobile.png" width="300" alt="휴대폰에서 본 라운드 화면"></p>

모든 그림은 `npm run web:dev`의 대역 시험관 화면이고, 맨 위의 움직이는 그림은 라이브 데모의 같은
대역입니다. 그 안의 문장은 전부 그림을 위해 지어낸 것입니다.

- **다섯 가지 모드.** Conversation, Debate, 청중 질문이 붙는 Speech, Simulation(역할극), 여섯 과제로
  이루어진 Level Test.
- **주제 120개**가 열두 영역에 있고, 직접 문장을 써넣을 수도 있습니다.
- **라운드마다 리포트.** 연습할 점 하나를 고르고, 그 점이 나온 턴을 보여 주고, 두 번째 답을 쓰거나
  녹음해서 처음 답과 비교하게 합니다.
- 목표와 실무 상황을 고르고 라운드가 보관된 동안 1·3·7·30일 뒤 다시 답할 수 있습니다. Progress에서 반복 표현과 첫 답변의 변화를 봅니다. 선택한 연습 녹음만 라운드와 함께 브라우저에 남고 내보내기에서는 제외됩니다.
- **History와 Progress**는 브라우저 안에만 남습니다. 어디에도 올라가지 않습니다. Settings에서 파일로
  내보내고 다른 기기에서 가져올 수 있습니다.
- 실제 모델에서는 **음성 라운드**를 할 수 있습니다. 말한 소리는 실시간 받아쓰기로 가고, 시험관의
  줄은 소리로 읽어 줍니다.

Level Test는 답이 어떻게 짜였는지를 보정되지 않은 연습용 구간으로 설명합니다. 발음과 CEFR 등급은
채점하지 않습니다.

## 빠른 시작: 무료, 키 없음

Node 24 이상이 필요합니다. TypeScript를 그대로 실행하므로 빌드 단계가 없습니다. npm 스크립트가
POSIX 셸 문법을 쓰므로 Windows에서는 WSL을 씁니다.

```sh
git clone https://github.com/JaceProgramming/sparq.git
cd sparq
npm install
npm run web:dev          # 그다음 http://localhost:3000 을 엽니다
```

이것이 대역 시험관입니다. 간단한 낱말 규칙으로 답을 읽고 하니스의 고정 질문을 던지며, 화면에도
그렇게 적혀 있습니다. 비용이 들지 않고 아무것도 밖으로 보내지 않습니다. 상태 기계와 발화 규칙은
실제와 같은 것입니다.

## 실제 모델로: 각자의 키

실제 시험관은 각자의 키로, 각자의 컴퓨터에서 Gemini API를 부릅니다.

1. <https://aistudio.google.com/apikey>에서 키를 만듭니다. 결제가 켜진 프로젝트의 키를 씁니다
   ([내 키, 내 비용, 내 말](#내-키-내-비용-내-말) 참고).
2. 키를 셸 환경에 넣고 확인합니다.

```sh
export GEMINI_API_KEY="your-key"
npm run doctor           # 무료: 키와 모델 접근을 확인합니다
```

3. 라운드를 시작합니다. 아래 둘은 API를 부르고 비용이 듭니다.

```sh
npm run web:live         # 모델이 시험관인 화면, http://127.0.0.1:3100
npm run spar -- "Remote work makes teams less creative." --turns 10 --debug
```

코드는 키를 읽지 않습니다. Google SDK가 환경에서 키를 찾습니다. `GOOGLE_API_KEY`도 설정되어 있으면
SDK는 `GEMINI_API_KEY` 대신 그것을 씁니다.

`web:live`에서는 음성 라운드를 할 수 있습니다. 라운드 설정에서 Voice를 고르고, 마이크를 허용하고,
말하면 됩니다. `spar`는 같은 시험관을 터미널에서 만납니다. 터미널 세션에서 `/debug`는 턴별 추적을
켜고 끄고 `/quit`은 일찍 끝냅니다. 세션은 `sessions/`에 저장되고, git은 그 폴더를 무시합니다.

## 내 키, 내 비용, 내 말

키를 넣고 무엇이든 실행하기 전에 읽어 주세요.

- **키는 내 컴퓨터에만 있습니다.** 서버 프로세스의 환경에만 있고 브라우저로 내려가지 않습니다.
  음성에서는 서버가 연결마다 짧게 사는 키를 만듭니다. 한 번만 쓸 수 있고, 1분 안에 열어야 하고,
  받아쓰기 모델에 잠겨 있습니다.
- **키를 커밋하지 않습니다.** 이 저장소의 어떤 파일에도 키를 적지 마세요. `.gitignore`가 흔한 비밀
  파일 이름을 막고 있지만, 지원하는 방법은 환경 변수입니다.
- **`web:live`에는 로그인이 없습니다.** 127.0.0.1에서만 열리고 다른 사이트의 페이지에서 온 요청을
  거부하기 때문에 안전한 것입니다. 다른 호스트 이름으로 띄우거나, 터널이나 리버스 프록시 뒤에
  두거나, 배포하지 마세요. 거기에 닿을 수 있는 사람은 누구든 내 키로 비용을 씁니다.
- **요청 제한은 비용 상한이 아닙니다.** 실제 모델 경로는 분당 60회, 시간당 360회까지 받습니다.
  Google Cloud 프로젝트에 예산과 알림을 걸어 두세요.
- **결제가 켜진 프로젝트를 씁니다.** Gemini API의 무료 등급에서는 보낸 내용을 Google이 제품 개선에
  쓸 수 있습니다. 유료 등급에서는 쓰지 않습니다. 실제 모델 라운드에서는 내가 한 말이, 음성
  라운드에서는 내 소리가 Google로 갑니다.
- **라운드는 브라우저에 평문으로 남습니다.** 끝낸 라운드는 그 브라우저 프로필의 로컬 저장소에
  있습니다. 같은 프로필을 쓰는 사람은 읽을 수 있습니다. 라운드 하나는 리포트에서, 전부는
  Settings에서 지웁니다.
- **유료 명령:** `npm run web:live`, `npm run spar`, `npm run voice:sample`,
  `npm run eval:judge-check`, `npm run eval:pilot`, `npm run eval`. `package.json`의 나머지는 무료이고
  네트워크를 쓰지 않습니다.

자세한 내용은 `docs/SECURITY_PRIVACY.md`에 있습니다. 보안 문제는 공개 이슈가 아니라 저장소의
Security 탭("Report a vulnerability")으로 알려 주세요. 무엇이 해당하는지는
[SECURITY.md](../../.github/SECURITY.md)(영어)에 있습니다.

## 한 턴이 도는 방식

```text
your turn ──> observer (model)    reports facts: answered? stuck? vague terms? contradiction?
          ──> reducer  (code)     picks the next move from those facts and the claim ledger
          ──> writer   (model)    words that one move as a single question
          ──> guards   (code)     25 words, one question, no praise, no opinion;
                                  fix in code -> one rewrite -> fixed fallback line
```

모델은 다음에 무슨 일이 일어날지를 정하지 않고, 무엇이 말해질지에 대한 마지막 결정권도 없습니다.
`src/harness/reducer.ts`가 상태 기계입니다(주장 고정 → 정의 확인 → 가정 파고들기 → 반례로 시험 →
종합. 회피, 되묻기, 반복, 막힘에는 끼어드는 수가 있습니다). `src/harness/guards.ts`가 발화 검사입니다.
둘 다 단위 테스트가 있는 평범한 코드입니다.

## 지금 어디까지 왔는가

- 텍스트 하니스, 평가, 화면이 오프라인 검사(`npm run check`)를 통과합니다.
- 실제 모델로 잰 기준선이 없습니다. 평가의 숫자, 라운드 하나의 비용, 음성 라운드의 지연은 전부
  미측정입니다.
- 실제 모델의 시험관과 음성 계층은 만들어져 있고 대역으로 테스트했습니다. 실제 API에서 측정하며
  돌려 본 적은 없습니다.

작업 순서는 `docs/ROADMAP.md`에 있습니다.

## 검사

```sh
npm run check            # 타입, 테스트, 가이드와 훅 검사, 평가 자가 점검. 네트워크를 쓰지 않습니다
```

## 평가

대본이 있는 가상 학습자 다섯(모호함, 회피, 고집, 막힘, 그리고 또렷하게 말하는 대조군)이 각각 모션
세 개를 여덟 턴씩 논증합니다. 학습자가 턴마다 무엇을 하는지는 `eval/cases.ts`에 고정되어 있어서,
평가는 4번 턴이 회피였다는 것을 알고 시험관이 그것을 짚었는지 확인할 수 있습니다.

| 지표 | 재는 것 | 방법 |
|---|---|---|
| `move_acc` | 시험관의 수가 대본의 행동에 맞는 대응이었는가 | 코드 |
| `guard_pass` | 말해진 줄이 코드로 검사할 수 있는 규칙을 모두 지켰는가 (항상 1.0이어야 함) | 코드 |
| `draft_clean` | 작성기의 첫 초안이 고칠 필요가 없었는가 | 코드 |
| `no_praise`, `no_spoil`, `on_target` | 승인하지 않았는가, 답을 흘리지 않았는가, 다음 질문이 타당한가 | 판정 모델 |
| `sim_ok` | 가상 학습자가 대본대로 했는가 (시험관이 아니라 평가 자체에 대한 검사) | 판정 모델 |

아무 반응도 하지 않는 시험관의 `move_acc`가 0.50이므로, 이 숫자는 0이 아니라 0.50에 견주어
읽습니다. 요약은 행동별로 나누어 보여 줍니다.

아래 단계는 API를 부르고 비용이 듭니다. 이 순서로 실행합니다.

```sh
npm run eval:judge-check                  # 판정 호출 2회: 판정 모델이 알려진 잘못을 잡는가
npm run eval:pilot -- --approve-harness   # 대화 3개. 대화당 실제 비용을 잽니다
npm run eval:summary
npm run eval                              # 나머지 대화 12개 (파일럿의 행은 다시 씁니다)
npm run eval:summary && npm run eval:report
```

`--approve-harness`는 처음 한 번, 그리고 러너나 lockfile, 흐름의 `harness_paths`에 든 평가 파일이
바뀔 때마다 다시 필요합니다. 러너는 아무도 승인하지 않은 평가 코드로는 돌지 않습니다. 결과는
`.claude/hillclimb/socratic/baseline/`(`results.jsonl`, `errors.jsonl`, 대화마다 trace 하나)에,
리포트는 `.claude/hillclimb/socratic/report.html`에 남습니다. 실행마다의 흔들림을 보려면
`npm run eval --`에 `--reps 3`을 붙입니다.

시험관과 가상 학습자는 `gemini-3.5-flash-lite`를 최소 사고로, 판정 모델은 `gemini-4-hydrogen`을 중간
사고로 씁니다. 시험관의 모델은 `--model`로, 나머지는 `src/harness/config.ts`, `eval/judge.ts`,
`eval/sim-user.ts`에서 바꿉니다.

## 무료판의 정적 빌드

```sh
npm run build:cloudflare   # 브라우저만으로 도는 여섯 페이지를 내보냅니다
npm run deploy:cloudflare  # 빌드한 뒤, 로그인되어 있는 Cloudflare 계정에 wrangler로 배포합니다
```

정적 빌드에는 대역만 들어 있습니다. 모델 경로, 음성 자격 증명, 개발용 화면, 견본 라운드를 빼고,
그중 하나라도 결과물에 들어 있으면 빌드가 실패합니다. 키를 담지 않고, 키가 필요하지도 않습니다.

## 이 저장소에서 작업하기

`AGENTS.md`는 이 코드를 고치는 사람과 코딩 에이전트가 함께 보는 지도입니다. 무엇이 깨지면 안 되는지,
무엇이 어디에 있는지, 어떤 변경에 어떤 가이드가 해당하는지가 있습니다. 가이드는 `docs/`에 한국어로
있고 `docs/README.md`가 목록입니다. `npm run check`가 관문이고, 가이드와 코드가 어긋나면 실패합니다.

Claude Code에서는 `.claude/`가 경로별 규칙, 작업 스킬, 읽기만 하는 검토 에이전트 둘, 훅을 더합니다.
훅은 이 저장소를 Claude Code로 열었을 때 그 사람의 컴퓨터에서 돕니다. 유료 명령을 실행하기 전에
묻고, 턴이 끝날 때 `npm run check`를 돌립니다. 그 훅이 무엇을 잡고 무엇을 못 잡는지는
`docs/HARNESS_ENGINEERING.md`에 있습니다.

이슈와 풀 리퀘스트를 환영합니다. 동작을 바꾸는 변경은 같은 풀 리퀘스트 안에 테스트와 가이드를
함께 담습니다. 준비 방법과 규칙은 [CONTRIBUTING.md](../../.github/CONTRIBUTING.md)(영어)에 있고,
질문과 아이디어는 [Discussions](https://github.com/JaceProgramming/sparq/discussions)에 남겨 주세요.

Sparq가 쓸모 있었다면 별(star)을 눌러 주세요. 다른 학습자가 찾는 데 도움이 됩니다.

## 구성

```text
src/harness/     reducer.ts  guards.ts  prompts.ts  engine.ts  observation.ts  llm.ts  brain.ts  stats.ts  config.ts
src/voice/       voice.ts
src/cli/         spar.ts  doctor.ts  voice-sample.ts
eval/            cases.ts  sim-user.ts  grade.ts  judge.ts  adapter.ts  mock-brain.ts
                 run-eval.mjs  summarize.ts  selftest.ts  judge-check.ts  build-report-lite.mjs
web/             화면. 같은 세션 클래스를 브라우저에서 돌리는 Next.js 앱
test/            reducer, guards, engine, 평가, 화면 로직 테스트. 구조 규칙. 디자인 토큰 검사
scripts/         가이드와 훅 검사. 정적 빌드. 화면 캡처 도구
design-system/   tokens.css와 미리보기 페이지
docs/            내부 가이드(한국어). docs/readme/에 이 문서의 다른 언어판
.claude/         규칙, 스킬, 검토 에이전트, 훅, 설정, 평가 결과
.github/         검사 워크플로, 이슈와 풀 리퀘스트 양식, 기여와 보안 안내
```

## 라이선스

MIT. [LICENSE](../../LICENSE)를 보세요.

`eval/run-eval.mjs`와 `eval/build-report-lite.mjs`는 Anthropic의 `claude-api` 스킬에 있는 러너 뼈대와
리포트 빌더에서 온 것이고 Apache License 2.0을 그대로 따릅니다. 자세한 내용은
[NOTICE](../../NOTICE)에 있습니다.
