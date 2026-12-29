"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { duePractice } from "../lib/practice-cycle.ts";
import { countAnswer } from "../lib/report-model.ts";
import { retention, saveClip, saveRecall, type Clip, type Recall } from "../lib/rounds.ts";
import { useRounds } from "./hooks.ts";
import { Answer } from "./again.tsx";
import { RehearsalAudio } from "./practice-rehearsal.tsx";
import { Row } from "./parts.tsx";

type Task = ReturnType<typeof duePractice>[number];

export function RecallDrill({ task, children, close }: { task: Task; children: ReactNode; close: () => void }) {
  const list = useRounds();
  const item = list.find((i) => i.id === task.id);
  const [text, setText] = useState("");
  const [saved, setSaved] = useState<Recall | null>(null);
  const [clip, keep] = useState<Clip | null | "busy">(null);
  const [notice, setNotice] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  const privateMode = retention() === "private";
  const original = item?.record.log[task.turn];
  useEffect(() => {
    title.current?.focus();
  }, [saved]);
  if (!item || !original?.userText || original.excluded || original.signals?.transcriptUncertain)
    return (
      <Row>
        <p role="status">This turn is unavailable.</p>
        <button type="button" className="btn" onClick={close}>
          Back to practice
        </button>
      </Row>
    );
  function submit() {
    if (!text.trim() || saved || clip === "busy") return;
    const answer = { stage: task.stage, turn: task.turn, text: text.trim(), at: new Date().toISOString(), topic: task.topic };
    if (!privateMode && !saveRecall(task.id, answer)) {
      setNotice("This review changed in another tab. Return to practice to check what is due.");
      return;
    }
    if (!privateMode && clip && !saveClip(task.id, "recall-" + task.stage, clip))
      setNotice("Audio could not be kept. Check browser storage.");
    setSaved(answer);
  }
  return (
    <Row>
      <div className="practice-stack">
        <div className="study-split">
          <p className="label">
            Day {task.stage} · {task.stage === 3 ? "Use a new topic" : "Answer from memory"}
          </p>
          <button type="button" className="btn btn--quiet" onClick={close}>
            Back to practice
          </button>
        </div>
        <p className="noted">{task.topic}</p>
        <h1 tabIndex={-1} ref={title} className="question">
          {task.question}
        </h1>
        {task.stage === 3 ? <p className="noted">{task.cue}</p> : null}
        {!saved ? (
          <>
            <label className="label">
              Your answer
              <textarea className="field" value={text} rows={4} maxLength={3000} onChange={(e) => setText(e.target.value)} />
            </label>
            <p id="recall-privacy" className="taken">
              {privateMode
                ? "Compare here only. Leaving discards this attempt."
                : "Your answer stays with the original round in this browser."}
            </p>
            <RehearsalAudio privacyId="recall-privacy" onKeep={privateMode ? undefined : keep} />
            <button type="button" disabled={!text.trim() || clip === "busy"} className="btn btn--primary" onClick={submit}>
              {privateMode ? "Compare here" : "Save and reveal"}
            </button>
          </>
        ) : (
          <>
            <p className="noted">{task.cue}</p>
            <div className="review-columns">
              <Answer id={task.id} slot={"turn-" + task.turn} label="Original" answer={countAnswer(original.userText)} />
              <Answer
                id={task.id}
                slot={"recall-" + task.stage}
                label={task.stage === 3 ? "New topic" : "From memory"}
                answer={countAnswer(saved.text)}
              />
            </div>
            <Link className="study-link" href={"/report?id=" + task.id + "#turn-" + task.turn}>
              Read the exchange
            </Link>
            {children}
          </>
        )}
        <p role="status" className="taken">
          {notice}
        </p>
      </div>
    </Row>
  );
}
