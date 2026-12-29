"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSettings } from "../../components/hooks.ts";
import { LiveView } from "../../components/live-view.tsx";
import { Row } from "../../components/parts.tsx";
import { DEV_TOOLS } from "../../lib/build.ts";
import { thisServersExaminer } from "../../lib/examiner.ts";
import { opensReview, type InputMode, type RoundEvent } from "../../lib/round-machine.ts";
import { scenarios } from "../../lib/goals.ts";
import { addRound, clearLeft, saveClip, type Clip } from "../../lib/rounds.ts";
import { DevPanel } from "./dev-panel.tsx";
import { isClarification } from "../../../src/harness/engine.ts";
import { RecordingPanel } from "../../components/practice-rehearsal.tsx";
import { clockText } from "../../lib/voice-standin.ts";
import { Setup, type Options } from "./setup.tsx";
import { useDictation } from "./use-dictation.ts";
import { useRound } from "./use-round.ts";
import { type VoiceDriver, useVoice } from "./voice.ts";
import { useVoiceStandIn } from "./voice-standin.ts";

/** The model through the server on the owner's live server, the stand-in everywhere else. It does not change while the server runs. */
const EXAMINER = thisServersExaminer();
/** A voice round hears the learner only where the server can make keys and read lines aloud: the live server. */
const HEARS = EXAMINER === "live";

export default function RoundPage() {
  const router = useRouter();
  const [options, setOptions] = useState<Options>();
  const [seconds, setSeconds] = useState(0);
  const temporary = useRef(false);
  const settings = useSettings();
  const driver = useRef<VoiceDriver | null>(null);
  const {
    view,
    facts,
    dispatch,
    start,
    record,
    phase,
    unsent,
    unseen,
    processing,
    timings,
    voiceTimings,
    noteVoiceTiming,
    plan,
    log,
    switchedInput,
    silenceMs,
  } = useRound(driver);
  const [answer, setAnswer] = useState("");
  const saved = useRef(false);
  const clips = useRef(new Map<number, Clip>());
  const currentClip = useRef<Clip | null>(null);
  const [preparing, setPreparing] = useState(false);
  const onKeep = useCallback((clip: Clip | null | "busy") => {
    setPreparing(clip === "busy");
    currentClip.current = clip === "busy" ? null : clip;
  }, []);
  // The id the round was kept under when the page was being closed. If the page comes back, the round goes on
  // and is kept again in the same place.
  const keptAs = useRef<string | null>(null);
  // What the voice holds of the learner's turn (./voice.ts), filled in below where the voice is: the words of a turn
  // the learner pressed Done on that has not gone out, and what was heard of a turn that was not sent.
  const voiceWords = useRef<{ pending: () => string | null; draft: () => string }>({ pending: () => null, draft: () => "" });
  // The words of such a turn when the learner pressed End round, before the round let go of them.
  const endedWith = useRef<string | null>(null);
  /** Words the learner sent, or pressed Done on, that the examiner did not take. They are kept beside the record, as not read. */
  const notTaken = useCallback((): string | null => unsent() ?? voiceWords.current.pending(), [unsent]);

  const direct = opensReview(view);
  useEffect(() => {
    if (direct) dispatch({ type: "tap_open_report" });
  }, [direct, dispatch]);

  // The round is over: keep its record in this browser and show the report.
  useEffect(() => {
    if (view.phase !== "report" || saved.current) return;
    const finished = record();
    if (!finished) return;
    saved.current = true;
    const id = addRound(finished, {
      temporary: temporary.current,
      unsent: unsent() ?? endedWith.current,
      unseen: unseen(),
      voiceTimings: voiceTimings(),
      replace: keptAs.current,
    });
    if (!temporary.current) {
      let failed = false;
      for (const [turn, clip] of clips.current) if (finished.log[turn]?.userText && !saveClip(id, "turn-" + turn, clip)) failed = true;
      if (failed) window.alert("Some recordings could not be kept. Check browser storage.");
    }
    clips.current.clear();
    router.replace("/report?id=" + id);
  }, [view.phase, record, unsent, unseen, voiceTimings, router]);

  // The learner went to another screen while the round was going on. A round cannot be picked up again
  // (docs/UX_GUIDE.md, section 7.3), so it stops here and its record is kept, as it is when they end it themselves.
  useEffect(
    () => () => {
      if (temporary.current || saved.current || phase() === "idle") return;
      const stopped = record();
      if (!stopped) return;
      saved.current = true;
      addRound(stopped, { unsent: notTaken(), unseen: unseen(), voiceTimings: voiceTimings(), left: true, replace: keptAs.current });
    },
    [phase, record, notTaken, unseen, voiceTimings],
  );

  // The tab is being closed or reloaded with a round going on. Nothing above runs then, so the record is kept
  // here. The browser may bring the page back as it was; the round then goes on.
  useEffect(() => {
    const keep = () => {
      if (temporary.current || saved.current || phase() === "idle") return;
      const stopped = record();
      if (stopped)
        keptAs.current = addRound(stopped, {
          unsent: notTaken(),
          unseen: unseen(),
          voiceTimings: voiceTimings(),
          left: true,
          replace: keptAs.current,
        });
    };
    // A phone drops a tab in the background without a word, so the record is also kept when the tab is hidden.
    const hidden = () => {
      if (document.visibilityState === "hidden") {
        dispatch({ type: "background" });
        keep();
      } else back();
    };
    // The page is in front again with its round still going on: it was not left, and nothing says it was.
    const back = () => {
      if (keptAs.current !== null && !saved.current) clearLeft();
    };
    window.addEventListener("pagehide", keep);
    window.addEventListener("pageshow", back);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", keep);
      window.removeEventListener("pageshow", back);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [phase, record, notTaken, unseen, voiceTimings]);

  const begin = (motion: string, turns: number, input: InputMode, setup: Options) => {
    temporary.current = setup.temporary;
    setOptions(setup);
    // A new round is under way: the one that was walked away from is in History and is no longer pointed to.
    clearLeft();
    start(motion, turns, input, EXAMINER === "live", settings.silenceMs, setup.training);
  };

  const send = (event: RoundEvent) => {
    const before = view.phase;
    const words = answer.trim() || voiceWords.current.draft().trim();
    if (event.type === "tap_end" && words && !voiceWords.current.pending() && !window.confirm("End round and discard the unsent draft?"))
      return;
    if (
      event.type === "tap_stuck" &&
      (words || before === "learner_speaking") &&
      !window.confirm("Skip this turn and discard your unfinished answer?")
    )
      return;
    if (event.type === "tap_done" && view.manualOnly && isClarification(event.text.trim())) {
      setAnswer("");
      dispatch({ type: "repeat_task" });
      return;
    }
    // Done was pressed and the last words were still being written down: they go with the record, as not read.
    if (event.type === "tap_end") endedWith.current = voiceWords.current.pending();
    // What was heard of the turn goes into the field, to be sent as it is or changed (docs/UX_GUIDE.md, section 5.5).
    if (event.type === "switch_to_text") {
      const words = voiceWords.current.draft();
      if (words !== "") setAnswer(words);
    }
    if (
      facts &&
      (before === "listening" || before === "learner_speaking") &&
      event.type === "tap_done" &&
      event.text.trim() &&
      currentClip.current
    )
      clips.current.set(facts.turn, currentClip.current);
    if (event.type === "tap_stuck") clips.current.delete(facts?.turn ?? 0);
    dispatch(event);
    // An accepted skip discards only this draft. Repeating or pausing never empties the field.
    if (
      (before === "listening" || before === "learner_speaking") &&
      (event.type === "tap_stuck" || (event.type === "tap_done" && event.text.trim() !== ""))
    )
      setAnswer("");
  };

  const mode = options?.training.mode;
  const timed = (mode === "Speech" && facts?.turn === 1) || (mode === "Level Test" && facts?.turn === 5);
  const listening = view.phase === "listening" || view.phase === "learner_speaking";
  const [rehearsing, setRehearsing] = useState(false);
  const rehearsal = useRef<HTMLDivElement>(null);
  useEffect(() => {
    currentClip.current = null;
    const panel = rehearsal.current?.querySelector("details");
    const sync = () => setRehearsing(panel?.open ?? false);
    sync();
    panel?.addEventListener("toggle", sync);
    return () => panel?.removeEventListener("toggle", sync);
  }, [listening, view.input, view.lineNo]);
  const dictation = useDictation(EXAMINER === "stand-in" && listening && view.input === "text" && !rehearsing, answer, setAnswer);
  useEffect(() => setSeconds(0), [view.lineNo]);
  useEffect(() => {
    if (!listening || (!timed && mode !== "Level Test")) return;
    const timer = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [listening, timed, mode]);
  useEffect(() => {
    if (!facts || view.phase === "closing" || view.phase === "report" || view.phase === "error") return;
    const leave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    const click = (event: MouseEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest("a[href]") &&
        !window.confirm("Leave this round? Unsent words will be discarded.")
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", leave);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", leave);
      document.removeEventListener("click", click, true);
    };
  }, [!!facts, view.phase]);

  // The live server: the microphone, the live transcription and the examiner's voice.
  const heard = useVoice({
    on: HEARS,
    view,
    dispatch: send,
    phaseNow: phase,
    silenceMs,
    auto: options?.auto,
    voice: settings.voice,
    driverRef: driver,
    noteVoiceTiming,
  });
  const { pending, draft } = heard;
  useEffect(() => {
    voiceWords.current = { pending, draft };
  }, [pending, draft]);
  // Development only: a voice round with no microphone. What is typed is taken as speech, into the same words a text round sends.
  const standIn = useVoiceStandIn({ on: !HEARS, view, dispatch: send, heard: answer, onHeard: setAnswer, silenceMs });
  const voice = HEARS ? heard.facts : standIn;

  if (view.phase === "idle" || !facts) {
    return (
      <Setup
        defaultTurns={settings.turns}
        voiceInput={HEARS ? "voice" : DEV_TOOLS ? "stand-in" : null}
        silenceMs={settings.silenceMs}
        examiner={EXAMINER}
        onStart={begin}
      />
    );
  }
  if (direct || view.phase === "report") return <Row>{null}</Row>;

  // Tell the learner when a diagnostic has become practice, while the triggering action is still in view.
  const diagnostic = mode === "Level Test";
  const scene = mode === "Simulation" ? scenarios.find((s) => s.motion === facts.motion) : null;
  const practiceReason =
    diagnostic && EXAMINER === "live"
      ? switchedInput
        ? "Input changed."
        : view.held === "" || log.some((row) => row.silent)
          ? "A task was skipped."
          : view.heldSignals.transcriptUncertain || log.some((row) => row.signals.transcriptUncertain)
            ? "A transcript was incomplete."
            : view.assisted || log.some((row) => row.signals.assisted)
              ? "Help was used."
              : log.some((row) => row.turn > 0 && row.observerFailed)
                ? "A reply could not be assessed."
                : ""
      : "";

  return (
    <>
      <div className="active-round">
        <Row>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="label">
              {mode} · {options?.training.difficulty}
              {EXAMINER === "stand-in" ? " · Demo" : ""}
            </p>
            {timed || mode === "Level Test" ? (
              <p className="clock">
                {clockText(seconds * 1000)} /{" "}
                {clockText((timed ? options!.training.minutes * 60 : facts.turn < 3 ? 60 : facts.turn < 5 ? 90 : 60) * 1000)}
              </p>
            ) : null}
          </div>
          {mode === "Level Test" && view.phase !== "closing" ? (
            <p className="taken">
              Task {facts.turn} ·{" "}
              {
                [
                  "Describe a change",
                  "Tell the outcome",
                  "State a position",
                  "Test your reasoning",
                  "Give a short talk",
                  "Answer the audience",
                ][facts.turn - 1]
              }
            </p>
          ) : null}
          {options?.training.audience ? (
            <p className="taken">
              {mode === "Speech" ? "Audience" : "Counterpart"} · {options.training.audience}
            </p>
          ) : null}
          {scene ? (
            <p className="taken">
              {scene.adviser} · {scene.objective}
            </p>
          ) : null}
          {mode === "Speech" && facts.turn > 1 ? <p className="taken">Audience question {facts.turn - 1} of 2</p> : null}
          {options?.training.focus ? <p className="taken">{options.training.focus}</p> : null}
          {timed ? <p className="taken">Speak until you finish. The timer is a guide.</p> : null}
          {diagnostic && EXAMINER === "live" ? (
            <p className="taken" role="status">
              {practiceReason
                ? `Practice only · ${practiceReason} You can finish and review your answers.`
                : "Repeating, taking thinking time or skipping a task makes this practice only."}
            </p>
          ) : null}
        </Row>
        <LiveView
          view={view}
          facts={facts}
          answer={answer}
          onAnswer={setAnswer}
          dispatch={send}
          voice={voice}
          dictation={dictation}
          preparing={preparing}
          recording={
            view.input === "text" && listening && (mode !== "Level Test" || EXAMINER === "stand-in") ? (
              <div inert={dictation?.busy} ref={rehearsal}>
                <RecordingPanel
                  key={view.lineNo}
                  title="Record and listen"
                  onKeep={options?.temporary ? undefined : onKeep}
                  note="Record locally, then type your answer. Close to discard. Only selected clips are kept when you finish the round."
                  limitMs={timed ? options!.training.minutes * 60000 : 60000}
                />
              </div>
            ) : null
          }
          examiner={EXAMINER}
          processing={processing}
        />
        {view.phase !== "closing" && view.phase !== "error" ? (
          <Row>
            {log.length > 1 ? (
              <details className="picker">
                <summary>Previous exchange</summary>
                <p className="taken">{log.at(-2)?.final}</p>
                <p className="record">{log.at(-1)?.userText}</p>
              </details>
            ) : null}
          </Row>
        ) : null}
      </div>
      {DEV_TOOLS ? (
        <Row ruled>
          <details className="picker">
            <summary>Development tools</summary>
            <DevPanel
              plan={EXAMINER === "stand-in" ? plan : null}
              log={log}
              view={view}
              dispatch={send}
              heard={answer}
              silenceMs={silenceMs}
              standIn={!HEARS}
              timings={timings}
            />
          </details>
        </Row>
      ) : null}
    </>
  );
}
