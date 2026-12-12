import assert from "node:assert/strict";
import { test } from "node:test";
import { EXAMINER_VOICES, LIVE_API_VERSION, TRANSCRIBE_MODEL, defaultConfig } from "../src/harness/config.ts";
import { SparSession } from "../src/harness/engine.ts";
import { LlmFailure } from "../src/harness/failure.ts";
import { hearingKeyRequest } from "../src/harness/llm.ts";
import {
  END_OF_AUDIO,
  FINAL_WAIT_MS,
  HEARING_GRACE_MS,
  QUIET_BEFORE_DONE_MS,
  SETTLE_MS,
  audioMessage,
  clockAgain,
  hear,
  heardAgain,
  heardWords,
  lineToSpeak,
  liveSocketUrl,
  pressedDone,
  readMessage,
  settled,
  setupMessage,
  silenceAllowance,
  silent,
  spoke,
  startHearing,
  turnClock,
  turnSignals,
} from "../web/lib/hearing.ts";
import { Downsampler, HEARING_MIME, HEARING_RATE, fromBase64, fromPcm16, loudness, toBase64, toPcm16 } from "../web/lib/pcm.ts";
import { type DriverRefs, type LineVoice, runEffect } from "../web/lib/round-driver.ts";
import { patchVoiceTiming, transcriptionStatus } from "../web/lib/voice-diagnostics.ts";
import { type RoundEvent, type RoundView, initialView, transition } from "../web/lib/round-machine.ts";
import { StandInBrain, standInPlan } from "../web/lib/standin-brain.ts";
import { speakingMs } from "../web/lib/voice-standin.ts";
import {
  KEY_PATH,
  MAX_SPOKEN_CHARS,
  READ_WHOLE,
  SPEAK_PATH,
  type SpeakReply,
  VoiceCallFailure,
  answerKey,
  answerSpeak,
  readSpeakRequest,
  requestKey,
  requestSpeech,
  speakBody,
} from "../web/lib/voice-wire.ts";

// The voice layer without a microphone, a speaker or a network: the sound as
// numbers, what is decided about what was heard, the two server routes, and
// the one promise the voice makes (D-005): what is read aloud is the line the
// session gave, word for word.

const MOTION = "Remote work makes teams less creative.";
/** What a browser adds to a request from this app's own page on the live server. */
const OWN_PAGE = { host: "127.0.0.1:3100", origin: "http://127.0.0.1:3100", "sec-fetch-site": "same-origin", "content-type": "application/json" };
const post = (path: string, body: string, headers: Record<string, string> = OWN_PAGE) => new Request(`http://127.0.0.1:3100${path}`, { method: "POST", body, headers });

// ── Sound as numbers ─────────────────────────────────────────────────────────

test("lowering the rate keeps a steady sound steady, gives a third of the samples from 48 kHz, and joins pieces without a seam", () => {
  const steady = new Float32Array(4800).fill(0.25);
  const whole = new Downsampler(48_000, HEARING_RATE).push(steady);
  assert.equal(whole.length, 1600);
  assert.ok(whole.every((sample) => Math.abs(sample - 0.25) < 1e-6), "a steady level is not averaged into another level");

  // The same sound in uneven pieces comes out the same as in one piece.
  const ramp = Float32Array.from({ length: 4410 }, (_, i) => Math.sin(i / 7));
  const once = new Downsampler(44_100, HEARING_RATE).push(ramp);
  const pieces = new Downsampler(44_100, HEARING_RATE);
  const joined: number[] = [];
  for (let at = 0; at < ramp.length; at += 333) joined.push(...pieces.push(ramp.subarray(at, at + 333)));
  assert.equal(joined.length, once.length);
  joined.forEach((sample, i) => assert.ok(Math.abs(sample - (once[i] ?? NaN)) < 1e-6, `sample ${i} differs between pieces and one piece`));
  assert.ok(Math.abs(once.length - 1600) <= 1, `0.1 s at 44.1 kHz is about 1600 samples at 16 kHz, not ${once.length}`);
  assert.throws(() => new Downsampler(0, HEARING_RATE));
});

test("samples become 16-bit little-endian PCM and back, held at full scale, and an odd last byte is no sample", () => {
  const bytes = toPcm16(Float32Array.from([0, 0.5, -1, 2, -2]));
  assert.deepEqual([...bytes.subarray(0, 6)], [0x00, 0x00, 0x00, 0x40, 0x00, 0x80], "0, half and minus full scale, low byte first");
  const back = fromPcm16(bytes);
  assert.equal(back.length, 5);
  assert.ok(Math.abs((back[1] ?? 0) - 0.5) < 1 / 0x8000);
  assert.ok((back[3] ?? 0) <= 1 && (back[4] ?? 0) >= -1, "louder than full scale is held at full scale");
  assert.equal(fromPcm16(Uint8Array.from([0, 0x40, 7])).length, 1);
  assert.equal(HEARING_MIME, "audio/pcm;rate=16000");
});

test("base64 carries a long line's audio whole, the same as Node's own", () => {
  const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => (i * 37) % 256);
  const text = toBase64(bytes);
  assert.equal(text, Buffer.from(bytes).toString("base64"));
  assert.deepEqual(fromBase64(text), bytes);
});

test("loudness is 0 for silence and room noise, rises with the sound in decibels, and stays between 0 and 1", () => {
  const level = (amplitude: number) => loudness(Float32Array.from({ length: 1600 }, (_, i) => amplitude * Math.sin(i / 3)));
  assert.equal(loudness(new Float32Array(1600)), 0);
  assert.equal(loudness(new Float32Array(0)), 0);
  assert.equal(level(0.0005), 0, "noise far below speech draws nothing");
  assert.ok(level(0.01) < level(0.1) && level(0.1) < level(0.5), "louder is higher");
  assert.equal(level(1), 1);
  assert.ok(level(0.05) > 0.3 && level(0.05) < 0.8, "ordinary speech sits inside the range, not at either end");
});

// ── The live transcription connection ────────────────────────────────────────

test("the browser opens the constrained method with the short-lived key, and sets up what the key locks", () => {
  const url = liveSocketUrl("auth_tokens/abc");
  assert.ok(url.startsWith("wss://"));
  assert.ok(url.includes(`.${LIVE_API_VERSION}.GenerativeService.BidiGenerateContentConstrained?access_token=auth_tokens/abc`));
  const setup = JSON.parse(setupMessage()) as { setup: { model: string; generationConfig: unknown; inputAudioTranscription: unknown } };
  // The two halves must ask for the same thing: what the server locks into the key is what the page sets up.
  const locked = hearingKeyRequest(TRANSCRIBE_MODEL, new Date()).config?.liveConnectConstraints;
  assert.equal(setup.setup.model, `models/${locked?.model}`);
  assert.deepEqual(setup.setup.generationConfig, { responseModalities: locked?.config?.responseModalities });
  assert.deepEqual(setup.setup.inputAudioTranscription, locked?.config?.inputAudioTranscription);
  assert.deepEqual(setup.setup.inputAudioTranscription, { languageCodes: ["en-US"], mode: "VERBATIM" }, "the learner is heard word for word, as English");
});

test("a key is for one connection, opened within a minute, to the transcription model alone", () => {
  const now = new Date("2026-12-10T09:00:00.000Z");
  const config = hearingKeyRequest(TRANSCRIBE_MODEL, now).config;
  assert.equal(config?.uses, 1);
  assert.equal(config?.newSessionExpireTime, "2026-12-10T09:01:00.000Z");
  assert.equal(config?.expireTime, "2026-12-10T09:11:00.000Z", "a turn's connection outlasts the model's 10-minute limit, and no more");
  assert.equal(config?.liveConnectConstraints?.model, TRANSCRIBE_MODEL);
  assert.equal(config?.lockAdditionalFields, undefined, "with no list, the API locks every field the key sets");
});

test("audio goes out as 16 kHz PCM in base64, and Done says the audio has ended", () => {
  assert.deepEqual(JSON.parse(audioMessage("AAAA")), { realtimeInput: { audio: { data: "AAAA", mimeType: "audio/pcm;rate=16000" } } });
  assert.deepEqual(JSON.parse(END_OF_AUDIO), { realtimeInput: { audioStreamEnd: true } });
});

test("a message is read for its set-up, guesses, final words, the transcription's end, and speech beginning and ending; anything else is nothing", () => {
  assert.deepEqual(readMessage({ setupComplete: {} }), { ready: true });
  assert.deepEqual(readMessage({ serverContent: { interimInputTranscription: { text: "I think" } } }), { interim: "I think" });
  assert.deepEqual(readMessage({ serverContent: { inputTranscription: { text: "I think so.", finished: true } } }), { final: "I think so.", ended: true });
  assert.deepEqual(readMessage({ voiceActivity: { voiceActivityType: "ACTIVITY_START" } }), { speechStart: true });
  assert.deepEqual(readMessage({ voiceActivity: { voiceActivityType: "ACTIVITY_END" } }), { speechEnd: true });
  // The model's own turn says nothing about the learner's words: the SDK gives the two no order.
  assert.deepEqual(readMessage({ serverContent: { turnComplete: true } }), {}, "the model's turn being complete is not the transcription being complete");
  for (const nothing of [null, "text", 3, {}, { serverContent: { inputTranscription: { text: 4 } } }, { usageMetadata: {} }]) {
    assert.deepEqual(readMessage(nothing), {}, JSON.stringify(nothing));
  }
});

// ── What was heard ───────────────────────────────────────────────────────────

test("the words of a turn are the final words in order, then the guess at what came after them", () => {
  let hearing = startHearing();
  assert.equal(spoke(hearing), false);
  hearing = hear(hearing, { interim: "I think" }, 900);
  assert.equal(spoke(hearing), true, "a guess is a sign of speech");
  assert.equal(hearing.spokeAt, 900);
  hearing = hear(hearing, { final: " I think remote teams  share less. " }, 2400);
  assert.equal(hearing.interim, "", "what was guessed is now written down");
  hearing = hear(hearing, { interim: "because" }, 3100);
  hearing = hear(hearing, { interim: "because nobody" }, 3300);
  assert.equal(heardWords(hearing), "I think remote teams share less. because nobody");
  assert.equal(hearing.spokeAt, 900, "speech began once");
  assert.equal(hearing.lastAt, 3300);
  assert.equal(heardWords(startHearing()), "");
  assert.equal(spoke(hear(startHearing(), { speechStart: true }, 50)), true, "the model hearing speech begin is a sign of it too");
  assert.equal(spoke(hear(startHearing(), { interim: "  " }, 50)), false, "an empty guess is not speech");
});

test("after Done, the words wait while they are only guessed, and a mark that the transcription is finished still waits a short quiet", () => {
  const doneAt = 5000;
  const guessing = hear(hear(startHearing(), { final: "It costs less." }, 2000), { interim: "and it" }, 4900);
  assert.equal(settled(guessing, doneAt, doneAt + 1000), false, "words only guessed are waited for");
  assert.equal(settled(guessing, doneAt, doneAt + FINAL_WAIT_MS), true, "but not for longer than the wait allows, and then the guess goes");
  const ended = hear(hear(guessing, { final: "and it is simpler." }, 5600), { ended: true }, 5650);
  assert.equal(settled(ended, doneAt, 5650), false, "the mark does not end the wait at once: words can still follow it");
  assert.equal(settled(ended, doneAt, 5650 + SETTLE_MS), true);
  // Finished after Done with nothing guessed: it goes after the same short quiet, not at the end of the wait.
  const markedOnly = hear(hear(startHearing(), { final: "It costs less." }, 4800), { ended: true }, 5100);
  assert.equal(settled(markedOnly, doneAt, 5100 + SETTLE_MS), true);
});

test("words that come after the model's own turn ends, or after a mark that it finished, go with the turn", () => {
  // The learner said "It costs less," and then, still speaking, "but only for small teams." The second part had no
  // guess yet when they pressed Done. The model's turn ending says nothing about it.
  const doneAt = 5000;
  let hearing = hear(startHearing(), { final: "It costs less," }, 3900);
  hearing = hear(hearing, readMessage({ serverContent: { turnComplete: true } }), 5150);
  assert.equal(settled(hearing, doneAt, 5150), false, "the model's turn ending does not send the turn");
  hearing = hear(hearing, { final: "but only for small teams." }, 5400);
  assert.equal(settled(hearing, doneAt, 5400 + SETTLE_MS), true);
  assert.equal(heardWords(hearing), "It costs less, but only for small teams.");
  // A mark that the transcription finished, and words after it inside the quiet: the words are waited for.
  let marked = hear(startHearing(), { final: "It costs less," }, 3900);
  marked = hear(marked, { ended: true }, 5150);
  marked = hear(marked, { final: "but only for small teams." }, 5400);
  assert.equal(settled(marked, doneAt, 5150 + SETTLE_MS), false, "the quiet starts again with the words");
  assert.equal(heardWords(marked), "It costs less, but only for small teams.");
});

test("after Done, speech the model heard begin and not end is waited for until it ends or the wait is over", () => {
  const doneAt = 5000;
  // Quiet for a while before Done would let the turn go at once, but the model heard speech begin and not end.
  let hearing = hear(startHearing(), { final: "It costs less." }, 2000);
  hearing = hear(hearing, { speechStart: true }, 4600);
  assert.equal(settled(hearing, doneAt, doneAt + SETTLE_MS), false, "speech under way is waited for");
  assert.equal(settled(hearing, doneAt, doneAt + FINAL_WAIT_MS - 1), false);
  assert.equal(settled(hearing, doneAt, doneAt + FINAL_WAIT_MS), true, "but not for longer than the wait allows");
  hearing = hear(hearing, { final: "Much less." }, 5300);
  hearing = hear(hearing, { speechEnd: true }, 5350);
  assert.equal(hearing.speakingSince, null);
  assert.equal(settled(hearing, doneAt, 5300 + SETTLE_MS), true, "once it ended, the words that came are taken after a short quiet");
});

test("after Done, words that came after it go after a short quiet; with none, the quiet before Done decides", () => {
  const doneAt = 5000;
  const late = hear(hear(startHearing(), { final: "It costs less." }, 2000), { final: "Much less." }, 5300);
  assert.equal(settled(late, doneAt, 5300 + SETTLE_MS - 1), false);
  assert.equal(settled(late, doneAt, 5300 + SETTLE_MS), true);

  // Nothing came for a while before Done: the learner was not speaking when they pressed it.
  const quiet = hear(startHearing(), { final: "It costs less." }, doneAt - QUIET_BEFORE_DONE_MS);
  assert.equal(settled(quiet, doneAt, doneAt + SETTLE_MS), true);
  // Words came just before Done: more may be on their way, so the turn waits.
  const recent = hear(startHearing(), { final: "It costs less." }, doneAt - 300);
  assert.equal(settled(recent, doneAt, doneAt + SETTLE_MS), false);
  assert.equal(settled(recent, doneAt, doneAt + FINAL_WAIT_MS), true);
  // Done before any speech and before the quiet has gone on: nothing is decided until the wait is over.
  assert.equal(settled(startHearing(), 900, 900 + SETTLE_MS), false);
  assert.equal(settled(startHearing(), 900, 900 + FINAL_WAIT_MS), true);
});

test("a turn with no words yet is not taken as quiet before Done: it waits the whole wait, since the words may be on their way", () => {
  // Pressed long into the turn with nothing written down: the learner pressed Done because they spoke.
  const doneAt = 6000;
  assert.equal(settled(startHearing(), doneAt, doneAt + SETTLE_MS), false, "no words is not the same as words that stopped");
  assert.equal(settled(startHearing(), doneAt, doneAt + FINAL_WAIT_MS - 1), false);
  assert.equal(settled(startHearing(), doneAt, doneAt + FINAL_WAIT_MS), true);
  // Heard again after a pause: what came before is kept, but nothing has come since, so the same holds.
  const again = heardAgain(hear(startHearing(), { final: "Remote teams share less." }, 2000), 3000);
  assert.equal(settled(again, 4000, 4000 + SETTLE_MS), false, "words said after the pause may not have arrived yet");
  assert.equal(settled(again, 4000, 4000 + FINAL_WAIT_MS), true);
  assert.equal(heardWords(again), "Remote teams share less.");
  // A mark that the transcription finished, with no words before it, is not taken as the words being in either.
  const markOnly = hear(startHearing(), { ended: true }, doneAt + 100);
  assert.equal(settled(markOnly, doneAt, doneAt + 100 + SETTLE_MS), false, "words can follow the mark");
  assert.equal(settled(markOnly, doneAt, doneAt + FINAL_WAIT_MS), true);
  const thenWords = hear(markOnly, { final: "Teams share less." }, doneAt + 300);
  assert.equal(settled(thenWords, doneAt, doneAt + 300 + SETTLE_MS), true, "words after it are taken as usual");
});

test("a turn the learner pressed Done in is never ended by silence, also when it is heard again after a stop or after Done found no words", () => {
  const allowance = 4000;
  const long = 60_000;
  // Done found no words at 3 s: the turn is heard again, and quiet is not taken as being stuck. Only Stuck sends it empty.
  const pressed = pressedDone(startHearing(), 3000);
  assert.equal(silent(pressed, long, 0, allowance), false);
  const again = heardAgain(pressed, 3000);
  assert.equal(again.answeredAt, 3000, "the Done is carried");
  assert.equal(silent(again, long, 0, allowance), false, "after Done found no words");
  // Stopped (a pause, a lost connection, the microphone) with nothing heard since: the same.
  assert.equal(silent(heardAgain(again, 9000), long, 0, allowance), false, "after a stop");
  // Done pressed and stopped before its words came: the same.
  assert.equal(silent(heardAgain(pressedDone(startHearing(), 5000), 5000), long, 0, allowance), false, "after a stop that came before the words");
  // The first press is the one kept.
  assert.equal(pressedDone(pressed, 5000).answeredAt, 3000);
  // A turn stopped before any speech and any Done starts as new, and silence ends it as before.
  const fresh = heardAgain(startHearing(), 9000);
  assert.deepEqual(fresh, startHearing());
  assert.equal(silent(fresh, allowance + HEARING_GRACE_MS, 0, allowance), true);
});

test("a turn with a Done and no speech yet goes on as one when it is heard again, and the quiet before the first word stops at the first Done", () => {
  // Done at 3 s found no words: heard again on the same clock, from Done, not from 0:00.
  const pressed = pressedDone(startHearing(), 3000);
  assert.equal(clockAgain(pressed, 3000), 3000);
  const again = heardAgain(pressed, 3000);
  assert.equal(turnClock(again, 3000), 3000);
  // Words then came at 7.5 s and Done again at 9 s. The learner had begun to answer by the first Done: the quiet before
  // their first word is not counted past it.
  const spoken = pressedDone(hear(again, { final: "Teams share less." }, 7500), 9000);
  assert.deepEqual(turnSignals(spoken, 9000), { silenceMs: 3000 });
  // Words written down in one piece after Done were said before it: the same.
  const late = hear(pressedDone(startHearing(), 6000), { final: "It costs less." }, 6300);
  assert.deepEqual(turnSignals(late, 6000), { silenceMs: 6000 });
  // A turn with speech carries what it measured, the quiet before its first word included, and its clock starts again.
  const talking = pressedDone(hear(startHearing(), { interim: "Teams" }, 1200), 4000);
  assert.equal(clockAgain(talking, 4000), 0);
  const carried = heardAgain(talking, 4000);
  assert.equal(carried.earlier?.clockMs, turnClock(talking, 4000));
  assert.equal(carried.earlier?.silenceMs, 1200);
  // Nothing heard and no Done: the turn starts as new.
  assert.equal(clockAgain(startHearing(), 9000), 0);
});

test("quiet is silence only once the allowance and the grace are over, and only after the connection could hear", () => {
  const allowance = defaultConfig().stuckSilenceMs;
  const quiet = startHearing();
  assert.equal(silent(quiet, allowance, 0, allowance), false, "the allowance alone is not enough: speech may not be written down yet");
  assert.equal(silent(quiet, allowance + HEARING_GRACE_MS, 0, allowance), true);
  assert.equal(silent(quiet, 60_000, null, allowance), false, "a connection that cannot hear hears no silence");
  assert.equal(silent(quiet, allowance + HEARING_GRACE_MS, allowance + 500, allowance), false, "a connection that opened late gets the grace from when it opened");
  assert.equal(silent(quiet, allowance + 500 + HEARING_GRACE_MS, allowance + 500, allowance), true);
  assert.equal(silent(hear(quiet, { interim: "Well" }, 3000), 60_000, 0, allowance), false, "a learner who spoke is never silent");
});

test("quiet with the microphone switched off is not silence: the allowance and the grace start again when it is back on", () => {
  const allowance = defaultConfig().stuckSilenceMs;
  const quiet = startHearing();
  // Switched off at the start and back on at 3 s. The connection could hear from 0.5 s.
  const backOn = 3000;
  assert.equal(silent(quiet, backOn + allowance + HEARING_GRACE_MS - 1, 500, allowance, backOn), false);
  assert.equal(silent(quiet, backOn + allowance + HEARING_GRACE_MS, 500, allowance, backOn), true);
  // A connection that opened after the microphone came back gives the grace from when it opened, as before.
  assert.equal(silent(quiet, backOn + allowance + HEARING_GRACE_MS, backOn + allowance + 500, allowance, backOn), false);
  assert.equal(silent(quiet, backOn + allowance + 500 + HEARING_GRACE_MS, backOn + allowance + 500, allowance, backOn), true);
});

test("a turn whose line could not be played gets the time to read it on top of the allowance", () => {
  const line = "What evidence makes you confident in that claim?";
  assert.equal(silenceAllowance(4000, null), 4000, "a line that was played adds nothing");
  assert.equal(silenceAllowance(4000, line), 4000 + speakingMs(line));
  assert.ok(speakingMs(line) >= 2500, "eight words take more than a moment to read");
});

test("a spoken turn's measures are the quiet before the first word and the time from there to the last words, not to Done; a turn with no speech has none", () => {
  assert.deepEqual(turnSignals(startHearing(), 6000), {});
  const spoken = hear(hear(startHearing(), { interim: "So" }, 1200.4), { final: "So remote work costs less." }, 4800);
  assert.deepEqual(turnSignals(spoken, 6000), { silenceMs: 1200, speechMs: 3600 }, "the pause before Done is not speech");
  // Words written down after Done were said before it: the time spoken stops at Done.
  const late = hear(spoken, { final: "Much less." }, 6300);
  assert.deepEqual(turnSignals(late, 6000), { silenceMs: 1200, speechMs: 4800 });
  // The words came in one piece, with no guess or sign of speech before them: how long they took was not measured.
  const whole = hear(startHearing(), { final: "Remote work costs less." }, 5000);
  assert.deepEqual(turnSignals(whole, 6000), { silenceMs: 5000 }, "a time spoken that was not measured is left out, not given as 0");
});

test("a turn stopped by a pause or a lost connection keeps what it heard: the words go with the rest, and the time spoken adds up", () => {
  // Heard for 7 s: quiet until 1.5 s, then words. Stopped there, and heard again from a fresh clock.
  const first = hear(hear(startHearing(), { interim: "Remote teams" }, 1500), { final: "Remote teams share less." }, 5000);
  const again = heardAgain(first, 7000);
  assert.equal(heardWords(again), "Remote teams share less.", "the learner is not asked to say it again");
  assert.equal(spoke(again), true, "a learner who spoke before the pause is not taken as silent after it");
  assert.equal(silent(again, 60_000, 0, defaultConfig().stuckSilenceMs), false);
  assert.equal(turnClock(again, 2000), 7500, "the clock goes on from where it stopped: it only counts up");

  const more = hear(again, { final: "Nobody meets by chance." }, 3000);
  assert.equal(heardWords(more), "Remote teams share less. Nobody meets by chance.");
  assert.deepEqual(turnSignals(more, 4000), { silenceMs: 1500, speechMs: 6500 }, "the quiet before the first word, and 3.5 s plus 3 s spoken");

  // Stopped twice: the measures go on adding up, and the quiet is still the first one.
  const twice = heardAgain(more, 4500);
  assert.equal(heardWords(twice), "Remote teams share less. Nobody meets by chance.");
  assert.equal(turnClock(twice, 0), 10_000, "the clock went 5.5 s and then 4.5 s");
  assert.deepEqual(turnSignals(twice, 1000), { silenceMs: 1500, speechMs: 6500 }, "nothing said after it was heard again adds no speech");

  // Stopped before any speech: nothing to keep, and the silence allowance starts again in full.
  const quiet = heardAgain(startHearing(), 3000);
  assert.deepEqual(quiet, startHearing());
  assert.equal(turnClock(quiet, 2000), 2000, "before speech the clock is the quiet so far");
});

// ── What is read aloud ───────────────────────────────────────────────────────

test("transcription reports the connection and what the service received independently of local audio", () => {
  const empty = startHearing();
  const speech = hear(empty, { speechStart: true }, 100);
  const words = hear(empty, { interim: "My claim" }, 200);
  assert.equal(transcriptionStatus(false, true, words), "idle");
  assert.equal(transcriptionStatus(true, false, empty), "connecting");
  assert.equal(transcriptionStatus(true, true, empty), "listening");
  assert.equal(transcriptionStatus(true, true, speech), "speech-detected");
  assert.equal(transcriptionStatus(true, true, words), "receiving-words");
  assert.equal(transcriptionStatus(true, true, heardAgain(words, 300)), "receiving-words");
});

test("voice timings keep partial work and use one row for a line played again", () => {
  const opening = patchVoiceTiming([], 1, { status: "playback-started", readingMs: 5200 });
  const waiting = patchVoiceTiming(opening, 2, { status: "waiting-for-transcription" });
  const reading = patchVoiceTiming(waiting, 2, { status: "preparing-audio", transcriptionMs: 400, thinkingMs: 1500 });
  assert.equal(reading[1]?.waitMs, null, "an unfinished question has no playback time");
  const played = patchVoiceTiming(reading, 2, { status: "playback-started", waitMs: 7200 });
  const replayed = patchVoiceTiming(played, 2, { status: "playback-started", waitMs: 22000 });
  assert.equal(replayed.length, 2);
  assert.equal(replayed[0], opening[0]);
  assert.equal(replayed[1]?.waitMs, 7200, "a replay does not replace first playback");
  assert.equal(replayed[1]?.thinkingMs, 1500);
  assert.equal(waiting[1]?.transcriptionMs, null, "a saved snapshot does not change");
});

test("the voice reads the line on screen while the examiner has the floor, and the closing line, and nothing in a text round", () => {
  const line = "What do you mean by creative?";
  const on = (phase: RoundView["phase"], input: RoundView["input"] = "voice"): RoundView => ({ ...initialView(input), phase, line, lineNo: 3 });
  assert.deepEqual(lineToSpeak(on("examiner_speaking")), { lineNo: 3, text: line });
  assert.deepEqual(lineToSpeak(on("closing")), { lineNo: 3, text: line });
  for (const phase of ["listening", "learner_speaking", "thinking", "paused", "reconnecting", "report"] as const) assert.equal(lineToSpeak(on(phase)), null, phase);
  assert.equal(lineToSpeak(on("examiner_speaking", "text")), null);
  assert.equal(lineToSpeak({ ...on("examiner_speaking"), line: null }), null);
});

/**
 * A voice round driven the way the round's hook drives it: the round machine, and the round driver running each
 * effect against a session on the stand-in brain. The voice notes each line it is asked to read before it is
 * shown, and each line `lineToSpeak` finds on screen, which is what voice.ts plays.
 */
function voiceRound(input: RoundView["input"] = "voice", connects = true, prepare: (lineNo: number) => Promise<void> = async () => {}) {
  const cfg = defaultConfig({ maxTurns: 4, resilient: true });
  const plan = { ...standInPlan(), delayMs: 0 };
  const session = new SparSession(new StandInBrain(plan, cfg.maxWords), cfg, MOTION);
  const round = {
    session,
    plan,
    view: initialView(input),
    /** Each line the voice was asked to read, and how many lines were on screen when it was. */
    read: [] as { line: string; lineNo: number; shown: number }[],
    /** Each line found on screen to be played, once per line. */
    played: [] as { lineNo: number; text: string }[],
    ahead: false,
    running: [] as Promise<void>[],
    dispatch(event: RoundEvent) {
      const step = transition(round.view, event);
      round.view = step.view;
      const said = lineToSpeak(round.view);
      if (said && round.played.at(-1)?.lineNo === said.lineNo) assert.equal(said.text, round.played.at(-1)?.text, "a line played again is the same line");
      else if (said) round.played.push(said);
      if (step.effect) round.running.push(runEffect(step.effect, refs));
    },
    async act(event: RoundEvent) {
      round.dispatch(event);
      while (round.running.length > 0) await round.running.shift();
    },
  };
  const voice: LineVoice = {
    connect: async () => connects,
    prepare: async (line, lineNo) => {
      round.read.push({ line, lineNo, shown: round.view.lineNo });
      await prepare(lineNo);
    },
    stop: () => {},
  };
  const refs: DriverRefs = {
    session,
    voiceNow: () => (round.view.input === "voice" ? voice : null),
    phaseNow: () => round.view.phase,
    gone: () => round.view.phase === "report",
    dispatch: (event) => round.dispatch(event),
    ahead: (on) => {
      round.ahead = on;
    },
    spoken: () => {},
    sentAt: () => {},
    later: (then) => then(),
  };
  return round;
}

test("every line of a voice round is read aloud before it is shown and played as shown, and each is the session's final line, word for word (D-005)", async () => {
  const round = voiceRound();
  const answers = ["I agree, remote teams share fewer new ideas.", "Because nobody meets by chance in a hallway.", "", "In my last team, three ideas came from lunch talks."];
  await round.act({ type: "start" });
  for (const answer of answers) {
    if (answer === "") {
      // Paused while the examiner speaks: the line is played again from the start when the round goes on.
      await round.act({ type: "tap_pause" });
      await round.act({ type: "tap_resume" });
      await round.act({ type: "line_spoken" });
      await round.act({ type: "tap_stuck" });
      continue;
    }
    await round.act({ type: "line_spoken" });
    await round.act({ type: "speech_start" });
    await round.act({ type: "tap_done", text: answer, signals: { silenceMs: 1500, speechMs: 6000 } });
  }
  assert.equal(round.view.phase, "closing");
  const finals = round.session.log.map((entry) => entry.final);
  assert.deepEqual(
    round.read.map((entry) => entry.line),
    finals,
    "a line was read aloud that the session did not give, or one it gave was not read",
  );
  round.read.forEach((entry, index) => assert.equal(entry.shown, index, `line ${index + 1} was read after it was shown, not before`));
  assert.deepEqual(round.read.map((entry) => entry.lineNo), round.played.map((entry) => entry.lineNo));
  assert.deepEqual(
    round.played.map((line) => line.text),
    finals,
    "a line was played that is not the one the session gave",
  );
  assert.equal(round.ahead, false, "the screen caught up with the session");
  for (const line of finals) {
    const asked = readSpeakRequest(JSON.parse(speakBody(line, "Iapetus")));
    assert.notEqual(typeof asked, "string");
    assert.equal(typeof asked === "string" ? null : asked.text, line, "the text sent to be read is the line as it was given");
  }
  // The measures of a spoken turn reach the harness's log; a Stuck turn carries none.
  assert.deepEqual(round.session.log[1]?.signals, { silenceMs: 1500, speechMs: 6000 });
  assert.deepEqual(round.session.log[3]?.signals, {});
});

test("a line that comes while the round is paused is read before it is shown, and shown and played only when the learner resumes (D-005)", async () => {
  const round = voiceRound();
  await round.act({ type: "start" });
  await round.act({ type: "line_spoken" });
  // Done, and the learner pauses while the turn is with the examiner. The next line arrives meanwhile.
  round.dispatch({ type: "tap_done", text: "Remote teams share fewer ideas." });
  await round.act({ type: "tap_pause" });
  assert.equal(round.view.phase, "paused");
  assert.equal(round.view.arrived?.line, round.session.log.at(-1)?.final, "the line waits with the round");
  assert.equal(round.read.length, 2, "it was read aloud before it was held");
  assert.deepEqual(
    round.played.map((line) => line.text),
    [round.session.log[0]?.final],
    "nothing new is played while the round is paused",
  );
  await round.act({ type: "tap_resume" });
  assert.equal(round.view.phase, "examiner_speaking");
  const finals = round.session.log.map((entry) => entry.final);
  assert.deepEqual(round.read.map((entry) => entry.line), finals);
  assert.deepEqual(round.played.map((line) => line.text), finals, "the line played on Resume is the session's final line");
});

test("ending a round while its next line is being read keeps that line off screen", async () => {
  let readingStarted = () => {};
  let readingFinished = () => {};
  const started = new Promise<void>((resolve) => { readingStarted = resolve; });
  const reading = new Promise<void>((resolve) => { readingFinished = resolve; });
  const round = voiceRound("voice", true, (lineNo) => {
    if (lineNo === 1) return Promise.resolve();
    readingStarted();
    return reading;
  });
  await round.act({ type: "start" });
  await round.act({ type: "line_spoken" });
  round.dispatch({ type: "tap_done", text: "Remote teams share fewer ideas." });
  await started;
  assert.equal(round.ahead, true);
  round.dispatch({ type: "tap_end" });
  readingFinished();
  await round.act({ type: "line_spoken" });
  assert.equal(round.view.phase, "report");
  assert.equal(round.view.lineNo, 1);
  assert.equal(round.played.length, 1);
});

test("a round whose microphone is refused at the start reads nothing aloud, and goes on in text with the line as the session gave it", async () => {
  const round = voiceRound("voice", false);
  await round.act({ type: "start" });
  assert.equal(round.view.phase, "mic_blocked");
  assert.deepEqual(round.read, [], "without a microphone the round has no voice: no line is sent to be read");
  await round.act({ type: "switch_to_text" });
  assert.equal(round.view.input, "text");
  assert.equal(round.view.line, round.session.log[0]?.final);
  assert.deepEqual(round.played, []);
});

test("a turn that comes back after the round went on in text is shown without being read aloud, and a text round reads nothing", async () => {
  const round = voiceRound();
  await round.act({ type: "start" });
  await round.act({ type: "line_spoken" });
  // Done, then the microphone stops working while the turn is with the examiner, and the learner goes on in text.
  round.dispatch({ type: "tap_done", text: "Remote teams share fewer ideas." });
  round.dispatch({ type: "mic_denied" });
  await round.act({ type: "switch_to_text" });
  assert.equal(round.read.length, 1, "only the opening line was read aloud");
  assert.equal(round.view.input, "text");
  assert.equal(round.view.line, round.session.log.at(-1)?.final, "the line is on screen as the session gave it");

  const text = voiceRound("text");
  await text.act({ type: "start" });
  await text.act({ type: "tap_done", text: "Remote teams share fewer ideas." });
  assert.deepEqual(text.read, []);
  assert.deepEqual(text.played, []);
});

test("a dropped turn comes back as a failed turn to send again, and an examiner that is gone ends the round", async () => {
  const round = voiceRound();
  await round.act({ type: "start" });
  await round.act({ type: "line_spoken" });
  round.plan.failOnce = true;
  await round.act({ type: "tap_done", text: "Remote teams share fewer ideas." });
  assert.equal(round.view.phase, "turn_failed");
  assert.equal(round.view.held, "Remote teams share fewer ideas.");
  await round.act({ type: "tap_send_again" });
  assert.equal(round.view.phase, "examiner_speaking", "sent again, the turn went through");
  await round.act({ type: "line_spoken" });
  round.plan.unavailable = true;
  await round.act({ type: "tap_done", text: "Because nobody meets by chance." });
  assert.equal(round.view.phase, "error");
});

// ── The two routes' work ─────────────────────────────────────────────────────

test("a request to read aloud names a line and one of the examiner's voices, and is no longer than a line can be", () => {
  assert.deepEqual(readSpeakRequest({ text: "Why?", voice: "Kore" }), { text: "Why?", voice: "Kore" });
  assert.equal(typeof readSpeakRequest(null), "string");
  assert.equal(typeof readSpeakRequest({ text: "  ", voice: "Kore" }), "string");
  assert.equal(typeof readSpeakRequest({ text: "Why?", voice: "Charon" }), "string", "a voice the owner left out is not read with");
  assert.equal(typeof readSpeakRequest({ text: "x".repeat(MAX_SPOKEN_CHARS + 1), voice: "Kore" }), "string");
  // An examiner's line is a few dozen words. The opening line also carries the motion, which has no length limit
  // of its own: a line too long to read is refused whole, never cut, and the screen shows it without its voice.
  assert.ok(MAX_SPOKEN_CHARS >= 600);
  assert.deepEqual([...EXAMINER_VOICES], ["Iapetus", "Schedar", "Kore"]);
});

test("the speech route reads the text it was sent, sends the audio back as it came, and logs the time but never the line", async () => {
  const pcm = Uint8Array.from({ length: 4800 }, (_, i) => i % 256);
  const asked: string[] = [];
  const logged: string[] = [];
  const line = "What would change your mind about remote work?";
  const response = await answerSpeak(
    post(SPEAK_PATH, speakBody(line, "Schedar")),
    async (text, voice) => {
      asked.push(`${voice}: ${text}`);
      return { model: "stub-tts", pcm, sampleRate: 24_000, firstAudioMs: 812.4, totalMs: 1500, ended: "completed" };
    },
    (entry) => logged.push(entry),
  );
  assert.equal(response.status, 200);
  const reply = (await response.json()) as SpeakReply;
  assert.ok(reply.ok);
  assert.deepEqual(asked, [`Schedar: ${line}`]);
  assert.deepEqual(reply.ok ? fromBase64(reply.audio) : null, pcm);
  assert.equal(logged.length, 1);
  assert.match(logged[0] ?? "", /stub-tts Schedar 46 characters: first sound 812 ms, done 1500 ms, 0\.1 s of audio/);
  assert.ok(!(logged[0] ?? "").includes("remote work"), "the examiner's line can quote the learner, so it is not logged");
});

test("the speech route refuses another site and a body it cannot read, and says whether a failed reading can be asked again", async () => {
  const never = async () => {
    throw new Error("the model was called");
  };
  const quiet = () => {};
  const elsewhere = await answerSpeak(post(SPEAK_PATH, speakBody("Why?", "Kore"), { ...OWN_PAGE, origin: "https://pages.example", "sec-fetch-site": "cross-site" }), never, quiet);
  assert.equal(elsewhere.status, 403);
  assert.equal((await answerSpeak(post(SPEAK_PATH, "not json"), never, quiet)).status, 400);
  assert.equal((await answerSpeak(post(SPEAK_PATH, JSON.stringify({ text: "Why?", voice: "Puck" })), never, quiet)).status, 400);

  const failing = async (error: unknown) => {
    const logged: string[] = [];
    const response = await answerSpeak(
      post(SPEAK_PATH, speakBody("Why?", "Kore")),
      async () => {
        throw error;
      },
      (entry) => logged.push(entry),
    );
    assert.equal(response.status, 502);
    assert.ok(!logged.join("\n").includes("Why?"), "a failed reading does not log the line either");
    return ((await response.json()) as SpeakReply & { ok: false }).error.retryable;
  };
  assert.equal(await failing(new LlmFailure("truncated", "the reading ended incomplete")), true, "a reading that came back unfinished may come back whole");
  assert.equal(await failing(Object.assign(new Error("unavailable"), { status: 503 })), true);
  assert.equal(await failing(Object.assign(new Error("bad request"), { status: 400 })), false);
});

test("the speech route refuses a reading the stream did not say was finished, since it may be part of the line (D-005)", async () => {
  const line = "What would change your mind about remote work?";
  const pcm = Uint8Array.from({ length: 4800 }, (_, i) => i % 256);
  for (const ended of [null, "in_progress", "requires_action"]) {
    const logged: string[] = [];
    const response = await answerSpeak(
      post(SPEAK_PATH, speakBody(line, "Kore")),
      async () => ({ model: "stub-tts", pcm, sampleRate: 24_000, firstAudioMs: 500, totalMs: 900, ended }),
      (entry) => logged.push(entry),
    );
    assert.equal(response.status, 502, `a reading that ended with ${ended} is not played`);
    const reply = (await response.json()) as SpeakReply;
    assert.equal(reply.ok, false);
    assert.equal(reply.ok ? null : reply.error.retryable, true, "it may come back whole the next time");
    assert.equal(logged.length, 1);
    assert.match(logged[0] ?? "", /speak failed: LlmFailure/, "the terminal says the reading was refused");
    assert.doesNotMatch(logged[0] ?? "", /no completed event|the status/, "provider details stay private");
    assert.ok(!(logged[0] ?? "").includes("remote work"), "the line is not logged");
  }
  const whole = await answerSpeak(
    post(SPEAK_PATH, speakBody(line, "Kore")),
    async () => ({ model: "stub-tts", pcm, sampleRate: 24_000, firstAudioMs: 500, totalMs: 900, ended: READ_WHOLE }),
    () => {},
  );
  assert.equal(whole.status, 200, "a reading that ended completed is played");
});

test("the key route hands over a key and when it stops working, and refuses another site", async () => {
  const logged: string[] = [];
  const made = await answerKey(post(KEY_PATH, "{}"), async () => ({ name: "auth_tokens/abc", expiresAt: "2026-12-10T09:11:00.000Z" }), (entry) => logged.push(entry));
  assert.deepEqual(await made.json(), { ok: true, key: "auth_tokens/abc", expiresAt: "2026-12-10T09:11:00.000Z" });
  assert.match(logged[0] ?? "", /^\[voice\] key made \d+ ms$/);
  assert.ok(!logged[0]?.includes("auth_tokens/abc"), "the key is not written to the terminal");
  const elsewhere = await answerKey(post(KEY_PATH, "{}", { ...OWN_PAGE, origin: "https://pages.example", "sec-fetch-site": "cross-site" }), async () => {
    throw new Error("a key was made");
  }, () => {});
  assert.equal(elsewhere.status, 403);
  const refused = await answerKey(post(KEY_PATH, "{}"), async () => {
    throw Object.assign(new Error("API key not valid"), { status: 400 });
  }, () => {});
  assert.equal(refused.status, 502);
  assert.deepEqual(await refused.json(), { ok: false, error: { retryable: false, message: "Voice service unavailable." } });
});

test("the browser asks for a reading and a key the way the routes take them, and knows which failures to ask again", async () => {
  const seen: { path: string; body: string; type: string | null }[] = [];
  const pcm = Uint8Array.from([1, 2, 3, 4]);
  const send = async (path: string, init: RequestInit) => {
    seen.push({ path, body: String(init.body), type: new Headers(init.headers).get("content-type") });
    if (path === KEY_PATH) return Response.json({ ok: true, key: "auth_tokens/xyz", expiresAt: "" });
    return Response.json({ ok: true, audio: toBase64(pcm), sampleRate: 24_000, model: "stub-tts", firstAudioMs: 700, totalMs: 900 });
  };
  const line = "Where do you stand, in one sentence?";
  const spokenLine = await requestSpeech(line, "Kore", send);
  assert.deepEqual(spokenLine.pcm, pcm);
  assert.equal(await requestKey(send), "auth_tokens/xyz");
  assert.deepEqual(seen, [
    { path: SPEAK_PATH, body: JSON.stringify({ text: line, voice: "Kore" }), type: "application/json" },
    { path: KEY_PATH, body: "{}", type: "application/json" },
  ]);

  const failure = async (send: (path: string, init: RequestInit) => Promise<Response>) => {
    try {
      await requestKey(send);
    } catch (error) {
      assert.ok(error instanceof VoiceCallFailure);
      return error.retryable;
    }
    throw new Error("nothing was thrown");
  };
  assert.equal(await failure(async () => Response.json({ ok: false, error: { retryable: true, message: "503" } }, { status: 502 })), true);
  assert.equal(await failure(async () => Response.json({ ok: false, error: { retryable: false, message: "off" } }, { status: 403 })), false);
  assert.equal(await failure(async () => Promise.reject(new TypeError("Failed to fetch"))), true, "a request that never came back can be asked again");
  assert.equal(await failure(async () => new Response("<html>", { status: 500 })), false, "a page with no reply in it is the app broken");
});

test("the two voice routes call nothing unless the server was started for it", async () => {
  const before = process.env.SPARQ_LIVE;
  const speakRoute = await import("../web/app/api/voice/speak/route.ts");
  const keyRoute = await import("../web/app/api/voice/key/route.ts");
  try {
    delete process.env.SPARQ_LIVE;
    for (const [route, path, body] of [
      [speakRoute, SPEAK_PATH, speakBody("Why?", "Kore")],
      [keyRoute, KEY_PATH, "{}"],
    ] as const) {
      const off = await route.POST(post(path, body));
      assert.equal(off.status, 403, path);
      assert.deepEqual(await off.json(), { ok: false, error: { retryable: false, message: "This server was not started to call the model." } });
      assert.equal((route as Record<string, unknown>).GET, undefined);
    }
    // Switched on, they still refuse another site before anything is called.
    process.env.SPARQ_LIVE = "1";
    const cross = { ...OWN_PAGE, origin: "https://pages.example", "sec-fetch-site": "cross-site" };
    assert.equal((await speakRoute.POST(post(SPEAK_PATH, speakBody("Why?", "Kore"), cross))).status, 403);
    assert.equal((await keyRoute.POST(post(KEY_PATH, "{}", cross))).status, 403);
    assert.equal((await speakRoute.POST(post(SPEAK_PATH, "{}"))).status, 400, "a body that names no line is refused before the model");
  } finally {
    if (before === undefined) delete process.env.SPARQ_LIVE;
    else process.env.SPARQ_LIVE = before;
  }
});
