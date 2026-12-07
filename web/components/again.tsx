"use client";

import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { NO_WORDS, tooManySentences } from "../lib/copy.ts";
import { AGAIN_SENTENCES, type Counted, countAnswer, sentenceCount } from "../lib/report-model.ts";
import { Mark, Row, Said } from "./parts.tsx";

const one = (value: number) => (Math.round(value * 10) / 10).toFixed(1);

function Answer({ label, answer }: { label: string; answer: Counted | null }) {
  return (
    <div>
      <p className="label">{label}</p>
      {answer ? (
        <>
          <Said segments={answer.segments} />
          <div className="figures pt-4">
            <p>
              <b>{answer.words}</b>
              <span>Words</span>
            </p>
            <p>
              <b>{one(answer.flaggedPer100)}</b>
              <span>Flagged per 100 words</span>
            </p>
          </div>
        </>
      ) : (
        <p className="status">{NO_WORDS}</p>
      )}
    </div>
  );
}

/**
 * The second answer (docs/UX_GUIDE.md, section 8): the report's one question, answered again in a few
 * sentences. The examiner does not reply. The two answers are set side by side with the same counts,
 * and the screen says nothing about how they differ.
 */
export function AgainSection({ turn, first, again, onAgain }: { turn: number; first: Counted | null; again: string | null; onAgain: (text: string) => void }) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const fieldId = useId();
  const problemId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const result = useRef<HTMLHeadingElement>(null);
  const answering = useRef(again === null);

  // The field has gone and the two answers stand in its place: focus goes to their title, not to nothing.
  useEffect(() => {
    if (again !== null && answering.current) result.current?.focus();
    answering.current = again === null;
  }, [again]);

  if (again !== null) {
    return (
      <>
        <Row ruled id="again">
          <h2 className="part" ref={result} tabIndex={-1}>
            Your answer again
          </h2>
          <p className="lede">The two answers, with the same counts on each.</p>
        </Row>
        <Row mark={<Mark speaker="learner" />}>
          <div className="grid gap-8 wide:grid-cols-2">
            <Answer label={`In the round, turn ${turn}`} answer={first} />
            <Answer label="After the round" answer={countAnswer(again)} />
          </div>
        </Row>
      </>
    );
  }

  const done = () => {
    if (text.trim() === "") return;
    const count = sentenceCount(text);
    if (count > AGAIN_SENTENCES) {
      setProblem(tooManySentences(AGAIN_SENTENCES, count));
      // The answer was not taken: focus goes back to it, wherever Done was pressed from.
      field.current?.focus();
      return;
    }
    onAgain(text.trim());
  };
  const onKey = (pressed: KeyboardEvent<HTMLTextAreaElement>) => {
    // As in a round: Enter ends the answer, Shift+Enter breaks the line.
    if (pressed.key !== "Enter" || pressed.shiftKey || pressed.nativeEvent.isComposing) return;
    pressed.preventDefault();
    done();
  };
  return (
    <>
      <Row ruled id="again">
        <h2 className="part">Say it again</h2>
        <p className="lede">{`Answer the question above once more, in ${AGAIN_SENTENCES} sentences at most. The examiner does not reply.`}</p>
      </Row>
      <Row mark={<Mark speaker="learner" />}>
        <label className="label block" htmlFor={fieldId}>
          Your answer
        </label>
        <textarea
          className="field"
          id={fieldId}
          ref={field}
          rows={3}
          value={text}
          aria-invalid={problem !== null}
          aria-describedby={problem !== null ? problemId : undefined}
          onChange={(typed) => {
            setText(typed.target.value);
            setProblem(null);
          }}
          onKeyDown={onKey}
        />
        {problem !== null ? (
          <p className="taken" id={problemId} role="alert">
            {problem}
          </p>
        ) : null}
        <div className="flex justify-end pt-4">
          <button className="btn" type="button" disabled={text.trim() === ""} onClick={done}>
            Done
          </button>
        </div>
      </Row>
    </>
  );
}
