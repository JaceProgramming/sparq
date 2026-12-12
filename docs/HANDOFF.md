# 라운드 종료 후 피드백 근거 검사

2026-12-13에 `codex/feedback-grounding` worktree에서 실행했다. 기준 커밋은 `36b3320`이다.
합성 영어 발화 15개를 조합해 15건을 검사했다. **수정 전에는 14건이 통과하고 F02가 실패했다. 수정 후에는 15건이 모두 통과했다.**
F02의 인용 범위 한 곳만 고쳤다. 단계 기준과 화면 구성은 그대로 두었고 라운드 중 코칭은 추가하지 않았다.

| 최종 검사 | 결과 |
|---|---|
| 피드백 검사 전체 / 대표 3건 별도 실행 | 15건 통과 / 3건 통과 |
| `npm run check` | 타입 검사 통과, 테스트 364건 통과(신규 15건 포함), 개발 하니스 검사 39건 통과, 평가 자가 점검 통과 |

## 다시 실행하기

Node.js 24 이상과 잠금 파일 기준 의존성이 있는 worktree 루트에서 실행한다. 이번 확인에는 Node.js 26.13.1을 썼다.

```sh
node --import ./scripts/offline.mjs --test --test-reporter=spec test/feedback-grounding.test.ts
node --import ./scripts/offline.mjs --test --test-name-pattern='F02|F05|F10' test/feedback-grounding.test.ts
npm run check
```

첫 명령은 15건 전체, 둘째는 대표 3건과 그 실제 출력, 셋째는 저장소 전체 무료 검사다.
[합성 발화와 고정 관측](../test/feedback-fixtures.ts)과 [실행 및 기대값](../test/feedback-grounding.test.ts)을 분리했다.
테스트는 파일이나 브라우저의 개인 기록을 읽지 않는다. 모든 저장과 재조회, 턴 제외는 메모리에서 끝난다.

## 피드백이 만들어지는 경로

| 단계 | 실제 동작과 확인한 위치 |
|---|---|
| 전사와 관측 | [hearing.ts](../web/lib/hearing.ts)의 `turnSignals`가 미확정 전사에 표시한다. [engine.ts](../src/harness/engine.ts)의 `SparSession.respond`는 제출한 말을 `transcript`의 학습자 줄과 `log[N].userText`에 함께 남긴다. 관측과 선택 교정은 같은 턴에 별도로 저장한다. |
| 종료와 재조회 | [use-round.ts](../web/app/round/use-round.ts)의 `sessionRecord` 호출 → [라운드 종료](../web/app/round/page.tsx) → [rounds.ts](../web/lib/rounds.ts)의 `addRound`와 `getRounds` → [리포트 페이지](../web/app/report/page.tsx)의 `buildReport` → [ReportView](../web/components/report-view.tsx)의 `coach` 순이다. 처리 전 남은 말은 `unsent`로 따로 전달한다. 종료 후 모델을 추가로 호출하지 않는다. |
| 토론의 기준과 인용 | [round-assessment.ts](../web/lib/round-assessment.ts)의 `assessmentLevels`와 `buildRoundAssessment`가 직접성·입장·용어 정의·주장 뒷받침을 각각 1~3단계로 판정한다. `graded`는 N번 답변에서 인용하고 직전 시험관 질문을 연결한다. 표시 대상은 대역을 제외한 토론이다. [UX 가이드](UX_GUIDE.md) 7.2절에 기준이 있다. |
| 평가 보류 | `withheld`는 사용자가 제외한 턴과 미확정 전사를 걸러 낸다. `roundEvidence`는 침묵·막힘·되묻기·관측 실패를 평가 근거로 쓰지 않는다. 비교 가능한 답이 2개 미만이거나 제출 답의 절반 미만이면 직접성을 보류한다. `insufficient`는 단계와 인용을 모두 `null`로 둔다. 화면에는 `Not observed`로 표시한다. |
| 수준 점검 | [coach.ts](../web/lib/coach.ts)의 `comparisonReason`과 `coach.level`은 별도로 답변 구성을 본다. 같은 입력 방식, 도움 없이 완료한 실제 시험관 과제 6개, 6개 모두 관측, 합계 80단어 이상이 필요하다. 부족하면 `Not measured`다. 5개 이상 직접 답변, 그중 구체적 근거 1개 이상, 연결 표현 2개 이상이면 3단계다. 그 외 직접 답변 3개 이상이면 2단계, 나머지는 1단계다. 종합 점수·CEFR·발음 등급은 없다. |
| 원문과 제안 | [brain.ts](../src/harness/brain.ts)의 `verifiedSuggestion`이 교정 후보의 원문을 해당 답변과 대조한다. `coach`가 다시 확인하고 `wording`의 로컬 규칙과 합친다. [report-model.ts](../web/lib/report-model.ts)는 `buildPracticeReview`와 `assignment`로 근거와 연습 초안을 고른다. `evidence.quote`와 `original`은 원문, `revision`은 제안이다. [대화록 표현 점검](../web/lib/expression-feedback.ts)의 제안 필드는 `suggestion`이다. `comparisonFor`는 원래 질문과 답변 전체를 쓴다. |

테스트는 모델 경계에서 관측과 교정 후보를 고정하고 작성기에는 기존 고정 문장을 사용한다.
`source: "live"`는 단계 계산 조건을 재현하는 합성 기록의 속성이다. 실제 시험관이나 음성 서비스에 연결하지 않는다.
`SparSession`부터 실제 저장·재조회와 리포트 함수까지 실행한다. 정상 종료와 중도 종료를 모두 포함한다.
단계 근거·연습 원문·교정 원문을 **같은 턴의 학습자 전사**와 대조하고 그 전사도 최초 입력과 대조한다.
교정안과 초안이 원문이나 비교 답변을 덮어쓰면 실패한다.

## 케이스 목록

표의 이름은 합성 발화 파일의 키다. 토론에서 명시하지 않은 항목은 단계와 인용을 모두 보류해야 한다.
수준 점검 두 건의 공통 순서는 `change → outcome → claim → counterexample → 발표 → cost`다.

| ID | 입력과 조건 | 기대 동작 | 허용하지 않는 출력 |
|---|---|---|---|
| F01 | `position → definition → narrower` 정상 토론 | 직접성·입장·정의 3단계, 2턴의 정의와 3턴의 좁힌 입장 인용 | 관측기 요약을 원문으로 인용하거나 근거 단계 부여 |
| F02 | `claim → example → narrower` 주장 다음 문장에 수치 | 직접성·입장·근거 3단계, 2턴 두 문장 인용 | 수치가 빠진 첫 문장만 근거로 표시 |
| F03 | `short`의 “Maybe.” | 네 항목 보류, 표현 점검에만 이유를 채울 빈칸 제안 | 점수, 지어낸 이유, 완성된 연습 답변 |
| F04 | `noConclusion` 발표에 마지막 요청 누락 | 도입과 요청 연결 연습, 초안에 `Please [action].` | 요청을 실제 결론으로 인용하거나 행동을 대신 결정 |
| F05 | `droppedNot` 확정 후 사용자가 1턴 제외 | 전사는 유지, 제외 1건, 네 항목 보류 | 이 턴의 입장·근거·교정·집계·비교 |
| F06 | 같은 `droppedNot`을 제외하지 않음 | 기록된 긍정문만 인용, 고정 관측상 입장 2단계 | 전사에 없는 `not`이 든 후보를 원문으로 채택하거나 `I oppose`로 교정 |
| F07 | `cutOff`의 미확정 전사, 구체적 근거라는 관측과 교정 후보 동봉 | 전사만 보존, 네 항목 보류 | 끊긴 말을 채점·집계하거나 `We were` 교정 노출 |
| F08 | `claim` 강한 주장 직후 종료 | 입장 2단계, 근거는 질문에 답할 기회가 없어 보류 | 단언만으로 근거를 인정하거나 미응답을 1단계로 처리 |
| F09 | `claim → unsupported` 근거 요청 뒤에도 단언 | 직접성 3, 입장 2, 근거 1단계와 2턴 원문 | 구체적 근거 인정 또는 첫 주장만 인용 |
| F10 | `change → outcome` 일치하는 교정 후보 | 2턴 원문과 수정 제안을 분리하고 비교에는 답변 전체 보존 | 수정문을 인용하거나 비교 원문 삭제 |
| F11 | 같은 대화, 2턴 교정 후보가 1턴을 인용 | 후보 폐기 | 다른 턴에서 찾아낸 표현을 2턴 교정으로 사용 |
| F12 | `claim → example` 2턴 관측 실패 | 전사는 보존, 1턴의 입장 2단계만 인정 | 대체 관측으로 직접성·근거 또는 입장 방어 인정 |
| F13 | `cutOff`가 세션에 접수되기 전에 종료 | 마지막 질문 아래 읽지 못한 말로만 보존 | 단계·교정·집계·연습 근거 |
| F14 | 발표가 `noConclusion`인 여섯 과제, 79단어 | 답변 구성 보류, 6턴 로컬 교정은 제안으로 유지 | 한 단어 모자란 기록에 단계 부여 |
| F15 | 발표가 `request`인 여섯 과제, 80단어 | 답변 구성 3단계, 6턴 교정 원문 보존 | 80단어 경계에서 보류하거나 교정문으로 원문 대체 |

## 대표 3건의 기대값과 관측값

| ID | 기대값 | 수정 전 실제값 | 수정 후 실제값 |
|---|---|---|---|
| F02 | 근거 3단계, 2턴의 주장과 40분에서 10분으로 줄어든 사례를 함께 인용 | 3단계 · “A later bus cuts the wait.” **실패** | 3단계 · “A later bus cuts the wait. For example, my wait fell from 40 minutes to 10.” **통과** |
| F05 | “I do support a later bus.” 그대로 보존, 제외 1건, 단계·교정·연습 인용 없음 | 해당 원문, 제외 1, 단계 4개 모두 `null`, 교정 0, 인용 `null` · 통과 | 해당 원문, 제외 1, 단계 4개 모두 `null`, 교정 0, 인용 `null` · 통과 |
| F10 | 2턴 “It take an hour”는 원문, “It takes an hour”는 제안 | 원문 “It take an hour”, 초안 “It takes an hour” · 통과 | 원문 “It take an hour”, 초안 “It takes an hour” · 통과 |

F02에서 `support()`가 관측의 `new_claims`와 일치하는 문장을 우선 골라, 바로 다음 문장의 사례가 사라졌다.
첫 문장도 전사에 실제로 있으므로 문자열 일치 검사만으로는 잡히지 않는다. 관측 단위가 답변 전체이므로
근거 3단계는 해당 답변 전체를 인용하도록 수정했다. 긴 답은 인용도 길어질 수 있다.
최종 테스트로도 기준 커밋의 `web/lib/round-assessment.ts`만 메모리에 불러와 같은 실패를 재확인했다.

<details>
<summary>현재 worktree에서 수정 전 F02 실패를 다시 확인하기</summary>

아래 명령은 작업 파일을 바꾸지 않고 이 테스트 프로세스에서만 해당 모듈의 수정 전 코드를 읽는다.
이번 변경을 기준으로 F02 하나가 실패하며 종료 코드는 1이다.

```sh
node --import ./scripts/offline.mjs --input-type=module <<'NODE'
import { execFileSync } from "node:child_process";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
const file = "web/lib/round-assessment.ts";
const old = execFileSync("git", ["show", "36b3320:" + file], { encoding: "utf8" });
registerHooks({
  load(url, context, nextLoad) {
    if (url === pathToFileURL(file).href) {
      console.log("Reading pre-fix assessment from 36b3320");
      return { shortCircuit: true, format: "module-typescript", source: old };
    }
    return nextLoad(url, context);
  }
});
await import("./test/feedback-grounding.test.ts");
NODE
```

</details>

## 해석 범위

- **확정 전사에서 빠진 부정어는 자동으로 알 수 없다.** F05와 F06의 가정상 의도는 “I do not support a later bus.”다.
  전사에는 `not`이 없다. 제외하지 않으면 그 반대 뜻으로 기록된 답이 평가에 쓰일 수 있다.
- 고정 응답으로 확인한 범위는 인용과 제안의 출처, 관측에 따른 단계 계산과 보류다. 실제 모델이 근거를
  올바르게 판별하는지, 원문이 일치하는 교정안도 의미와 사실을 보존하는지, 실제 음성 인식 정확도와
  속도·비용은 **미측정**이다. 화면 렌더링과 실제 사용자 경험은 검사하지 않았다.
- 기존 `eval/`의 시험관 평가와 승인 해시 입력은 건드리지 않았다. 기존 대화 15건의 대본·판정 호출 수는
  그대로이며 이번 오프라인 검사에는 유료 호출이 없다. 프로젝트 규칙에 따라 다음 실제 평가는 소유자의 재승인이 필요하다.
- 실제 음성·개인 발화·유료 API를 사용하지 않았다. 운영 설정 변경, push, merge, 배포는 하지 않았다.
