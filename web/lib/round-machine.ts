import type { Signals, Training } from "../../src/harness/types.ts";

/**
 * The live round's states and events (docs/UX_GUIDE.md, sections 5.2 and 5.3)
 * as one pure function. It decides what the screen shows and what is sent to
 * the harness; it never decides what the examiner asks. The driver runs the
 * effects and feeds the results back in as events.
 */

export type Phase =
  | "idle"
  | "connecting"
  | "examiner_speaking"
  | "listening"
  | "learner_speaking"
  | "thinking"
  | "turn_failed"
  | "closing"
  | "report"
  | "paused"
  | "reconnecting"
  | "mic_blocked"
  | "error";

export type InputMode = "text" | "voice";

export interface RoundView {
  phase: Phase;
  input: InputMode;
  /** Both the talk and its audience questions, and all six diagnostic tasks, wait for an explicit action. */
  manualOnly: boolean;
  /** Only help requested on this task counts. A background interruption is not a request for help. */
  assisted: boolean;
  /** Each explicit repeat can be announced without advancing the line or starting a new task. */
  repeats: number;
  /** A repeat pressed while speaking must return to the existing answer, not start a silence clock. */
  resumeAnswer: boolean;
  /** The examiner's line on screen. Null before the first line. */
  line: string | null;
  /** How many lines have been put on screen. The same words asked again are still a new line. */
  lineNo: number;
  /** True once the harness has spoken its closing line. */
  closed: boolean;
  /**
   * A line the harness gave while the round was held. It is put on screen when the round goes on, so a
   * paused screen does not change under the learner and the line is read out when they are back.
   */
  arrived: { line: string; closed: boolean } | null;
  /**
   * The learner's turn that is with the harness or failed on the way: their
   * words, or "" for a turn with none. Kept so a failed turn is sent again
   * as it was. Null when no turn is waiting.
   */
  held: string | null;
  /** What was measured of that turn as it was spoken (docs/UX_GUIDE.md, section 5.4). Empty for a typed turn and for one with no words. */
  heldSignals: Signals;
  /** Where the round was when it was held (`paused`, `reconnecting`, `mic_blocked`), moved on by whatever arrived meanwhile. */
  resume: Phase | null;
  /** Why the round is paused: the learner asked, or silence went on. */
  pausedBy: "learner" | "silence" | null;
  /** Empty turns in a row that silence produced. Stuck does not count: the learner chose it. */
  silentRun: number;
}

/** A voice round keeps its last line on screen until the learner finishes listening. */
export function opensReview(view: Pick<RoundView, "phase" | "input" | "closed">) {
  return view.closed && view.phase === "closing" && view.input === "text";
}

export type RoundEvent =
  | { type: "start" }
  | { type: "line_ready"; line: string; closed: boolean }
  | { type: "background" }
  | { type: "replay" }
  | { type: "repeat_task" }
  | { type: "line_spoken" }
  | { type: "speech_start" }
  | { type: "barge_in" }
  /** `signals` is what the voice transport measured of a spoken turn. A typed turn has none. */
  | { type: "tap_done"; text: string; signals?: Signals }
  | { type: "long_pause"; text: string; signals?: Signals }
  | { type: "tap_stuck" }
  | { type: "silence_timeout" }
  | { type: "turn_failed" }
  | { type: "tap_send_again" }
  | { type: "give_up" }
  | { type: "tap_pause" }
  | { type: "tap_resume" }
  | { type: "tap_end" }
  | { type: "tap_open_report" }
  | { type: "connection_lost" }
  | { type: "connection_back" }
  | { type: "mic_denied" }
  /** The learner asked for the microphone again and the browser gave it. */
  | { type: "mic_back" }
  | { type: "switch_to_text" };

/** What the driver has to do after a transition. */
export type Effect =
  /** Ask the harness for its opening line. */
  | { type: "open" }
  /** Send one learner turn. "" is a turn with no words. `signals` goes to the harness with it, for the report. */
  | { type: "respond"; text: string; signals: Signals }
  /** Stop the examiner's voice. The line stays on screen. */
  | { type: "stop_voice" };

export interface Step {
  view: RoundView;
  effect: Effect | null;
}

/** How many silence-made empty turns go out in a row before the screen pauses instead. */
export const SILENT_TURNS_BEFORE_PAUSE = 2;

export function initialView(input: InputMode, mode?: Training["mode"]): RoundView {
  return {
    phase: "idle",
    input,
    manualOnly: mode === "Speech" || mode === "Level Test",
    assisted: false,
    repeats: 0,
    resumeAnswer: false,
    line: null,
    lineNo: 0,
    closed: false,
    arrived: null,
    held: null,
    heldSignals: {},
    resume: null,
    pausedBy: null,
    silentRun: 0,
  };
}

const LEARNERS_TURN: Phase[] = ["listening", "learner_speaking"];
/** Phases in which a round is going on. It can be ended from any of them. */
const LIVE: Phase[] = [
  "connecting",
  "examiner_speaking",
  "listening",
  "learner_speaking",
  "thinking",
  "turn_failed",
  "reconnecting",
  "mic_blocked",
];

function stay(view: RoundView): Step {
  return { view, effect: null };
}

function send(view: RoundView, text: string, silentRun: number, signals: Signals = {}): Step {
  if (text && view.assisted) signals = { ...signals, assisted: true };
  return { view: { ...view, phase: "thinking", held: text, heldSignals: signals, silentRun }, effect: { type: "respond", text, signals } };
}

/** Put on screen the line that arrived while the round was held. */
function release(view: RoundView): RoundView {
  if (view.arrived === null) return view;
  return {
    ...view,
    line: view.arrived.line,
    lineNo: view.lineNo + 1,
    closed: view.arrived.closed,
    held: null,
    heldSignals: {},
    assisted: false,
    repeats: 0,
    resumeAnswer: false,
    arrived: null,
  };
}

/** Where a new line from the harness puts the round. */
function afterLine(closed: boolean): Phase {
  return closed ? "closing" : "examiner_speaking";
}

export function transition(view: RoundView, event: RoundEvent): Step {
  const { phase } = view;
  // While the round is held, results that arrive are kept for when it goes on.
  const held = phase === "paused" || phase === "reconnecting" || phase === "mic_blocked";

  switch (event.type) {
    case "start":
      if (phase !== "idle") return stay(view);
      return { view: { ...view, phase: view.input === "voice" ? "connecting" : "thinking" }, effect: { type: "open" } };

    case "line_ready": {
      if (held) return stay({ ...view, arrived: { line: event.line, closed: event.closed }, resume: afterLine(event.closed) });
      if (phase !== "thinking" && phase !== "connecting") return stay(view);
      return stay(release({ ...view, phase: afterLine(event.closed), arrived: { line: event.line, closed: event.closed } }));
    }

    case "repeat_task":
    case "replay":
      if (!LEARNERS_TURN.includes(phase) || !view.line) return stay(view);
      return stay({
        ...view,
        phase: view.input === "voice" ? "examiner_speaking" : "listening",
        assisted: true,
        repeats: view.repeats + 1,
        resumeAnswer: event.type === "replay" && phase === "learner_speaking",
      });

    case "line_spoken":
      // A closing line leaves the round in `closing` until the learner opens the report.
      return phase === "examiner_speaking"
        ? stay({ ...view, phase: view.resumeAnswer ? "learner_speaking" : "listening", resumeAnswer: false })
        : stay(view);

    case "speech_start":
      return phase === "listening" ? stay({ ...view, phase: "learner_speaking", silentRun: 0 }) : stay(view);

    case "barge_in":
      if (phase !== "examiner_speaking" || view.input !== "voice") return stay(view);
      return { view: { ...view, phase: "learner_speaking", silentRun: 0 }, effect: { type: "stop_voice" } };

    case "tap_done":
    case "long_pause": {
      if (!LEARNERS_TURN.includes(phase) || (view.manualOnly && event.type === "long_pause")) return stay(view);
      const text = event.text.trim();
      // An empty turn is only ever sent on purpose: Stuck, or silence. A stray Enter spends nothing.
      if (text === "") return stay(view);
      return send(view, text, 0, event.signals);
    }

    case "tap_stuck":
      return LEARNERS_TURN.includes(phase) ? send(view, "", 0) : stay(view);

    case "silence_timeout":
      // Text has no clock, so silence never ends a turn there.
      if (view.manualOnly || phase !== "listening" || view.input !== "voice") return stay(view);
      if (view.silentRun >= SILENT_TURNS_BEFORE_PAUSE) {
        return stay({ ...view, phase: "paused", resume: "listening", pausedBy: "silence" });
      }
      return send(view, "", view.silentRun + 1);

    case "turn_failed":
      if (held) return stay({ ...view, resume: "turn_failed" });
      return phase === "thinking" ? stay({ ...view, phase: "turn_failed" }) : stay(view);

    case "tap_send_again":
      if (phase !== "turn_failed" || view.held === null) return stay(view);
      return { view: { ...view, phase: "thinking" }, effect: { type: "respond", text: view.held, signals: view.heldSignals } };

    case "give_up":
      if (held) return stay({ ...view, resume: "error" });
      return phase === "thinking" || phase === "turn_failed" || phase === "connecting" ? stay({ ...view, phase: "error" }) : stay(view);

    case "background":
      if (phase === "reconnecting") return stay({ ...view, phase: "paused", pausedBy: "learner" });
      if (phase === "mic_blocked") return stay({ ...view, pausedBy: "learner" });
      if (!LIVE.includes(phase)) return stay(view);
      return stay({ ...view, phase: "paused", resume: phase, pausedBy: "learner" });
    case "tap_pause":
      // A round that is already held is not held a second time: its place would be lost.
      if (!LIVE.includes(phase) || phase === "reconnecting" || phase === "mic_blocked") return stay(view);
      return stay({ ...view, phase: "paused", resume: phase, pausedBy: "learner", assisted: view.assisted || LEARNERS_TURN.includes(phase) });

    case "tap_resume":
      if (phase !== "paused") return stay(view);
      // Silence paused it; the count starts again so the next silence is taken as the first.
      return stay({ ...release(view), phase: view.resume ?? "listening", resume: null, pausedBy: null, silentRun: 0 });

    case "tap_end":
      return LIVE.includes(phase) || phase === "paused" ? stay({ ...view, phase: "report", resume: null, pausedBy: null }) : stay(view);

    case "tap_open_report":
      return phase === "closing" || phase === "error" ? stay({ ...view, phase: "report" }) : stay(view);

    case "connection_lost":
      // A paused round is left paused: a connection that comes back must not start it again without the learner.
      // The transport says where the connection stands when the round is resumed.
      if (view.input !== "voice" || !LIVE.includes(phase) || phase === "reconnecting" || phase === "mic_blocked") return stay(view);
      return stay({ ...view, phase: "reconnecting", resume: phase });

    case "connection_back":
      return phase === "reconnecting" ? stay({ ...release(view), phase: view.resume ?? "listening", resume: null }) : stay(view);

    case "mic_denied":
      // The browser can refuse at any point, and take back a permission it gave. A paused round is told too:
      // silence that paused it is most often a microphone that was never allowed. A pause the learner chose is kept
      // for when the microphone is back.
      if (view.input !== "voice" || !(LIVE.includes(phase) || phase === "paused") || phase === "mic_blocked") return stay(view);
      return stay({
        ...view,
        phase: "mic_blocked",
        resume: held ? view.resume : phase,
        pausedBy: view.pausedBy === "learner" ? "learner" : null,
      });

    case "mic_back":
      if (phase !== "mic_blocked") return stay(view);
      // The learner had paused: the round is paused again, and only they start it.
      if (view.pausedBy === "learner") return stay({ ...view, phase: "paused" });
      // The round goes on where the microphone stopped it, with whatever arrived meanwhile. Silences before were most
      // likely the microphone's, so the count starts again.
      return stay({ ...release(view), phase: view.resume ?? "listening", resume: null, silentRun: 0 });

    case "switch_to_text": {
      if (view.input !== "voice" || !(LIVE.includes(phase) || phase === "paused")) return stay(view);
      const text: RoundView = { ...release(view), input: "text", resume: null, pausedBy: null, silentRun: 0 };
      // Where the round stands, whatever held it: the text round goes on from there.
      const was = held ? (view.resume ?? "listening") : phase;
      if (was === "error" || was === "turn_failed" || was === "closing" || was === "examiner_speaking") return stay({ ...text, phase: was });
      // A turn, or the opening line, is still on its way.
      if (text.held !== null || text.line === null) return stay({ ...text, phase: "thinking" });
      return stay({ ...text, phase: "listening" });
    }
  }
}
