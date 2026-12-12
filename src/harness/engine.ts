import type { HarnessConfig } from "./config.ts";
import { type ViolationCode, check, describe, fallbackLine, openingLine, repair, tidy } from "./guards.ts";
import { LlmFailure } from "./failure.ts";
import { type Observation, neutralObservation } from "./observation.ts";
import { commitUtterance, createLedger, step, turnKind } from "./reducer.ts";
import {
  type Brain,
  type CallMeta,
  type Exchange,
  type Training,
  type Suggestion,
  type Ledger,
  type Move,
  SILENT_TURN,
  type Signals,
  type State,
  type TurnKind,
} from "./types.ts";

export type RepairKind = "none" | "deterministic" | "rewrite" | "fallback";

/** Everything that happened in one turn. Evals grade from this; the CLI prints it under --debug. */
export interface TurnLog {
  /** Learner turn this line answers. 0 is the opening line. */
  turn: number;
  excluded?: boolean;
  suggestion?: Suggestion;
  stateBefore: State;
  stateAfter: State;
  /** What the learner said. A turn with no words is written as SILENT_TURN. Null for the opening line. */
  userText: string | null;
  /** True when the turn had no words. Such a turn is not speech and is not counted as any. */
  silent: boolean;
  /** How the harness took the turn. Null for the opening line. */
  kind: TurnKind | null;
  signals: Signals;
  observation: Observation | null;
  /** True when the observer call failed and a neutral observation stood in for it. */
  observerFailed: boolean;
  move: Move;
  /** The writer's first attempt, before any guard acted. */
  draft: string;
  /** The line that is spoken. */
  final: string;
  draftViolations: ViolationCode[];
  repair: RepairKind;
  ms: { observe: number; write: number; rewrite: number; total: number };
  calls: (CallMeta & { role: "observer" | "writer" | "rewriter" })[];
}

function silentObservation(): Observation {
  return {
    ...neutralObservation("The learner said nothing."),
    addresses_question: "no",
    engagement: "stuck",
    stance: "none",
  };
}

/**
 * One sparring session. Per learner turn: observe -> reduce -> write -> guard.
 * The transport (terminal now, voice later) only passes text in and takes the
 * examiner's line out, so the same session logic runs under every transport
 * and under the eval.
 */
export class SparSession {
  brain: Brain;
  cfg: HarnessConfig;
  ledger: Ledger;
  transcript: Exchange[] = [];
  log: TurnLog[] = [];

  constructor(brain: Brain, cfg: HarnessConfig, topic: string, training?: Training) {
    this.brain = brain;
    this.cfg = cfg;
    this.ledger = createLedger(topic);
    if (training) this.ledger.training = training;
  }

  get done(): boolean {
    return this.ledger.state === "DONE";
  }

  /** The examiner's first line. Fixed wording, no model call. */
  open(): TurnLog {
    const move: Move = { kind: "open" };
    const plan = this.ledger.training;
    const mode = plan?.mode;
    const topic = this.ledger.topic;
    const guided = plan?.difficulty === "Guided";
    const challenge = plan?.difficulty === "Challenge";
    const candidate =
      mode === "Conversation" && guided
        ? "When did this last happen to you?"
        : mode === "Conversation" && challenge
          ? "When did an experience change the way you see this issue?"
          : mode === "Simulation" && guided
            ? "I need help with this decision. What do you need to know?"
            : mode === "Simulation" && challenge
              ? "We need a decision today with limited resources. Which constraint would you check first?"
              : mode === "Speech" && guided
                ? "What do you want this audience to know and do?"
                : mode === "Speech" && challenge
                  ? "How would you persuade a sceptical audience to act on your recommendation?"
                  : mode === "Debate" && guided
                    ? "Do you support the motion shown here?"
                    : mode === "Debate" && challenge
                      ? "What precise, defensible position will you take on this motion?"
                      : mode === "Conversation"
                        ? "What personal experience comes to mind when you think about this topic?"
                        : mode === "Simulation"
                          ? "I need to make a decision. What would you like to ask me first?"
                          : mode === "Speech"
                            ? "How would you present your message to this audience, from opening to conclusion?"
                            : mode === "Level Test"
                              ? "Can you describe a time you had to change a plan at short notice?"
                              : openingLine(topic);
    const line = check(candidate, move, this.cfg.maxWords).ok ? candidate : "Where do you stand on the motion shown here?";
    this.ledger = commitUtterance(this.ledger, move, line);
    this.transcript.push({ speaker: "examiner", text: line });
    const entry: TurnLog = {
      turn: 0,
      stateBefore: "CLAIM_LOCK",
      stateAfter: this.ledger.state,
      userText: null,
      silent: false,
      kind: null,
      signals: {},
      observation: null,
      observerFailed: false,
      move,
      draft: line,
      final: line,
      draftViolations: [],
      repair: "none",
      ms: { observe: 0, write: 0, rewrite: 0, total: 0 },
      calls: [],
    };
    this.log.push(entry);
    return entry;
  }

  /**
   * Take the learner's turn and return the examiner's reply. An empty turn is
   * how a voice transport reports that the learner stayed silent. If a call
   * fails with an API error this throws and the session is unchanged, so the
   * same turn can be sent again.
   */
  async respond(userText: string, signals: Signals = {}): Promise<TurnLog> {
    if (this.done) throw new Error("the session is over");
    const started = performance.now();
    const calls: TurnLog["calls"] = [];
    const stateBefore = this.ledger.state;
    const silent = userText.trim() === "";
    const said = silent ? SILENT_TURN : userText.trim();
    // The last two exchanges give the models local context; the ledger carries the rest.
    const recent = this.transcript.slice(-4);

    let observation: Observation;
    let suggestion: Suggestion | undefined;
    let observerFailed = false;
    const observeStarted = performance.now();
    const clarification = isClarification(said);

    if (clarification) {
      observation = neutralObservation("Requested clarification.");
    } else if (silent) {
      observation = silentObservation();
    } else {
      try {
        const observed = await this.brain.observe({ ledger: this.ledger, userText: said, recent });
        observation = observed.observation;
        suggestion = observed.suggestion;
        calls.push({ ...observed.meta, role: "observer" });
      } catch (error) {
        if (!(error instanceof LlmFailure) || !this.cfg.resilient) throw error;
        observation = neutralObservation(said.slice(0, 200));
        observerFailed = true;
      }
    }
    const observeMs = performance.now() - observeStarted;

    // Uncertain speech can still be answered. Do not use it as a lasting detail about the speaker.
    const evidence = silent || clarification || observerFailed || signals.transcriptUncertain ? undefined : said;
    const { ledger, move } = step(this.ledger, observation, this.cfg, clarification, evidence);
    const spoken = await this.word(move, ledger, said, recent, calls);

    this.ledger = commitUtterance(ledger, move, spoken.final);
    this.transcript.push({ speaker: "learner", text: said }, { speaker: "examiner", text: spoken.final });

    const entry: TurnLog = {
      turn: this.ledger.counters.turn,
      stateBefore,
      stateAfter: this.ledger.state,
      userText: said,
      silent,
      kind: clarification ? "clarifying" : turnKind(observation, stateBefore),
      signals,
      observation,
      observerFailed,
      ...(suggestion ? { suggestion } : {}),
      move,
      draft: spoken.draft,
      final: spoken.final,
      draftViolations: spoken.draftViolations,
      repair: spoken.repair,
      ms: {
        observe: observeMs,
        write: spoken.writeMs,
        rewrite: spoken.rewriteMs,
        total: performance.now() - started,
      },
      calls,
    };
    this.log.push(entry);
    return entry;
  }

  /** Get a line for the move that passes the guards: write, repair in code, rewrite once, fall back. */
  async word(
    move: Move,
    ledger: Ledger,
    userText: string,
    recent: Exchange[],
    calls: TurnLog["calls"],
  ): Promise<{
    draft: string;
    final: string;
    draftViolations: ViolationCode[];
    repair: RepairKind;
    writeMs: number;
    rewriteMs: number;
  }> {
    const { maxWords } = this.cfg;
    const fallback = () => fallbackLine(move, ledger.topic, maxWords);
    if (ledger.training?.mode === "Level Test" || (ledger.training && move.kind === "close")) {
      const line = fallback();
      if (!check(line, move, maxWords).ok) throw new Error("Invalid fixed training line");
      return { draft: line, final: line, draftViolations: [], repair: "none", writeMs: 0, rewriteMs: 0 };
    }
    const writeStarted = performance.now();

    let draft: string;
    try {
      const written = await this.brain.write({ move, ledger, userText, recent });
      calls.push({ ...written.meta, role: "writer" });
      draft = tidy(written.text);
    } catch (error) {
      // The model returned nothing usable. The examiner still has to say something.
      if (!(error instanceof LlmFailure)) throw error;
      const writeMs = performance.now() - writeStarted;
      return { draft: "", final: fallback(), draftViolations: ["empty"], repair: "fallback", writeMs, rewriteMs: 0 };
    }
    const writeMs = performance.now() - writeStarted;

    const first = check(draft, move, maxWords);
    const draftViolations = first.violations.map((v) => v.code);
    if (first.ok || !this.cfg.guards) {
      return { draft, final: draft, draftViolations, repair: "none", writeMs, rewriteMs: 0 };
    }

    const fixed = repair(draft, move, maxWords);
    if (fixed) return { draft, final: fixed, draftViolations, repair: "deterministic", writeMs, rewriteMs: 0 };

    const rewriteStarted = performance.now();
    try {
      const rewritten = await this.brain.write({
        move,
        ledger,
        userText,
        recent,
        rejected: { draft, problems: describe(first.violations) },
      });
      calls.push({ ...rewritten.meta, role: "rewriter" });
      const second = tidy(rewritten.text);
      const usable = check(second, move, maxWords).ok ? second : repair(second, move, maxWords);
      const rewriteMs = performance.now() - rewriteStarted;
      if (usable) return { draft, final: usable, draftViolations, repair: "rewrite", writeMs, rewriteMs };
      return { draft, final: fallback(), draftViolations, repair: "fallback", writeMs, rewriteMs };
    } catch (error) {
      if (!(error instanceof LlmFailure)) throw error;
      const rewriteMs = performance.now() - rewriteStarted;
      return { draft, final: fallback(), draftViolations, repair: "fallback", writeMs, rewriteMs };
    }
  }
}

export function isClarification(said: string) {
  const text = said.trim().replace(/\s+/g, " ").replace(/[?.!]+$/, "").replace(/,? please$/i, "");
  if (/^(?:(?:(?:can|could|would) you (?:please )?|please )(?:repeat|rephrase|clarify|explain)(?: that| it| the question| your question)?|what do you mean|pardon|say that again)$/i.test(text)) return true;
  // A short term can be quoted. Never consume the rest of an answer after "by that?".
  const term = /^what do you mean by ["'“‘]?([\w'-]+(?: [\w'-]+){0,3})["'”’]?$/i.exec(text)?.[1];
  return !!term && term.length <= 50 && !/\b(?:I|we|but|because|however|so)\b/i.test(term);
}
