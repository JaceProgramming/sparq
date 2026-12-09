"use client";

import { notFound } from "next/navigation";
import { type LiveFacts, LiveView, type VoiceFacts } from "../../../components/live-view.tsx";
import { Row } from "../../../components/parts.tsx";
import { DEV_TOOLS } from "../../../lib/build.ts";
import { type RoundView, initialView } from "../../../lib/round-machine.ts";

/**
 * Every state of the live round on one page (docs/UX_GUIDE.md, section 5.2),
 * so each can be looked at without playing a round into it. The voice states
 * are drawn from made-up values: there is no voice transport yet. Development
 * builds only.
 */

const QUESTION = "What evidence makes you confident in that claim?";
const FACTS: LiveFacts = { motion: "Remote work makes teams less creative.", turn: 4, maxTurns: 12, claim: "Remote teams come up with fewer new ideas.", slow: false };
const CLOSING = "That is time. We stop here.";
const ANSWER = "Remote teams share fewer unfinished ideas, because";

const view = (input: RoundView["input"], over: Partial<RoundView>): RoundView => ({ ...initialView(input), line: QUESTION, ...over });
const mic = (micOn: boolean, clock: string): VoiceFacts => ({ micOn, clock, onMic: () => {}, examinerLevel: () => 0 });

const STATES: { name: string; view: RoundView; facts?: Partial<LiveFacts>; answer?: string; voice?: VoiceFacts }[] = [
  { name: "Text: your turn", view: view("text", { phase: "listening" }), answer: ANSWER },
  { name: "Text: the first turn, before any claim", view: view("text", { phase: "listening", line: "Here is the motion: Remote work makes teams less creative. Where do you stand, in one sentence?" }), facts: { turn: 1, claim: null } },
  { name: "Text: thinking", view: view("text", { phase: "thinking", held: ANSWER }) },
  { name: "Text: thinking for more than 3 seconds", view: view("text", { phase: "thinking", held: ANSWER }), facts: { slow: true } },
  { name: "Text: turn failed", view: view("text", { phase: "turn_failed", held: ANSWER }) },
  { name: "Text: error", view: view("text", { phase: "error", held: ANSWER }) },
  { name: "Text: paused", view: view("text", { phase: "paused", resume: "listening", pausedBy: "learner" }), answer: ANSWER },
  { name: "Text: closing", view: view("text", { phase: "closing", closed: true, line: CLOSING }), facts: { turn: 12 } },
  { name: "Voice: connecting", view: view("voice", { phase: "connecting", line: null }), facts: { turn: 1, claim: null } },
  { name: "Voice: examiner speaking", view: view("voice", { phase: "examiner_speaking" }), voice: mic(false, "") },
  { name: "Voice: listening, microphone on", view: view("voice", { phase: "listening" }), voice: mic(true, "0:03") },
  { name: "Voice: you are speaking", view: view("voice", { phase: "learner_speaking" }), voice: mic(true, "0:23") },
  { name: "Voice: your turn, microphone switched off", view: view("voice", { phase: "listening" }), voice: mic(false, "0:41") },
  { name: "Voice: thinking", view: view("voice", { phase: "thinking", held: "" }), voice: mic(false, "") },
  { name: "Voice: turn failed", view: view("voice", { phase: "turn_failed", held: ANSWER }), voice: mic(false, "") },
  { name: "Voice: error", view: view("voice", { phase: "error", held: ANSWER }), voice: mic(false, "") },
  { name: "Voice: closing", view: view("voice", { phase: "closing", closed: true, line: CLOSING }), voice: mic(false, "") },
  { name: "Voice: microphone blocked", view: view("voice", { phase: "mic_blocked" }), voice: mic(false, "") },
  { name: "Voice: reconnecting", view: view("voice", { phase: "reconnecting", resume: "listening" }), voice: mic(false, "") },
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
          <LiveView view={state.view} facts={{ ...FACTS, ...state.facts }} answer={state.answer ?? ""} onAnswer={() => {}} dispatch={() => {}} voice={state.voice} standIn={false} played={false} />
        </section>
      ))}
    </>
  );
}
