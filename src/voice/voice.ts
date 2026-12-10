import { type ExaminerVoice, SPEAK_MODEL, TRANSCRIBE_MODEL } from "../harness/config.ts";
import { type LiveKey, type Speech, liveKey, speak } from "../harness/llm.ts";

/**
 * The voice's server half (docs/DECISIONS.md D-010, D-026). The examiner's
 * line is read aloud here, with the owner's key, and the browser is given a
 * short-lived key to be heard with. The browser half is web/app/round/voice.ts.
 *
 * Nothing here writes a line. The text read aloud is the line the session
 * gave, passed on as it came (D-005): the route hands it over unchanged, and
 * the speech model reads text as a verbatim script.
 */

/** Read one examiner line aloud in the chosen voice. */
export function readAloud(text: string, voice: ExaminerVoice): Promise<Speech> {
  return speak(text, SPEAK_MODEL, voice);
}

/** A key for one live connection to the transcription model. */
export function hearingKey(): Promise<LiveKey> {
  return liveKey(TRANSCRIBE_MODEL);
}
