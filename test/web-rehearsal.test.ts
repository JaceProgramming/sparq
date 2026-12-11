import assert from "node:assert/strict";
import { test } from "node:test";
import { beginRehearsalRecording, type RehearsalInput, type RehearsalRecordingUpdate } from "../web/lib/rehearsal-recording.ts";

function fakeMic() {
  const counts = { started: 0, stopped: 0, released: 0 };
  let events: Parameters<RehearsalInput["start"]>[0] | undefined;
  return {
    counts,
    input: {
      start(next) {
        counts.started += 1;
        events = next;
      },
      stop() { counts.stopped += 1; },
      release() { counts.released += 1; },
    } satisfies RehearsalInput,
    chunk(words: string) { events?.data(new Blob([words], { type: "audio/webm" })); },
    done() { events?.end(); },
    fail() { events?.error(); },
  };
}

test("an explicitly stopped rehearsal delivers its final local clip and releases the microphone", async () => {
  const mic = fakeMic();
  const updates: RehearsalRecordingUpdate[] = [];
  const recording = beginRehearsalRecording(async () => mic.input, (update) => updates.push(update));
  await Promise.resolve();
  mic.chunk("first ");
  recording.stop();
  recording.stop();
  mic.chunk("last");
  mic.done();
  recording.dispose();

  assert.deepEqual(updates.map(({ kind }) => kind), ["requesting", "recording", "finishing", "recorded"]);
  assert.deepEqual(mic.counts, { started: 1, stopped: 1, released: 1 });
  const clip = updates.at(-1);
  assert.ok(clip?.kind === "recorded");
  assert.equal(clip.audio.type, "audio/webm");
  assert.equal(await clip.audio.text(), "first last");
});

test("cancelling a permission request releases a microphone that arrives later without starting a recorder", async () => {
  const mic = fakeMic();
  const updates: RehearsalRecordingUpdate[] = [];
  const access = new Promise<RehearsalInput>((resolve) => { queueMicrotask(() => resolve(mic.input)); });
  const recording = beginRehearsalRecording(() => access, (update) => updates.push(update));
  recording.dispose();
  await access;

  assert.deepEqual(updates.map(({ kind }) => kind), ["requesting"]);
  assert.deepEqual(mic.counts, { started: 0, stopped: 0, released: 1 });
});

test("a rehearsal stops at its limit and ignores late events after disposal", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const mic = fakeMic();
  const updates: RehearsalRecordingUpdate[] = [];
  const recording = beginRehearsalRecording(async () => mic.input, (update) => updates.push(update), 100);
  await Promise.resolve();
  context.mock.timers.tick(99);
  assert.equal(mic.counts.stopped, 0);
  context.mock.timers.tick(1);
  recording.dispose();
  mic.chunk("late audio");
  mic.done();

  assert.deepEqual(updates.map(({ kind }) => kind), ["requesting", "recording", "finishing"]);
  assert.deepEqual(mic.counts, { started: 1, stopped: 1, released: 1 });
});

test("a recorder failure releases the microphone and cannot return a clip afterwards", async () => {
  const mic = fakeMic();
  const updates: RehearsalRecordingUpdate[] = [];
  beginRehearsalRecording(async () => mic.input, (update) => updates.push(update));
  await Promise.resolve();
  mic.fail();
  mic.chunk("partial audio");
  mic.done();

  assert.deepEqual(updates.map(({ kind }) => kind), ["requesting", "recording", "failed"]);
  assert.equal(mic.counts.released, 1);
});
