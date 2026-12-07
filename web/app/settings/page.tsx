"use client";

import { STAND_IN_NOTE } from "../../components/live-view.tsx";
import { useInBrowser, useSettings } from "../../components/hooks.ts";
import { Row } from "../../components/parts.tsx";
import { ThemeButton } from "../../components/site-header.tsx";
import { TURN_CHOICES } from "../../lib/motions.ts";
import { setTurns } from "../../lib/settings.ts";

export default function SettingsPage() {
  const settings = useSettings();
  const inBrowser = useInBrowser();
  return (
    <>
      <Row>
        <h1 className="part">Settings</h1>
      </Row>

      <Row ruled>
        <h2 className="label">Theme</h2>
        <p className="noted pb-2">{inBrowser ? `The ${settings.theme} theme is on.` : " "}</p>
        <ThemeButton quiet={false} />
      </Row>

      <Row ruled>
        <fieldset disabled={!inBrowser}>
          <legend className="label">Turns in a new round</legend>
          <div className="flex flex-wrap gap-x-6">
            {TURN_CHOICES.map((count) => (
              <label key={count} className="choice">
                <input type="radio" name="turns" value={count} checked={settings.turns === count} onChange={() => setTurns(count)} />
                <span>{count}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </Row>

      <Row ruled>
        <h2 className="label">Your rounds</h2>
        <p className="noted">Rounds are kept in this tab only, until it is closed or reloaded. Nothing is sent anywhere.</p>
      </Row>

      <Row ruled>
        <h2 className="label">Examiner</h2>
        <p className="noted">{STAND_IN_NOTE}</p>
      </Row>
    </>
  );
}
