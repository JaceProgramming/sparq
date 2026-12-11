import { type Hearing, spoke } from "./hearing.ts";

export type TranscriptionStatus = "idle" | "connecting" | "listening" | "speech-detected" | "receiving-words";
export type VoiceProcessingStage = "preparing-question" | "preparing-audio";

export const VOICE_TIMING_STATUSES = [
  "waiting-for-microphone",
  "waiting-for-transcription",
  "no-words-heard",
  "waiting-for-question",
  "question-unavailable",
  "preparing-audio",
  "ready",
  "shown",
  "playback-started",
  "audio-unavailable",
] as const;

export interface VoiceTiming {
  lineNo: number;
  status: (typeof VOICE_TIMING_STATUSES)[number];
  transcriptionMs: number | null;
  thinkingMs: number | null;
  audioMs: number | null;
  firstAudioMs: number | null;
  readingMs: number | null;
  waitMs: number | null;
  spokenS: number | null;
  heardS: number | null;
}

export type VoiceTimingUpdate = Partial<Omit<VoiceTiming, "lineNo">>;
export type NoteVoiceTiming = (lineNo: number, update: VoiceTimingUpdate) => void;

/** Only messages from the transcription service describe speech or words. Local loudness is independent. */
export function transcriptionStatus(active: boolean, connected: boolean, hearing: Hearing): TranscriptionStatus {
  if (!active) return "idle";
  if (!connected) return "connecting";
  if (hearing.lastAt !== null || hearing.finals.length > 0 || hearing.interim !== "") return "receiving-words";
  return spoke(hearing) ? "speech-detected" : "listening";
}

/** Keep the data already measured, including the first playback if the line is replayed after a pause. */
export function patchVoiceTiming(rows: VoiceTiming[], lineNo: number, update: VoiceTimingUpdate): VoiceTiming[] {
  const previous = rows.find((row) => row.lineNo === lineNo);
  if (previous) {
    const shown = previous.status === "playback-started";
    return rows.map((row) => row === previous
      ? { ...row, ...update, status: shown ? row.status : update.status ?? row.status, waitMs: row.waitMs ?? update.waitMs ?? null }
      : row);
  }
  const row: VoiceTiming = {
    lineNo,
    status: "waiting-for-question",
    transcriptionMs: null,
    thinkingMs: null,
    audioMs: null,
    firstAudioMs: null,
    readingMs: null,
    waitMs: null,
    spokenS: null,
    heardS: null,
    ...update,
  };
  return [...rows, row].sort((a, b) => a.lineNo - b.lineNo);
}
