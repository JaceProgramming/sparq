import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { defaultConfig } from "../src/harness/config.ts";
import { SparSession } from "../src/harness/engine.ts";
import { check } from "../src/harness/guards.ts";
import { createLedger } from "../src/harness/reducer.ts";
import { turnKind } from "../src/harness/reducer.ts";
import { sessionRecord } from "../src/harness/record.ts";
import type { Exchange, Ledger } from "../src/harness/types.ts";
import {
  KEPT_HERE,
  LINK_LOST,
  LINK_NOT_BACK,
  LIVE_NOTE,
  MIC_OFF,
  MIC_STILL_UNAVAILABLE,
  MIC_UNAVAILABLE,
  NOTHING_HEARD,
  NOT_PLAYED,
  REPEATS_NOTED,
  SENT_LIVE,
  SENT_NOWHERE,
  SENT_VOICE,
  SILENCE_SETTING,
  STAND_IN_NOTE,
  STUCK_TURNS_NOTED,
  TEXT_INPUT,
  VOICE_INPUT,
  VOICE_SENT,
  VOICE_SETTING,
  examinerNote,
  secondsText,
  silenceNotice,
  turnNow,
  weakLabel,
  whereTurnsGo,
} from "../web/lib/copy.ts";
import { SILENCE_CHOICES } from "../web/lib/hearing.ts";
import { MIN_TURNS, MOTIONS, TURN_CHOICES, motionProblem } from "../web/lib/motions.ts";
import { addRound, clearLeft, getRounds, leftRound, unsentWords } from "../web/lib/rounds.ts";
import { type Phase, type RoundEvent, type RoundView, SILENT_TURNS_BEFORE_PAUSE, initialView, transition } from "../web/lib/round-machine.ts";
import { StandInBrain, StandInFailure, read, standInPlan } from "../web/lib/standin-brain.ts";
import { ORB_REACH, easeLevel, surfaceRadius, surfaceWave, project, sphereEdges, spherePoints } from "../web/lib/orb.ts";
import { clockText, heardKey, micIsOn, speakingMs, standInLevel } from "../web/lib/voice-standin.ts";

/** Play events from a view. Returns the last view and every effect on the way. */
function play(view: RoundView, events: RoundEvent[]) {
  const effects: unknown[] = [];
  for (const event of events) {
    const step = transition(view, event);
    view = step.view;
    if (step.effect) effects.push(step.effect);
  }
  return { view, effects };
}

const LINE: RoundEvent = { type: "line_ready", line: "What is your evidence?", closed: false };
const textTurn = () => play(initialView("text"), [{ type: "start" }, LINE, { type: "line_spoken" }]).view;
const voiceTurn = () => play(initialView("voice"), [{ type: "start" }, LINE, { type: "line_spoken" }]).view;

test("a text round: start opens the session, the line arrives, and it is the learner's turn", () => {
  const { view, effects } = play(initialView("text"), [{ type: "start" }]);
  assert.equal(view.phase, "thinking", "text has nothing to connect, so the round waits for its first line");
  assert.deepEqual(effects, [{ type: "open" }]);
  const spoken = play(view, [LINE]).view;
  assert.equal(spoken.phase, "examiner_speaking");
  assert.equal(spoken.line, "What is your evidence?");
  assert.equal(play(spoken, [{ type: "line_spoken" }]).view.phase, "listening");
});

test("a voice round connects first", () => {
  const { view, effects } = play(initialView("voice"), [{ type: "start" }]);
  assert.equal(view.phase, "connecting");
  assert.deepEqual(effects, [{ type: "open" }]);
  assert.equal(play(view, [LINE]).view.phase, "examiner_speaking");
});

test("Done sends the learner's words as one turn and the screen waits", () => {
  const { view, effects } = play(textTurn(), [{ type: "tap_done", text: "  Because fewer ideas are shared.  " }]);
  assert.equal(view.phase, "thinking");
  assert.equal(view.held, "Because fewer ideas are shared.");
  assert.deepEqual(effects, [{ type: "respond", text: "Because fewer ideas are shared.", signals: {} }], "a typed turn carries no measures of speech");
});

test("a spoken turn goes to the harness with what was measured of it, and Send again sends the same measures", () => {
  const signals = { silenceMs: 1800, speechMs: 9400 };
  const sent = play(voiceTurn(), [{ type: "speech_start" }, { type: "tap_done", text: "Because people stop meeting by chance.", signals }]);
  assert.deepEqual(sent.effects, [{ type: "respond", text: "Because people stop meeting by chance.", signals }]);
  const failed = play(sent.view, [{ type: "turn_failed" }]).view;
  assert.deepEqual(play(failed, [{ type: "tap_send_again" }]).effects, [{ type: "respond", text: "Because people stop meeting by chance.", signals }]);
  // Once the next line is on screen, nothing is held, and the next turn starts with no measures.
  const next = play(failed, [{ type: "tap_send_again" }, LINE]).view;
  assert.deepEqual(next.heldSignals, {});
  assert.deepEqual(play(next, [{ type: "line_spoken" }, { type: "tap_stuck" }]).effects, [{ type: "respond", text: "", signals: {} }], "Stuck carries no measures");
});

test("Done on an empty answer does nothing: a stray Enter does not spend a turn", () => {
  const before = textTurn();
  const { view, effects } = play(before, [{ type: "tap_done", text: "   " }]);
  assert.deepEqual(view, before);
  assert.deepEqual(effects, []);
});

test("Stuck sends a turn with no words, whatever is in the field", () => {
  const { view, effects } = play(textTurn(), [{ type: "tap_stuck" }]);
  assert.equal(view.phase, "thinking");
  assert.deepEqual(effects, [{ type: "respond", text: "", signals: {} }]);
});

test("a failed turn keeps the learner's words, and Send again sends the same words", () => {
  const failed = play(textTurn(), [{ type: "tap_done", text: "My answer." }, { type: "turn_failed" }]).view;
  assert.equal(failed.phase, "turn_failed");
  assert.equal(failed.held, "My answer.");
  const { view, effects } = play(failed, [{ type: "tap_send_again" }]);
  assert.equal(view.phase, "thinking");
  assert.deepEqual(effects, [{ type: "respond", text: "My answer.", signals: {} }]);
  assert.equal(play(view, [LINE]).view.held, null, "once the line is back nothing is waiting");
});

test("an error a second try does not get past stops the round, and the report can be opened from there", () => {
  const stopped = play(textTurn(), [{ type: "tap_done", text: "My answer." }, { type: "give_up" }]).view;
  assert.equal(stopped.phase, "error");
  assert.equal(play(stopped, [{ type: "tap_send_again" }]).view.phase, "error", "there is nothing to send again");
  assert.equal(play(stopped, [{ type: "tap_open_report" }]).view.phase, "report");
});

test("the closing line holds the screen until the learner opens the report", () => {
  const closing = play(textTurn(), [{ type: "tap_done", text: "My position." }, { type: "line_ready", line: "That is time. We stop here.", closed: true }]).view;
  assert.equal(closing.phase, "closing");
  assert.ok(closing.closed);
  for (const event of [{ type: "line_spoken" }, { type: "tap_done", text: "More." }, { type: "tap_stuck" }] as RoundEvent[]) {
    assert.equal(play(closing, [event]).view.phase, "closing", `${event.type} does nothing after the closing line`);
  }
  assert.equal(play(closing, [{ type: "tap_open_report" }]).view.phase, "report");
});

test("End round goes to the report from any live state, and not from before the round or after it", () => {
  const live: Phase[] = ["connecting", "examiner_speaking", "listening", "learner_speaking", "thinking", "turn_failed", "paused", "reconnecting", "mic_blocked"];
  for (const phase of live) assert.equal(transition({ ...textTurn(), phase }, { type: "tap_end" }).view.phase, "report", phase);
  for (const phase of ["idle", "report"] as Phase[]) assert.equal(transition({ ...textTurn(), phase }, { type: "tap_end" }).view.phase, phase, phase);
});

test("pause holds the round where it was, and a line that arrives meanwhile is shown on resume", () => {
  const paused = play(textTurn(), [{ type: "tap_pause" }]).view;
  assert.equal(paused.phase, "paused");
  assert.equal(paused.pausedBy, "learner");
  assert.equal(play(paused, [{ type: "tap_done", text: "typed while paused" }]).view.phase, "paused");
  assert.equal(play(paused, [{ type: "tap_resume" }]).view.phase, "listening");

  const midTurn = play(textTurn(), [{ type: "tap_done", text: "My answer." }, { type: "tap_pause" }, { type: "line_ready", line: "Next question?", closed: false }]).view;
  assert.equal(midTurn.phase, "paused");
  assert.equal(midTurn.line, "What is your evidence?", "a paused screen does not change under the learner");
  assert.equal(midTurn.lineNo, 1);
  const resumed = play(midTurn, [{ type: "tap_resume" }]).view;
  assert.equal(resumed.phase, "examiner_speaking");
  assert.equal(resumed.line, "Next question?");
  assert.equal(resumed.lineNo, 2);
  assert.equal(resumed.held, null);

  const closedMeanwhile = play(textTurn(), [{ type: "tap_done", text: "My answer." }, { type: "tap_pause" }, { type: "line_ready", line: "We stop here.", closed: true }]).view;
  assert.equal(closedMeanwhile.closed, false, "the round is not shown as over while it is paused");
  const closing = play(closedMeanwhile, [{ type: "tap_resume" }]).view;
  assert.equal(closing.phase, "closing");
  assert.equal(closing.line, "We stop here.");

  const failedMeanwhile = play(textTurn(), [{ type: "tap_done", text: "My answer." }, { type: "tap_pause" }, { type: "turn_failed" }, { type: "tap_resume" }]).view;
  assert.equal(failedMeanwhile.phase, "turn_failed");
  assert.equal(failedMeanwhile.held, "My answer.");
});

test("in a voice round silence is taken as stuck twice, and the third silence pauses the round instead", () => {
  let view = voiceTurn();
  const sent: unknown[] = [];
  for (let i = 0; i < SILENT_TURNS_BEFORE_PAUSE; i++) {
    const step = play(view, [{ type: "silence_timeout" }]);
    sent.push(...step.effects);
    view = play(step.view, [LINE, { type: "line_spoken" }]).view;
  }
  assert.deepEqual(sent, [
    { type: "respond", text: "", signals: {} },
    { type: "respond", text: "", signals: {} },
  ]);
  const third = play(view, [{ type: "silence_timeout" }]);
  assert.equal(third.view.phase, "paused");
  assert.equal(third.view.pausedBy, "silence");
  assert.deepEqual(third.effects, [], "no third empty turn goes out");
  const resumed = play(third.view, [{ type: "tap_resume" }]).view;
  assert.equal(resumed.phase, "listening");
  assert.equal(resumed.silentRun, 0);
});

test("Stuck and speech do not count toward the silence pause, and text has no silence clock", () => {
  let view = voiceTurn();
  for (let i = 0; i < 4; i++) view = play(view, [{ type: "tap_stuck" }, LINE, { type: "line_spoken" }]).view;
  assert.equal(view.silentRun, 0, "the learner chose those empty turns");
  view = play(view, [{ type: "silence_timeout" }, LINE, { type: "line_spoken" }, { type: "speech_start" }]).view;
  assert.equal(view.phase, "learner_speaking");
  assert.equal(view.silentRun, 0, "speaking ends a run of silence");
  assert.deepEqual(play(textTurn(), [{ type: "silence_timeout" }]).effects, []);
});

test("speaking over the examiner stops the voice and keeps the question; text cannot barge in", () => {
  const speaking = play(initialView("voice"), [{ type: "start" }, LINE]).view;
  const { view, effects } = play(speaking, [{ type: "barge_in" }]);
  assert.equal(view.phase, "learner_speaking");
  assert.equal(view.line, "What is your evidence?");
  assert.deepEqual(effects, [{ type: "stop_voice" }]);
  const text = play(initialView("text"), [{ type: "start" }, LINE]).view;
  assert.equal(play(text, [{ type: "barge_in" }]).view.phase, "examiner_speaking");
});

test("a lost connection holds a voice round and gives it back where it was", () => {
  const lost = play(voiceTurn(), [{ type: "speech_start" }, { type: "connection_lost" }]).view;
  assert.equal(lost.phase, "reconnecting");
  assert.equal(play(lost, [{ type: "connection_back" }]).view.phase, "learner_speaking");
  assert.equal(play(textTurn(), [{ type: "connection_lost" }]).view.phase, "listening", "a text round has no voice connection to lose");
});

test("a blocked microphone, a lost connection and a silence pause can all switch to text and keep the round", () => {
  const blocked = play(voiceTurn(), [{ type: "mic_denied" }]).view;
  assert.equal(blocked.phase, "mic_blocked");
  const text = play(blocked, [{ type: "switch_to_text" }]).view;
  assert.equal(text.input, "text");
  assert.equal(text.phase, "listening");
  assert.equal(text.line, "What is your evidence?", "the question is still the one on screen");

  const beforeFirstLine = play(initialView("voice"), [{ type: "start" }, { type: "mic_denied" }, { type: "switch_to_text" }]).view;
  assert.equal(beforeFirstLine.phase, "thinking", "the opening line is still on its way");
  assert.equal(play(beforeFirstLine, [LINE]).view.phase, "examiner_speaking");

  const paused = play(voiceTurn(), [{ type: "silence_timeout" }, LINE, { type: "line_spoken" }, { type: "silence_timeout" }, LINE, { type: "line_spoken" }, { type: "silence_timeout" }]).view;
  assert.equal(play(paused, [{ type: "switch_to_text" }]).view.phase, "listening");
});

test("events that do not belong to a state leave it as it is", () => {
  const idle = initialView("text");
  for (const event of [{ type: "tap_done", text: "x" }, { type: "tap_stuck" }, LINE, { type: "tap_pause" }, { type: "tap_send_again" }, { type: "tap_open_report" }] as RoundEvent[]) {
    assert.deepEqual(transition(idle, event), { view: idle, effect: null }, event.type);
  }
  const thinking = play(textTurn(), [{ type: "tap_done", text: "My answer." }]).view;
  assert.deepEqual(play(thinking, [{ type: "tap_done", text: "again" }, { type: "tap_stuck" }]).effects, [], "one turn at a time");
  for (const phase of ["idle", "report", "closing", "error"] as Phase[]) {
    const over = { ...voiceTurn(), phase };
    assert.deepEqual(transition(over, { type: "switch_to_text" }), { view: over, effect: null }, `switch_to_text in ${phase}`);
  }
  const report = play(textTurn(), [{ type: "tap_end" }]).view;
  assert.equal(play(report, [LINE]).view.line, "What is your evidence?", "a line that arrives after the round ended changes nothing");
});

test("a microphone refused at any point of a voice round blocks it, and what arrives meanwhile is there after switching to text", () => {
  const asked = play(initialView("voice"), [{ type: "start" }, LINE]).view;
  assert.equal(asked.phase, "examiner_speaking");
  assert.equal(play(asked, [{ type: "mic_denied" }]).view.phase, "mic_blocked", "the refusal can come while the examiner is speaking");
  assert.equal(play(textTurn(), [{ type: "mic_denied" }]).view.phase, "listening", "a text round has no microphone to refuse");

  // Refused before the first line: the line is not lost, and text starts on it.
  const blockedEarly = play(initialView("voice"), [{ type: "start" }, { type: "mic_denied" }, LINE]).view;
  assert.equal(blockedEarly.phase, "mic_blocked");
  const onText = play(blockedEarly, [{ type: "switch_to_text" }]).view;
  assert.equal(onText.phase, "examiner_speaking");
  assert.equal(onText.line, "What is your evidence?");
  assert.equal(play(onText, [{ type: "line_spoken" }]).view.phase, "listening");

  // Refused while a turn is with the harness: the turn's result is kept either way.
  const sent = play(voiceTurn(), [{ type: "speech_start" }, { type: "tap_done", text: "My answer." }, { type: "mic_denied" }]).view;
  assert.equal(sent.phase, "mic_blocked");
  assert.equal(play(sent, [{ type: "switch_to_text" }]).view.phase, "thinking", "the turn is still with the harness");
  const failed = play(sent, [{ type: "turn_failed" }, { type: "switch_to_text" }]).view;
  assert.equal(failed.phase, "turn_failed");
  assert.equal(failed.held, "My answer.");
  assert.equal(play(sent, [{ type: "give_up" }, { type: "switch_to_text" }]).view.phase, "error");

  // Refused while the round is paused. Silence that paused it is most often a microphone that was never allowed.
  const silent = play(voiceTurn(), [{ type: "silence_timeout" }, LINE, { type: "line_spoken" }, { type: "silence_timeout" }, LINE, { type: "line_spoken" }, { type: "silence_timeout" }]).view;
  assert.equal(silent.phase, "paused");
  const blockedWhilePaused = play(silent, [{ type: "mic_denied" }]).view;
  assert.equal(blockedWhilePaused.phase, "mic_blocked");
  assert.equal(blockedWhilePaused.pausedBy, null);
  assert.equal(play(blockedWhilePaused, [{ type: "switch_to_text" }]).view.phase, "listening");
  const byLearner = play(voiceTurn(), [{ type: "tap_pause" }, { type: "mic_denied" }]).view;
  assert.equal(byLearner.phase, "mic_blocked");
  assert.equal(byLearner.pausedBy, "learner", "the pause the learner chose is kept for when the microphone is back");
});

test("a microphone given again after it was refused takes the round back where it was, with what arrived meanwhile", () => {
  // Refused in the learner's turn: back to the turn.
  const blocked = play(voiceTurn(), [{ type: "speech_start" }, { type: "mic_denied" }]).view;
  assert.equal(play(blocked, [{ type: "mic_back" }]).view.phase, "learner_speaking");
  // Refused before the first line: the line that came meanwhile is put on screen and spoken.
  const early = play(initialView("voice"), [{ type: "start" }, { type: "mic_denied" }, LINE]).view;
  const back = play(early, [{ type: "mic_back" }]).view;
  assert.equal(back.phase, "examiner_speaking");
  assert.equal(back.line, "What is your evidence?");
  assert.equal(back.arrived, null);
  // A turn that failed while the microphone was blocked is still failed.
  const sent = play(voiceTurn(), [{ type: "speech_start" }, { type: "tap_done", text: "My answer." }, { type: "mic_denied" }, { type: "turn_failed" }]).view;
  assert.equal(play(sent, [{ type: "mic_back" }]).view.phase, "turn_failed");
  // Paused by the learner: paused again, with the line that came meanwhile still held, and only Resume goes on.
  const paused = play(voiceTurn(), [{ type: "speech_start" }, { type: "tap_done", text: "My answer." }, { type: "tap_pause" }, { type: "mic_denied" }, LINE]).view;
  const pausedAgain = play(paused, [{ type: "mic_back" }]).view;
  assert.equal(pausedAgain.phase, "paused", "a pause the learner chose is not ended by the microphone coming back");
  assert.equal(pausedAgain.pausedBy, "learner");
  assert.equal(pausedAgain.arrived?.line, "What is your evidence?", "the new line waits for Resume");
  const resumed = play(pausedAgain, [{ type: "tap_resume" }]).view;
  assert.equal(resumed.phase, "examiner_speaking");
  assert.equal(resumed.line, "What is your evidence?");
  // Paused by silence: the silence was most likely the microphone's, so the turn goes on and the count starts again.
  const silent = play(voiceTurn(), [{ type: "silence_timeout" }, LINE, { type: "line_spoken" }, { type: "silence_timeout" }, LINE, { type: "line_spoken" }, { type: "silence_timeout" }]).view;
  const backFromSilence = play(silent, [{ type: "mic_denied" }, { type: "mic_back" }]).view;
  assert.equal(backFromSilence.phase, "listening");
  assert.equal(backFromSilence.silentRun, 0, "the next silence is taken as the first, not as a third");
  // Only a blocked round takes it.
  for (const view of [voiceTurn(), play(voiceTurn(), [{ type: "tap_pause" }]).view, textTurn()]) {
    assert.deepEqual(transition(view, { type: "mic_back" }), { view, effect: null }, view.phase);
  }
});

test("a paused round stays paused when the connection drops: nothing starts it again but the learner", () => {
  const paused = play(voiceTurn(), [{ type: "tap_pause" }]).view;
  assert.deepEqual(transition(paused, { type: "connection_lost" }), { view: paused, effect: null });
});

test("an error that arrives while the connection is down is still an error after switching to text", () => {
  const down = play(voiceTurn(), [{ type: "speech_start" }, { type: "tap_done", text: "My answer." }, { type: "connection_lost" }, { type: "give_up" }]).view;
  assert.equal(down.phase, "reconnecting");
  assert.equal(play(down, [{ type: "switch_to_text" }]).view.phase, "error");
  assert.equal(play(down, [{ type: "connection_back" }]).view.phase, "error");
});

test("a round that is reconnecting or has its microphone blocked cannot be paused, only ended or switched", () => {
  const lost = play(voiceTurn(), [{ type: "connection_lost" }]).view;
  assert.deepEqual(transition(lost, { type: "tap_pause" }), { view: lost, effect: null });
  const blocked = play(voiceTurn(), [{ type: "mic_denied" }]).view;
  assert.deepEqual(transition(blocked, { type: "tap_pause" }), { view: blocked, effect: null });
  assert.deepEqual(transition(blocked, { type: "connection_lost" }), { view: blocked, effect: null });
});

test("every line the harness gives is counted, so the same words asked again are still a new line", () => {
  const first = play(initialView("text"), [{ type: "start" }, LINE, { type: "line_spoken" }]).view;
  assert.equal(first.lineNo, 1);
  const again = play(first, [{ type: "tap_done", text: "My answer." }, LINE]).view;
  assert.equal(again.line, first.line);
  assert.equal(again.lineNo, 2);
  const failed = play(first, [{ type: "tap_done", text: "My answer." }, { type: "turn_failed" }]).view;
  assert.equal(failed.lineNo, 1, "a failed turn brings no new line");
  assert.equal(play(first, [{ type: "tap_pause" }, { type: "tap_resume" }]).view.lineNo, 1);
});

// ── The voice stand-in (development only) ───────────────────────────────────

test("in the voice stand-in a typed key is speech: it starts the learner's turn, speaks over the examiner, or adds to what was heard", () => {
  const listening = voiceTurn();
  assert.deepEqual(heardKey(listening, "R", true, ""), { event: { type: "speech_start" }, heard: "R" });
  const speaking = play(listening, [{ type: "speech_start" }]).view;
  assert.deepEqual(heardKey(speaking, "e", true, "R"), { event: null, heard: "Re" });
  assert.deepEqual(heardKey(speaking, " ", true, "Re"), { event: null, heard: "Re " });
  assert.deepEqual(heardKey(speaking, "Backspace", true, "Re "), { event: null, heard: "Re" });
  assert.deepEqual(heardKey(speaking, "Enter", true, "Remote teams."), { event: { type: "tap_done", text: "Remote teams." }, heard: "Remote teams." });

  const examiner = play(initialView("voice"), [{ type: "start" }, LINE]).view;
  assert.deepEqual(heardKey(examiner, "W", true, ""), { event: { type: "barge_in" }, heard: "W" });

  // Nothing is heard with the microphone switched off, while a turn is being read, or in a text round.
  assert.deepEqual(heardKey(listening, "R", false, ""), { event: null, heard: "" });
  const thinking = play(speaking, [{ type: "tap_done", text: "Remote teams." }]).view;
  assert.deepEqual(heardKey(thinking, "x", true, ""), { event: null, heard: "" });
  assert.deepEqual(heardKey(thinking, "Enter", true, "x"), { event: null, heard: "x" });
  assert.deepEqual(heardKey(textTurn(), "R", true, ""), { event: null, heard: "" });
  assert.deepEqual(heardKey(listening, "Shift", true, ""), { event: null, heard: "" });
});

test("the voice stand-in takes longer over a longer line, and its clock counts up in minutes and seconds", () => {
  assert.ok(speakingMs("Why?") >= 1000, "a short line stays on screen long enough to be seen as spoken");
  assert.ok(speakingMs("What is one specific case, with a name or a number, that shows it?") > speakingMs("Why?"));
  assert.equal(clockText(0), "0:00");
  assert.equal(clockText(3400), "0:03");
  assert.equal(clockText(83000), "1:23");
});

// ── Rounds kept in the tab ───────────────────────────────────────────────────

test("a round the learner walked away from is kept, with the words that were on their way, and is pointed to until it is opened", async () => {
  const plan = standInPlan();
  plan.delayMs = 0;
  const cfg = defaultConfig({ maxTurns: 6, resilient: true });
  const session = new SparSession(new StandInBrain(plan, cfg.maxWords), cfg, MOTIONS[0] ?? "");
  session.open();
  await session.respond("I think remote teams share fewer new ideas.");
  const record = sessionRecord(session, { input: "text", startedAt: "2026-12-08T09:00:00.000Z", endedAt: "2026-12-08T09:05:00.000Z" });

  assert.equal(leftRound(), null);
  const finished = addRound(record);
  assert.equal(leftRound(), null, "a round that ended on its report is not pointed to");
  assert.equal(getRounds().at(-1)?.unsent, null);

  const left = addRound(record, { unsent: "Because they talk less.", left: true });
  assert.notEqual(left, finished);
  assert.equal(getRounds().at(-1)?.unsent, "Because they talk less.");
  assert.equal(leftRound()?.id, left);
  clearLeft();
  assert.equal(leftRound(), null);
  assert.equal(getRounds().at(-1)?.id, left, "the round itself stays in History");

  assert.equal(addRound(record, { unsent: "   " }) !== left && getRounds().at(-1)?.unsent, null, "a turn with no words is not words on their way");

  // A round that reached its closing line is finished. Walking away from its last screen does not make it a stopped round.
  for (const said of ["It costs less.", "It is cheaper to run.", "Because of rent.", "Rent is the largest cost.", "My claim is the same."]) await session.respond(said);
  assert.ok(session.done);
  const closed = sessionRecord(session, { input: "text", startedAt: "2026-12-08T09:00:00.000Z", endedAt: "2026-12-08T09:09:00.000Z" });
  addRound(closed, { left: true });
  assert.equal(leftRound(), null);
});

test("words count as sent and unread only while the harness has not taken the turn", () => {
  assert.equal(unsentWords("My answer.", 3, 3), "My answer.", "the turn failed or is still on its way");
  assert.equal(unsentWords("My answer.", 3, 4), null, "the harness took the turn after the screen stopped waiting for it");
  assert.equal(unsentWords("", 3, 3), null, "Stuck sends no words");
  assert.equal(unsentWords(null, 3, 3), null);
});

test("the turn a round is on is counted one way everywhere: one past the turns taken, never past the last", () => {
  assert.equal(turnNow(0, 6), 1);
  assert.equal(turnNow(3, 6), 4);
  assert.equal(turnNow(6, 6), 6);
});

// ── Wording that carries the reducer's numbers ───────────────────────────────

test("the two counts in what was left open are the reducer's: how many stuck turns move a question on, how many repeats are noted", async () => {
  const round = () => {
    const plan = standInPlan();
    plan.delayMs = 0;
    const cfg = defaultConfig({ maxTurns: 16, resilient: true });
    const session = new SparSession(new StandInBrain(plan, cfg.maxWords), cfg, MOTIONS[0] ?? "");
    session.open();
    return { plan, session };
  };

  const stuck = round();
  await stuck.session.respond("I think remote teams share fewer new ideas.");
  let stuckTurns = 0;
  while (!stuck.session.ledger.weakPoints.some((p) => p.kind === "unanswered")) {
    await stuck.session.respond("");
    stuckTurns += 1;
    assert.ok(stuckTurns < 12, "the reducer never recorded a question the learner could not answer");
  }
  assert.equal(stuckTurns, STUCK_TURNS_NOTED, "web/lib/copy.ts counts stuck turns differently from src/harness/reducer.ts");
  const unanswered = stuck.session.ledger.weakPoints.find((p) => p.kind === "unanswered");
  assert.ok(unanswered && weakLabel(unanswered).includes(`Stuck ${STUCK_TURNS_NOTED} turns in a row`));

  const circling = round();
  await circling.session.respond("I think remote teams share fewer new ideas.");
  let repeats = 0;
  while (!circling.session.ledger.weakPoints.some((p) => p.kind === "restated")) {
    circling.plan.reading = "claim_again";
    await circling.session.respond("Remote teams share fewer new ideas.");
    repeats += 1;
    assert.ok(repeats < 12, "the reducer never recorded a claim said again");
  }
  assert.equal(repeats, REPEATS_NOTED, "web/lib/copy.ts counts repeats differently from src/harness/reducer.ts");
  const restated = circling.session.ledger.weakPoints.find((p) => p.kind === "restated");
  assert.ok(restated && weakLabel(restated).includes(`${REPEATS_NOTED} turns in a row`));
});

// ── The stand-in brain ───────────────────────────────────────────────────────

const ledger = (over: Partial<Ledger> = {}): Ledger => ({ ...createLedger("Remote work makes teams less creative."), ...over });
const seen = (userText: string, l: Ledger = ledger(), recent: Exchange[] = []) => read({ ledger: l, userText, recent });
const withClaim = ledger({ thesis: "Remote teams share fewer ideas.", thesisHistory: [{ turn: 1, text: "Remote teams share fewer ideas.", from: "learner" }], state: "ASSUMPTION_DRILL" });

test("the stand-in reads a first full sentence as the claim, and a few words as no claim yet", () => {
  const first = seen("I think remote teams share fewer new ideas. That is my view.");
  assert.equal(first.stance, "states");
  assert.equal(first.thesis, "I think remote teams share fewer new ideas.");
  assert.equal(seen("Not sure yet").stance, "none");
  assert.equal(seen("It depends.").thesis, null);
});

test("the stand-in's word rules: stuck, asking for a view, changing the subject", () => {
  assert.equal(turnKind(seen("I don't know."), "ASSUMPTION_DRILL"), "stuck");
  assert.equal(turnKind(seen("What do you think about it?", withClaim), "ASSUMPTION_DRILL"), "asked_back");
  assert.equal(turnKind(seen("Let's talk about something else.", withClaim), "ASSUMPTION_DRILL"), "evaded");
});

test("the stand-in never decides by itself that a claim was only said again", () => {
  // The harness asks some fixed questions twice running, and one of them asks for the position again. The same
  // words twice can be the answer both times, and the stand-in cannot tell which question is on the table.
  const said = ["Remote teams share fewer ideas.", "Yes, I think so.", "It depends on the team.", "Yes.", "Yes . . ."];
  for (const text of said) {
    assert.equal(turnKind(seen(text, withClaim, [{ speaker: "learner", text }]), "ASSUMPTION_DRILL"), "answered", text);
  }
  // It is read that way only when the person at the dev panel says so.
  const forced = read({ ledger: withClaim, userText: "Remote teams share fewer ideas.", recent: [] }, "claim_again");
  assert.equal(turnKind(forced, "ASSUMPTION_DRILL"), "repeated");
});

test("the stand-in's microphone is off only for the question it was switched off on", () => {
  assert.equal(micIsOn(null, 1), true);
  assert.equal(micIsOn(1, 1), false);
  assert.equal(micIsOn(1, 2), true, "a new question brings it back on");
});

test("the stand-in does not take a hesitant opening or a passing word for a turn that did not answer", () => {
  // A learner who is not a native speaker often opens an answer this way. What follows is the answer.
  const hedged = seen("I am not sure, but in my team 3 of 5 new product ideas came from hallway talk.", withClaim);
  assert.equal(turnKind(hedged, "ASSUMPTION_DRILL"), "answered");
  assert.equal(hedged.support, "concrete");
  assert.equal(turnKind(seen("I don't know exactly, but people stop sharing rough ideas when every talk is a meeting.", withClaim), "ASSUMPTION_DRILL"), "answered");
  assert.equal(turnKind(seen("People still meet anyway, so the ideas come from those days.", withClaim), "ASSUMPTION_DRILL"), "answered");

  // Every one of these says something about the claim. The word rules are crude; they do not get to call that a dodge.
  const answers = [
    "I'm not sure, but 3 of 5.",
    "I'm not sure that is true.",
    "I can't say it is always true.",
    "I cannot say that every team suffers.",
    "I don't know any creative remote team.",
    "Pass rates fell at my school.",
    "Skip the commute and people talk less.",
    "No idea survives a video call.",
    "Anyway, my evidence is a 2021 study of 60,000 staff.",
    "Anyway, in my team 3 of 5 new ideas came from hallway talk.",
    "The real question is whether ideas are shared, and in my team 3 of 5 came from hallway talk.",
    "Speed matters too, but that is not the point of my claim: a 2021 study found fewer links between groups.",
    "Let's talk about my team: 3 of our 5 product ideas last year came from hallway talk.",
    "Let us talk about what creative means: I mean ideas that change the product.",
    "What would you say counts as creative? I would say new product ideas that ship.",
    "Do you agree that a 2021 study of 60,000 staff is evidence? I do.",
    // A reason given in plain words, with no number and no "my claim" in it, is still an answer.
    "Anyway, people talk less at home, so fewer rough ideas are heard.",
    "Anyway, because calls are planned and rough ideas are not.",
    "Anyway, yes.",
    "Anyway, offices cost too much.",
    "That is not the point. The point is that rough ideas need a listener.",
    "The real question is whether ideas are shared, and they are not shared at home.",
    "Let's talk about what creative means. It means new product ideas that ship.",
    // Words that only look like asking the examiner.
    "The manager will not tell me the answer on a call, so I guess.",
    "People ask 'what do you think' less often on calls, so fewer ideas are tested.",
    "Do you agree that teams differ, because small teams still talk every day.",
    // An answer that ends by asking is still an answer.
    "In my team 3 of 5 new ideas came from hallway talk. Do you agree?",
    "A 2021 study of 60,000 staff found fewer links between groups. What do you think?",
  ];
  for (const text of answers) assert.equal(turnKind(seen(text, withClaim), "ASSUMPTION_DRILL"), "answered", text);
  assert.equal(seen("Anyway, my evidence is a 2021 study of 60,000 staff.", withClaim).support, "concrete");

  for (const text of ["I'm not sure.", "I don't know what to say.", "I don’t know.", "I’m not sure", "No idea.", "Pass.", "I really do not know"]) {
    assert.equal(turnKind(seen(text, withClaim), "ASSUMPTION_DRILL"), "stuck", text);
  }
  assert.equal(seen("In my team 3 of 5 new ideas came from hallway talk. Do you agree?", withClaim).support, "concrete", "the evidence in the turn is not thrown away");

  // The rules fire only when the whole turn is the phrase. Anything else is for the dev panel to decide.
  for (const text of ["That is not the point.", "Anyway, let us talk about something else", "Next question, please.", "I'd rather not answer."]) {
    assert.equal(turnKind(seen(text, withClaim), "ASSUMPTION_DRILL"), "evaded", text);
  }
  for (const text of ["I am not sure. What do you think?", "Just tell me the answer.", "What do you think??", "What do you think? Do you agree?", "Do you agree"]) {
    assert.equal(turnKind(seen(text, withClaim), "ASSUMPTION_DRILL"), "asked_back", text);
  }
  assert.equal(seen("What do you think? Do you agree?").thesis, null, "a question handed back is not written down as the learner's claim");
});

test("where the word rules see nothing, the stand-in takes the turn as an answer", () => {
  for (const text of ["It costs less to run.", "People talk less when they are at home, so fewer plans change.", "No."]) {
    assert.equal(turnKind(seen(text, withClaim), "ASSUMPTION_DRILL"), "answered", text);
  }
});

test("the stand-in sees a number or a named source as specific evidence, and a definition as a definition", () => {
  assert.equal(seen("A 2021 study found fewer links between groups.", withClaim).support, "concrete");
  assert.equal(seen("In my team we stopped talking.", withClaim).support, "anecdote");
  assert.equal(seen("It just is.", withClaim).support, "none");
  const asked = ledger({ ...withClaim, lastMove: { kind: "probe_definition", term: "creative" } });
  assert.deepEqual(seen("I mean ideas that change the product.", asked).resolved_terms, [{ term: "creative", meaning: "I mean ideas that change the product." }]);
  assert.deepEqual(seen("Remote work is less creative and less efficient for most teams.").vague_terms, ["creative", "efficient"]);
});

test("the dev panel's reading overrides the word rules once", async () => {
  const plan = standInPlan();
  plan.delayMs = 0;
  plan.reading = "not_an_answer";
  const brain = new StandInBrain(plan, 25);
  const input = { ledger: withClaim, userText: "It costs less to run.", recent: [] };
  assert.equal((await brain.observe(input)).observation.addresses_question, "no");
  assert.equal(plan.reading, "auto");
  assert.equal((await brain.observe(input)).observation.addresses_question, "yes");
  assert.ok(read({ ...input, ledger: ledger({ ...withClaim, claims: [{ id: "c1", text: "x", turn: 1 }] }) }, "conflicts").contradiction);
});

test("a whole round runs on the stand-in, and every line it speaks passes the guards", async () => {
  const plan = standInPlan();
  plan.delayMs = 0;
  const cfg = defaultConfig({ maxTurns: 6, resilient: true });
  const session = new SparSession(new StandInBrain(plan, cfg.maxWords), cfg, MOTIONS[0] ?? "");
  session.open();
  const turns = ["I think remote teams are less creative because they talk less.", "", "I don't know.", "By creative I mean new product ideas.", "A 2021 study of 60,000 staff showed it.", "My position is the same as before."];
  for (const said of turns) await session.respond(said);
  assert.ok(session.done);
  for (const entry of session.log) assert.deepEqual(check(entry.final, entry.move, cfg.maxWords).violations, [], entry.final);
});

test("a dropped turn leaves the session as it was and goes through when sent again; unavailable does not", async () => {
  const plan = standInPlan();
  plan.delayMs = 0;
  const cfg = defaultConfig({ resilient: true });
  const session = new SparSession(new StandInBrain(plan, cfg.maxWords), cfg, MOTIONS[0] ?? "");
  session.open();
  plan.failOnce = true;
  await assert.rejects(session.respond("I think it hurts new teams most."), (error) => error instanceof StandInFailure && error.retryable);
  assert.equal(session.log.length, 1, "the failed turn changed nothing");
  await session.respond("I think it hurts new teams most.");
  assert.equal(session.ledger.counters.turn, 1);
  plan.unavailable = true;
  await assert.rejects(session.respond(""), (error) => error instanceof StandInFailure && !error.retryable, "a silent turn fails too");
  assert.equal(session.ledger.counters.turn, 1);
});

// ── Setup ────────────────────────────────────────────────────────────────────

test("a motion is one statement with no question mark", () => {
  for (const motion of MOTIONS) assert.equal(motionProblem(motion), null, motion);
  assert.equal(motionProblem("   "), "empty");
  assert.equal(motionProblem("Is remote work good?"), "question");
  assert.equal(motionProblem("Remote work is good. Discuss"), "many");
  assert.equal(motionProblem("Schools should start at 10 a.m. for teenagers"), "many", "known limit: an abbreviation with full stops reads as two sentences");
  assert.equal(motionProblem("Tax sugar"), null);
});

test("the round lengths on offer include the harness default and none is below the floor", () => {
  assert.ok(TURN_CHOICES.includes(defaultConfig().maxTurns));
  assert.ok(TURN_CHOICES.every((turns) => turns >= MIN_TURNS));
});

test("setup and Settings offer two and three turns alongside the existing lengths", () => {
  assert.equal(MIN_TURNS, 2);
  assert.deepEqual(TURN_CHOICES, [2, 3, 6, 8, 12, 16]);
});

test("a two-turn round opens, asks for the final synthesis, and closes in two learner turns", async () => {
  const plan = standInPlan();
  plan.delayMs = 0;
  const cfg = defaultConfig({ maxTurns: MIN_TURNS, resilient: true });
  const session = new SparSession(new StandInBrain(plan, cfg.maxWords), cfg, MOTIONS[0] ?? "");

  const opening = session.open();
  const synthesis = await session.respond("I think remote teams share fewer new ideas.");
  assert.equal(opening.move.kind, "open");
  assert.equal(synthesis.move.kind, "request_synthesis");
  assert.equal(session.done, false);

  const closing = await session.respond("Remote teams share fewer ideas because feedback is less frequent.");
  assert.equal(closing.move.kind, "close");
  assert.equal(session.ledger.counters.turn, 2);
  assert.equal(session.done, true);
  for (const entry of session.log) assert.deepEqual(check(entry.final, entry.move, cfg.maxWords).violations, [], entry.final);
});

test("the stand-in's voice level is silent outside the line, rises within each word and stays between 0 and 1", () => {
  const line = "What is one specific case that shows it?";
  const total = speakingMs(line);
  assert.equal(standInLevel(line, -1), 0);
  assert.equal(standInLevel(line, total), 0);
  assert.equal(standInLevel("", 100), 0);
  const levels = Array.from({ length: 200 }, (_, i) => standInLevel(line, (i / 200) * total));
  assert.ok(levels.every((level) => level >= 0 && level <= 1));
  assert.ok(Math.max(...levels) > 0.5, "the line is heard");
  assert.ok(levels.filter((level) => level === 0).length > 8, "there are gaps between words");
});

test("the orb's dots lie evenly on the sphere, each joined to its neighbours, and the same every time", () => {
  const points = spherePoints(120);
  assert.equal(points.length, 120);
  assert.deepEqual(points, spherePoints(120));
  for (const p of points) assert.ok(Math.abs(Math.hypot(p.x, p.y, p.z) - 1) < 1e-9);
  const edges = sphereEdges(points, 3);
  const keys = new Set(edges.map(([a, b]) => `${a}-${b}`));
  assert.equal(keys.size, edges.length, "no line is drawn twice");
  assert.ok(edges.every(([a, b]) => a < b));
  const joined = new Set(edges.flat());
  assert.equal(joined.size, 120, "every dot is joined to another");
});

test("the orb is drawn inside its radius, swells only with the level, and its level falls slower than it rises", () => {
  const point = { x: 0.6, y: 0.48, z: 0.64 };
  for (const angle of [0, 1, 2.5, 4]) {
    const dot = project(point, angle, 0.35, 10);
    assert.ok(Math.hypot(dot.x, dot.y) <= 10 + 1e-9);
    assert.ok(dot.near >= 0 && dot.near <= 1);
  }
  const points = spherePoints(120);
  for (const [i, p] of points.entries()) assert.equal(surfaceRadius(p, i * 97, 0, 0), 1, "a silent, inactive orb is at rest");
  const radii = points.flatMap((p) => [0, 400, 1300].map((ms) => surfaceRadius(p, ms, 1, 1)));
  assert.ok(radii.every((r) => r > 0.5 && r <= ORB_REACH), "the surface never leaves the square the orb is fitted to");
  assert.ok(Math.max(...radii) - Math.min(...radii) > 0.1, "at the loudest the surface visibly moves");
  const quiet = points.map((p) => surfaceRadius(p, 400, 0.2, 1));
  const loud = points.map((p) => surfaceRadius(p, 400, 1, 1));
  const spread = (rs: number[]) => Math.max(...rs) - Math.min(...rs);
  assert.ok(spread(loud) > spread(quiet), "a louder voice moves the surface more");
  // Neighbours move together, so the net ripples as one surface rather than as loose dots.
  const [a, b] = sphereEdges(points, 3)[0] ?? [0, 1];
  assert.ok(Math.abs(surfaceWave(points[a]!, 700) - surfaceWave(points[b]!, 700)) < 0.6);
  const up = easeLevel(0, 1, 50);
  const down = 1 - easeLevel(1, 0, 50);
  assert.ok(up > down, "it rises quicker than it falls");
  assert.equal(easeLevel(0.4, 0.4, 100), 0.4);
});

// ── Which examiner, and where the turns go ───────────────────────────────────

test("the screens name the examiner they have, and say turns leave the browser only with the model", () => {
  assert.equal(examinerNote("stand-in"), STAND_IN_NOTE);
  assert.equal(examinerNote("live"), LIVE_NOTE);
  assert.equal(whereTurnsGo("stand-in"), `${KEPT_HERE} ${SENT_NOWHERE}`);
  assert.equal(whereTurnsGo("live"), `${KEPT_HERE} ${SENT_LIVE} ${SENT_VOICE}`);
  // With the model, nothing may say that nothing is sent, and what is sent is named.
  assert.ok(!whereTurnsGo("live").includes(SENT_NOWHERE) && !LIVE_NOTE.includes("No model"));
  for (const part of ["Google's Gemini model", "the motion", "the examiner's notes", "the last few lines of the record"]) {
    assert.ok(SENT_LIVE.includes(part), `the line no longer says what each call carries: ${part}`);
  }
  // A voice round sends sound one way and the examiner's lines the other; both go to Google, and both are said.
  for (const part of ["what you say is sent to Google", "the examiner's lines are sent to Google"]) {
    assert.ok(SENT_VOICE.includes(part), `the voice line no longer says what a voice round sends: ${part}`);
  }
  // Said before the round starts: the learner's sound, and the examiner's lines, which can quote the learner.
  for (const part of ["What you say is sent to Google", "the examiner's lines are sent to Google"]) {
    assert.ok(VOICE_SENT.includes(part), `the voice input no longer says what a voice round sends: ${part}`);
  }
});

test("the lines about the examiner and where turns go are the copy guide's, word for word", () => {
  // docs/COPY_GUIDE.md, section 5: a line is added to the table first. A line that drifts from it is caught here.
  const guide = readFileSync(new URL("../docs/COPY_GUIDE.md", import.meta.url), "utf8");
  const voiceLines = [
    SENT_VOICE,
    VOICE_INPUT,
    TEXT_INPUT,
    VOICE_SENT,
    SILENCE_SETTING,
    VOICE_SETTING,
    NOT_PLAYED,
    NOTHING_HEARD,
    MIC_OFF,
    MIC_UNAVAILABLE,
    MIC_STILL_UNAVAILABLE,
    LINK_LOST,
    LINK_NOT_BACK,
    silenceNotice(4000),
  ];
  for (const line of [STAND_IN_NOTE, LIVE_NOTE, KEPT_HERE, SENT_NOWHERE, SENT_LIVE, ...voiceLines]) {
    assert.ok(guide.includes(line), `docs/COPY_GUIDE.md does not have this line as the screen says it: ${line}`);
  }
});

test("the silence allowance is said in the seconds the round will use, and the settings offer no less than the harness default", () => {
  assert.equal(silenceNotice(4000), "If you say nothing for 4 seconds, the examiner takes it as stuck.");
  assert.equal(silenceNotice(10_000), "If you say nothing for 10 seconds, the examiner takes it as stuck.");
  assert.equal(secondsText(1000), "1 second");
  const harness = defaultConfig().stuckSilenceMs;
  assert.equal(SILENCE_CHOICES[0], harness, "the first choice is the harness default");
  assert.ok(SILENCE_CHOICES.every((ms) => ms >= harness && ms % 1000 === 0), "a learner can give themselves longer, in whole seconds, never less");
});
