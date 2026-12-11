"use client";

import { useEffect, useId, useRef, useState } from "react";
import { type ExpressionFeedback, expressionFeedback } from "../lib/expression-feedback.ts";
import type { Segment } from "../lib/report-model.ts";

/** Keep the submitted words intact and show one contextual note at a time in each answer. */
export function TranscriptReview({ segments, onPractice }: { segments: readonly Segment[]; onPractice: (feedback: ExpressionFeedback) => void }) {
  const [selected, setSelected] = useState<number | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const explanation = useRef<HTMLParagraphElement>(null);
  const panelId = useId();
  const feedback = selected === null ? null : expressionFeedback(segments, selected);

  useEffect(() => {
    if (selected !== null) explanation.current?.focus();
  }, [selected]);

  function close() {
    setSelected(null);
    trigger.current?.focus();
  }

  return (
    <>
      <p className="record">
        {segments.map(({ text, mark }, index) => mark ? (
          <button
            className={`transcript-phrase m-${mark}`}
            type="button"
            key={index}
            aria-expanded={selected === index}
            aria-controls={panelId}
            onClick={(event) => {
              if (selected === index) {
                close();
                return;
              }
              trigger.current = event.currentTarget;
              setSelected(index);
            }}
          >
            {text}
          </button>
        ) : <span key={index}>{text}</span>)}
      </p>
      <section className="transcript-feedback" id={panelId} aria-label="Expression feedback" hidden={feedback === null}>
        {feedback ? (
          <>
            <p className="noted" ref={explanation} tabIndex={-1}>{feedback.reason}</p>
            <dl className="transcript-comparison">
              {feedback.suggestion !== feedback.original ? (
                <div>
                  <dt className="label">Original</dt>
                  <dd className="record">{feedback.original}</dd>
                </div>
              ) : null}
              <div>
                <dt className="label">{feedback.suggestion === feedback.original ? "Keep this wording" : "Revision"}</dt>
                <dd className="record">{feedback.suggestion}</dd>
                {feedback.needsDetail ? <dd className="taken">Fill in the brackets.</dd> : null}
              </div>
            </dl>
            <div className="flex flex-wrap items-center gap-3 pt-3">
              <button className="btn" type="button" onClick={() => onPractice(feedback)}>Use in practice</button>
              <button className="btn btn--quiet" type="button" onClick={close}>Close note</button>
            </div>
          </>
        ) : null}
      </section>
    </>
  );
}
