import type { SparSession, TurnLog } from "../../src/harness/engine.ts";
import { BrainCallFailure } from "./remote-brain.ts";
import type { Effect, Phase, RoundEvent } from "./round-machine.ts";
import { StandInFailure } from "./standin-brain.ts";

/**
 * What the round machine's effects do: ask the session for its opening line,
 * send it a turn, stop the examiner's voice. Each result goes back to the
 * machine as an event. The round's hook (web/app/round/use-round.ts) runs
 * this with its refs; the tests run it with a session on the stand-in brain
 * and a voice that only notes what it was given.
 *
 * The one rule it keeps for the voice (docs/DECISIONS.md D-005): the line read
 * aloud is the line put on screen, and both are the session's final line,
 * word for word. `lineFrom` makes the event, and what is read is that event's
 * line, before the event is dispatched.
 */

/** The voice a round's driver uses: the microphone, and a line read aloud before it is shown. */
export interface LineVoice {
  /** Ask for the microphone and get ready to play. False when the learner or the browser refused it. */
  connect(): Promise<boolean>;
  /** Have a line read aloud before it is shown, so the words and the voice arrive together. Never fails: a line that cannot be read is shown without its voice. */
  prepare(line: string, lineNo: number): Promise<void>;
  /** Stop the examiner's voice. */
  stop(): void;
}

/** Where the driver finds what it acts on. Each is asked when it is needed: a round can move on while a call is out. */
export interface DriverRefs {
  session: SparSession;
  cancelVoice?: AbortSignal;
  /** The voice the round has now: none in a text round, and none in the stand-in's voice rounds, whose speech is typed. */
  voiceNow(): LineVoice | null;
  phaseNow(): Phase;
  /** True once this effect's round has been left or replaced. Nothing is dispatched for it after that. */
  gone(): boolean;
  dispatch(event: RoundEvent): void;
  /** True while a line the session gave is being read aloud and is not on screen yet. */
  ahead(on: boolean): void;
  /** Whether the voice round has its microphone: its turns are spoken. */
  spoken(on: boolean): void;
  /** How long the session's log was when a turn went out. */
  sentAt(length: number): void;
  /** Run `then` after the moment the stand-in takes to "connect" a voice round. */
  later(then: () => void): void;
}

/** Only a failure that passes is worth sending again. Anything else stops the round with its record kept. */
export function passes(error: unknown): boolean {
  return (error instanceof StandInFailure || error instanceof BrainCallFailure) && error.retryable;
}

/** The event that puts the examiner's line on screen: the session's final line as it came. */
export function lineFrom(entry: { final: string }, closed: boolean): Extract<RoundEvent, { type: "line_ready" }> {
  return { type: "line_ready", line: entry.final, closed };
}

/** Read a line aloud, then show it. The session is a turn ahead of the screen until it is shown. */
async function readThenShow(voice: LineVoice | null, event: Extract<RoundEvent, { type: "line_ready" }>, on: DriverRefs): Promise<void> {
  if (voice) {
    on.ahead(true);
    try {
      await voice.prepare(event.line, on.session.log.length);
    } finally {
      on.ahead(false);
    }
  }
  if (!on.gone()) on.dispatch(event);
}

/** Do what an effect asks. The promise settles when its result has been dispatched, or dropped for a round that has gone. */
export async function runEffect(effect: Effect, on: DriverRefs): Promise<void> {
  const { session } = on;
  switch (effect.type) {
    case "open": {
      const voice = on.voiceNow();
      if (voice) {
        // Called inside the learner's press of Start round, so the browser can ask for the microphone and play sound.
        const cancel = on.cancelVoice;
        const heard = await Promise.race([
          voice.connect(),
          new Promise<false>((resolve) => {
            if (cancel?.aborted) resolve(false);
            else cancel?.addEventListener("abort", () => resolve(false), { once: true });
          }),
        ]);
        if (on.gone() || on.phaseNow() === "report") return;
        if (cancel?.aborted) {
          on.dispatch(lineFrom(session.open(), false));
          return;
        }
        on.spoken(heard);
        // A refused microphone holds the round; the opening line still comes, and is there when the learner switches to text.
        if (!heard) on.dispatch({ type: "mic_denied" });
        await readThenShow(heard ? voice : null, lineFrom(session.open(), false), on);
        return;
      }
      const opened = () => {
        if (on.gone() || on.phaseNow() === "report") return;
        on.dispatch(lineFrom(session.open(), false));
      };
      // The voice stand-in takes a moment to "connect", so that state can be seen. Text has nothing to connect.
      if (on.phaseNow() === "connecting") on.later(opened);
      else opened();
      return;
    }
    case "respond": {
      on.sentAt(session.log.length);
      let entry: TurnLog;
      try {
        entry = await session.respond(effect.text, effect.signals);
      } catch (error) {
        if (!on.gone()) on.dispatch({ type: passes(error) ? "turn_failed" : "give_up" });
        return;
      }
      if (on.gone()) return;
      // The voice is asked for now, not when the turn went out: the round may have gone on in text meanwhile.
      await readThenShow(on.voiceNow(), lineFrom(entry, session.done), on);
      return;
    }
    case "stop_voice":
      on.voiceNow()?.stop();
      return;
  }
}
