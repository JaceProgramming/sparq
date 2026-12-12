"use client";

import { useEffect, useRef, useState } from "react";
import { localDictation, type DictationSession, type DictationState, type RecognitionAPI, type StartDictation } from "../../lib/local-dictation.ts";

const messages: Record<DictationState, string> = {
  asking: "Waiting for microphone permission.",
  listening: "Listening on this device. Stop to edit your answer.",
  stopping: "Finishing dictation.",
  ready: "Check the words before you send.",
  empty: "No words heard. Type or try again.",
  unavailable: "Dictation stopped. You can keep typing.",
  limit: "Draft limit reached. Shorten your answer to continue.",
};

/** Local dictation fills the free text field only. No answer goes out until the learner submits it. */
export function useDictation(enabled: boolean, draft: string, write: (draft: string) => void) {
  const [start, setStart] = useState<StartDictation | null>(null);
  const [state, setState] = useState<DictationState | null>(null);
  const session = useRef<DictationSession | null>(null);
  useEffect(() => {
    if (!enabled || !window.isSecureContext) return;
    const w = window as Window & { SpeechRecognition?: RecognitionAPI; webkitSpeechRecognition?: RecognitionAPI };
    let mounted = true;
    void localDictation(w.SpeechRecognition ?? w.webkitSpeechRecognition).then((ready) => {
      if (mounted) setStart(() => ready);
    });
    const cancel = () => {
      session.current?.cancel();
      session.current = null;
      setState(null);
    };
    const hidden = () => { if (document.hidden) cancel(); };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", cancel);
    return () => {
      mounted = false;
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", cancel);
      cancel();
      setStart(null);
    };
  }, [enabled]);
  if (!enabled || !start) return null;
  const busy = state === "asking" || state === "listening" || state === "stopping";
  return {
    busy,
    label: state === "asking" ? "Cancel" : busy ? "Stop dictation" : "Dictate on device",
    status: state ? messages[state] : "",
    toggle() {
      if (state === "asking") {
        session.current?.cancel();
        setState(null);
      } else if (busy) {
        session.current?.stop();
      } else if (!document.hidden) {
        session.current = start(draft, write, setState);
      }
    },
  };
}
