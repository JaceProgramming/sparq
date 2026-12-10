"use client";

import { useRef } from "react";
import { useInBrowser, useRounds, useSettings } from "../../components/hooks.ts";
import { ConfirmDelete, ExportButton } from "../../components/keep.tsx";
import { Row } from "../../components/parts.tsx";
import { ThemeButton } from "../../components/site-header.tsx";
import { SilenceSetting, VoiceSetting } from "../../components/voice-settings.tsx";
import { DEV_TOOLS } from "../../lib/build.ts";
import { examinerNote, roundsCount, whereTurnsGo } from "../../lib/copy.ts";
import { thisServersExaminer } from "../../lib/examiner.ts";
import { TURN_CHOICES } from "../../lib/motions.ts";
import { removeAllRounds } from "../../lib/rounds.ts";
import { setTurns } from "../../lib/settings.ts";

export default function SettingsPage() {
  const settings = useSettings();
  const inBrowser = useInBrowser();
  const rounds = useRounds();
  const examiner = thisServersExaminer();
  const count = useRef<HTMLParagraphElement>(null);
  // Voice rounds are heard on the live server, and walked with the stand-in in development. Where there are none, their settings are not drawn.
  const voiceRounds = examiner === "live" || DEV_TOOLS;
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

      {voiceRounds ? <SilenceSetting settings={settings} disabled={!inBrowser} /> : null}
      {examiner === "live" ? <VoiceSetting settings={settings} disabled={!inBrowser} /> : null}

      <Row ruled>
        <h2 className="label">Your rounds</h2>
        <p className="noted">{whereTurnsGo(examiner)}</p>
        <p className="taken pb-4" ref={count} tabIndex={-1}>
          {inBrowser ? `${roundsCount(rounds.length)} kept.` : " "}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <ExportButton disabled={rounds.length === 0} />
          <ConfirmDelete
            label="Delete all rounds"
            question={rounds.length === 1 ? "Delete the 1 round kept in this browser? It cannot be brought back." : `Delete all ${rounds.length} rounds kept in this browser? They cannot be brought back.`}
            disabled={rounds.length === 0}
            onDelete={removeAllRounds}
            after={count}
          />
        </div>
      </Row>

      <Row ruled>
        <h2 className="label">Examiner</h2>
        <p className="noted">{examinerNote(examiner)}</p>
      </Row>
    </>
  );
}
