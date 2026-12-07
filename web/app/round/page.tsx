"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useSettings } from "../../components/hooks.ts";
import { LiveView } from "../../components/live-view.tsx";
import { Row } from "../../components/parts.tsx";
import { DEV_TOOLS } from "../../lib/build.ts";
import type { InputMode, RoundEvent } from "../../lib/round-machine.ts";
import { addRound, clearLeft } from "../../lib/rounds.ts";
import { DevPanel } from "./dev-panel.tsx";
import { Setup } from "./setup.tsx";
import { useRound } from "./use-round.ts";
import { useVoiceStandIn } from "./voice-standin.ts";

export default function RoundPage() {
  const router = useRouter();
  const settings = useSettings();
  const { view, facts, dispatch, start, record, phase, unsent, unseen, plan, log, silenceMs } = useRound();
  const [answer, setAnswer] = useState("");
  const saved = useRef(false);

  // The round is over: keep its record in this tab and show the report.
  useEffect(() => {
    if (view.phase !== "report" || saved.current) return;
    const finished = record();
    if (!finished) return;
    saved.current = true;
    router.replace(`/report?id=${addRound(finished, { unsent: unsent(), unseen: unseen() })}`);
  }, [view.phase, record, unsent, unseen, router]);

  // The learner went to another screen while the round was going on. A round cannot be picked up again
  // (docs/UX_GUIDE.md, section 7.3), so it stops here and its record is kept, as it is when they end it themselves.
  useEffect(
    () => () => {
      if (saved.current || phase() === "idle") return;
      const stopped = record();
      if (!stopped) return;
      saved.current = true;
      addRound(stopped, { unsent: unsent(), unseen: unseen(), left: true });
    },
    [phase, record, unsent, unseen],
  );

  const begin = (motion: string, turns: number, input: InputMode) => {
    // A new round is under way: the one that was walked away from is in History and is no longer pointed to.
    clearLeft();
    start(motion, turns, input);
  };

  const send = (event: RoundEvent) => {
    const before = view.phase;
    dispatch(event);
    // The words went out with the turn, so the field starts the next one empty. Stuck sends an empty turn:
    // what was typed has gone nowhere, so it stays in the field (docs/UX_GUIDE.md, section 15).
    const sent = event.type === "tap_done" && event.text.trim() !== "" && (before === "listening" || before === "learner_speaking");
    if (sent) setAnswer("");
  };

  // Development only: a voice round with no microphone. What is typed is taken as speech, into the same words a text round sends.
  const voice = useVoiceStandIn({ view, dispatch: send, heard: answer, onHeard: setAnswer, silenceMs });

  if (view.phase === "idle" || !facts) return <Setup defaultTurns={settings.turns} voiceStandIn={DEV_TOOLS} onStart={begin} />;
  if (view.phase === "report") return <Row>{null}</Row>;

  return (
    <>
      <LiveView view={view} facts={facts} answer={answer} onAnswer={setAnswer} dispatch={send} voice={voice} standIn />
      {DEV_TOOLS ? (
        <Row ruled>
          <DevPanel plan={plan} log={log} view={view} dispatch={send} heard={answer} silenceMs={silenceMs} />
        </Row>
      ) : null}
    </>
  );
}
