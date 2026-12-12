import assert from "node:assert/strict";
import test from "node:test";
import { FINAL_WAIT_MS, hear, heardAgain, heardWords, settled, startHearing, turnSignals } from "../web/lib/hearing.ts";
import { initialView, transition, type RoundEvent, type RoundView } from "../web/lib/round-machine.ts";
import { localDictation } from "../web/lib/local-dictation.ts";

function play(view: RoundView, ...events: RoundEvent[]) {
  return events.reduce((current, event) => transition(current, event).view, view);
}

const question = { type: "line_ready", line: "What would you recommend?", closed: false } as const;
const listen = [question, { type: "line_spoken" }] as const;

test("silence and automatic submission cannot spend the talk or either audience question", () => {
  for (const mode of ["Speech", "Level Test"] as const) {
    let view = play(initialView("voice", mode), { type: "start" }, ...listen);
    for (let n = 1; n <= (mode === "Speech" ? 3 : 6); n++) {
      assert.equal(view.lineNo, n);
      assert.deepEqual(transition(view, { type: "silence_timeout" }), { view, effect: null });
      assert.deepEqual(transition(view, { type: "long_pause", text: "I would" }), { view, effect: null });
      view = play(view, { type: "tap_done", text: "I would open a library." }, ...listen);
    }
  }
  const conversation = play(initialView("voice", "Conversation"), { type: "start" }, ...listen);
  assert.equal(transition(conversation, { type: "silence_timeout" }).effect?.type, "respond");
});

test("asking again preserves a draft and the task, while skipping alone discards it and spends a turn", () => {
  for (const input of ["text", "voice"] as const) {
    const started = play(initialView(input, "Speech"), { type: "start" }, ...listen);
    const speaking = input === "voice" ? play(started, { type: "speech_start" }) : started;
    const repeat = transition(speaking, { type: "replay" });
    assert.equal(repeat.effect, null);
    assert.equal(repeat.view.lineNo, 1);
    assert.equal(repeat.view.line, speaking.line);
    assert.equal(repeat.view.repeats, 1);
    const back = play(repeat.view, { type: "line_spoken" });
    assert.equal(back.phase, speaking.phase);
    const sent = transition(back, { type: "tap_done", text: "A small library." });
    assert.deepEqual(sent.effect, { type: "respond", text: "A small library.", signals: { assisted: true } });
    const next = play(sent.view, ...listen);
    assert.equal(next.repeats, 0);
    assert.equal(next.assisted, false);
    assert.deepEqual(transition(next, { type: "tap_stuck" }).effect, { type: "respond", text: "", signals: {} });
  }
});

test("a background interruption is distinct from a request for thinking time or a repeat", () => {
  const asking = play(initialView("voice", "Level Test"), { type: "start" }, ...listen);
  const back = play(asking, { type: "background" }, { type: "background" }, { type: "tap_resume" });
  assert.equal(back.assisted, false);
  assert.equal(back.phase, "listening");
  assert.equal(play(back, { type: "tap_pause" }, { type: "tap_resume" }).assisted, true);
  assert.equal(play(back, { type: "repeat_task" }, { type: "line_spoken" }).assisted, true);
  assert.equal(play(back, { type: "replay" }, { type: "background" }, { type: "tap_resume" }).assisted, true);
  const waiting = play(asking, { type: "tap_done", text: "My plan." }, { type: "tap_pause" });
  assert.equal(play(waiting, question, { type: "tap_resume" }).assisted, false);
});

test("an unfinished transcript stays marked through interruptions and retry without losing words", () => {
  const guess = hear(startHearing(), { interim: "Lower prices" }, 200);
  assert.equal(settled(guess, 300, 300 + FINAL_WAIT_MS), true);
  assert.equal(turnSignals(guess, 300).transcriptUncertain, true);
  assert.equal(turnSignals(hear(guess, { final: "Lower prices." }, 250), 300).transcriptUncertain, undefined);
  const interrupted = heardAgain(heardAgain(guess, 300), 20);
  const more = hear(interrupted, { final: "could reduce costs." }, 800);
  assert.equal(heardWords(more), "Lower prices could reduce costs.");
  const signals = turnSignals(more, 1000);
  assert.equal(signals.transcriptUncertain, true);
  const v = play(initialView("voice"), { type: "start" }, ...listen, { type: "tap_done", text: heardWords(more), signals }, { type: "turn_failed" });
  const resent = transition(v, { type: "tap_send_again" });
  assert.deepEqual(resent.effect, { type: "respond", text: heardWords(more), signals });
  const speaking = hear(hear(startHearing(), { final: "Lower prices" }, 100), { speechStart: true }, 200);
  assert.equal(turnSignals(speaking, 300).transcriptUncertain, true);
  assert.equal(turnSignals(hear(speaking, { speechEnd: true }, 250), 300).transcriptUncertain, undefined);
});

class FakeRecognition {
  static support = "available";
  static started = 0;
  static instance: FakeRecognition;
  static async available(options: object) {
    assert.deepEqual(options, { langs: ["en-US"], quality: "dictation", processLocally: true });
    return this.support;
  }
  static install() { throw new Error("Do not install anything"); }
  processLocally = false;
  lang = "";
  continuous = false;
  interimResults = true;
  onstart: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onend: (() => void) | null = null;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null = null;
  aborted = false;
  start() {
    assert.equal(this.processLocally, true);
    assert.equal(this.lang, "en-US");
    assert.equal(this.interimResults, false);
    FakeRecognition.started++;
    FakeRecognition.instance = this;
  }
  abort() { this.aborted = true; }
  stop() { this.onend?.(); }
}

test("dictation is opt-in and fails closed without an installed on-device English recognizer", async () => {
  for (const status of ["unavailable", "downloadable", "downloading", "unexpected"]) {
    FakeRecognition.support = status;
    assert.equal(await localDictation(FakeRecognition), null);
  }
  FakeRecognition.support = "available";
  assert.equal(await localDictation(undefined), null);
  class MissingLocal extends FakeRecognition {
    constructor() { super(); Reflect.deleteProperty(this, "processLocally"); }
  }
  assert.equal(await localDictation(MissingLocal), null);
  class RemoteOnly extends FakeRecognition {
    constructor() { super(); Object.defineProperty(this, "processLocally", { get: () => false, set: () => {} }); }
  }
  assert.equal(await localDictation(RemoteOnly), null);
  class Blocked extends FakeRecognition {
    static async available(): Promise<string> { throw new Error("blocked"); }
  }
  assert.equal(await localDictation(Blocked), null);
  const available = await localDictation(FakeRecognition);
  assert.ok(available);
  assert.equal(FakeRecognition.started, 0);
});

test("local dictation appends final text once and ignores late results after it is stopped or cancelled", async () => {
  const start = await localDictation(FakeRecognition);
  assert.ok(start);
  let answer = "My draft.";
  const states: string[] = [];
  const begin = () => start(answer, (next) => { answer = next; }, (state) => states.push(state));
  const session = begin();
  const rec = FakeRecognition.instance;
  rec.onstart?.();
  const result = { isFinal: true, 0: { transcript: "One idea." } };
  const late = rec.onresult!;
  late({ resultIndex: 0, results: [{ ...result, isFinal: false }] });
  assert.equal(answer, "My draft.");
  late({ resultIndex: 0, results: [result] });
  late({ resultIndex: 0, results: [result] });
  assert.equal(answer, "My draft. One idea.");
  session.stop();
  assert.equal(states.at(-1), "ready");
  late({ resultIndex: 1, results: [result, result] });
  assert.equal(answer, "My draft. One idea.");
  const next = begin();
  const another = FakeRecognition.instance;
  const stale = another.onresult!;
  next.cancel();
  assert.equal(another.aborted, true);
  stale({ resultIndex: 0, results: [result] });
  assert.equal(answer, "My draft. One idea.");
});
