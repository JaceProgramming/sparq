import Link from "next/link";
import "../app/review.css";
import { type ReactNode, useRef } from "react";
import { stoppedAt, turnsTaken } from "../lib/copy.ts";
import type { ProgressPoint } from "../lib/progress-model.ts";
import type { OpenItem, ReportModel } from "../lib/report-model.ts";
import type { SessionRecord } from "../../src/harness/record.ts";
import { coach, goalReview, modeOf, source, comparisonReason, withheld, selfReview } from "../lib/coach.ts";
import type { Again, Clip } from "../lib/rounds.ts";
import { comparisonFor } from "../lib/report-model.ts";
import { AgainSection } from "./again.tsx";
import { LocalTime, Mark, Row, Said } from "./parts.tsx";
import { PracticeRehearsal, type PracticeRehearsalHandle } from "./practice-rehearsal.tsx";
import { ReportCharts, ReportPractice, ReportPracticeReference } from "./report-practice.tsx";
import { RoundAssessment } from "./round-assessment.tsx";
import { TranscriptReview } from "./transcript-review.tsx";
import { VoiceTimingSection } from "./voice-timing.tsx";

const one = (value: number) => (Math.round(value * 10) / 10).toFixed(1);

function Item({ item }: { item: OpenItem }) {
  return (
    <li className="border-b border-rule py-3">
      <p className="noted font-medium">{item.label}</p>
      {item.question ? <p className="said pt-1">{item.question}</p> : null}
      <p className="taken">{item.closed ? `Turn ${item.turn}. ${item.closed}.` : `Turn ${item.turn}`}</p>
      {item.said ? (
        <div className="pt-2">
          <p className="label">{`What you said in turn ${item.turn}`}</p>
          <Said segments={item.said} />
        </div>
      ) : null}
    </li>
  );
}

function ReportDetail({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <details className="review-detail" id={id}>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

export function ReportView({
  report,
  record,
  id,
  privateView,
  exclude,
  history,
  again = null,
  onAgain,
  nextPractice,
  followUps,
  remove,
}: {
  record: SessionRecord;
  id?: string;
  privateView: boolean;
  exclude?: (turn: number, excluded: boolean) => void;
  report: ReportModel;
  history?: readonly ProgressPoint[];
  /** The learner's second answer, once they have given it. */
  again?: Again | null;
  onAgain: (text: string, turn: number, clip: Clip | null) => void;
  /** The control that deletes this round, where there is one. */
  nextPractice?: ReactNode;
  followUps?: ReactNode;
  remove?: ReactNode;
}) {
  const { counts } = report;
  const profile = coach(record);
  const mode = modeOf(record);
  const demo = source(record) === "demo";
  const reason = comparisonReason(record);
  const pair = again?.turn ? comparisonFor(record, again.turn) : null;
  const retry = record.ended !== "closed" || mode === "Level Test" || (!demo && reason !== null);
  const repeatable = id && record.ledger.training;
  const nextHref = repeatable ? (retry ? "/round?repeat=" + id : "/round?mode=" + encodeURIComponent(mode) + "&from=" + id) : "/round";
  const nextLabel = !repeatable
    ? "New round"
    : retry
      ? mode === "Level Test"
        ? "Try the level test again"
        : "Repeat this round"
      : "Try on a new topic";
  const rehearsal = useRef<PracticeRehearsalHandle>(null);
  return (
    <article className="round-report">
      <Row>
        <p className="label">
          {mode} ·{" "}
          {demo ? "Demo · practice only" : source(record) === "legacy" ? "Older record" : record.input === "voice" ? "Voice" : "Text"}
        </p>
        {privateView ? (
          <p role="status" className="taken">
            Report only. Leaving discards this round.
          </p>
        ) : null}
        <h1 className="max-w-measure text-2xl font-medium leading-tight">{report.motion}</h1>
        <div className="review-round-meta">
          <p className="taken">
            <LocalTime iso={report.startedAt} />
            {` · ${turnsTaken(report.turns, report.maxTurns)}.`}
            {report.stoppedAtTurn !== null ? ` ${stoppedAt(report.stoppedAtTurn, report.maxTurns)}` : null}
          </p>
        </div>
        {id ? (
          <p className="taken" role="status">
            {demo
              ? "Demo rounds count as practice only."
              : reason
                ? "Outside live comparisons · " + reason
                : "Included in live comparisons"}
          </p>
        ) : null}
        {report.omitted ? (
          <p className="taken">
            {report.omitted} {report.omitted === 1 ? "turn is" : "turns are"} outside the assessment and counts. See the transcript below.
          </p>
        ) : null}
        {mode === "Level Test" && !demo ? (
          <>
            <p className="noted pt-2">Response structure · {profile.level ?? "Not measured"}</p>
            {!profile.level && (!id || !reason) ? <p className="taken">{profile.nextStep}</p> : null}
          </>
        ) : null}
        {record.ledger.training?.focus && record.ledger.training.focus !== report.review.headline ? (
          <p className="taken pt-2">
            Previous goal · {record.ledger.training.focus} · {goalReview(record)}
          </p>
        ) : null}
      </Row>

      <ReportPractice review={report.review} />
      <PracticeRehearsal
        key={report.comparison?.turn ?? 0}
        ref={rehearsal}
        prompt={report.review.rehearsal.prompt}
        original={report.review.evidence?.quote ?? null}
        checks={report.review.rehearsal.checks}
        pattern={report.review.rehearsal.pattern}
        example={report.review.rehearsal.example}
        comparison={report.comparison}
        detail={report.review.detail}
        onCompare={again ? undefined : onAgain}
        localOnly={!id}
      />
      <AgainSection id={id} pair={pair} again={again?.text ?? null} excluded={!!pair && withheld(record.log[pair.turn]!)} localOnly={!id} />
      <div className="report-actions">
        <Row ruled>
          {nextPractice ?? (
            <Link className={again || !report.comparison ? "btn btn--primary" : "btn btn--quiet"} href={nextHref}>
              {nextLabel}
            </Link>
          )}
        </Row>
      </div>
      {report.review.rehearsal.example ? (
        <section className="review-print-only">
          <Row>
            <h2 className="part">Practice draft</h2>
            <p>{report.review.rehearsal.example.revision}</p>
          </Row>
        </section>
      ) : null}
      {followUps}
      <ReportDetail id="profile" title={mode === "Level Test" ? "Review your six answers" : "Speaking profile and wording checks"}>
        <Row ruled>
          <h2 className="part">Speaking profile</h2>
          {demo ? <p className="taken">Demo rounds use word rules. Use your transcript for self-review. No level is assigned.</p> : null}
          {mode === "Level Test" ? (
            <>
              <p className="taken">{profile.words} words in included replies. No CEFR or pronunciation grade.</p>
              {profile.level ? <p className="noted">Next attempt · {profile.nextStep}</p> : null}
              <section className="pt-3">
                <p className="taken">Check each answer for yourself. These notes stay on this screen and do not change your level.</p>
                {selfReview.map((question, i) => {
                  const row = profile.rows.find((t) => t.turn === i + 1);
                  return (
                    <section key={question} className="border-b border-rule py-3">
                      <h3 className="label">
                        Task {i + 1} · {record.log[i]?.final ?? "Not reached"}
                      </h3>
                      <p className="record">{row?.userText ?? "No included answer."}</p>
                      {row ? (
                        <label className="choice">
                          <input type="checkbox" />
                          {question}
                        </label>
                      ) : null}
                    </section>
                  );
                })}
              </section>
              {!demo ? (
                <details className="picker">
                  <summary>How this level is calculated</summary>
                  <p>
                    Six observed live answers and at least 80 words, without replay, help or mode changes. At least five direct replies, two
                    linking phrases and one concrete example give level 3. Three direct replies give level 2. Fewer give level 1. These
                    practice thresholds have not been calibrated.
                  </p>
                </details>
              ) : null}
            </>
          ) : null}
          <details className="picker">
            <summary>Review nine speaking skills</summary>
            {profile.cards.map(([title, detail]) => (
              <div className="border-b border-rule py-3" key={title}>
                <h3 className="font-medium">{title}</h3>
                <p className="taken">{detail}</p>
              </div>
            ))}
          </details>
          {profile.edits.length ? (
            <details className="picker">
              <summary>Wording checks · {profile.edits.length}</summary>
              {profile.edits.map((edit, i) => (
                <div key={i} className="border-b border-rule py-3">
                  <p className="label">Turn {edit.turn}</p>
                  <blockquote className="record">{edit.original}</blockquote>
                  <p className="taken">{edit.reason}</p>
                  <p className="noted">{edit.revision}</p>
                </div>
              ))}
            </details>
          ) : null}
        </Row>
      </ReportDetail>
      {mode === "Debate" && !demo ? <RoundAssessment assessment={report.assessment} voice={report.input === "voice"} /> : null}
      {report.review.sentences.length || report.review.vocabulary.length ? <ReportPracticeReference review={report.review} /> : null}
      <details className="review-detail review-reference" id="charts">
        <summary>Answer charts{history?.length ? " and study trends" : ""}</summary>
        <ReportCharts report={report} history={history} />
      </details>
      <ReportDetail id="record" title="Transcript">
        {report.input === "voice" || report.hasMarks ? (
          <Row>
            <p className="lede">
              {report.input === "voice" ? "Voice transcription can miss words. " : null}
              {report.hasMarks ? "Select an underlined phrase to review it." : null}
            </p>
          </Row>
        ) : null}
        {report.record.map((turn, index) => (
          <div key={index} id={turn.turn ? "turn-" + turn.turn : undefined} tabIndex={turn.turn ? -1 : undefined}>
            <Row ruled turn={turn.turn} mark={<Mark speaker="examiner" />}>
              <p className="move">{turn.examiner.label}</p>
              <p className="said">{turn.examiner.text}</p>
              {turn.note ? <p className="taken">{turn.note}</p> : null}
            </Row>
            {turn.learner ? (
              <Row mark={<Mark speaker="learner" />}>
                <p className="label" aria-hidden="true">
                  Your answer · {record.log[index + 1]?.signals?.input ?? record.input}
                </p>
                {record.log[index + 1]?.signals?.transcriptUncertain ? (
                  <p className="taken">Uncertain transcript. This turn is outside the assessment and counts.</p>
                ) : exclude && record.log[index + 1]?.userText && !turn.learner.silent ? (
                  <label className="choice">
                    <input
                      type="checkbox"
                      checked={!!record.log[index + 1]?.excluded}
                      onChange={(e) => exclude(index + 1, e.target.checked)}
                    />
                    Exclude from assessment
                  </label>
                ) : null}
                {turn.learner.silent ? null : record.log[index + 1] && withheld(record.log[index + 1]!) ? (
                  <p className="record">{turn.learner.segments.map((s) => s.text).join("")}</p>
                ) : (
                  <TranscriptReview
                    segments={turn.learner.segments}
                    onPractice={(feedback) => rehearsal.current?.useRevision({ ...feedback, turn: index + 1 })}
                  />
                )}
                {turn.learner.taken ? <p className={turn.learner.silent ? "status" : "taken"}>{turn.learner.taken}</p> : null}
              </Row>
            ) : null}
          </div>
        ))}
        <Row ruled>
          {report.hasMarks ? (
            <div className="legend pb-2">
              <span>
                <span className="m-crutch">Filler word</span>
              </span>
              <span>
                <span className="m-hedge">Hedge</span>
              </span>
              <span>
                <span className="m-vague">Vague word</span>
              </span>
            </div>
          ) : null}
          <p className="lede">Your words were taken as an answer unless the line below them says otherwise.</p>
        </Row>
      </ReportDetail>
      {report.voiceTiming.length > 0 ? (
        <ReportDetail id="voice-timing" title="Voice timing">
          <VoiceTimingSection timings={report.voiceTiming} />
        </ReportDetail>
      ) : null}
      {mode === "Debate" ? (
        <ReportDetail id="notes" title="Examiner notes">
          <Row>
            <p className="lede">
              What the examiner noted during the round. A note is a reading of your words. It may not match what you meant.
            </p>

            <h3 className="label pt-6">Your claim</h3>
            {report.claim.kind === "stated" ? (
              <>
                <p className="noted">{report.claim.history.at(-1)?.text}</p>
                <p className="taken">{`Turn ${report.claim.history.at(-1)?.turn}`}</p>
              </>
            ) : report.claim.kind === "motion" ? (
              <>
                <p className="noted">No claim stated. The examiner went on with the motion.</p>
                <p className="label pt-2">Motion</p>
                <p className="noted">{report.claim.motion}</p>
              </>
            ) : (
              <p className="noted">No claim stated.</p>
            )}

            {report.claim.kind === "stated" && report.claim.history.length > 1 ? (
              <>
                <h3 className="label pt-6">How your claim moved</h3>
                <ol>
                  {report.claim.history.map((entry) => (
                    <li key={entry.turn} className="border-b border-rule py-2">
                      <p className="noted">{entry.text}</p>
                      <p className="taken">{`Turn ${entry.turn}`}</p>
                    </li>
                  ))}
                </ol>
              </>
            ) : null}

            {report.definitions.length > 0 ? (
              <>
                <h3 className="label pt-6">What you defined</h3>
                <ul>
                  {report.definitions.map((definition, index) => (
                    <li key={index} className="border-b border-rule py-2">
                      <p className="noted">
                        <span className="font-medium">{definition.term}</span>
                        {`: ${definition.meaning}`}
                      </p>
                      <p className="taken">{`Turn ${definition.turn}`}</p>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}

            <h3 className="label pt-6">Left open</h3>
            {report.open.length > 0 ? (
              <ul>
                {report.open.map((item, index) => (
                  <Item key={index} item={item} />
                ))}
              </ul>
            ) : (
              <p className="noted">Nothing was left open when the round ended.</p>
            )}
            {report.closedLater.length > 0 ? (
              <>
                <h4 className="label pt-4">Closed later</h4>
                <ul>
                  {report.closedLater.map((item, index) => (
                    <Item key={index} item={item} />
                  ))}
                </ul>
              </>
            ) : null}

            {report.sideBySide.length > 0 ? (
              <>
                <h3 className="label pt-6">Two statements set side by side</h3>
                <ul>
                  {report.sideBySide.map((pair, index) => (
                    <li key={index} className="border-b border-rule py-3">
                      <p className="label">Earlier, as noted</p>
                      <p className="noted">{pair.earlier}</p>
                      {pair.later ? (
                        <div className="pt-2">
                          <p className="label">{`What you said in turn ${pair.turn}`}</p>
                          <Said segments={pair.later} />
                        </div>
                      ) : null}
                      <p className="label pt-2">Why the examiner set them side by side, as noted</p>
                      <p className="noted">{pair.why}</p>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </Row>
        </ReportDetail>
      ) : null}
      <ReportDetail id="counts" title="Counts">
        <Row>
          <p className="lede">Counted from your included turns. Word lists do the counting, so some flagged words are not habits.</p>
          <div className="figures pt-4">
            <p>
              <b>{counts.words}</b>
              <span>Words</span>
            </p>
            <p>
              <b>{Math.round(counts.wordsPerTurn)}</b>
              <span>Words per turn</span>
            </p>
            {counts.silentTurns > 0 ? (
              <p>
                <b>{counts.silentTurns}</b>
                <span>Turns with no words</span>
              </p>
            ) : null}
            <p>
              <b>{one(counts.flaggedPer100)}</b>
              <span>Flagged per 100 words</span>
            </p>
          </div>

          {counts.tallies.some((tally) => tally.total > 0) ? (
            <ul className="pt-6">
              {counts.tallies
                .filter((tally) => tally.total > 0)
                .map((tally) => (
                  <li key={tally.label} className="border-b border-rule py-2">
                    <p className="flex max-w-measure items-baseline justify-between gap-4">
                      <span>{tally.label}</span>
                      <b className="font-mono font-medium">{tally.total}</b>
                    </p>
                    <p className="taken">{tally.phrases.map(([phrase, count]) => `${phrase} ${count}`).join(", ")}</p>
                  </li>
                ))}
            </ul>
          ) : null}

          <h3 className="label pt-6">How your turns were taken</h3>
          <ul>
            {report.distribution.map((row) => (
              <li key={row.label} className="tally">
                <span>{row.label}</span>
                <b>{row.count}</b>
              </li>
            ))}
          </ul>
        </Row>
      </ReportDetail>

      <div className="report-actions">
        <Row ruled>
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn btn--quiet" type="button" onClick={() => window.print()}>
              Print practice review
            </button>
          </div>
        </Row>
        {remove ? <Row>{remove}</Row> : null}
      </div>
    </article>
  );
}
