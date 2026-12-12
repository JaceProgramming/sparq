"use client";

import { useEffect, useRef, useState } from "react";
import type { VoiceFacts } from "../../components/live-view.tsx";
import type { RoundEvent, RoundView } from "../../lib/round-machine.ts";
import { clockText, heardKey, micIsOn, speakingMs, standInLevel } from "../../lib/voice-standin.ts";

/** Typing in one of these is typing, not speech. */
const FIELDS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
/** Space and Enter on one of these press it. */
const PRESSED = new Set(["BUTTON", "A", "SUMMARY"]);

/**
 * Development only: what a voice transport would report, made up from the
 * keyboard and the clock. The examiner's line counts as spoken after a time
 * that grows with its length, a typed key counts as the learner's speech, and
 * saying nothing for `silenceMs` with the microphone on counts as silence. It feeds the same events
 * to the round machine that the real transport (./voice.ts) does. Undefined in
 * a text round, and where `on` is false: on the live server a voice round has
 * the real transport, and the stand-in cannot be chosen (docs/UX_GUIDE.md, section 12).
 */
export function useVoiceStandIn({
  on,
  view,
  dispatch,
  heard,
  onHeard,
  silenceMs,
}: {
  on: boolean;
  view: RoundView;
  dispatch: (event: RoundEvent) => void;
  heard: string;
  onHeard: (text: string) => void;
  silenceMs: number;
}): VoiceFacts | undefined {
  // The question the learner switched the microphone off on, if they did.
  const [micOffAt, setMicOffAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const voice = on && view.input === "voice";
  const { phase, line, lineNo } = view;
  const micOn = micIsOn(micOffAt, lineNo);

  // The latest values, for the key listener, which is attached once.
  const now = useRef({ view, heard, micOn, dispatch, onHeard });
  useEffect(() => {
    now.current = { view, heard, micOn, dispatch, onHeard };
  });

  // When the examiner began the line now being spoken, for the level the orb reads. Null while it is not speaking.
  const speakingSince = useRef<number | null>(null);

  // The examiner's voice: the line is spoken after a while, unless the learner speaks over it first.
  useEffect(() => {
    if (!voice || phase !== "examiner_speaking") return;
    speakingSince.current = performance.now();
    const timer = setTimeout(() => now.current.dispatch({ type: "line_spoken" }), speakingMs(line ?? ""));
    return () => {
      clearTimeout(timer);
      speakingSince.current = null;
    };
  }, [voice, phase, line, lineNo]);

  // Silence: no speech for this long after the question. Quiet with the microphone off is not counted, and the
  // allowance starts again when it is switched back on, as in the real voice (`silent` in web/lib/hearing.ts).
  useEffect(() => {
    if (!voice || phase !== "listening" || !micOn || silenceMs<=0) return;
    const timer = setTimeout(() => now.current.dispatch({ type: "silence_timeout" }), silenceMs);
    return () => clearTimeout(timer);
  }, [voice, phase, lineNo, silenceMs, micOn]);

  // The clock: time since the question, then time spoken. It starts again when the state changes.
  useEffect(() => {
    if (!voice || (phase !== "listening" && phase !== "learner_speaking")) return;
    const started = Date.now();
    setElapsed(0);
    const timer = setInterval(() => setElapsed(Date.now() - started), 250);
    return () => clearInterval(timer);
  }, [voice, phase, lineNo]);

  // Speech: keys typed anywhere but in a field.
  useEffect(() => {
    if (!voice) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
      const tag = event.target instanceof HTMLElement ? event.target.tagName : "";
      if (FIELDS.has(tag)) return;
      if ((event.key === "Enter" || event.key === " ") && PRESSED.has(tag)) return;
      const { view: current, heard: soFar, micOn: on, dispatch: send, onHeard: say } = now.current;
      const result = heardKey(current, event.key, on, soFar);
      if (result.event === null && result.heard === soFar) return;
      // The key was speech: it does not also scroll the page or go back a page.
      event.preventDefault();
      if (result.heard !== soFar) {
        // Kept here too, so a second key that comes before the next render adds to the first.
        now.current.heard = result.heard;
        say(result.heard);
      }
      if (result.event) send(result.event);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [voice]);

  if (!voice) return undefined;
  const examinerLevel = () => (speakingSince.current === null ? 0 : standInLevel(now.current.view.line ?? "", performance.now() - speakingSince.current));
  return {
    standIn: true,
    micOn,
    clock: clockText(elapsed),
    onMic: () => setMicOffAt((at) => (at === lineNo ? null : lineNo)),
    examinerLevel,
    // The stand-in's microphone is always given when asked for again.
    retryMic: () => now.current.dispatch({ type: "mic_back" }),
  };
}
