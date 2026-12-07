export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/** How one LLM role is called. Tune these against the eval, not by feel. */
export interface RoleModel {
  model: string;
  effort: Effort;
  /**
   * "disabled" gives the most predictable latency. Claude Haiku 5.5 accepts it
   * at effort `high` or below; Claude Sonnet 5.5 and Claude Opus 5.5 reject it
   * with a 400. With "adaptive" the model decides when to think, and thinking
   * counts toward `maxTokens`, so raise that too (about 2000) before trying it.
   */
  thinking: "disabled" | "adaptive";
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

export const BRAIN_MODEL = "claude-haiku-5-5";

export function defaultConfig(overrides: Partial<HarnessConfig> = {}): HarnessConfig {
  return {
    observer: { model: BRAIN_MODEL, effort: "low", thinking: "disabled", maxTokens: 1024, timeoutMs: 30_000 },
    writer: { model: BRAIN_MODEL, effort: "low", thinking: "disabled", maxTokens: 300, timeoutMs: 30_000 },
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
