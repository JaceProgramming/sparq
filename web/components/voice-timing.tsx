import type { VoiceTimingRow } from "../lib/report-model.ts";
import { Row } from "./parts.tsx";

const METRICS = [
  ["waitMs", "Done to playback", "ms"],
  ["transcriptionMs", "Finish transcription", "ms"],
  ["thinkingMs", "Prepare question", "ms"],
  ["audioMs", "Prepare audio", "ms"],
  ["firstAudioMs", "Server time to first audio", "ms"],
  ["readingMs", "Server reading", "ms"],
  ["spokenS", "Audio generated", "s"],
  ["heardS", "Audio sent for transcription", "s"],
] as const;

function timingText(value: number, unit: "ms" | "s"): string {
  return unit === "ms" ? `${(value / 1000).toFixed(2)} s` : `${value.toFixed(1)} s`;
}

export function VoiceTimingSection({ timings }: { timings: VoiceTimingRow[] }) {
  return (
    <Row>
      <ul>
        {timings.map((timing) => {
          const measured = METRICS.flatMap(([field, label, unit]) => {
            const value = timing[field];
            return value === null ? [] : [{ field, label, text: timingText(value, unit) }];
          });
          return (
            <li key={timing.lineNo} className="border-b border-rule py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <h3 className="noted font-medium">{timing.line}</h3>
                <p className="taken">{timing.statusLabel}</p>
              </div>
              {measured.length > 0 ? (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 pt-2 wide:grid-cols-3">
                  {measured.map(({ field, label, text }) => (
                    <div key={field}>
                      <dt className="label">{label}</dt>
                      <dd className="font-mono text-sm">{text}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Row>
  );
}
