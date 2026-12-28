# 문서 지도

Sparq의 내부 가이드다. 여기 적힌 것이 기준이고, 코드와 다르면 어느 한쪽을 고친다.
작업을 시작할 때는 저장소 루트의 `AGENTS.md`를 먼저 읽는다.

| 문서 | 답하는 질문 |
|---|---|
| [PRODUCT_CONTEXT.md](PRODUCT_CONTEXT.md) | 무엇을, 누구를 위해, 왜 만드는가. 무엇이 아닌가 |
| [ROADMAP.md](ROADMAP.md) | 어떤 순서로 만들고 각 단계는 언제 끝나는가 |
| [DECISIONS.md](DECISIONS.md) | 무엇이 정해졌고 무엇이 열려 있는가 |
| [GLOSSARY.md](GLOSSARY.md) | 이 말은 코드의 무엇인가 |
| [HARNESS_SPEC.md](HARNESS_SPEC.md) | 시험관은 언제 무엇을 하고 무엇을 말할 수 있는가 |
| [EVAL_GUIDE.md](EVAL_GUIDE.md) | 좋아졌는지를 어떻게 재는가 |
| [HANDOFF.md](HANDOFF.md) | 라운드 후 피드백이 실제 발화에 근거하는지 어떻게 재현하고 검증하는가 |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 코드는 어떻게 나뉘고 어디에 무엇을 꽂는가 |
| [ENGINEERING_PLAYBOOK.md](ENGINEERING_PLAYBOOK.md) | 코드를 어떻게 쓰고 바꾸는가 |
| [QUALITY_GATES.md](QUALITY_GATES.md) | 끝났다고 말하려면 무엇을 통과해야 하는가 |
| [UX_GUIDE.md](UX_GUIDE.md) | 화면은 어떻게 흐르고 어떤 상태를 갖는가 |
| [DESIGN_GUIDE.md](DESIGN_GUIDE.md) | 화면은 어떻게 보이는가 |
| [COPY_GUIDE.md](COPY_GUIDE.md) | 화면은 어떻게 말하는가 |
| [SECURITY_PRIVACY.md](SECURITY_PRIVACY.md) | 키, 비용, 사람의 기록을 어떻게 다루는가 |
| [HARNESS_ENGINEERING.md](HARNESS_ENGINEERING.md) | 에이전트가 일하는 방식을 무엇이 잡아 주는가 |
| [LAUNCH.md](LAUNCH.md) | 저장소를 어떻게 알리고, 공개 데모와 그림을 어떻게 다시 올리는가 |

`docs/readme/`에는 내부 가이드가 아니라 저장소 첫 화면인 `README.md`의 한국어, 일본어, 중국어판과 거기에 싣는
화면 그림이 있다.

## 문서를 고칠 때

- 한 가지 사실은 한 문서에만 적고 나머지는 그 문서를 가리킨다.
- 코드의 이름을 적을 때는 백틱으로 감싼다. `npm run verify:harness`가 백틱 안의 파일 경로와
  npm 명령이 실제로 있는지, 명세와 평가 가이드의 용어와 기본값이 코드와 같은지 검사한다.
- 측정한 값에는 날짜와 방법을 붙인다. 측정하지 않은 값은 "미측정"이라고 쓴다.
- 정해지지 않은 것은 "제안"이나 "미정"으로 표시하고 [DECISIONS.md](DECISIONS.md)에 올린다.
- 문서는 한국어로, 코드에 관한 이름은 영어 그대로 쓴다.
