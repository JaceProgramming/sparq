/**
 * How much a Gemini model thinks before it answers. The levels a model accepts
 * differ: `gemini-3.5-flash-lite` takes all four and defaults to "minimal";
 * Gemini 4 models have no "minimal" and default to "high". Thinking is billed
 * as output and counts toward `maxTokens`, so raise that with the level.
 */
export type Thinking = "minimal" | "low" | "medium" | "high";

/** How one LLM role is called. Tune these against the eval, not by feel. */
export interface RoleModel {
  model: string;
  /** "minimal" is the closest to off and gives the most predictable latency. */
  thinking: Thinking;
  /** Thinking and answer together. */
  maxTokens: number;
  timeoutMs: number;
}

export interface HarnessConfig {
  /** Reads each learner turn and reports what happened (structured). */
  observer: RoleModel;
  /** Writes the examiner's line for the move the reducer chose. */
  writer: RoleModel;
  /** Learner turns in a session. The examiner asks for a final synthesis before the last one. */
  maxTurns: number;
  /** Hard cap on the examiner's line. Long lines turn a drill into a lecture. */
  maxWords: number;
  maxLockAttempts: number;
  maxProbes: number;
  maxDrills: number;
  maxStress: number;
  /**
   * How long a voice transport waits for the learner to start speaking (ms)
   * before it reports the silence as an empty turn, which the session treats
   * as "stuck". The session does not time anything itself.
   */
  stuckSilenceMs: number;
  /** Output guards. Turn off only for ablation runs that measure the raw writer. */
  guards: boolean;
  /**
   * When the observer call fails (refusal, truncation), carry on with a neutral
   * observation instead of throwing. On for live sessions, off for evals, where
   * a failed call has to surface as an error and not as a quiet pass.
   */
  resilient: boolean;
}

export const BRAIN_MODEL = "gemini-3.5-flash-lite";

/**
 * The voice (docs/DECISIONS.md D-010). Speech is read with a text-to-speech
 * model, which reads the text it is given and nothing else, and heard with a
 * live transcription model that writes down what was said as it was said.
 * The two speech models were compared by ear with the voice sample.
 */
export const SPEAK_MODELS = ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"] as const;
export type SpeakModel = (typeof SPEAK_MODELS)[number];
/** The owner chose it by ear: no difference heard, a little faster, two thirds of the price (D-010). */
export const SPEAK_MODEL: SpeakModel = "gemini-3.8-flash-lite-tts";
export const TRANSCRIBE_MODEL = "gemini-3.5-transcribe-live";
/**
 * How the learner is heard. VERBATIM keeps fillers and false starts: the
 * report counts them, and a transcript cleaned up by the engine would put
 * words in the learner's mouth (D-010). The language is a hint, so that
 * accented English is written as English and not as another language.
 */
export const TRANSCRIBE_MODE = "VERBATIM";
export const TRANSCRIBE_LANGUAGES = ["en-US"];
/**
 * The API version the live connection and its short-lived key go through. The
 * Gemini docs (2026-12-10) give v1beta for both; the SDK's own comments still
 * say v1alpha. If the first live run fails to make a key or to connect, this
 * is the first thing to try.
 */
export const LIVE_API_VERSION = "v1beta";
/** The examiner's voices a learner can choose from, the default first (D-010). */
export const EXAMINER_VOICES = ["Iapetus", "Schedar", "Kore"] as const;
export type ExaminerVoice = (typeof EXAMINER_VOICES)[number];

export function defaultConfig(overrides: Partial<HarnessConfig> = {}): HarnessConfig {
  return {
    observer: { model: BRAIN_MODEL, thinking: "minimal", maxTokens: 1024, timeoutMs: 30_000 },
    writer: { model: BRAIN_MODEL, thinking: "minimal", maxTokens: 300, timeoutMs: 30_000 },
    maxTurns: 12,
    maxWords: 25,
    maxLockAttempts: 2,
    maxProbes: 2,
    maxDrills: 2,
    maxStress: 2,
    stuckSilenceMs: 4000,
    guards: true,
    resilient: false,
    ...overrides,
  };
}
