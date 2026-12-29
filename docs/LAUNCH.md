# 저장소를 알리기

Sparq를 더 많은 사람이 찾고 써 보게 하려고 해 둔 것, 소유자가 이어서 할 것, 공개 데모와 그림을 다시
올리는 방법을 적는다. 무엇을 왜 그렇게 정했는지는 [DECISIONS.md](DECISIONS.md) D-037, D-038, D-039에 있다.

## 1. 되어 있는 것

2026-12-28 기준이다.

| 항목 | 상태 |
|---|---|
| 저장소 설명, 주제어 20개, 소셜 미리보기 그림 | 적용 |
| `README.md`와 한국어, 일본어, 중국어판: 배지, 데모 링크, 움직이는 그림, 차이를 적은 표 | 적용 |
| 공개 데모 `https://trysparq.pages.dev` | 열려 있다. 저장소의 홈페이지 칸에도 걸었다 |
| 검사 워크플로, 기여와 보안 안내, 행동 강령, 이슈와 풀 리퀘스트 양식 | 적용 |
| 릴리스 `v0.1.0`, Discussions와 안내 글 | 적용 |
| 소유자의 GitHub 프로필에 `sparq` 고정 | 적용 |
| 처음 온 기여자를 위한 이슈 둘(번역, Windows에서 실행) | 열려 있다 |
| 비밀 스캔과 푸시 보호, 비공개 취약점 제보, 코드 스캔, 의존성 보안 갱신, `main` 보호 | 켜져 있다 |

## 2. 공개 데모를 다시 올리기

화면(`web/`)이나 코어(`src/harness/`)가 바뀌면 데모가 저장소와 달라진다. `main`에 병합한 뒤 다시 올린다.
올리는 것은 소유자의 Cloudflare 계정에 닿는 일이므로 소유자가 요청했을 때만 한다.

```sh
npm run build:cloudflare
npx wrangler pages deploy .sparq-build/web/out --project-name trysparq --branch main
```

- 계정이 여럿이면 wrangler가 고르지 못하고 멈춘다. 소유자가 환경에 `CLOUDFLARE_ACCOUNT_ID`를 넣고 실행한다.
  계정 식별자는 저장소에 적지 않는다(D-039).
- 저장소 맨 위에서 실행하면 wrangler가 워크스페이스를 보고 멈출 수 있다. 그때는 저장소 밖의 디렉터리에서
  결과물의 절대 경로를 주고 실행한다.
- `npm run deploy:cloudflare`는 이 데모가 아니라 D-036의 Worker에 올린다. 그 주소는 어디에도 걸지 않는다.

올린 뒤에 확인한다.

- `/`, `/round`, `/history`, `/progress`, `/settings`, `/report`가 200이다.
- `/api/brain`, `/api/voice/key`, `/dev/states`, `/sessions`가 404다.
- 응답에 `Content-Security-Policy`와 `X-Frame-Options`가 있다.
- 올린 디렉터리에 소스맵, 키 모양의 문자열, 계정 이름이나 로컬 경로가 없다.
- 대역으로 라운드 하나가 리포트까지 간다.

## 3. 맨 위의 움직이는 그림을 다시 만들기

공개 데모의 대역 시험관과 세 턴 대화를 한 뒤 첫 답을 고쳐 비교한다. 그림에 쓰는 답은 지어낸 것이며
사람의 실제 기록은 쓰지 않는다. 촬영 순서와 입력 문장은 [demo.steps.json](readme/img/demo.steps.json)에 있다.

1. Codex SideTab에서 공개 데모를 열고 개인 기록이 없는 홈을 찍는다. 홈의 추천 주제는 날짜에 따라 바뀐다.
2. Conversation에서 “Robots should handle routine customer service.”를 선택한다. 목표는 Precision,
   난도는 Standard, 길이는 Quick · 3으로 두고 Report only를 체크한다.
3. 입력할 때마다 전체 페이지를 캡처한다. 리포트에서 첫 답과 두 번째 답의 인용을 확인하고 초안을
   고친 뒤 Compare in this tab을 누른다. 마지막으로 두 답변이 나란히 보이는 부분을 담는다.
4. 이번 판은 가로 1280픽셀 원본에서 왼쪽 192픽셀을 덜어 낸 뒤 944×728 영역을 썼다. 마지막 장면은
   세로 시작점을 734픽셀까지 옮겼다. 포인터와 클릭 표시를 더하고 ffmpeg로 96색 반복 GIF를 만들었다.
   답변 입력 간격은 0.17초, 초안 수정 간격은 0.22초, 마지막 비교는 4.55초다. 전체 64프레임, 24.5초다.
5. `docs/readme/img/demo.gif`를 교체하고 네 언어 README의 대체 텍스트를 함께 확인한다.

## 4. 별을 받으려면: 이어서 할 것

별은 써 본 사람이 누른다. 그래서 순서는 "눌러 볼 수 있게, 무엇이 다른지 한눈에, 그다음에 알리기"다.

소유자가 할 일:

- [ ] X에 글을 올린다. 5절의 초안에 `docs/readme/img/demo.gif`를 붙인다. 링크는 데모와 저장소 둘 다 넣는다.
- [ ] Hacker News의 Show HN에 올린다. 제목은 5절. 올린 뒤 몇 시간은 댓글에 직접 답한다.
- [ ] 언어별로 한 곳씩 올린다. 한국어는 GeekNews의 Show GN, 일본어는 Zenn이나 Qiita의 글, 중국어는 V2EX의
  分享创造. 영어는 Reddit의 r/EnglishLearning과 r/languagelearning인데, 올리기 전에 각 게시판의 홍보 규칙을 읽는다.
- [ ] 실제 모델로 음성 라운드를 하는 짧은 영상을 찍는다. 말로 하는 것이 이 제품의 본모습인데 데모와 그림은
  글자로 하는 대역만 보여 준다. 영상에는 본인의 목소리가 들어가므로 올릴지는 소유자가 정한다.
- [ ] 실제 모델의 기준선을 잰다(`/paid-run`). 숫자가 생기면 `README.md`의 "Where it stands"에 날짜와 방법과
  함께 싣는다. "규칙이 지켜졌는지 잰다"는 말은 숫자가 있을 때 힘이 생긴다.
- [ ] 개인 도메인을 마련하면 데모의 주소를 옮긴다(D-039의 "다시 볼 때").
- [ ] 들어온 이슈와 풀 리퀘스트에 빨리 답한다. 처음 며칠의 응답이 다음 기여를 부른다.

에이전트가 요청받으면 할 수 있는 일:

- 화면이 바뀐 뒤 데모와 그림을 다시 올리기(2절, 3절).
- `good first issue`가 붙은 이슈를 범위가 분명한 것으로 채워 두기.
- 새 릴리스의 노트 쓰기. 측정하지 않은 것은 노트에도 미측정이라고 적는다.
- `README.md`를 다른 언어로 옮기기. 번역본이 늘면 `README.md`의 언어 줄에 링크를 더한다.

## 5. 알리는 글의 초안

Show HN 제목: `Show HN: Sparq – a Socratic English sparring partner that is not allowed to praise you`

영어:

> Most AI English tutors say "Great point!" to everything. I built one that can't.
> Sparq is a Socratic sparring partner for spoken English. One question at a time. No praise. It never answers
> for you. The rules are code, not a prompt.
> Try it in the browser, no key: https://trysparq.pages.dev
> Open source (MIT): https://github.com/JaceProgramming/sparq

한국어:

> AI 영어 튜터는 뭘 말해도 "Great point!"라고 하죠. 그래서 그럴 수 없는 걸 만들었습니다.
> Sparq는 영어 논증을 위한 소크라테스식 스파링 상대입니다. 질문은 한 번에 하나, 칭찬 없음, 답을 대신 말하지
> 않음. 이 규칙은 프롬프트가 아니라 코드입니다.
> 키 없이 브라우저에서 바로: https://trysparq.pages.dev
> 오픈소스(MIT): https://github.com/JaceProgramming/sparq

일본어:

> AI 英語チューターは何を言っても "Great point!" と返します。だから、それができないものを作りました。
> Sparq は英語で議論するためのソクラテス式スパーリング相手です。質問は一度に一つ。ほめない。答えを代わりに
> 言わない。規則はプロンプトではなくコードです。
> キーなしでブラウザーからすぐ：https://trysparq.pages.dev
> オープンソース（MIT）：https://github.com/JaceProgramming/sparq

중국어:

> AI 英语家教不管你说什么都回一句 "Great point!"。所以我做了一个做不到这一点的。
> Sparq 是练习英语论证的苏格拉底式陪练。一次只问一个问题，不夸奖，不替你回答。规则是代码，不是提示词。
> 无需密钥，浏览器里直接试：https://trysparq.pages.dev
> 开源（MIT）：https://github.com/JaceProgramming/sparq

## 6. 알릴 때 지킬 것

- 측정하지 않은 효과를 말하지 않는다. 학습 효과, 실제 모델의 질문 품질, 비용, 음성의 지연은 미측정이다.
  데모의 시험관은 모델이 아니라 단어 규칙으로 도는 대역이라고 밝힌다.
- 소유자의 이메일 주소, 실명, Cloudflare 계정 이름이 들어간 주소를 글이나 저장소에 적지 않는다. 연락은
  저장소의 이슈, Discussions, 비공개 제보 양식으로 받는다.
- 사람의 실제 라운드, 세션 기록, 평가 trace를 그림이나 예시로 쓰지 않는다([SECURITY_PRIVACY.md](SECURITY_PRIVACY.md) 3절).
