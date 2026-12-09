"use client";

import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { examinerNote, turnOf } from "../lib/copy.ts";
import type { Examiner } from "../lib/examiner.ts";
import { type RoundEvent, type RoundView, SILENT_TURNS_BEFORE_PAUSE, transition } from "../lib/round-machine.ts";
import { Orb } from "./orb.tsx";
import { Mark, Notice, Row } from "./parts.tsx";

/**
 * The live round, drawn from the round machine's view and a few facts from the
 * session. It shows the examiner's line as it was given and says only what the
 * state is: no stage names, no move names, no comment on the answer.
 */

export interface LiveFacts {
  motion: string;
  turn: number;
  maxTurns: number;
  claim: string | null;
  slow: boolean;
}

/** What a voice transport reports. Absent in a text round. */
export interface VoiceFacts {
  micOn: boolean;
  /** The count beside the status line, as text: time since the question, then time spoken. */
  clock: string;
  onMic: () => void;
  /** The level of the examiner's voice now, from 0 to 1. Read on every frame the orb draws while the examiner speaks. */
  examinerLevel: () => number;
}

function MicIcon({ on }: { on: boolean }) {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
      <path d={on ? "M6 11a6 6 0 0 0 12 0M12 17v4" : "M6 11a6 6 0 0 0 12 0M12 17v4M4 4l16 16"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function LiveView({
  view,
  facts,
  answer,
  onAnswer,
  dispatch,
  voice,
  examiner,
  played = true,
}: {
  view: RoundView;
  facts: LiveFacts;
  answer: string;
  onAnswer: (text: string) => void;
  dispatch: (event: RoundEvent) => void;
  voice?: VoiceFacts;
  /** Which examiner the round has, said under the controls. Null where a state is drawn to be looked at. */
  examiner: Examiner | null;
  /** False where a state is drawn to be looked at and no round is going on: focus is not moved and nothing is read out. */
  played?: boolean;
}) {
  const { phase } = view;
  const field = useRef<HTMLTextAreaElement>(null);
  const fieldId = useId();
  // The one control that answers the state the round has just come to.
  const next = useRef<HTMLButtonElement>(null);
  const [announced, setAnnounced] = useState("");

  const text = view.input === "text";
  const learnersTurn = phase === "listening" || phase === "learner_speaking";
  const waiting = phase === "thinking" || phase === "connecting";
  const paused = phase === "paused";
  const ended = phase === "closing" || phase === "error" || phase === "report";
  const pausedBySilence = paused && view.pausedBy === "silence";
  // A turn that is with the harness, or failed on the way. The words stay on screen for as long as it is.
  const heldWords = view.held !== null && view.held.trim() !== "" ? view.held : null;
  // Stuck sends a turn with no words. What was typed has gone nowhere and stays where it was typed.
  const shown = heldWords ?? answer;
  // When the round stops, the field goes. The words that were in it, sent or not, stay in sight.
  const kept = heldWords ?? (answer.trim() !== "" ? answer : null);
  const micOn = voice?.micOn === true && learnersTurn;
  // The machine is asked, so a button is never drawn that it would not act on.
  const canPause = !paused && transition(view, { type: "tap_pause" }).view.phase === "paused";
  const { line, lineNo } = view;

  // A new question, and the learner's turn: the answer field is where typing should land.
  useEffect(() => {
    if (played && text && phase === "listening") field.current?.focus();
  }, [played, text, phase, lineNo]);

  // The answer field has gone or cannot be used, so focus moves to what there is to do next and is not left on nothing.
  useEffect(() => {
    if (played && (phase === "closing" || phase === "error" || phase === "turn_failed" || phase === "paused")) next.current?.focus();
  }, [played, phase]);

  // Each line from the examiner is read out once, when it arrives. The region is emptied first so that the same
  // words asked again are read again. A failed turn or a pause brings no new line, so nothing is read twice.
  useEffect(() => {
    if (!played || lineNo === 0) return;
    setAnnounced("");
    const timer = setTimeout(() => setAnnounced(line ?? ""), 50);
    return () => clearTimeout(timer);
  }, [played, lineNo, line]);

  // Browsers without field-sizing grow the field here instead.
  useEffect(() => {
    const el = field.current;
    if (!el || CSS.supports("field-sizing", "content")) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [shown]);

  const done = () => dispatch({ type: "tap_done", text: answer });
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter ends the turn and Shift+Enter breaks the line. Enter that only confirms an input method's word is left alone.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    done();
  };

  let notice: ReactNode = null;
  if (phase === "turn_failed") {
    notice = (
      <Notice
        actions={
          <button className="btn" type="button" ref={next} onClick={() => dispatch({ type: "tap_send_again" })}>
            Send again
          </button>
        }
      >
        {/* A Stuck turn carried no words, so none are said to be kept: Send again sends the same empty turn. */}
        {heldWords !== null ? "Your turn did not reach the examiner. Your words are kept." : "Your turn did not reach the examiner."}
      </Notice>
    );
  } else if (phase === "error") {
    notice = (
      <Notice
        actions={
          <button className="btn" type="button" ref={next} onClick={() => dispatch({ type: "tap_open_report" })}>
            Open report
          </button>
        }
      >
        The examiner is not available. The round stops here. Your record so far is kept.
      </Notice>
    );
  } else if (phase === "mic_blocked") {
    notice = (
      <Notice
        actions={
          <button className="btn" type="button" onClick={() => dispatch({ type: "switch_to_text" })}>
            Switch to text
          </button>
        }
      >
        {"The microphone is blocked. Your round is kept. Allow the microphone in the browser's site settings, or switch to text."}
      </Notice>
    );
  } else if (phase === "reconnecting") {
    notice = (
      <Notice
        actions={
          <button className="btn" type="button" onClick={() => dispatch({ type: "switch_to_text" })}>
            Switch to text
          </button>
        }
      >
        The connection was lost. Your round is kept. Reconnecting.
      </Notice>
    );
  } else if (pausedBySilence) {
    notice = (
      <Notice
        actions={
          <>
            <button className="btn" type="button" ref={next} onClick={() => dispatch({ type: "tap_resume" })}>
              Resume
            </button>
            <button className="btn btn--quiet" type="button" onClick={() => dispatch({ type: "switch_to_text" })}>
              Switch to text
            </button>
          </>
        }
      >
        {`No sound for ${SILENT_TURNS_BEFORE_PAUSE} turns. The round is paused.`}
      </Notice>
    );
  }

  const waitingLine = phase === "connecting" ? "Connecting the microphone" : facts.slow ? "Still reading your turn" : "Reading your turn";
  // The learner's row: a turn to take, a turn that is waiting or failed, or a pause to come back from.
  const learnerRow = !ended && phase !== "connecting" && phase !== "idle" && (line !== null || paused);
  // Their mark stands only on a row that holds their words or their turn (docs/DESIGN_GUIDE.md, section 5).
  const theirs = learnersTurn || heldWords !== null || (paused && (view.resume === "listening" || view.resume === "learner_speaking"));
  const resume = (
    <button className="btn btn--primary" type="button" ref={next} onClick={() => dispatch({ type: "tap_resume" })}>
      Resume
    </button>
  );
  const stuck = (
    <button className="btn" type="button" disabled={!learnersTurn} onClick={() => dispatch({ type: "tap_stuck" })}>
      Stuck
    </button>
  );
  const doneButton = (
    <button className="btn btn--primary" type="button" disabled={!learnersTurn} onClick={done}>
      Done
    </button>
  );

  return (
    <>
      <Row>
        <h1 className="sr-only">Round</h1>
        <p className="motion">{facts.motion}</p>
        <p className="turn">{turnOf(facts.turn, facts.maxTurns)}</p>
        <div className="ticks" aria-hidden="true">
          {Array.from({ length: facts.maxTurns }, (_, index) => (
            <i key={index} className={index < facts.turn ? "on" : undefined} />
          ))}
        </div>
        {/* What a screen reader is told when the examiner's line arrives. The line below is the same words, to be read at will. */}
        <p className="sr-only" aria-live="polite">
          {announced}
        </p>
      </Row>

      {/* The examiner's orb, in a voice round only. It stays in place to the closing line and the error, so nothing below it moves. */}
      {voice && !text && phase !== "idle" && phase !== "report" ? (
        <Row>
          <Orb speaking={phase === "examiner_speaking"} level={voice.examinerLevel} />
        </Row>
      ) : null}

      {waiting ? (
        <Row mark={<Mark speaker="examiner" busy />}>
          <p className="status" role="status">
            {waitingLine}
          </p>
        </Row>
      ) : line !== null ? (
        <Row turn={phase === "closing" ? null : facts.turn} mark={<Mark speaker="examiner" />}>
          <p className="question">{line}</p>
          {phase === "closing" ? <p className="status pt-4">Round over</p> : null}
        </Row>
      ) : null}

      {notice ? <Row>{notice}</Row> : null}

      {phase === "closing" ? (
        <Row>
          <button className="btn btn--primary" type="button" ref={next} onClick={() => dispatch({ type: "tap_open_report" })}>
            Open report
          </button>
        </Row>
      ) : null}

      {/* The round stopped with a turn on its way. The words are still the learner's and stay in sight. */}
      {phase === "error" && kept !== null ? (
        <Row mark={<Mark speaker="learner" />}>
          {/* Sent words go to the report as not read. A draft that was never sent does not, and is named for what it is. */}
          <p className="label">{heldWords !== null ? "Your answer" : "Not sent"}</p>
          <p className="record">{kept}</p>
        </Row>
      ) : null}

      {learnerRow ? (
        <Row live={!text} mark={theirs ? <Mark speaker="learner" live={!text && micOn} /> : undefined}>
          {learnersTurn ? (
            <p className="status">
              Your turn
              {voice ? (
                <span className="clock" aria-hidden="true">
                  {voice.clock}
                </span>
              ) : null}
            </p>
          ) : paused ? (
            <p className="status">Paused</p>
          ) : null}

          {text ? (
            <div className={learnersTurn || paused ? "pt-4" : undefined}>
              <label className="label block" htmlFor={fieldId}>
                Your answer
              </label>
              <textarea className="field" id={fieldId} ref={field} rows={3} value={shown} readOnly={!learnersTurn} onChange={(event) => onAnswer(event.target.value)} onKeyDown={onKey} />
              <div className="flex flex-wrap justify-between gap-3 pt-4">
                {paused ? (
                  resume
                ) : (
                  <>
                    {stuck}
                    {doneButton}
                  </>
                )}
              </div>
            </div>
          ) : (
            <>
              {phase === "turn_failed" && heldWords !== null ? (
                <>
                  <p className="label">Your answer</p>
                  <p className="record">{heldWords}</p>
                </>
              ) : null}
              {pausedBySilence ? null : (
                <div className="flex flex-wrap items-center gap-4 pt-4">
                  {paused ? (
                    resume
                  ) : (
                    <>
                      {stuck}
                      <button className={micOn ? "mic" : "mic mic--off"} type="button" aria-label={micOn ? "Microphone, on" : "Microphone, off"} disabled={!learnersTurn} onClick={voice?.onMic}>
                        <MicIcon on={micOn} />
                      </button>
                      {doneButton}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </Row>
      ) : null}

      {facts.claim ? (
        <Row>
          <p className="label">Your claim, as noted</p>
          <p className="noted">{facts.claim}</p>
        </Row>
      ) : null}

      {ended ? null : (
        <Row ruled>
          <div className="flex flex-wrap justify-between gap-3">
            {canPause ? (
              <button className="btn btn--quiet" type="button" onClick={() => dispatch({ type: "tap_pause" })}>
                Pause
              </button>
            ) : (
              <span />
            )}
            <button className="btn btn--quiet" type="button" onClick={() => dispatch({ type: "tap_end" })}>
              End round
            </button>
          </div>
          {examiner ? <p className="lede">{examinerNote(examiner)}</p> : null}
        </Row>
      )}
    </>
  );
}
