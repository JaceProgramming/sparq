"use client";

import { useEffect, useRef } from "react";
import { answerFacts } from "../lib/practice-cycle.ts";
import { SavedClip } from "./local-clip.tsx";
import { NO_WORDS } from "../lib/copy.ts";
import { type Comparison, type Counted, countAnswer } from "../lib/report-model.ts";
import { Row, Said } from "./parts.tsx";

export function Answer({ label, answer, id, slot }: { label: string; answer: Counted | null; id?: string; slot?: string }) {
  const facts = answerFacts(answer?.segments.map((s) => s.text).join("") ?? "");
  return (
    <section className="min-w-0 answer-comparison">
      <h3 className="label">{label}</h3>
      {answer ? (
        <>
          <p className="taken">
            {answer.words} {answer.words === 1 ? "word" : "words"} · {facts.marked} marked · {facts.questions} question marks
          </p>
          {answer.words > 70 ? (
            <details className="picker">
              <summary>Read full answer</summary>
              <Said segments={answer.segments} />
            </details>
          ) : (
            <Said segments={answer.segments} />
          )}
          {facts.numbers.length ? <p className="taken">Numbers · {facts.numbers.join(", ")}</p> : null}
          {facts.examples ? <p className="taken">Example phrases · {facts.examples}</p> : null}
          {id && slot ? <SavedClip id={id} slot={slot} label={label + " recording"} /> : null}
        </>
      ) : (
        <p className="status">{NO_WORDS}</p>
      )}
    </section>
  );
}

/** Compare to the fixed turn chosen by the learner, including after the active exercise changes. */
export function AgainSection({
  id,
  pair,
  again,
  excluded,
  localOnly,
}: {
  id?: string;
  pair: Comparison | null;
  again: string | null;
  excluded: boolean;
  localOnly: boolean;
}) {
  const result = useRef<HTMLHeadingElement>(null);
  const answering = useRef(again === null);
  useEffect(() => {
    if (again !== null && answering.current) {
      result.current?.focus({ preventScroll: true });
      result.current?.scrollIntoView({ block: "start" });
    }
    answering.current = again === null;
  }, [again]);
  if (again === null) return null;
  const previous = answerFacts(pair?.first?.segments.map((s) => s.text).join("") ?? "");
  const current = answerFacts(again);
  const removed = previous.phrases.filter((p) => !current.phrases.includes(p));
  return (
    <div className="report-actions">
      <Row ruled id="again">
        <h2 className="part" ref={result} tabIndex={-1}>
          Your answer again
        </h2>
        <p className="taken">{localOnly ? "This comparison lasts until you leave." : "One second answer is kept with this round."}</p>
        {pair ? (
          <>
            <p className="noted pt-2">{pair.question}</p>
            {excluded ? <p className="taken">This turn is outside the assessment. The original comparison is kept here.</p> : null}
            <div className="review-columns pt-4">
              <Answer id={id} slot={"turn-" + pair.turn} label={`Before · Turn ${pair.turn}`} answer={pair.first} />
              <Answer id={id} slot="again" label="After · Second answer" answer={countAnswer(again)} />
            </div>
            {removed.length ? <p className="noted pt-3">Only in your first answer · {removed.join(", ")}</p> : null}
            <p className="taken">Marks show word-list matches. Check whether the meaning changed.</p>
          </>
        ) : (
          <>
            <p className="taken">The original turn was not recorded with this answer.</p>
            <Answer id={id} slot="again" label="After · Second answer" answer={countAnswer(again)} />
          </>
        )}
      </Row>
    </div>
  );
}
