"use client";

import { useEffect, useRef } from "react";
import { NO_WORDS } from "../lib/copy.ts";
import { type Comparison, type Counted, countAnswer } from "../lib/report-model.ts";
import { Row, Said } from "./parts.tsx";

function Answer({ label, answer }: { label: string; answer: Counted | null }) {
  return (
    <section className="min-w-0">
      <h3 className="label">{label}</h3>
      {answer ? (
        <>
          <p className="taken">
            {answer.words} {answer.words === 1 ? "word" : "words"} · {answer.flaggedPer100.toFixed(1)} flagged per 100 words
          </p>
          {answer.words > 70 ? (
            <details className="picker">
              <summary>Read full answer</summary>
              <Said segments={answer.segments} />
            </details>
          ) : <Said segments={answer.segments} />}
        </>
      ) : <p className="status">{NO_WORDS}</p>}
    </section>
  );
}

/** Compare to the fixed turn chosen by the learner, including after the active exercise changes. */
export function AgainSection({ pair, again, excluded, localOnly }: {
  pair: Comparison | null;
  again: string | null;
  excluded: boolean;
  localOnly: boolean;
}) {
  const result = useRef<HTMLHeadingElement>(null);
  const answering = useRef(again === null);
  useEffect(() => {
    if (again !== null && answering.current) result.current?.focus();
    answering.current = again === null;
  }, [again]);
  if (again === null) return null;
  return (
    <div className="report-actions">
      <Row ruled id="again">
        <h2 className="part" ref={result} tabIndex={-1}>Your answer again</h2>
        <p className="taken">{localOnly ? "This comparison lasts until you leave." : "One second answer is kept with this round."}</p>
        {pair ? (
          <>
            <p className="noted pt-2">{pair.question}</p>
            {excluded ? <p className="taken">This turn is outside the assessment. The original comparison is kept here.</p> : null}
            <div className="review-columns pt-4">
              <Answer label={`In the round, turn ${pair.turn}`} answer={pair.first} />
              <Answer label="After the round" answer={countAnswer(again)} />
            </div>
          </>
        ) : (
          <>
            <p className="taken">The original turn was not recorded with this answer.</p>
            <Answer label="After the round" answer={countAnswer(again)} />
          </>
        )}
      </Row>
    </div>
  );
}
