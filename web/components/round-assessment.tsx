import { useId } from "react";
import type { AssessmentCriterion } from "../lib/round-assessment.ts";
import { Row } from "./parts.tsx";

export function RoundAssessment({ assessment, voice }: {
  assessment: readonly AssessmentCriterion[];
  voice: boolean;
}) {
  const group = useId();
  const focus = assessment.reduce<AssessmentCriterion | null>((lowest, criterion) => {
    if (!criterion.evidence || criterion.evidence.quote.length > 240 || criterion.level === null) return lowest;
    return lowest?.level != null && lowest.level <= criterion.level ? lowest : criterion;
  }, null);

  return (
    <section id="levels" aria-labelledby="round-levels-heading">
      <Row ruled>
        <div className="round-assessment">
          <h2 className="part" id="round-levels-heading">Round levels</h2>
          {voice ? <p className="review-secondary">Based on the voice transcript.</p> : null}
          <div className="assessment-list">
            {assessment.map(({ id, label, level, reason, evidence }) => (
              <details key={id} name={group} open={id === focus?.id}>
                <summary>
                  <span className="assessment-summary">
                    <span>{label}</span>
                    <span className="assessment-level">{level === null ? "Not observed" : `Level ${level} of 3`}</span>
                  </span>
                </summary>
                <div className="assessment-evidence">
                  <p>{reason}</p>
                  {evidence ? (
                    <div className="review-quote">
                      {evidence.question ? <p className="rehearsal-caption">Examiner asked <q>{evidence.question}</q></p> : null}
                      <blockquote>
                        <span className="rehearsal-caption">Turn {evidence.turn}</span>{" "}
                        <q>{evidence.quote}</q>
                      </blockquote>
                    </div>
                  ) : null}
                </div>
              </details>
            ))}
          </div>
          <details className="assessment-criteria">
            <summary>Level criteria</summary>
            <dl>
              {assessment.map(({ id, label, level, criteria }) => (
                <div key={id} className="assessment-scale">
                  <dt>{label}</dt>
                  <dd>
                    <ol>
                      {criteria.map((criterion, index) => (
                        <li key={criterion} aria-current={level === index + 1 ? "true" : undefined}>{criterion}</li>
                      ))}
                    </ol>
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        </div>
      </Row>
    </section>
  );
}
