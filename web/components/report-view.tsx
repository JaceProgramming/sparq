import Link from "next/link";
import { type ReactNode, useRef } from "react";
import { stoppedAt, turnsTaken } from "../lib/copy.ts";
import type { ProgressPoint } from "../lib/progress-model.ts";
import type { OpenItem, ReportModel } from "../lib/report-model.ts";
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
  history,
  again = null,
  onAgain,
  remove,
}: {
  report: ReportModel;
  history?: readonly ProgressPoint[];
  /** The learner's second answer, once they have given it. */
  again?: string | null;
  onAgain: (text: string) => void;
  /** The control that deletes this round, where there is one. */
  remove?: ReactNode;
}) {
  const { counts } = report;
  const rehearsal = useRef<PracticeRehearsalHandle>(null);
  const hasCharts = report.review.turns.length > 0 || report.distribution.some(({ count }) => count > 0);
  const chartsTarget = hasCharts ? "#answers" : (history?.length ?? 0) > 1 ? "#study-trends" : null;
  return (
    <article className="round-report">
      <Row>
        <h1 className="max-w-measure text-2xl font-medium leading-tight">{report.motion}</h1>
        <div className="review-round-meta">
          <p className="taken">
            <LocalTime iso={report.startedAt} />
            {` · ${turnsTaken(report.turns, report.maxTurns)}.`}
            {report.stoppedAtTurn !== null ? ` ${stoppedAt(report.stoppedAtTurn, report.maxTurns)}` : null}
          </p>
          {chartsTarget ? <a className="link inline-flex min-h-12 items-center text-sm report-actions" href={chartsTarget}>Charts</a> : null}
        </div>
      </Row>

      <RoundAssessment assessment={report.assessment} voice={report.input === "voice"} />
      <ReportPractice review={report.review} />
      <PracticeRehearsal
        ref={rehearsal}
        prompt={report.review.rehearsal.prompt}
        original={report.review.evidence?.quote ?? null}
        checks={report.review.rehearsal.checks}
        pattern={report.review.rehearsal.pattern}
        example={report.review.rehearsal.example}
      />
      {report.review.rehearsal.example ? (
        <section className="review-print-only">
          <Row>
            <h2 className="part">Practice draft</h2>
            <p>{report.review.rehearsal.example.revision}</p>
          </Row>
        </section>
      ) : null}
      <ReportPracticeReference review={report.review} />
      <ReportCharts report={report} history={history} />

      {report.next ? (
        <ReportDetail id="next" title={again === null ? "Say it again" : "Your answer again"}>
          <Row>
            <p className="noted font-medium">{report.next.item.label}</p>
            <p className="taken">{`Turn ${report.next.item.turn}`}</p>
            {report.next.item.said ? (
              <div className="pt-2">
                <p className="label">{`What you said in turn ${report.next.item.turn}`}</p>
                <Said segments={report.next.item.said} />
              </div>
            ) : null}
            <p className="label pt-4">The question to answer next time</p>
          </Row>
          <Row mark={<Mark speaker="examiner" />}>
            <p className="said">{report.next.question}</p>
          </Row>
          <AgainSection turn={report.next.item.turn} first={report.next.first} again={again} onAgain={onAgain} />
        </ReportDetail>
      ) : null}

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
          <div key={index}>
            <Row ruled turn={turn.turn} mark={<Mark speaker="examiner" />}>
              <p className="move">{turn.examiner.label}</p>
              <p className="said">{turn.examiner.text}</p>
              {turn.note ? <p className="taken">{turn.note}</p> : null}
            </Row>
            {turn.learner ? (
              <Row mark={<Mark speaker="learner" />}>
                <p className="label" aria-hidden="true">Your answer</p>
                {turn.learner.silent ? null : <TranscriptReview segments={turn.learner.segments} onPractice={(feedback) => rehearsal.current?.useRevision(feedback)} />}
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
      <ReportDetail id="notes" title="Examiner notes">
        <Row>
          <p className="lede">What the examiner noted during the round. A note is a reading of your words. It may not match what you meant.</p>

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
      <ReportDetail id="counts" title="Counts">
        <Row>
          <p className="lede">Counted from your words in the record. Word lists do the counting, so some flagged words are not habits.</p>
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
            <Link href="/round" className="btn">New round</Link>
            <button className="btn btn--quiet" type="button" onClick={() => window.print()}>Print practice review</button>
          </div>
        </Row>
        {remove ? <Row>{remove}</Row> : null}
      </div>
    </article>
  );
}
