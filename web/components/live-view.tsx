"use client";

import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { SLOW_AFTER_MS } from "../lib/build.ts";
import { LINK_LOST, LINK_NOT_BACK, MIC_STILL_UNAVAILABLE, MIC_UNAVAILABLE, examinerNote, turnOf } from "../lib/copy.ts";
import type { Examiner } from "../lib/examiner.ts";
import { MAX_DRAFT } from "../lib/local-dictation.ts";
import { easeLevel } from "../lib/orb.ts";
import { type RoundEvent, type RoundView, SILENT_TURNS_BEFORE_PAUSE, transition } from "../lib/round-machine.ts";
import type { TranscriptionStatus, VoiceProcessingStage } from "../lib/voice-diagnostics.ts";
import { Orb } from "./orb.tsx";
import { Mark, Notice, Row } from "./parts.tsx";
import "../app/round/live.css";

/**
 * The live round, drawn from the round machine's view and a few facts from the
 * session. It shows the examiner's line as it was given and describes what
 * the browser is doing without commenting on the answer.
 */

export interface LiveFacts {
  motion: string;
  turn: number;
  maxTurns: number;
  claim: string | null;
  /**
   * Where a state is drawn to be looked at: the waiting line as it reads once the learner has waited SLOW_AFTER_MS.
   * A round going on times this itself.
   */
  slow?: boolean;
}

/** What a voice transport reports. Absent in a text round. */
export interface VoiceFacts {
  /** An explicit field lets a touch keyboard supply the demo's simulated speech. */
  standIn?: boolean;
  micOn: boolean;
  /** The count beside the status line, as text: time since the question, then time spoken. */
  clock: string;
  onMic: () => void;
  /** The level of the examiner's voice now, from 0 to 1. Read on every frame the orb draws while the examiner speaks. */
  examinerLevel: () => number;
  /** True while the examiner's voice is playing. Absent where the examiner speaks for as long as the state says. */
  speaking?: boolean;
  /** The local microphone's input level now, from 0 to 1. Absent where there is no microphone. */
  learnerLevel?: () => number;
  /** What the transcription service has received, independent of the local input level. */
  transcription?: TranscriptionStatus;
  /** Done, where the transport ends the turn: it waits for the last words and sends what was heard. Absent where Done sends what was typed. */
  onDone?: () => void;
  /** True from Done until the turn is sent, while the last words are written down. The screen waits as it does for the examiner. */
  finishing?: boolean;
  /** A line about this turn's sound: a line that could not be played, or a Done with no words heard. */
  notice?: string | null;
  /** Ask for the microphone again, from the notice that says it cannot be used. */
  retryMic?: () => void;
  /** True while the browser is being asked for the microphone again: Try again waits. */
  askingMic?: boolean;
  /** How many times Try again was refused since the microphone could last be used, so the notice is said again each time. */
  micRefusals?: number;
  /** True once the lost connection could not be made again and the transport has stopped trying. */
  gaveUp?: boolean;
  /** Start trying to make the connection again. */
  retryLink?: () => void;
}

/**
 * Show the local microphone's signal beside its on/off control. Updating the
 * bar directly keeps the rest of the screen at its own rendering pace. With
 * reduced motion the level changes in discrete steps without easing.
 */
function InputLevel({ live, level }: { live: boolean; level?: () => number }) {
  const fill = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const element = fill.current;
    if (!live || !level || !element) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let shown = 0;
    let at = performance.now();
    const draw = (time: number) => {
      const input = level();
      const next = reduce.matches ? Math.round(input * 4) / 4 : easeLevel(shown, input, time - at);
      at = time;
      if (next !== shown) element.style.setProperty("--level", next.toFixed(3));
      shown = next;
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      element.style.removeProperty("--level");
    };
  }, [live, level]);
  return (
    <span className="input-level" aria-hidden="true">
      <span ref={fill} />
    </span>
  );
}

const TRANSCRIPTION_LABEL: Record<TranscriptionStatus, string> = {
  idle: "Transcription waiting",
  connecting: "Connecting transcription",
  listening: "Listening for speech",
  "speech-detected": "Speech detected",
  "receiving-words": "Words received",
};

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
  dictation,
  recording,
  preparing,
  processing,
  examiner,
  played = true,
}: {
  view: RoundView;
  facts: LiveFacts;
  answer: string;
  onAnswer: (text: string) => void;
  dispatch: (event: RoundEvent) => void;
  voice?: VoiceFacts;
  recording?: ReactNode;
  preparing?: boolean;
  dictation?: { busy: boolean; label: string; status: string; toggle: () => void } | null;
  processing?: VoiceProcessingStage | null;
  /** Which examiner the round has, said under the controls. Null where a state is drawn to be looked at. */
  examiner: Examiner | null;
  /** False where a state is drawn to be looked at and no round is going on: focus is not moved and nothing is read out. */
  played?: boolean;
}) {
  const { phase } = view;
  const field = useRef<HTMLTextAreaElement>(null);
  const fieldId = useId();
  const hintId = useId();
  // The one control that answers the state the round has just come to.
  const next = useRef<HTMLButtonElement>(null);
  const doneControl = useRef<HTMLButtonElement>(null);
  // After the browser refused Try again the notice says the microphone still cannot be used, and says it again at each
  // refusal: focus stays on Try again, so the change in the strip would not be read out by itself.
  const [refused, setRefused] = useState("");
  const refusals = voice?.micRefusals ?? 0;
  const micText = refusals > 0 ? MIC_STILL_UNAVAILABLE : MIC_UNAVAILABLE;
  useEffect(() => {
    setRefused("");
    if (!played || refusals === 0) return;
    const timer = setTimeout(() => setRefused(MIC_STILL_UNAVAILABLE), 50);
    return () => clearTimeout(timer);
  }, [played, refusals]);
  // The control that last had focus, to tell when it has gone with the state it belonged to.
  const lastFocus = useRef<Element | null>(null);
  useEffect(() => {
    if (!played) return;
    const onFocus = (event: FocusEvent) => {
      lastFocus.current = event.target instanceof Element ? event.target : null;
    };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, [played]);
  const [announced, setAnnounced] = useState("");

  const text = view.input === "text";
  const typed = text || voice?.standIn === true;
  // From Done until the turn is sent, the screen waits as it does for the examiner: the turn is over for the learner.
  const finishing = !text && voice?.finishing === true;
  const learnersTurn = (phase === "listening" || phase === "learner_speaking") && !finishing;
  const waiting = phase === "thinking" || phase === "connecting" || finishing;
  // Name the longest waits separately. In voice, the opening line can already be in audio preparation while
  // the round machine is still in its connecting phase.
  let waitFor: VoiceProcessingStage | "reading" | null = null;
  if (waiting && !finishing) {
    waitFor = processing ?? null;
    if (waitFor === null && phase === "thinking") waitFor = text ? "reading" : "preparing-question";
  }
  const [waitedLong, setWaitedLong] = useState(false);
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
  const voiceInput = voice?.transcription !== undefined;
  // The machine is asked, so a button is never drawn that it would not act on.
  const canPause = !paused && !finishing && transition(view, { type: "tap_pause" }).view.phase === "paused";
  const { line, lineNo } = view;
  // The lost connection could not be made again, and the transport has stopped trying until the learner asks.
  const notBack = phase === "reconnecting" && voice?.gaveUp === true;

  // After SLOW_AFTER_MS in a long stage the line changes, so a slow turn does not look like a stopped screen.
  useEffect(() => {
    setWaitedLong(false);
    if (!played || waitFor === null) return;
    const timer = setTimeout(() => setWaitedLong(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [played, waitFor]);
  const slow = played ? waitedLong : facts.slow === true;

  // A new question, and the learner's turn: the answer field is where typing should land.
  useEffect(() => {
    if (played && typed && learnersTurn && (text || micOn)) field.current?.focus();
  }, [played, typed, text, learnersTurn, micOn, lineNo, view.repeats]);

  // The answer field has gone or cannot be used, so focus moves to what there is to do next and is not left on nothing.
  useEffect(() => {
    const stopped = phase === "closing" || phase === "error" || phase === "turn_failed" || phase === "paused" || phase === "mic_blocked";
    if (played && (stopped || notBack)) next.current?.focus();
  }, [played, phase, notBack]);

  // Each line from the examiner is read out once, when it arrives. The region is emptied first so that the same
  // words asked again are read again. A failed turn or a pause brings no new line, so nothing is read twice.
  useEffect(() => {
    if (!played || lineNo === 0) return;
    setAnnounced("");
    const timer = setTimeout(() => setAnnounced(line ?? ""), 50);
    return () => clearTimeout(timer);
  }, [played, lineNo, line, view.repeats]);

  // Browsers without field-sizing grow the field here instead.
  useEffect(() => {
    const el = field.current;
    if (!el || CSS.supports("field-sizing", "content")) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [shown]);

  // In a voice round with a transport, Done goes through it: it waits for the last words before the turn is sent.
  const dictating = dictation?.busy === true;
  const canSubmit = learnersTurn && !preparing && !dictating && (!typed || answer.trim().length > 0);
  const done = () => {
    if (!canSubmit) return;
    if (!text && voice?.onDone) voice.onDone();
    else dispatch({ type: "tap_done", text: answer });
  };
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter ends the turn and Shift+Enter breaks the line. Enter that only confirms an input method's word is left alone.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    event.preventDefault();
    if (!event.repeat) done();
  };

  const toText = (quiet: boolean) => (
    <button className={quiet ? "btn btn--quiet" : "btn"} type="button" onClick={() => dispatch({ type: "switch_to_text" })}>
      Switch to text
    </button>
  );
  // Try again, and while what it asked for is on its way, Try again that waits: marked unavailable, keeping focus.
  const tryAgain = (retry: (() => void) | undefined, busy = false) =>
    retry ? (
      <button className="btn" type="button" ref={next} aria-disabled={busy ? true : undefined} onClick={() => !busy && retry()}>
        Try again
      </button>
    ) : null;
  // What the system says now, if anything: its words and its buttons. A strip whose first button takes focus is read
  // as that button's group; the others are said by the status line at the top, which stays on the page so that what
  // is put in it is read out (`focus` false).
  let notice: { text: string; actions?: ReactNode; focus: boolean } | null = null;
  if (phase === "turn_failed") {
    notice = {
      // A Stuck turn carried no words, so none are said to be kept: Send again sends the same empty turn.
      text: heldWords !== null ? "Your turn did not reach the examiner. Your words are kept." : "Your turn did not reach the examiner.",
      focus: true,
      actions: (
        <button className="btn" type="button" ref={next} onClick={() => dispatch({ type: "tap_send_again" })}>
          Send again
        </button>
      ),
    };
  } else if (phase === "error") {
    notice = {
      text: "The examiner is not available. The round stops here. Your record so far is kept.",
      focus: true,
      actions: (
        <button className="btn" type="button" ref={next} onClick={() => dispatch({ type: "tap_open_report" })}>
          Open report
        </button>
      ),
    };
  } else if (phase === "mic_blocked") {
    notice = {
      text: micText,
      focus: voice?.retryMic !== undefined,
      actions: (
        <>
          {tryAgain(voice?.retryMic, voice?.askingMic === true)}
          {toText(voice?.retryMic !== undefined)}
        </>
      ),
    };
  } else if (notBack) {
    notice = {
      text: LINK_NOT_BACK,
      focus: voice?.retryLink !== undefined,
      actions: (
        <>
          {tryAgain(voice?.retryLink)}
          {toText(voice?.retryLink !== undefined)}
        </>
      ),
    };
  } else if (phase === "reconnecting") {
    notice = { text: LINK_LOST, focus: false, actions: toText(false) };
  } else if (pausedBySilence) {
    notice = {
      text: `No sound for ${SILENT_TURNS_BEFORE_PAUSE} turns. The round is paused.`,
      focus: true,
      actions: (
        <>
          <button className="btn" type="button" ref={next} onClick={() => dispatch({ type: "tap_resume" })}>
            Resume
          </button>
          {toText(true)}
        </>
      ),
    };
  } else if (!text && voice?.notice && (learnersTurn || phase === "closing")) {
    // A notice about this turn's sound is true while the turn is the learner's, or the closing line is on screen.
    notice = { text: voice.notice, focus: false };
  }

  // In a voice round there is no answer field to come back to. When the control that had focus has gone with the state
  // it belonged to (Try again, Resume, Send again), focus goes to Done, which stays in its place for the whole round.
  // Only then: a tap in some browsers leaves focus on the page, and pulling it to Done would move a screen reader's
  // place for nothing. Not with the voice stand-in, which has no transport: it hears keys pressed outside the
  // buttons, and Space on a focused Done would end the turn at the first word.
  const noticeText = notice?.text ?? null;
  const transport = !text && voice?.onDone !== undefined;
  useEffect(() => {
    if (!played || !transport) return;
    const gone = lastFocus.current !== null && !lastFocus.current.isConnected;
    const active = document.activeElement;
    if (gone && (active === null || active === document.body)) doneControl.current?.focus();
  }, [played, transport, phase, notBack, noticeText]);

  let voiceStage = "";
  if (paused) voiceStage = "Paused";
  else if (phase === "reconnecting" && !notBack) voiceStage = "Reconnecting transcription";
  else if (finishing) voiceStage = "Finishing transcription";
  else if (waiting && waitFor === "preparing-audio") voiceStage = slow ? "Still preparing audio" : "Preparing audio";
  else if (phase === "connecting") voiceStage = "Connecting the microphone";
  else if (phase === "thinking") voiceStage = slow ? "Still preparing the reply" : "Preparing the reply";
  else if (phase === "examiner_speaking") voiceStage = voice?.speaking === false ? "Preparing audio" : "Examiner speaking";
  else if (phase === "closing") voiceStage = "Round over";
  else if (learnersTurn) voiceStage = "Your turn";
  // The learner's row: a turn to take, a turn that is waiting or failed, or a pause to come back from.
  const learnerRow = !ended && phase !== "connecting" && phase !== "idle" && (line !== null || paused);
  // Their mark stands only on a row that holds their words or their turn (docs/DESIGN_GUIDE.md, section 5).
  const theirs = learnersTurn || heldWords !== null || (paused && (view.resume === "listening" || view.resume === "learner_speaking"));
  const resume = (
    <button className="btn btn--primary" type="button" ref={next} onClick={() => dispatch({ type: "tap_resume" })}>
      Resume
    </button>
  );
  // In a voice round a control that cannot be used now (from Done until the turn is sent, while the examiner speaks)
  // is marked unavailable and keeps focus, so a learner on the keyboard keeps their place and finds Done again on the
  // next turn. Disabling it would drop focus to the top of the page. In text the answer field takes focus instead.
  const unavailable = (off: boolean) => (typed ? { disabled: off } : { "aria-disabled": off });
  const replyActions = (
    <div className="reply-actions">
      {!text && phase === "examiner_speaking" ? (
        <button className="btn" type="button" onClick={() => dispatch({ type: "barge_in" })}>
          Take the floor
        </button>
      ) : (
        <button className="btn" type="button" {...unavailable(!learnersTurn || dictating)} onClick={() => learnersTurn && dispatch({ type: "replay" })}>
          Ask again
        </button>
      )}
      <button ref={doneControl} className="btn btn--primary" type="button" {...unavailable(!canSubmit)} onClick={done}>
        Done
      </button>
    </div>
  );
  const micButton = (
    <button
      className={micOn ? "mic" : "mic mic--off"}
      type="button"
      aria-label="Microphone"
      aria-pressed={micOn}
      {...unavailable(!learnersTurn)}
      onClick={() => learnersTurn && voice?.onMic()}
    >
      <MicIcon on={micOn} />
    </button>
  );

  return (
    <>
      <Row>
        <h1 className="sr-only">Round</h1>
        {line?.includes(facts.motion) ? null : <p className="motion">{facts.motion}</p>}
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
        {/* What the system says that moves no focus. The strip below shows the same words. */}
        <p className="sr-only" aria-live="polite">
          {notice !== null && !notice.focus ? notice.text : phase === "mic_blocked" ? refused : ""}
        </p>
      </Row>

      {/* The examiner's orb, in a voice round only. It stays in place to the closing line and the error, so nothing below it moves. */}
      {voice && !text && phase !== "idle" && phase !== "report" ? (
        <Row>
          <Orb speaking={voice.speaking ?? phase === "examiner_speaking"} level={voice.examinerLevel} />
        </Row>
      ) : null}

      {!text && phase !== "idle" && phase !== "report" ? (
        <Row mark={waiting ? <Mark speaker="examiner" busy /> : undefined}>
          <p className="status voice-stage" role={played ? "status" : undefined}>
            {voiceStage}
          </p>
        </Row>
      ) : null}

      {text && waiting ? (
        <Row mark={<Mark speaker="examiner" busy />}>
          <p className="status" role="status">
            {slow ? "Still reading your turn" : "Reading your turn"}
          </p>
        </Row>
      ) : line !== null && (!waiting || !text) ? (
        <Row turn={phase === "closing" ? null : facts.turn} mark={<Mark speaker="examiner" />}>
          <p className="question">{line}</p>
          {learnersTurn && view.repeats > 0 ? (
            <p className="taken" role="status">
              {typed && answer.trim() ? "Same question. Your draft is kept." : "Same question. No turn used."}
            </p>
          ) : null}
          {text && phase === "closing" ? <p className="status pt-4">Round over</p> : null}
        </Row>
      ) : null}

      {notice ? (
        <Row>
          <Notice live={false} actions={notice.actions}>
            {notice.text}
          </Notice>
        </Row>
      ) : null}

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
        <Row id={voiceInput ? "voice-controls" : undefined} live={!text && !voiceInput} mark={theirs ? <Mark speaker="learner" live={!voiceInput && micOn} /> : undefined}>
          {text && paused ? <p className="status">Paused</p> : null}

          {typed ? (
            <>
              <div className="reply-heading">
                <label className="label" htmlFor={fieldId}>{text ? "Your answer" : "Type to simulate speech"}</label>
                {dictation ? (
                  <button className="btn btn--quiet" type="button" onClick={dictation.toggle}>
                    {dictation.label}
                  </button>
                ) : null}
                {!text && voice ? (
                  <div className="flex items-center gap-2">
                    {learnersTurn ? <span className="clock" aria-hidden="true">{voice.clock}</span> : null}
                    {micButton}
                  </div>
                ) : null}
              </div>
              <textarea
                className="field reply-draft"
                id={fieldId}
                aria-describedby={learnersTurn ? hintId : undefined}
                enterKeyHint="send"
                maxLength={MAX_DRAFT}
                ref={field}
                rows={text ? 3 : 2}
                value={shown}
                readOnly={!learnersTurn || dictating || (!text && !micOn)}
                onChange={(event) => {
                  const value = event.target.value;
                  onAnswer(value);
                  if (!text && phase === "listening" && value.trim()) dispatch({ type: "speech_start" });
                }}
                onKeyDown={onKey}
              />
              {learnersTurn ? (
                <p className="taken" id={hintId} role={dictation ? "status" : undefined}>
                  {dictation?.status || (text || micOn ? "Enter to send · Shift + Enter for a new line" : "Switch the microphone on to type.")}
                </p>
              ) : null}
              {recording}
              {pausedBySilence ? null : paused ? resume : replyActions}
            </>
          ) : (
            <>
              {phase === "turn_failed" && heldWords !== null ? (
                <>
                  <p className="label">Your answer</p>
                  <p className="record">{heldWords}</p>
                </>
              ) : null}
              {pausedBySilence ? null : paused ? (
                resume
              ) : voice?.transcription !== undefined ? (
                <>
                  <div className="flex flex-wrap items-center gap-4">
                    {micButton}
                    <div className="mic-feedback">
                      <p className="status">
                        {learnersTurn ? (micOn ? "Mic on" : "Mic off") : "Mic idle"}
                        {learnersTurn ? <span className="clock" aria-hidden="true">{voice.clock}</span> : null}
                      </p>
                      <p className="mic-input">
                        Input level <InputLevel live={micOn} level={voice.learnerLevel} />
                      </p>
                      <p className="status voice-stage" role={played ? "status" : undefined}>
                        {learnersTurn ? (micOn ? TRANSCRIPTION_LABEL[voice.transcription] : "Transcription off") : null}
                      </p>
                    </div>
                  </div>
                  {replyActions}
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-4 pt-4">
                  {micButton}
                  {learnersTurn && voice ? <span className="clock" aria-hidden="true">{voice.clock}</span> : null}
                  {replyActions}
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
          <div className="round-tools">
            {canPause ? (
              <button className="btn btn--quiet" type="button" onClick={() => dispatch({ type: "tap_pause" })}>
                {learnersTurn ? "Thinking time" : "Pause"}
              </button>
            ) : null}
            {learnersTurn && !dictating ? (
              <button className="btn btn--quiet" type="button" onClick={() => dispatch({ type: "tap_stuck" })}>
                Skip turn
              </button>
            ) : null}
            {!text && (learnersTurn || phase === "connecting" || (paused && !pausedBySilence)) ? toText(true) : null}
            <button className="btn btn--quiet end-round" type="button" onClick={() => dispatch({ type: "tap_end" })}>
              End round
            </button>
          </div>
          {examiner ? <p className="taken">{examinerNote(examiner)}</p> : null}
        </Row>
      )}
    </>
  );
}
