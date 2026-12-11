"use client";

import { type FormEvent, useRef, useState } from "react";
import { Row } from "../../components/parts.tsx";
import { TEXT_INPUT, VOICE_INPUT, VOICE_SENT, examinerNote, silenceNotice } from "../../lib/copy.ts";
import type { Examiner } from "../../lib/examiner.ts";
import { MOTIONS, TURN_CHOICES, motionProblem } from "../../lib/motions.ts";
import type { InputMode } from "../../lib/round-machine.ts";

const OWN = "own";

/**
 * Before a round: the motion, the length and the input. Voice is offered only
 * where the server can hear the learner (the live server); in development the
 * voice stand-in is offered instead. Elsewhere a learner is told the round is
 * typed: there is nothing to choose, so no choice is drawn (docs/UX_GUIDE.md, section 4).
 */
export function Setup({
  defaultTurns,
  voiceInput,
  silenceMs,
  examiner,
  onStart,
}: {
  defaultTurns: number;
  /** What a voice round is on this server: the real voice, the development stand-in, or none. */
  voiceInput: "voice" | "stand-in" | null;
  /** How long silence after a question is taken as stuck, said before a voice round (docs/UX_GUIDE.md, section 5.5). */
  silenceMs: number;
  /** Which examiner the round will have, said under the button that starts it. */
  examiner: Examiner;
  onStart: (motion: string, turns: number, input: InputMode) => void;
}) {
  // Where the learner can be heard, a voice round is what the product is for, so it is the first choice.
  const [input, setInput] = useState<InputMode>(voiceInput === "voice" ? "voice" : "text");
  const [choice, setChoice] = useState<string>(MOTIONS[0] ?? OWN);
  const [own, setOwn] = useState("");
  const [turns, setTurns] = useState<number | null>(null);
  const [refused, setRefused] = useState(false);
  const ownField = useRef<HTMLInputElement>(null);
  const length = turns ?? defaultTurns;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (choice !== OWN) return onStart(choice, length, input);
    if (motionProblem(own) !== null) {
      setRefused(true);
      ownField.current?.focus();
      return;
    }
    onStart(own.trim(), length, input);
  };

  return (
    <form onSubmit={submit} noValidate>
      <Row>
        <h1 className="part">New round</h1>
        <p className="lede">You defend one claim on the motion. The examiner asks one question at a time.</p>
      </Row>

      <Row ruled>
        <fieldset>
          <legend className="label">Motion</legend>
          {MOTIONS.map((motion) => (
            <label key={motion} className="choice">
              <input type="radio" name="motion" value={motion} checked={choice === motion} onChange={() => setChoice(motion)} />
              <span>{motion}</span>
            </label>
          ))}
          <label className="choice">
            <input type="radio" name="motion" value={OWN} checked={choice === OWN} onChange={() => setChoice(OWN)} />
            <span>Write your own motion</span>
          </label>
        </fieldset>
        {choice === OWN ? (
          <div className="max-w-measure pt-2">
            <label className="label block" htmlFor="own-motion">
              Your motion
            </label>
            <input
              className="field field--plain"
              id="own-motion"
              ref={ownField}
              type="text"
              value={own}
              autoComplete="off"
              aria-describedby="own-motion-rule"
              aria-invalid={refused && motionProblem(own) !== null}
              onChange={(event) => setOwn(event.target.value)}
            />
            <p className="taken" id="own-motion-rule" role={refused && motionProblem(own) !== null ? "alert" : undefined}>
              {refused && motionProblem(own) !== null ? "Write the motion as one statement, without a question mark." : "One statement, without a question mark."}
            </p>
          </div>
        ) : null}
      </Row>

      <Row ruled>
        <fieldset>
          <legend className="label">Turns</legend>
          <div className="flex flex-wrap gap-x-6">
            {TURN_CHOICES.map((count) => (
              <label key={count} className="choice">
                <input type="radio" name="turns" value={count} checked={length === count} onChange={() => setTurns(count)} />
                <span>{count}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </Row>

      {voiceInput === "voice" ? (
        <Row ruled>
          <fieldset aria-describedby={input === "voice" ? "voice-input-notes" : undefined}>
            <legend className="label">Input</legend>
            <label className="choice">
              <input type="radio" name="input" value="voice" checked={input === "voice"} onChange={() => setInput("voice")} />
              <span>{VOICE_INPUT}</span>
            </label>
            <label className="choice">
              <input type="radio" name="input" value="text" checked={input === "text"} onChange={() => setInput("text")} />
              <span>{TEXT_INPUT}</span>
            </label>
          </fieldset>
          {input === "voice" ? (
            <div className="max-w-measure pt-2" id="voice-input-notes">
              <p className="taken">{silenceNotice(silenceMs)}</p>
              <p className="taken">{VOICE_SENT}</p>
            </div>
          ) : null}
        </Row>
      ) : voiceInput === "stand-in" ? (
        <Row ruled>
          <fieldset>
            <legend className="label">Input. Development only.</legend>
            <label className="choice">
              <input type="radio" name="input" value="text" checked={input === "text"} onChange={() => setInput("text")} />
              <span>Text</span>
            </label>
            <label className="choice">
              <input type="radio" name="input" value="voice" checked={input === "voice"} onChange={() => setInput("voice")} />
              <span>Voice stand-in: no microphone, what you type is taken as speech</span>
            </label>
          </fieldset>
        </Row>
      ) : (
        <Row ruled>
          <p className="label">Input</p>
          <p className="noted">{TEXT_INPUT}</p>
        </Row>
      )}

      <Row ruled>
        <button className="btn btn--primary" type="submit">
          Start round
        </button>
        <p className="lede">{examinerNote(examiner)}</p>
      </Row>
    </form>
  );
}
