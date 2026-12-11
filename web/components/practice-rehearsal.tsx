"use client";

import { type Ref, useCallback, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import type { ExpressionFeedback } from "../lib/expression-feedback.ts";
import type { PracticeReview } from "../lib/practice-review.ts";
import { beginRehearsalRecording, type RehearsalInput, type RehearsalRecording, type RehearsalRecordingUpdate } from "../lib/rehearsal-recording.ts";
import { useInBrowser } from "./hooks.ts";
import { Row } from "./parts.tsx";
import "../app/rehearsal.css";

async function openMicrophone(): Promise<RehearsalInput> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const releaseTracks = () => stream.getTracks().forEach((track) => track.stop());
  try {
    if (document.hidden) throw new Error("The rehearsal is not visible.");
    const recorder = new MediaRecorder(stream);
    const stop = () => {
      if (recorder.state !== "inactive") recorder.stop();
    };
    return {
      start(events) {
        recorder.ondataavailable = (event) => events.data(event.data);
        recorder.onstop = events.end;
        recorder.onerror = events.error;
        recorder.start();
      },
      stop,
      release() {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        try {
          stop();
        } catch {
          // The browser may already have stopped it after a device error.
        } finally {
          releaseTracks();
        }
      },
    };
  } catch (error) {
    releaseTracks();
    throw error;
  }
}

type RecorderStatus = "idle" | RehearsalRecordingUpdate["kind"];

const RECORDER_MESSAGE: Record<RecorderStatus, string> = {
  idle: "",
  requesting: "Waiting for microphone permission.",
  recording: "Recording. It stops after 60 seconds.",
  finishing: "Finishing recording.",
  recorded: "Recording ready to play.",
  "permission-denied": "Microphone access is blocked. You can still practice aloud.",
  failed: "Recording could not be made. Try again or practice aloud.",
};

function RehearsalAudio({ privacyId }: { privacyId: string }) {
  const inBrowser = useInBrowser();
  const supported = inBrowser && typeof MediaRecorder !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function" && typeof URL.createObjectURL === "function";
  const [status, setStatus] = useState<RecorderStatus>("idle");
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const ownedUrl = useRef<string | null>(null);
  const recording = useRef<RehearsalRecording | null>(null);
  const player = useRef<HTMLAudioElement>(null);
  const control = useRef<HTMLButtonElement>(null);

  const attachPlayer = useCallback((element: HTMLAudioElement | null) => {
    if (element === null) player.current?.pause();
    player.current = element;
  }, []);

  const releaseClip = useCallback(() => {
    player.current?.pause();
    if (ownedUrl.current !== null) URL.revokeObjectURL(ownedUrl.current);
    ownedUrl.current = null;
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) recording.current?.stop();
    };
    const leave = () => {
      recording.current?.dispose();
      recording.current = null;
      releaseClip();
      setStatus("idle");
      setClipUrl(null);
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", leave);
      recording.current?.dispose();
      recording.current = null;
      releaseClip();
    };
  }, [releaseClip]);

  const busy = status === "requesting" || status === "recording" || status === "finishing";
  const action = () => {
    if (status === "finishing") return;
    if (status === "recording") {
      recording.current?.stop();
      return;
    }
    if (status === "requesting") {
      recording.current?.dispose();
      recording.current = null;
      setStatus(clipUrl ? "recorded" : "idle");
      return;
    }
    if (!supported || recording.current) return;
    player.current?.pause();
    recording.current = beginRehearsalRecording(openMicrophone, (update) => {
      if (update.kind === "recorded" || update.kind === "permission-denied" || update.kind === "failed") recording.current = null;
      if (update.kind === "recorded") {
        try {
          const url = URL.createObjectURL(update.audio);
          releaseClip();
          ownedUrl.current = url;
          setClipUrl(url);
        } catch {
          setStatus("failed");
          return;
        }
      }
      setStatus(update.kind);
    });
  };
  const label = status === "requesting" ? "Cancel" : busy ? "Stop recording" : clipUrl ? "Record again" : "Start recording";
  const message = inBrowser && !supported ? "Recording is unavailable in this browser. You can still practice aloud." : RECORDER_MESSAGE[status];
  return (
    <div className="rehearsal-audio">
      <div className="rehearsal-record-controls">
        {supported ? (
          <button className="btn" type="button" ref={control} aria-describedby={privacyId} aria-disabled={status === "finishing" || undefined} onClick={action}>
            {label}
          </button>
        ) : null}
        {clipUrl && !busy ? (
          <button className="btn btn--quiet" type="button" onClick={() => {
            releaseClip();
            setClipUrl(null);
            setStatus("idle");
            control.current?.focus();
          }}>
            Delete recording
          </button>
        ) : null}
        <p className={message ? "rehearsal-caption" : "sr-only"} role="status">{message}</p>
      </div>
      {clipUrl && !busy ? (
        <audio className="block w-full max-w-measure" ref={attachPlayer} controls controlsList="nodownload" preload="metadata" src={clipUrl} aria-label="Rehearsal recording" />
      ) : null}
    </div>
  );
}

export interface PracticeRehearsalHandle {
  useRevision(feedback: ExpressionFeedback): void;
}

function SelfChecks({ items, hidden = false }: { items: readonly string[]; hidden?: boolean }) {
  return (
    <fieldset hidden={hidden}>
      <legend className="sr-only">Self-check</legend>
      {items.map((check) => (
        <label className="choice" key={check}>
          <input type="checkbox" />
          <span>{check}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function PracticeRehearsal({ prompt, original, checks, pattern, example, ref }: {
  prompt: string;
  original: string | null;
  checks: readonly string[];
  pattern: string | null;
  example: PracticeReview["rehearsal"]["example"];
  ref?: Ref<PracticeRehearsalHandle>;
}) {
  const seed = example?.revision ?? "";
  const [draft, setDraft] = useState(seed);
  const [edited, setEdited] = useState(false);
  const [revision, setRevision] = useState<ExpressionFeedback | null>(null);
  const [pending, setPending] = useState<ExpressionFeedback | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const checklist = useRef<HTMLFormElement>(null);
  const fieldId = useId();
  const headingId = useId();
  const hintId = useId();
  const pendingId = useId();
  const privacyId = useId();

  const focusDraft = useCallback(() => {
    // Read and focus the draft after the new revision context is rendered.
    requestAnimationFrame(() => field.current?.focus());
  }, []);

  const putRevision = useCallback((feedback: ExpressionFeedback, nextDraft: string) => {
    setDraft(nextDraft);
    setRevision(feedback);
    setPending(null);
    focusDraft();
  }, [focusDraft]);

  useImperativeHandle(ref, () => ({
    useRevision(feedback) {
      if (draft === "" || draft === feedback.suggestion || (!edited && !revision && draft === seed)) {
        putRevision(feedback, feedback.suggestion);
      } else {
        setPending(feedback);
        focusDraft();
      }
    },
  }), [draft, edited, focusDraft, putRevision, revision, seed]);

  useEffect(() => {
    const reset = () => {
      setDraft(seed);
      setEdited(false);
      setRevision(null);
      setPending(null);
      checklist.current?.reset();
    };
    const restore = (event: PageTransitionEvent) => {
      // Some browsers bring a previously visited page and its form controls back from memory.
      if (event.persisted) reset();
    };
    window.addEventListener("pagehide", reset);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pagehide", reset);
      window.removeEventListener("pageshow", restore);
    };
  }, [seed]);

  const shownExample = revision ? null : example;
  const excerpt = revision?.original ?? (shownExample ? null : original);
  const starter = revision || shownExample ? null : pattern;
  const needsDetail = (revision?.needsDetail ?? shownExample?.needsDetail) && /\[[^\]]+\]/.test(draft);
  const sourceId = useId();
  const describedBy = [shownExample ? sourceId : null, starter || needsDetail ? hintId : null, pending ? pendingId : null, privacyId].filter(Boolean).join(" ");
  const revisionChecks = revision ? [
    "Did I keep the meaning I intended?",
    ...(revision.needsDetail ? ["Did I add the missing detail?"] : []),
    "Could I say the sentence clearly aloud?",
  ] : [];
  return (
    <section id="rehearse" className="rehearsal-screen" tabIndex={-1} aria-labelledby={headingId}>
      <Row ruled>
        <div className="rehearsal-workspace">
          <h2 className="rehearsal-question" id={headingId}>{revision ? "Transcript revision" : prompt}</h2>
          {shownExample ? (
            <blockquote id={sourceId} className="review-quote">
              <span className="rehearsal-caption">From turn {shownExample.turn}</span>{" "}
              <q>{shownExample.original}</q>
            </blockquote>
          ) : null}
          <div className="rehearsal-draft">
            <label className="label" htmlFor={fieldId}>Practice draft</label>
            {starter ? <p className="rehearsal-caption" id={hintId}>Replace the brackets in <q>{starter}</q> with your own detail.</p> : null}
            {needsDetail ? <p className="rehearsal-caption" id={hintId}>Replace the brackets with your own detail.</p> : null}
            <textarea className="field rehearsal-field" id={fieldId} ref={field} rows={3} aria-describedby={describedBy} value={draft} onChange={(event) => {
              setDraft(event.target.value);
              setEdited(true);
            }} />
            {pending ? (
              <div className="transcript-feedback">
                <p className="noted" id={pendingId} role="status">Add this transcript revision to your draft?</p>
                <p className="record pt-2">{pending.suggestion}</p>
                <div className="flex flex-wrap items-center gap-3 pt-3">
                  <button className="btn" type="button" onClick={() => putRevision(pending, draft === "" ? pending.suggestion : `${draft}\n\n${pending.suggestion}`)}>Add to draft</button>
                  <button className="btn btn--quiet" type="button" onClick={() => {
                    setPending(null);
                    focusDraft();
                  }}>
                    Keep current draft
                  </button>
                </div>
              </div>
            ) : null}
          </div>
          <div className="rehearsal-actions">
            <RehearsalAudio privacyId={privacyId} />
            <p className="rehearsal-caption" id={privacyId}>Draft and audio stay in this tab until you leave.</p>
          </div>
          <div className="rehearsal-options">
            {excerpt ? (
              <details>
                <summary>{revision ? "Original sentence" : "Original excerpt"}</summary>
                <p className="record">{excerpt}</p>
                <button className="btn btn--quiet" type="button" disabled={draft !== ""} onClick={() => {
                  if (draft !== "") return;
                  setDraft(excerpt);
                  setEdited(true);
                  setPending(null);
                  focusDraft();
                }}>
                  Use original text
                </button>
              </details>
            ) : null}
            {checks.length > 0 || revision ? (
              <details>
                <summary>Self-check</summary>
                <form ref={checklist}>
                  {checks.length > 0 ? <SelfChecks items={checks} hidden={revision !== null} /> : null}
                  {revision ? <SelfChecks key={`${revision.original}\n${revision.suggestion}`} items={revisionChecks} /> : null}
                </form>
              </details>
            ) : null}
            {revision ? (
              <button className="btn btn--quiet" type="button" onClick={() => {
                setRevision(null);
                setPending(null);
                focusDraft();
              }}>
                Return to round prompt
              </button>
            ) : null}
          </div>
        </div>
      </Row>
    </section>
  );
}
