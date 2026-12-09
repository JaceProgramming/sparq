import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { SPEAK_MODELS } from "../harness/config.ts";
import { apiStatus } from "../harness/failure.ts";
import { type Speech, speak } from "../harness/llm.ts";

// Paid, and for the owner to run: reads three examiner lines with each speech
// model and a few voices, saves them as WAV files with a page to play them
// side by side, and prints how long each took to start speaking. The lines are
// fixed sentences written here; no learner's words are sent.
//
//   npm run voice:sample            saves to ~/Downloads/sparq-voice-sample
//   npm run voice:sample -- DIR     saves to DIR

const LINES = [
  "Here is the motion: Remote work makes teams less creative. Where do you stand, in one sentence?",
  "What is one specific case, with a name or a number, that shows it?",
  "You said creative. Creative in what sense: new products, or new ways of working?",
];

/** Voices the speech guide describes as even, clear, firm or informative: an examiner, not a host. */
const VOICES = ["Schedar", "Iapetus", "Charon", "Kore"];

const SIGN_IN = `Run it in a terminal where GEMINI_API_KEY is set (check with: npm run doctor).
A terminal or Claude Code session opened before the key was added does not have it.`;

const out = process.argv[2] ?? join(homedir(), "Downloads", "sparq-voice-sample");
mkdirSync(out, { recursive: true });

/** A WAV file around raw 16-bit mono PCM. */
function wav(speech: Speech): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + speech.pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(speech.sampleRate, 24);
  header.writeUInt32LE(speech.sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(speech.pcm.length, 40);
  return Buffer.concat([header, speech.pcm]);
}

const seconds = (speech: Speech) => speech.pcm.length / 2 / speech.sampleRate;
const rows: { model: string; voice: string; line: number; file: string | null; note: string }[] = [];

console.log(`${SPEAK_MODELS.length} models x ${VOICES.length} voices x ${LINES.length} lines = ${SPEAK_MODELS.length * VOICES.length * LINES.length} calls`);
for (const model of SPEAK_MODELS) {
  // A model the API does not know fails every call the same way; once is enough.
  let unknown = false;
  for (const voice of VOICES) {
    for (const [index, line] of LINES.entries()) {
      if (unknown) continue;
      const file = `${model}__${voice}__${index + 1}.wav`;
      try {
        const speech = await speak(line, model, voice);
        writeFileSync(join(out, file), wav(speech));
        const end = speech.ended === null ? "no completed event" : `ended ${speech.ended}`;
        const note = `first sound ${Math.round(speech.firstAudioMs)} ms, done ${Math.round(speech.totalMs)} ms, ${seconds(speech).toFixed(1)} s of audio, ${end}`;
        rows.push({ model, voice, line: index + 1, file, note });
        console.log(`ok    ${file}  ${note}`);
      } catch (error) {
        const note = error instanceof Error ? error.message : String(error);
        const status = apiStatus(error);
        // With no key every call fails the same way before it reaches the API, so one is enough to say so.
        if (status === undefined && /default credentials|API key/i.test(note)) {
          console.log(`fail  no key was found, so nothing was sent.\n${SIGN_IN}`);
          process.exit(1);
        }
        // A key the API turns down is turned down for every call. This one reached the API.
        if ((status === 400 || status === 401 || status === 403) && /key/i.test(note)) {
          console.log(`fail  the API refused the key (${status}): ${note}\n${SIGN_IN}`);
          process.exit(1);
        }
        rows.push({ model, voice, line: index + 1, file: null, note });
        console.log(`fail  ${file}  ${note}`);
        if (/\b404\b|not found/i.test(note)) {
          unknown = true;
          console.log(`skip  the rest of ${model}: the API does not know it`);
        }
      }
    }
  }
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const page = `<!DOCTYPE html>
<html lang="en"><meta charset="utf-8"><title>Sparq voice sample</title>
<body style="font-family: system-ui; max-width: 60rem; margin: 2rem auto; padding: 0 1rem">
<h1>Sparq voice sample</h1>
${LINES.map((line, index) => `<p><b>Line ${index + 1}:</b> ${escape(line)}</p>`).join("\n")}
${SPEAK_MODELS.map(
  (model) => `<h2>${model}</h2>
<table cellpadding="6">
${VOICES.map(
  (voice) => `<tr><th align="left">${voice}</th>${rows
    .filter((row) => row.model === model && row.voice === voice)
    .map((row) => `<td>${row.file ? `<audio controls preload="none" src="${row.file}"></audio>` : "failed"}<br><small>${escape(row.note)}</small></td>`)
    .join("")}</tr>`,
).join("\n")}
</table>`,
).join("\n")}
</body></html>
`;
writeFileSync(join(out, "listen.html"), page);
console.log(`\nOpen to listen:  open "${join(out, "listen.html")}"`);
