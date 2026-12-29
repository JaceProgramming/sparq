"use client";

import { useState, useRef, useSyncExternalStore } from "react";
import { useInBrowser, useRounds, useSettings } from "../../components/hooks.ts";
import { ConfirmDelete, ExportButton } from "../../components/keep.tsx";
import { Row } from "../../components/parts.tsx";
import { ThemeButton } from "../../components/site-header.tsx";
import { SilenceSetting, VoiceSetting } from "../../components/voice-settings.tsx";
import { DEV_TOOLS } from "../../lib/build.ts";
import { examinerNote, roundsCount, whereTurnsGo } from "../../lib/copy.ts";
import { thisServersExaminer } from "../../lib/examiner.ts";
import { TURN_CHOICES } from "../../lib/motions.ts";
import { importRounds, IMPORT_MAX_BYTES, subscribeRounds, hasDamagedRounds, keepFor, retention, removeAllRounds } from "../../lib/rounds.ts";
import { setTurns } from "../../lib/settings.ts";

export default function SettingsPage() {
  const settings = useSettings();
  const inBrowser = useInBrowser();
  const rounds = useRounds();
  const limit = useSyncExternalStore(subscribeRounds, retention, () => "keep");
  const damaged = inBrowser && hasDamagedRounds();
  const examiner = thisServersExaminer();
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const upload = useRef<HTMLInputElement>(null);
  const restore = async (file: File) => {
    setLoading(true);
    setStatus("Checking the export in this browser…");
    try {
      if (file.size > IMPORT_MAX_BYTES) throw new Error("Choose a Sparq export of 5 MB or less.");
      const added = importRounds(await file.text());
      setStatus(added ? "Imported " + added + (added === 1 ? " round." : " rounds.") : "No new rounds within your storage period.");
    } catch (err) {
      setStatus(err instanceof Error && err.name === "Error" ? err.message : "Could not read this export. Your existing rounds are unchanged.");
    } finally {
      setLoading(false);
    }
  };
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
        {damaged ? <p role="alert">Some records are unreadable. Export the readable rounds before clearing this browser.</p> : null}
        <label className="choice">
          Round retention
          <select
            className="field field--plain"
            value={limit}
            onChange={(event) => {
              const value = event.target.value;
              if (value === "7" || value === "30") {
                const cutoff = Date.now() - Number(value) * 86400000;
                const removed = rounds.filter((r) => Date.parse(r.record.endedAt) < cutoff).length;
                if (
                  removed &&
                  !window.confirm("Remove " + removed + " saved round(s) older than " + value + " days? Cancel to export them first.")
                ) {
                  event.target.value = limit;
                  return;
                }
              }
              keepFor(value);
              event.target.value = retention();
            }}
          >
            <option value="keep">Until deleted</option>
            <option value="7">7 days</option>
            <option value="30">30 days</option>
            <option value="private">Report only</option>
          </select>
        </label>
        <p className="taken">
          Saved transcripts are readable in this browser profile. Time limits also apply to existing rounds when this app loads. Report only
          leaves previous rounds in place.
        </p>
        <p className="taken pb-4" ref={count} tabIndex={-1}>
          {inBrowser ? `${roundsCount(rounds.length)} kept.` : " "}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <ExportButton disabled={rounds.length === 0} />
          <input
            hidden
            type="file"
            accept=".json,application/json"
            ref={upload}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void restore(file);
            }}
          />
          <button
            type="button"
            className="btn"
            onClick={() => upload.current?.click()}
            disabled={!inBrowser || loading || damaged || limit === "private"}
          >
            Import rounds
          </button>
          <ConfirmDelete
            label="Delete all rounds"
            question={
              damaged
                ? "Delete all rounds, including unreadable records? This is permanent."
                : rounds.length === 1
                  ? "Delete the 1 round kept in this browser? It cannot be brought back."
                  : `Delete all ${rounds.length} rounds kept in this browser? They cannot be brought back.`
            }
            disabled={!damaged && rounds.length === 0}
            onDelete={removeAllRounds}
            after={count}
          />
        </div>
        <p className="taken pt-2">
          Saved audio stays in this browser and is deleted with its round. Backups include text only. Import a Sparq JSON export up to 5 MB. Duplicates and expired rounds are skipped. Choose a retention period to import.
        </p>
        <p role="status" className="noted">
          {status}
        </p>
      </Row>

      <Row ruled>
        <h2 className="label">Examiner</h2>
        <p className="noted">{examinerNote(examiner)}</p>
      </Row>
    </>
  );
}
