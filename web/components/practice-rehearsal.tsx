"use client";

import { type Ref, useCallback, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import type { ExpressionFeedback } from "../lib/expression-feedback.ts";
import { comparisonIssue, type Comparison } from "../lib/report-model.ts";
import type { PracticeReview } from "../lib/practice-review.ts";
import {
  beginRehearsalRecording,
  type RehearsalInput,
  type RehearsalRecording,
  type RehearsalRecordingUpdate,
} from "../lib/rehearsal-recording.ts";
import { KeepClip } from "./local-clip.tsx";
import type { Clip } from "../lib/rounds.ts";
import { useInBrowser } from "./hooks.ts";
import { Mark, Row } from "./parts.tsx";
import "../app/rehearsal.css";

async function openMicrophone(): Promise<RehearsalInput> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const releaseTracks = () => stream.getTracks().forEach((track) => track.stop());
  try {
    if (document.hidden) throw new Error("The rehearsal is not visible.");
    const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 24000 });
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

// Only one panel may request or hold the microphone, including while permission is pending.
let cancelActive: (() => void) | null = null;
type ClipOptions = { onKeep?: (clip: Clip | null | "busy") => void; keepLabel?: string };

export function RecordingPanel({ title, note, limitMs, onKeep }: ClipOptions & { title: string; note: string; limitMs?: number }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <details
      className="picker"
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
        if (!event.currentTarget.open) onKeep?.(null);
      }}
    >
      <summary>{title}</summary>
      <p className="taken" id={id}>
        {note}
      </p>
      {open ? <RehearsalAudio privacyId={id} limitMs={limitMs} onKeep={onKeep} keepLabel="Keep audio when I submit this turn" /> : null}
    </details>
  );
}

export function RehearsalAudio({ privacyId, limitMs, onKeep, keepLabel }: ClipOptions & { privacyId: string; limitMs?: number }) {
  const inBrowser = useInBrowser();
  const supported =
    inBrowser &&
    typeof MediaRecorder !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function" &&
    typeof URL.createObjectURL === "function";
  const [status, setStatus] = useState<RecorderStatus>("idle");
  const [audio, setAudio] = useState<Blob | null>(null);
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

  const cancel = useCallback(() => {
    recording.current?.dispose();
    recording.current = null;
    setStatus(ownedUrl.current ? "recorded" : "idle");
    if (cancelActive === cancel) cancelActive = null;
  }, []);
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        player.current?.pause();
        recording.current?.stop();
      }
    };
    const leave = () => {
      cancel();
      releaseClip();
      setAudio(null);
      setStatus("idle");
      setClipUrl(null);
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", leave);
      cancel();
      releaseClip();
    };
  }, [releaseClip, cancel]);

  const busy = status === "requesting" || status === "recording" || status === "finishing";
  const action = () => {
    if (status === "finishing") return;
    if (status === "recording") {
      recording.current?.stop();
      return;
    }
    if (status === "requesting") {
      cancel();
      return;
    }
    if (!supported || recording.current) return;
    player.current?.pause();
    onKeep?.(null);
    cancelActive?.();
    cancelActive = cancel;
    recording.current = beginRehearsalRecording(
      openMicrophone,
      (update) => {
        if (update.kind === "recorded" || update.kind === "permission-denied" || update.kind === "failed") {
          recording.current = null;
          if (cancelActive === cancel) cancelActive = null;
        }
        if (update.kind === "recorded") {
          try {
            const url = URL.createObjectURL(update.audio);
            releaseClip();
            ownedUrl.current = url;
            setAudio(update.audio);
            setClipUrl(url);
          } catch {
            setStatus("failed");
            return;
          }
        }
        setStatus(update.kind);
      },
      limitMs,
    );
  };
  const label = status === "requesting" ? "Cancel" : busy ? "Stop recording" : clipUrl ? "Record again" : "Start recording";
  const message =
    inBrowser && !supported
      ? "Recording is unavailable in this browser. You can still practice aloud."
      : status === "recording" && limitMs
        ? "Recording. It stops after " + limitMs / 1000 + " seconds."
        : RECORDER_MESSAGE[status];
  return (
    <div className="rehearsal-audio">
      <div className="rehearsal-record-controls">
        {supported ? (
          <button
            className="btn"
            type="button"
            ref={control}
            aria-describedby={privacyId}
            aria-disabled={status === "finishing" || undefined}
            onClick={action}
          >
            {label}
          </button>
        ) : null}
        {clipUrl && !busy ? (
          <button
            className="btn btn--quiet"
            type="button"
            onClick={() => {
              releaseClip();
              onKeep?.(null);
              setAudio(null);
              setClipUrl(null);
              setStatus("idle");
              control.current?.focus();
            }}
          >
            Delete recording
          </button>
        ) : null}
        <p className={message ? "rehearsal-caption" : "sr-only"} role="status">
          {message}
        </p>
      </div>
      {onKeep && clipUrl && !busy && audio ? (
        <KeepClip key={clipUrl} audio={audio} label={keepLabel ?? "Keep audio with my saved answer"} onKeep={onKeep} />
      ) : null}
      {clipUrl && !busy ? (
        <audio
          className="block w-full max-w-measure"
          ref={attachPlayer}
          controls
          controlsList="nodownload"
          preload="metadata"
          src={clipUrl}
          aria-label="Rehearsal recording"
        />
      ) : null}
    </div>
  );
}

type Revision = ExpressionFeedback & { turn: number };

export interface PracticeRehearsalHandle {
  useRevision(feedback: Revision): void;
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

export function PracticeRehearsal({
  prompt,
  original,
  detail,
  checks,
  pattern,
  example,
  comparison,
  onCompare,
  localOnly,
  ref,
}: {
  prompt: string;
  original: string | null;
  detail?: PracticeReview["detail"];

  checks: readonly string[];
  pattern: string | null;
  example: PracticeReview["rehearsal"]["example"];
  comparison: Comparison | null;
  onCompare?: (text: string, turn: number, clip: Clip | null) => void;
  localOnly: boolean;
  ref?: Ref<PracticeRehearsalHandle>;
}) {
  const [clip, onKeep] = useState<Clip | null | "busy">(null);
  const seed = example?.revision ?? "";
  const [draft, setDraft] = useState(seed);
  const [edited, setEdited] = useState(false);
  const [revision, setRevision] = useState<Revision | null>(null);
  const [pending, setPending] = useState<Revision | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const checklist = useRef<HTMLFormElement>(null);
  const fieldId = useId();
  const headingId = useId();
  const hintId = useId();
  const pendingId = useId();
  const privacyId = useId();
  const comparisonId = useId();

  const focusDraft = useCallback(() => {
    // Read and focus the draft after the new revision context is rendered.
    requestAnimationFrame(() => field.current?.focus());
  }, []);

  const putRevision = useCallback(
    (feedback: Revision, nextDraft: string) => {
      setDraft(nextDraft);
      setEdited(false);
      setRevision(feedback);
      setPending(null);
      focusDraft();
    },
    [focusDraft],
  );

  useImperativeHandle(
    ref,
    () => ({
      useRevision(feedback) {
        if (draft === "" || draft === feedback.suggestion || (!edited && !revision && draft === seed)) {
          putRevision(feedback, feedback.suggestion);
        } else {
          setPending(feedback);
          focusDraft();
        }
      },
    }),
    [draft, edited, focusDraft, putRevision, revision, seed],
  );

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

  useEffect(() => {
    if (!edited && !revision) setDraft(seed);
  }, [seed, edited, revision]);

  const shownExample = revision ? null : example;
  const excerpt = revision?.original ?? shownExample?.original ?? original;
  const turn = revision?.turn ?? comparison?.turn;
  const canCompare = onCompare && turn !== undefined;
  const issue = comparisonIssue(draft);
  const replace = pending && pending.turn !== turn;
  const compare = () => {
    if (clip !== "busy" && !issue && !pending && draft.trim() !== excerpt?.trim() && turn !== undefined)
      onCompare?.(draft.trim(), turn, clip);
  };
  const starter = revision || shownExample ? null : pattern;
  const needsDetail = !canCompare && (revision?.needsDetail ?? shownExample?.needsDetail) && /\[[^\]]+\]/.test(draft);
  const sourceId = useId();
  const describedBy = [
    excerpt ? sourceId : null,
    starter || needsDetail ? hintId : null,
    pending ? pendingId : null,
    canCompare ? comparisonId : null,
    privacyId,
  ]
    .filter(Boolean)
    .join(" ");
  const revisionChecks = revision
    ? [
        "Did I keep the meaning I intended?",
        ...(revision.needsDetail ? ["Did I add the missing detail?"] : []),
        "Could I say the sentence clearly aloud?",
      ]
    : [];
  return (
    <section id="rehearse" className="rehearsal-screen" tabIndex={-1} aria-labelledby={headingId}>
      <Row mark={excerpt ? <Mark speaker="learner" /> : undefined}>
        <div className="rehearsal-workspace">
          {excerpt ? (
            <blockquote id={sourceId} className="review-quote">
              <span className="rehearsal-caption block">From turn {turn}</span>
              <q>{excerpt}</q>
            </blockquote>
          ) : null}
          {detail && !revision ? (
            <blockquote className="review-quote">
              <span className="rehearsal-caption block">Turn {detail.turn} · Could this detail help?</span>
              <q>{detail.quote}</q>
            </blockquote>
          ) : null}
          <h2 className="rehearsal-question" id={headingId}>
            {revision ? "How would you say this again?" : prompt}
          </h2>
          <div className="rehearsal-draft">
            <label className="label" htmlFor={fieldId}>
              Practice draft
            </label>
            {starter ? (
              <p className="rehearsal-caption" id={hintId}>
                Replace the brackets in <q>{starter}</q> with your own detail.
              </p>
            ) : null}
            {needsDetail ? (
              <p className="rehearsal-caption" id={hintId}>
                Replace the brackets with your own detail.
              </p>
            ) : null}
            <textarea
              className="field rehearsal-field"
              id={fieldId}
              ref={field}
              rows={3}
              aria-describedby={describedBy}
              value={draft}
              onKeyDown={(event) => {
                if (canCompare && event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  compare();
                }
              }}
              onChange={(event) => {
                setDraft(event.target.value);
                setEdited(true);
              }}
            />
            {pending ? (
              <div className="transcript-feedback">
                <p className="noted" id={pendingId} role="status">
                  {replace
                    ? `Replace your draft with the revision from turn ${pending.turn}?`
                    : "Add this transcript revision to your draft?"}
                </p>
                <p className="record pt-2">{pending.suggestion}</p>
                <div className="flex flex-wrap items-center gap-3 pt-3">
                  <button
                    className="btn"
                    type="button"
                    onClick={() => putRevision(pending, replace || draft === "" ? pending.suggestion : `${draft}\n\n${pending.suggestion}`)}
                  >
                    {replace ? "Replace draft" : "Add to draft"}
                  </button>
                  <button
                    className="btn btn--quiet"
                    type="button"
                    onClick={() => {
                      setPending(null);
                      focusDraft();
                    }}
                  >
                    Keep current draft
                  </button>
                </div>
              </div>
            ) : null}
          </div>
          <div className="rehearsal-actions">
            {canCompare ? (
              <>
                <p className="rehearsal-caption" id={comparisonId} role="status">
                  {issue ??
                    (draft.trim() === excerpt?.trim()
                      ? "Change the original wording to compare your answers."
                      : localOnly
                        ? `Compare up to 3 sentences with turn ${turn}. Leaving clears the comparison.`
                        : `Save one answer in up to 3 sentences. Compare it with turn ${turn}.`)}
                </p>
                <button
                  type="button"
                  className="btn btn--primary justify-self-start"
                  disabled={clip === "busy" || !!issue || !!pending || draft.trim() === excerpt?.trim()}
                  onClick={compare}
                  aria-describedby={comparisonId}
                  aria-keyshortcuts="Control+Enter Meta+Enter"
                >
                  {localOnly ? "Compare in this tab" : "Save and compare"}
                </button>
              </>
            ) : null}
            <RehearsalAudio key={turn} privacyId={privacyId} onKeep={canCompare && !localOnly ? onKeep : undefined} />
            <p className="rehearsal-caption" id={privacyId}>
              Unsaved drafts and unsaved audio disappear when you leave.
            </p>
          </div>
          <div className="rehearsal-options">
            {excerpt && draft === "" ? (
              <button
                className="btn btn--quiet"
                type="button"
                onClick={() => {
                  setDraft(excerpt);
                  setEdited(true);
                  setPending(null);
                  focusDraft();
                }}
              >
                Use original text
              </button>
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
              <button
                className="btn btn--quiet"
                type="button"
                onClick={() => {
                  if (edited && draft.trim() && !window.confirm("Replace these edits with the round draft?")) return;
                  setDraft(seed);
                  setEdited(false);
                  setRevision(null);
                  setPending(null);
                  focusDraft();
                }}
              >
                Return to round prompt
              </button>
            ) : null}
          </div>
        </div>
      </Row>
    </section>
  );
}
