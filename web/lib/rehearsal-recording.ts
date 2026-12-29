/** The recorder returns an in-memory clip. Only the explicit keep control can attach it to a saved answer. */
export const REHEARSAL_RECORDING_MS = 60_000;
const FINISH_RECORDING_MS = 5_000;

/** The browser adapter holds a MediaRecorder and the tracks it must release. */
export interface RehearsalInput {
  start(events: { data(chunk: Blob): void; end(): void; error(): void }): void;
  stop(): void;
  release(): void;
}

export type RehearsalRecordingUpdate =
  | { kind: "requesting" | "recording" | "finishing" | "permission-denied" | "failed" }
  | { kind: "recorded"; audio: Blob };

export interface RehearsalRecording {
  stop(): void;
  dispose(): void;
}

/** Own one attempt, including permission callbacks that can arrive after the learner leaves. */
export function beginRehearsalRecording(
  open: () => Promise<RehearsalInput>,
  changed: (update: RehearsalRecordingUpdate) => void,
  limitMs = REHEARSAL_RECORDING_MS,
): RehearsalRecording {
  let input: RehearsalInput | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopping = false;
  let done = false;
  const chunks: Blob[] = [];

  const finish = (update?: RehearsalRecordingUpdate) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    input?.release();
    chunks.length = 0;
    if (update) changed(update);
  };

  const stop = () => {
    if (!input || done || stopping) return;
    stopping = true;
    clearTimeout(timer);
    changed({ kind: "finishing" });
    // Browsers normally deliver the final chunk and the stop event together.
    // Release the mic even if those events never arrive.
    timer = setTimeout(() => finish({ kind: "failed" }), FINISH_RECORDING_MS);
    try {
      input.stop();
    } catch {
      finish({ kind: "failed" });
    }
  };

  changed({ kind: "requesting" });
  void (async () => {
    try {
      const opened = await open();
      if (done) {
        opened.release();
        return;
      }
      input = opened;
      input.start({
        data: (chunk) => {
          if (!done && chunk.size > 0) chunks.push(chunk);
        },
        end: () => {
          if (done) return;
          const first = chunks[0];
          if (first) finish({ kind: "recorded", audio: new Blob(chunks, { type: first.type }) });
          else finish({ kind: "failed" });
        },
        error: () => finish({ kind: "failed" }),
      });
      if (done) return;
      timer = setTimeout(stop, limitMs);
      changed({ kind: "recording" });
    } catch (error) {
      finish({ kind: error instanceof Error && error.name === "NotAllowedError" ? "permission-denied" : "failed" });
    }
  })();

  return { stop, dispose: () => finish() };
}
