import type { ProgressPoint } from "../lib/progress-model.ts";
import type { ReportModel } from "../lib/report-model.ts";
import { LineChart } from "./line-chart.tsx";
import { LocalTime, Row } from "./parts.tsx";

export function ReportPractice({ review }: { review: ReportModel["review"] }) {
  const hasExample = review.rehearsal.example !== null;
  return (
    <Row ruled id="practice">
      <section className="review-priority" aria-labelledby="practice-focus">
        <h2 id="practice-focus" className="review-focus">{review.headline}</h2>
        {review.diagnosis ? <p className="noted">{review.diagnosis}</p> : null}
        <ol className={hasExample ? "review-steps review-print-only" : "review-steps"}>
          {review.exercises.map((instruction) => <li key={instruction}>{instruction}</li>)}
        </ol>
      </section>
    </Row>
  );
}

export function ReportPracticeReference({ review }: { review: ReportModel["review"] }) {
  return (
    <details className="review-detail review-reference" id="practice-reference">
      <summary>Words and sentence examples</summary>
      <Row>
        <div className="review-columns">
          <section>
            <h2 className="part">Words to use</h2>
            <ul className="review-examples">
              {review.vocabulary.map(({ text, meaning, example }) => (
                <li key={text}>
                  <h3 className="font-medium">{text}</h3>
                  <p className="review-secondary">{meaning}</p>
                  <p className="review-example"><q>{example}</q></p>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h2 className="part">Sentences to try</h2>
            <ul className="review-examples">
              {review.sentences.map(({ pattern, example }) => (
                <li key={pattern}>
                  <h3 className="review-pattern">{pattern}</h3>
                  <p className="review-example"><q>{example}</q></p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </Row>
    </details>
  );
}

function Bar({ value, maximum }: { value: number; maximum: number }) {
  return <meter className="review-bar" value={value} max={maximum} aria-hidden="true" />;
}

const PERCENT = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 });
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const MARK_RATE = "Marked expressions per 100 words";
const ANSWER_RATE = "Turns taken as answers per 100 turns";

const percent = (count: number, total: number) => PERCENT.format(count / total);
const rate = (value: number) => value.toFixed(1);

function MarkedExpressions({ report }: { report: ReportModel }) {
  const answers = report.review.turns.filter(({ words }) => words > 0);
  const withMarks = answers.filter(({ flagged }) => flagged > 0).length;
  const totalMarks = report.counts.tallies.reduce((sum, tally) => sum + tally.total, 0);
  const answerLabel = answers.length === 1 ? "submitted answer" : "submitted answers";

  return (
    <figure className="review-chart" id="expression-marks" data-review-chart>
      <figcaption>Marked expressions</figcaption>
      <p className="review-secondary">
        {answers.length > 0
          ? `${withMarks} of ${answers.length} ${answerLabel} with words had a word-list match (${percent(withMarks, answers.length)}).`
          : "This round has no submitted answers with words."}
      </p>
      {totalMarks > 0 ? (
        <>
          <p className="review-secondary">{`Share of ${totalMarks} ${totalMarks === 1 ? "marked expression" : "marked expressions"}.`}</p>
          <ul className="review-distribution">
            {report.counts.tallies.map(({ label, total }) => (
              <li key={label}>
                <span>{label}</span>
                <span className="review-count">{`${total} of ${totalMarks} (${percent(total, totalMarks)})`}</span>
                <Bar value={total} maximum={totalMarks} />
              </li>
            ))}
          </ul>
        </>
      ) : answers.length > 0 ? <p className="review-secondary">No listed expressions were marked.</p> : null}
    </figure>
  );
}

function day(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : DAY.format(date);
}

function StudyTrends({ history, input }: { history: readonly ProgressPoint[]; input: ReportModel["input"] }) {
  const marks = history.map(({ flaggedPer100 }) => flaggedPer100);
  const dates = history.map(({ startedAt }) => day(startedAt));
  const mode = input === "voice" ? "Voice" : "Text";

  return (
    <section className="review-study" aria-labelledby="study-trends">
      <Row ruled>
        <h2 className="part" id="study-trends" tabIndex={-1}>Study trends</h2>
        {history.length < 2 ? (
          <p className="review-secondary">Complete a second live round with the same mode, input, difficulty and length to see a trend.</p>
        ) : (
          <>
            <p className="review-secondary">{`${mode} rounds through this report · ${dates[0]} to ${dates.at(-1)}`}</p>
            <div className="review-columns review-chart-grid">
              <figure className="review-chart">
                <figcaption>{MARK_RATE}</figcaption>
                {marks.some((value) => value !== null)
                  ? <>
                    <LineChart name={MARK_RATE} values={marks} format={rate} when={dates} />
                    <p className="review-secondary">Rounds with no words leave a gap.</p>
                  </>
                  : <p className="review-secondary">No words were recorded in these rounds.</p>}
              </figure>
              <figure className="review-chart">
                <figcaption>{ANSWER_RATE}</figcaption>
                <LineChart name={ANSWER_RATE} values={history.map(({ answered, turns }) => answered * 100 / turns)} format={rate} when={dates} axisMaximum={100} />
                <p className="review-secondary">Blank and unread turns count only toward the total.</p>
              </figure>
            </div>
            <details className="review-history-details">
              <summary>Round dates and counts</summary>
              <table className="review-history-table" aria-label="Study trend values by date">
                <thead>
                  <tr><th scope="col">Round</th><th scope="col">Started</th><th scope="col">Marks per 100 words</th><th scope="col">Taken as answers</th></tr>
                </thead>
                <tbody>
                  {history.map((point, index) => (
                    <tr key={point.id}>
                      <th scope="row">{index + 1}</th>
                      <td><LocalTime iso={point.startedAt} /></td>
                      <td>{point.flaggedPer100 === null ? "No words" : rate(point.flaggedPer100)}</td>
                      <td>{`${point.answered} of ${point.turns}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </>
        )}
      </Row>
    </section>
  );
}

export function ReportCharts({ report, history = [] }: { report: ReportModel; history?: readonly ProgressPoint[] }) {
  const { turns } = report.review;
  const maximum = Math.max(1, ...turns.map(({ words }) => words));
  const read = report.distribution.reduce((total, { count }) => total + count, 0);

  return (
    <>
      <section id="answers" tabIndex={-1} aria-labelledby="answer-charts">
        <Row ruled>
          <h2 className="part" id="answer-charts">Your answers</h2>
          {report.omitted ? <p className="review-secondary">These counts omit excluded turns and uncertain transcripts.</p> : null}
          {turns.length === 0 && read === 0 ? <p className="review-secondary">No turns are available for these counts.</p> : (
            <div className="review-columns review-chart-grid">
              {turns.length > 0 ? (
                <figure className="review-chart" data-review-chart>
                  <figcaption>Words by turn</figcaption>
                  <p className="review-secondary">Marked phrases are word-list matches.</p>
                  <table className="review-word-table" aria-label="Words and marked phrases by turn">
                    <thead>
                      <tr><th scope="col">Turn</th><th scope="col">Words</th><th scope="col">Marked phrases</th></tr>
                    </thead>
                    <tbody>
                      {turns.map(({ turn, words, flagged }) => (
                        <tr key={turn}>
                          <th scope="row">{turn}</th>
                          <td><span className="review-chart-value"><Bar value={words} maximum={maximum} /><b>{words}</b></span></td>
                          <td className="review-count">{flagged}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </figure>
              ) : null}
              <div className="review-chart-list">
                {read > 0 ? (
                  <figure className="review-chart" data-review-chart>
                    <figcaption>How your turns were taken</figcaption>
                  <p className="review-secondary">Share of included turns.</p>
                    <ul className="review-distribution">
                      {report.distribution.map(({ label, count }) => (
                        <li key={label}>
                          <span>{label.replace(/^Taken as: /, "")}</span>
                          <span className="review-count">{count} / {read}</span>
                          <Bar value={count} maximum={read} />
                        </li>
                      ))}
                    </ul>
                  </figure>
                ) : null}
                <MarkedExpressions report={report} />
              </div>
            </div>
          )}
        </Row>
      </section>
      {history.length ? <StudyTrends history={history} input={report.input} /> : null}
    </>
  );
}
