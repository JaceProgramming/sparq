"use client";

import { EXAMINER_VOICES } from "../../src/harness/config.ts";
import { SILENCE_SETTING, VOICE_SETTING, secondsText } from "../lib/copy.ts";
import { SILENCE_CHOICES } from "../lib/hearing.ts";
import { type Settings, setSilence, setVoice } from "../lib/settings.ts";
import { Row } from "./parts.tsx";

/**
 * The two settings of a voice round, as Settings draws them: how long silence
 * after a question is taken as stuck, and the examiner's voice. `disabled`
 * holds them until the browser's own values are known.
 */
export function SilenceSetting({ settings, disabled }: { settings: Settings; disabled: boolean }) {
  return (
    <Row ruled>
      <fieldset disabled={disabled} aria-describedby="silence-note">
        <legend className="label">Silence</legend>
        <p className="taken" id="silence-note">
          {SILENCE_SETTING}
        </p>
        <div className="flex flex-wrap gap-x-6">
          {SILENCE_CHOICES.map((ms) => (
            <label key={ms} className="choice">
              <input type="radio" name="silence" value={ms} checked={settings.silenceMs === ms} onChange={() => setSilence(ms)} />
              <span>{secondsText(ms)}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </Row>
  );
}

export function VoiceSetting({ settings, disabled }: { settings: Settings; disabled: boolean }) {
  return (
    <Row ruled>
      <fieldset disabled={disabled} aria-describedby="voice-note">
        <legend className="label">{"Examiner's voice"}</legend>
        <p className="taken" id="voice-note">
          {VOICE_SETTING}
        </p>
        <div className="flex flex-wrap gap-x-6">
          {EXAMINER_VOICES.map((name) => (
            <label key={name} className="choice">
              <input type="radio" name="voice" value={name} checked={settings.voice === name} onChange={() => setVoice(name)} />
              <span>{name}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </Row>
  );
}
