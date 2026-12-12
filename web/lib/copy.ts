import type { Move, TurnKind, WeakPoint } from "../../src/harness/types.ts";
import type { Examiner } from "./examiner.ts";

/**
 * Screen wording that is chosen by a value from the harness. Every line here is
 * a row of docs/COPY_GUIDE.md, sections 3 to 5: add the row there first.
 */

/** What the examiner did, as the report's record names it. Never shown during a live round. */
export function moveLabel(move: Move): string {
  switch (move.kind) {
    case "follow_up":
      return "Asked a follow-up";
    case "open":
      return "Opened the round";
    case "lock_claim":
      return "Asked for your claim in one sentence";
    case "probe_definition":
      return "Asked what a word means";
    case "drill_assumption":
      return "Asked for evidence";
    case "stress_counterexample":
      return "Asked for the strongest case against your claim";
    case "stress_contradiction":
      return "Set two of your statements side by side";
    case "request_synthesis":
      return "Asked for your claim as it is now";
    case "redirect":
      return "Asked the same question again";
    case "deflect":
      return "Gave no view and asked the same question again";
    case "simplify":
      return "Asked a smaller question";
    case "scaffold":
      return move.level === 1 ? "Offered two options" : "Offered the start of a sentence";
    case "close":
      return "Ended the round";
  }
}

/** How the harness took a learner turn. A reading, so it is worded as one. */
export const TAKEN_AS: Record<TurnKind, string> = {
  clarifying: "Asked for clarification",
  answered: "Taken as: an answer",
  evaded: "Taken as: not an answer to the question",
  asked_back: "Taken as: asking for the examiner's view",
  stuck: "Taken as: stuck",
  repeated: "Taken as: the claim again",
};

export const NO_WORDS = "No words this turn";
export const NOT_READ = "Not read";
/** The last question of a round that stopped before the learner sent anything. */
export const NO_REPLY = "No reply. The round ended here.";
/** The last question of a round that stopped while it was held: the harness had asked it, and it never reached the screen. */
export const NOT_SHOWN = "The round ended before this question was shown.";
/** Words the learner sent that the harness never took: the turn failed, or the round ended while it was on its way. */
export const SENT_NOT_READ = "Not read. The round ended here.";

/**
 * Two numbers the wording carries. They are the reducer's (src/harness/reducer.ts), which does not name them:
 * a test plays stuck turns and repeats through a session and fails if these differ from what the reducer does.
 */
export const STUCK_TURNS_NOTED = 5;
export const REPEATS_NOTED = 2;

/** What was left open, by kind. The ledger's own note is not shown. */
export function weakLabel(point: WeakPoint): string {
  switch (point.kind) {
    case "no_claim":
      return "No one-sentence claim when asked";
    case "undefined_term":
      return `"${point.term ?? ""}": no definition when asked`;
    case "no_support":
      return "No specific evidence when asked";
    case "restated":
      return `The claim again, ${REPEATS_NOTED} turns in a row`;
    case "unanswered":
      return `Stuck ${STUCK_TURNS_NOTED} turns in a row on this question:`;
  }
}

/** What is added to a point the learner closed later. Null for the kinds that do not close. */
export function closedLabel(point: WeakPoint): string | null {
  if (point.resolvedTurn === null) return null;
  switch (point.kind) {
    case "no_claim":
      return `Claim stated in turn ${point.resolvedTurn}`;
    case "undefined_term":
      return `Defined in turn ${point.resolvedTurn}`;
    case "no_support":
      return `Specific evidence in turn ${point.resolvedTurn}`;
    case "restated":
    case "unanswered":
      return null;
  }
}

export function turnOf(turn: number, of: number): string {
  return `Turn ${turn} of ${of}`;
}

export function stoppedAt(turn: number, of: number): string {
  return `This round stopped at turn ${turn} of ${of}.`;
}

/**
 * What the learner is told on other screens about a round they walked away from. "This round" would point at
 * whatever is on the screen, which may be another round's report.
 */
export function leftAndKept(turn: number, of: number): string {
  return `The round you left stopped at turn ${turn} of ${of}. Your record so far is kept.`;
}

/** The turn a round is on: one past the turns the harness has taken, and never past the last. */
export function turnNow(taken: number, of: number): number {
  return Math.min(taken + 1, of);
}

export function noRoundsYet(turns: number): string {
  return `No rounds yet. Choose a topic for conversation, debate or role-play (${turns} turns by default), give a speech or take a level test.`;
}

export function turnsCount(turns: number): string {
  return turns === 1 ? "1 turn" : `${turns} turns`;
}

/** How many turns the learner took, of how many the round allowed. */
export function turnsTaken(turns: number, of: number): string {
  return `${turns} of ${of} turns`;
}

export function leftOpenCount(count: number): string {
  return `${count} left open`;
}

export function roundsCount(count: number): string {
  return count === 1 ? "1 round" : `${count} rounds`;
}

/** Where rounds are kept, said the same way on every screen that says it. */
export const KEPT_HERE = "Rounds are kept in this browser only.";
/** Beside KEPT_HERE in Settings, with the stand-in: nothing leaves the browser. */
export const SENT_NOWHERE = "Nothing is sent anywhere.";
/**
 * Beside KEPT_HERE in Settings, with the model as the examiner (D-026): what each of the brain's calls carries.
 * The ledger is the examiner's notes, and the last four lines of the transcript, the report's Record, go with it.
 */
export const SENT_LIVE = "During a round, each turn is sent to Google's Gemini model, with the motion, the examiner's notes and the last few lines of the record.";

/**
 * Beside SENT_LIVE: what a voice round sends besides the turns (D-010, D-026). The learner's audio goes to the
 * transcription model, and each line of the examiner, which can quote the learner, to the speech model.
 */
export const SENT_VOICE = "In a voice round, what you say is sent to Google to be written down, and the examiner's lines are sent to Google to be read aloud.";

/** Settings, under Your rounds: where the rounds are kept, and what leaves this browser with the examiner this server has. */
export function whereTurnsGo(examiner: Examiner): string {
  return `${KEPT_HERE} ${examiner === "live" ? `${SENT_LIVE} ${SENT_VOICE}` : SENT_NOWHERE}`;
}

/** Setup's two inputs, on a server that can hear the learner. Where nothing can, the text line stands alone. */
export const VOICE_INPUT = "Voice. You say each answer aloud.";
export const TEXT_INPUT = "Text. You type each answer.";
/**
 * Under the voice input: what leaves the browser when it is chosen, said before the round starts. The examiner's
 * lines go too, since they can quote the learner (docs/COPY_GUIDE.md, section 3).
 */
export const VOICE_SENT = "What you say is sent to Google to be written down, and the examiner's lines are sent to Google to be read aloud.";

/** A length of time as the screens say it: "4 seconds". */
export function secondsText(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return `${seconds} ${seconds === 1 ? "second" : "seconds"}`;
}

/** Said before a voice round starts, so that silence taken as stuck does not come as a surprise (docs/UX_GUIDE.md, section 5.5). */
export function silenceNotice(silenceMs: number): string {
  return `If you say nothing for ${secondsText(silenceMs)}, the examiner takes it as stuck.`;
}

/** Settings: the silence allowance, and what it does. */
export const SILENCE_SETTING = "If you say nothing for this long after a question, the examiner takes it as stuck.";
/** Settings: the examiner's voice, and where it is heard. */
export const VOICE_SETTING = "The voice that reads the examiner's lines in a voice round.";

/** The examiner's line came with no sound: what happened, and that the words are there to read. */
export const NOT_PLAYED = "The examiner's voice could not be played. The words are shown above.";
/** Done with the microphone switched off and nothing heard. Nothing is sent and the turn goes on. */
export const MIC_OFF = "The microphone is off, so no words were heard. Switch it on to answer, or press Skip turn.";
/** The microphone cannot be used: refused, missing, taken by another app, or disconnected. The buttons are Try again and Switch to text. */
export const MIC_UNAVAILABLE = "The microphone cannot be used. Your round is kept. Check that it is connected and allowed for this site, then try again, or switch to text.";
/** In place of MIC_UNAVAILABLE once Try again was refused: the browser can refuse at once, and the screen would not change. */
export const MIC_STILL_UNAVAILABLE = "The microphone still cannot be used. Your round is kept. Check that it is connected and allowed for this site, then try again, or switch to text.";
/** The hearing connection was lost and is being made again. */
export const LINK_LOST = "The connection was lost. Your round is kept. Reconnecting.";
/** The hearing connection could not be made again after the last try. The buttons are Try again and Switch to text. */
export const LINK_NOT_BACK = "The connection could not be restored. Your round is kept. Try again, or switch to text.";
/** Done, with no words heard: nothing was sent, and the turn goes on. */
export const NOTHING_HEARD = "No words were heard. Say your answer, or press Skip turn.";

export const STAND_IN_NOTE = "Stand-in examiner: it reads your turns with simple word rules and asks fixed questions. No model is called.";
/**
 * The model reads every turn and drafts the lines; the opening line, and any draft that fails the guards, is a
 * fixed line from the harness. So the model helps write the questions, not writes them all.
 */
export const LIVE_NOTE = "Gemini examiner: Google's Gemini model reads your turns and helps write the questions. Each turn is sent to Google.";

/** The line that says which examiner a round has: under Start round, under the live round's controls, and in Settings. */
export function examinerNote(examiner: Examiner): string {
  return examiner === "live" ? LIVE_NOTE : STAND_IN_NOTE;
}
/**
 * The browser refused a write: what happened, what is left, and (beside it) the way to keep the rounds.
 * It is said the same way whether a round was being kept or deleted, so it names the change and not the round.
 */
export const NOT_SAVED = "The browser did not store your last change. What you see is in this tab only, until it is closed or reloaded.";

/** The second answer ran long. The count is rough, so it is worded as a reading. */
export function tooManySentences(limit: number, count: number): string {
  return `${limit} sentences at most. This reads as ${count}.`;
}

/** How many of a round's turns were taken as an answer. */
export function ofTurns(count: number, turns: number): string {
  return `${count} of ${turns}`;
}
