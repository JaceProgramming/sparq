"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSettings } from "../../components/hooks.ts";
import { LiveView } from "../../components/live-view.tsx";
import { Row } from "../../components/parts.tsx";
import { DEV_TOOLS } from "../../lib/build.ts";
import { thisServersExaminer } from "../../lib/examiner.ts";
import type { InputMode, RoundEvent } from "../../lib/round-machine.ts";
import { addRound, clearLeft } from "../../lib/rounds.ts";
import { DevPanel } from "./dev-panel.tsx";
import { Setup } from "./setup.tsx";
import { useRound } from "./use-round.ts";
import { type VoiceDriver, useVoice } from "./voice.ts";
import { useVoiceStandIn } from "./voice-standin.ts";

/** The model through the server on the owner's live server, the stand-in everywhere else. It does not change while the server runs. */
const EXAMINER = thisServersExaminer();
/** A voice round hears the learner only where the server can make keys and read lines aloud: the live server. */
const HEARS = EXAMINER === "live";

export default function RoundPage() {
  const router = useRouter();
  const settings = useSettings();
  const driver = useRef<VoiceDriver | null>(null);
  const { view, facts, dispatch, start, record, phase, unsent, unseen, processing, timings, voiceTimings, noteVoiceTiming, plan, log, silenceMs } = useRound(driver);
  const [answer, setAnswer] = useState("");
  const saved = useRef(false);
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

  // The round is over: keep its record in this browser and show the report.
  useEffect(() => {
    if (view.phase !== "report" || saved.current) return;
    const finished = record();
    if (!finished) return;
    saved.current = true;
    router.replace(`/report?id=${addRound(finished, { unsent: unsent() ?? endedWith.current, unseen: unseen(), voiceTimings: voiceTimings(), replace: keptAs.current })}`);
  }, [view.phase, record, unsent, unseen, voiceTimings, router]);

  // The learner went to another screen while the round was going on. A round cannot be picked up again
  // (docs/UX_GUIDE.md, section 7.3), so it stops here and its record is kept, as it is when they end it themselves.
  useEffect(
    () => () => {
      if (saved.current || phase() === "idle") return;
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
      if (saved.current || phase() === "idle") return;
      const stopped = record();
      if (stopped) keptAs.current = addRound(stopped, { unsent: notTaken(), unseen: unseen(), voiceTimings: voiceTimings(), left: true, replace: keptAs.current });
    };
    // A phone drops a tab in the background without a word, so the record is also kept when the tab is hidden.
    const hidden = () => {
      if (document.visibilityState === "hidden") keep();
      else back();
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

  const begin = (motion: string, turns: number, input: InputMode) => {
    // A new round is under way: the one that was walked away from is in History and is no longer pointed to.
    clearLeft();
    start(motion, turns, input, EXAMINER === "live", settings.silenceMs);
  };

  const send = (event: RoundEvent) => {
    const before = view.phase;
    // Done was pressed and the last words were still being written down: they go with the record, as not read.
    if (event.type === "tap_end") endedWith.current = voiceWords.current.pending();
    // What was heard of the turn goes into the field, to be sent as it is or changed (docs/UX_GUIDE.md, section 5.5).
    if (event.type === "switch_to_text") {
      const words = voiceWords.current.draft();
      if (words !== "") setAnswer(words);
    }
    dispatch(event);
    // The words went out with the turn, so the field starts the next one empty. Stuck sends an empty turn:
    // what was typed has gone nowhere, so it stays in the field (docs/UX_GUIDE.md, section 15).
    const sent = event.type === "tap_done" && event.text.trim() !== "" && (before === "listening" || before === "learner_speaking");
    if (sent) setAnswer("");
  };

  // The live server: the microphone, the live transcription and the examiner's voice.
  const heard = useVoice({ on: HEARS, view, dispatch: send, phaseNow: phase, silenceMs, voice: settings.voice, driverRef: driver, noteVoiceTiming });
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
  if (view.phase === "report") return <Row>{null}</Row>;

  return (
    <>
      <LiveView view={view} facts={facts} answer={answer} onAnswer={setAnswer} dispatch={send} voice={voice} examiner={EXAMINER} processing={processing} />
      {DEV_TOOLS ? (
        <Row ruled>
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
        </Row>
      ) : null}
    </>
  );
}
