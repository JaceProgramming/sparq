"use client";

import { notFound } from "next/navigation";
import { type LiveFacts, LiveView, type VoiceFacts } from "../../../components/live-view.tsx";
import { Row } from "../../../components/parts.tsx";
import { VoiceSetting } from "../../../components/voice-settings.tsx";
import { DEV_TOOLS } from "../../../lib/build.ts";
import { MIC_OFF, NOTHING_HEARD, NOT_PLAYED, examinerNote, whereTurnsGo } from "../../../lib/copy.ts";
import type { Examiner } from "../../../lib/examiner.ts";
import { type RoundView, initialView } from "../../../lib/round-machine.ts";
import { DEFAULT_SILENCE_MS, serverSettings } from "../../../lib/settings.ts";
import type { VoiceProcessingStage } from "../../../lib/voice-diagnostics.ts";
import { Setup } from "../../round/setup.tsx";

/**
 * Every state of the live round on one page (docs/UX_GUIDE.md, section 5.2),
 * so each can be looked at without playing a round into it. The voice states
 * are drawn from made-up values, as a voice transport would report them. At
 * the end, the lines that change when the owner's live server has the model
 * as the examiner, which the free server never shows. Development builds only.
 */

const QUESTION = "What evidence makes you confident in that claim?";
const FACTS: LiveFacts = { motion: "Remote work makes teams less creative.", turn: 4, maxTurns: 12, claim: "Remote teams come up with fewer new ideas.", slow: false };
const CLOSING = "That is time. We stop here.";
const ANSWER = "Remote teams share fewer unfinished ideas, because";

const view = (input: RoundView["input"], over: Partial<RoundView>): RoundView => ({ ...initialView(input), line: QUESTION, ...over });
const mic = (micOn: boolean, clock: string, more: Partial<VoiceFacts> = {}): VoiceFacts => ({
  micOn,
  clock,
  onMic: () => {},
  examinerLevel: () => 0,
  transcription: "idle",
  retryMic: () => {},
  retryLink: () => {},
  ...more,
});
/** A level from the microphone, held still so the picture is the same each time. */
const halfway = () => 0.45;

const STATES: { name: string; view: RoundView; facts?: Partial<LiveFacts>; answer?: string; voice?: VoiceFacts; examiner?: Examiner; processing?: VoiceProcessingStage }[] = [
  { name: "Text: your turn", view: view("text", { phase: "listening" }), answer: ANSWER },
  { name: "Text: your turn, with the model as the examiner (npm run web:live)", view: view("text", { phase: "listening" }), answer: ANSWER, examiner: "live" },
  { name: "Text: the first turn, before any claim", view: view("text", { phase: "listening", line: "Here is the motion: Remote work makes teams less creative. Where do you stand, in one sentence?" }), facts: { turn: 1, claim: null } },
  { name: "Text: thinking", view: view("text", { phase: "thinking", held: ANSWER }) },
  { name: "Text: thinking for more than 3 seconds", view: view("text", { phase: "thinking", held: ANSWER }), facts: { slow: true } },
  { name: "Text: turn failed", view: view("text", { phase: "turn_failed", held: ANSWER }) },
  { name: "Text: error", view: view("text", { phase: "error", held: ANSWER }) },
  { name: "Text: paused", view: view("text", { phase: "paused", resume: "listening", pausedBy: "learner" }), answer: ANSWER },
  { name: "Text: closing", view: view("text", { phase: "closing", closed: true, line: CLOSING }), facts: { turn: 12 } },
  { name: "Voice: connecting", view: view("voice", { phase: "connecting", line: null }), facts: { turn: 1, claim: null }, voice: mic(false, "") },
  { name: "Voice: preparing the opening audio", view: view("voice", { phase: "connecting", line: null }), facts: { turn: 1, claim: null }, voice: mic(false, ""), processing: "preparing-audio" },
  { name: "Voice: examiner speaking", view: view("voice", { phase: "examiner_speaking" }), voice: mic(false, "", { speaking: true }) },
  { name: "Voice: microphone on, connecting transcription", view: view("voice", { phase: "listening" }), voice: mic(true, "0:03", { transcription: "connecting", learnerLevel: halfway }) },
  { name: "Voice: input with no speech detected", view: view("voice", { phase: "listening" }), voice: mic(true, "0:03", { transcription: "listening", learnerLevel: halfway }) },
  { name: "Voice: speech detected", view: view("voice", { phase: "learner_speaking" }), voice: mic(true, "0:04", { transcription: "speech-detected", learnerLevel: halfway }) },
  { name: "Voice: receiving words", view: view("voice", { phase: "learner_speaking" }), voice: mic(true, "0:07", { transcription: "receiving-words", learnerLevel: halfway }) },
  { name: "Voice: your turn, microphone switched off", view: view("voice", { phase: "listening" }), voice: mic(false, "0:41") },
  { name: "Voice: Done pressed, the last words being written down", view: view("voice", { phase: "learner_speaking" }), voice: mic(true, "0:31", { finishing: true }) },
  { name: "Voice: Done with no words heard", view: view("voice", { phase: "listening" }), voice: mic(true, "0:00", { notice: NOTHING_HEARD }) },
  { name: "Voice: the examiner's voice could not be played", view: view("voice", { phase: "listening" }), voice: mic(true, "0:02", { notice: NOT_PLAYED }) },
  { name: "Voice: Done with the microphone switched off", view: view("voice", { phase: "listening" }), voice: mic(false, "0:09", { notice: MIC_OFF }) },
  { name: "Voice: preparing the reply", view: view("voice", { phase: "thinking", held: "" }), voice: mic(false, ""), processing: "preparing-question" },
  { name: "Voice: still preparing the reply", view: view("voice", { phase: "thinking", held: "" }), facts: { slow: true }, voice: mic(false, ""), processing: "preparing-question" },
  { name: "Voice: preparing audio after an answer", view: view("voice", { phase: "thinking", held: "" }), voice: mic(false, ""), processing: "preparing-audio" },
  { name: "Voice: still preparing audio", view: view("voice", { phase: "thinking", held: "" }), facts: { slow: true }, voice: mic(false, ""), processing: "preparing-audio" },
  { name: "Voice: turn failed", view: view("voice", { phase: "turn_failed", held: ANSWER }), voice: mic(false, "") },
  { name: "Voice: error", view: view("voice", { phase: "error", held: ANSWER }), voice: mic(false, "") },
  { name: "Voice: closing", view: view("voice", { phase: "closing", closed: true, line: CLOSING }), voice: mic(false, "") },
  { name: "Voice: microphone blocked", view: view("voice", { phase: "mic_blocked" }), voice: mic(false, "") },
  { name: "Voice: microphone blocked, the browser asked again", view: view("voice", { phase: "mic_blocked" }), voice: mic(false, "", { askingMic: true }) },
  { name: "Voice: microphone blocked, Try again refused", view: view("voice", { phase: "mic_blocked" }), voice: mic(false, "", { micRefusals: 1 }) },
  { name: "Voice: reconnecting", view: view("voice", { phase: "reconnecting", resume: "listening" }), voice: mic(false, "") },
  { name: "Voice: the connection could not be restored", view: view("voice", { phase: "reconnecting", resume: "listening" }), voice: mic(false, "", { gaveUp: true }) },
  { name: "Voice: paused after silence", view: view("voice", { phase: "paused", resume: "listening", pausedBy: "silence", silentRun: 2 }), voice: mic(false, "") },
  { name: "Voice: paused by you", view: view("voice", { phase: "paused", resume: "listening", pausedBy: "learner" }), voice: mic(false, "") },
];

export default function StatesPage() {
  if (!DEV_TOOLS) notFound();
  return (
    <>
      <Row>
        <h1 className="part">Live round states</h1>
        <p className="lede">Development only. Each block below is the live screen in one state. The buttons do nothing here.</p>
      </Row>
      {STATES.map((state) => (
        <section key={state.name} aria-label={state.name} data-state={state.view.phase}>
          <Row ruled>
            <h2 className="label">{state.name}</h2>
          </Row>
          <LiveView view={state.view} facts={{ ...FACTS, ...state.facts }} answer={state.answer ?? ""} onAnswer={() => {}} dispatch={() => {}} voice={state.voice} processing={state.processing} examiner={state.examiner ?? null} played={false} />
        </section>
      ))}
      <section aria-label="With the model as the examiner">
        <Row ruled>
          <h2 className="part">With the model as the examiner</h2>
          <p className="lede">What npm run web:live shows in place of the stand-in. Starting this round does nothing here.</p>
        </Row>
        <Setup defaultTurns={12} voiceInput="voice" silenceMs={DEFAULT_SILENCE_MS} examiner="live" onStart={() => {}} />
        {/* What Settings has only with the model as the examiner, with the classes Settings gives it. */}
        <VoiceSetting settings={serverSettings()} disabled={false} />
        <Row ruled>
          <h2 className="label">Your rounds</h2>
          <p className="noted">{whereTurnsGo("live")}</p>
        </Row>
        <Row ruled>
          <h2 className="label">Examiner</h2>
          <p className="noted">{examinerNote("live")}</p>
        </Row>
      </section>
    </>
  );
}
