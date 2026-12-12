"use client";

import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ExaminerVoice } from "../../../src/harness/config.ts";
import type { VoiceFacts } from "../../components/live-view.tsx";

import { MIC_OFF, NOTHING_HEARD, NOT_PLAYED } from "../../lib/copy.ts";
import {
  END_OF_AUDIO,
  type HeardMessage,
  type Hearing,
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
} from "../../lib/hearing.ts";
import { easeLevel } from "../../lib/orb.ts";
import { Downsampler, HEARING_RATE, fromPcm16, loudness, toBase64, toPcm16 } from "../../lib/pcm.ts";
import type { LineVoice } from "../../lib/round-driver.ts";
import type { Phase, RoundEvent, RoundView } from "../../lib/round-machine.ts";
import { type NoteVoiceTiming, type TranscriptionStatus, transcriptionStatus } from "../../lib/voice-diagnostics.ts";
import { clockText, micIsOn } from "../../lib/voice-standin.ts";
import { MAX_SPOKEN_CHARS, type SpokenLine, VoiceCallFailure, requestKey, requestSpeech } from "../../lib/voice-wire.ts";

/**
 * The voice round in the browser (docs/DECISIONS.md D-010, D-026, D-029): the
 * microphone, the live transcription connection and the examiner's voice. It
 * feeds the round machine the same events the voice stand-in does, and runs
 * where the server was started to call the model (`npm run web:live`).
 *
 * - The examiner's line is read aloud on the server and played here as it
 *   came. The round driver has the line read before it is shown, and what is
 *   played is the line `lineToSpeak` finds on screen: the session's final
 *   line, word for word (D-005). A reading that fails is not asked for again
 *   when its line is shown.
 * - The learner is heard only in their turn. The microphone stays open for
 *   the round, so a turn starts without asking again, but its sound goes out
 *   only from the end of the examiner's line to Done, Stuck or silence. Each
 *   turn has its own connection, made with its own short-lived key.
 * - Audio waits in this tab's memory only until it is sent, and is not kept
 *   (docs/SECURITY_PRIVACY.md, section 3).
 *
 * What decides is in web/lib/hearing.ts, as pure functions, and what reaches
 * the harness is in web/lib/round-driver.ts.
 */

/** What the round's driver asks of the voice. */
export type VoiceDriver = LineVoice;

/** Sound goes out in pieces of this many samples: 100 ms at 16 kHz, as the Live API docs advise. */
const CHUNK = HEARING_RATE / 10;
/** The longest a line may take to be read aloud before it is shown without its voice. */
const READ_WAIT_MS = 20_000;
/** The longest a short-lived key may take to come from the server. */
const KEY_WAIT_MS = 10_000;
/** The longest a connection may take to open before it is taken as lost. */
const LINK_WAIT_MS = 8000;
/** The waits before each try while the connection is lost. After the last try the learner is told it could not be restored. */
const RETRY_MS = [1000, 2000, 4000, 8000, 8000];
/** How many lines' audio is kept for playing again after a pause. */
const KEPT_LINES = 3;
/** After its last sample a line counts as played this much later, even if the browser never says it ended. */
const PLAY_SLACK_MS = 3000;
/** The longest the browser may take to start playing before a line is shown without its voice. */
const START_PLAY_MS = 1000;

/** Takes the microphone's samples off the audio thread in blocks, about 43 ms at 48 kHz. */
const TAP = `
class SparqTap extends AudioWorkletProcessor {
  constructor() { super(); this.block = new Float32Array(2048); this.filled = 0; }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) {
      for (let i = 0; i < channel.length; i++) {
        this.block[this.filled++] = channel[i];
        if (this.filled === this.block.length) { this.port.postMessage(this.block); this.block = new Float32Array(2048); this.filled = 0; }
      }
    }
    return true;
  }
}
registerProcessor("sparq-tap", SparqTap);
`;

interface Mic {
  stream: MediaStream;
  nodes: AudioNode[];
}

/** Contexts that have the tap's module: a processor's name can be registered once in a context, and the microphone may be asked for again. */
const tapped = new WeakSet<AudioContext>();

/** Let go of a microphone: the browser stops showing it in use. */
function closeMic(mic: Mic): void {
  for (const track of mic.stream.getTracks()) track.stop();
  for (const node of mic.nodes) node.disconnect();
}

/**
 * Open the microphone and send its samples to `onSamples`. The sound is not
 * played back: the tap ends in a silent gain, which is only there so that the
 * browser keeps the graph running. Browsers without AudioWorklet get the older
 * ScriptProcessor, which does the same on the main thread. A microphone the
 * browser gave that cannot be used is let go before the failure is passed on.
 */
async function openMic(context: AudioContext, onSamples: (samples: Float32Array) => void, onEnded: () => void): Promise<Mic> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const nodes: AudioNode[] = [];
  try {
    const source = context.createMediaStreamSource(stream);
    nodes.push(source);
    const mute = context.createGain();
    mute.gain.value = 0;
    mute.connect(context.destination);
    nodes.push(mute);
    let tap: AudioNode;
    try {
      if (!tapped.has(context)) {
        const url = URL.createObjectURL(new Blob([TAP], { type: "text/javascript" }));
        try {
          await context.audioWorklet.addModule(url);
        } finally {
          URL.revokeObjectURL(url);
        }
        tapped.add(context);
      }
      const node = new AudioWorkletNode(context, "sparq-tap");
      node.port.onmessage = (event: MessageEvent<Float32Array>) => onSamples(event.data);
      tap = node;
    } catch {
      const node = context.createScriptProcessor(2048, 1, 1);
      node.onaudioprocess = (event) => onSamples(event.inputBuffer.getChannelData(0).slice());
      tap = node;
    }
    nodes.push(tap);
    source.connect(tap);
    tap.connect(mute);
    for (const track of stream.getAudioTracks()) track.addEventListener("ended", onEnded);
    return { stream, nodes };
  } catch (error) {
    closeMic({ stream, nodes });
    throw error;
  }
}

/** A message to Live and the number of microphone samples it carries. */
interface AudioPacket {
  message: string;
  samples: number;
}

/** One live transcription connection: open, set up, then audio in and transcription out. */
interface Link {
  /** When it could first hear, from performance.now(). Null until then. */
  openedAt: number | null;
  /** True once it has closed or failed, whoever closed it. */
  over: boolean;
  /** Settles when the connection can hear, or has failed first. It always settles: a connection that does not open in time has failed. */
  ready: Promise<boolean>;
  sentSamples: number;
  /** Sends a message, or keeps it until the connection is set up. Kept messages go in order. */
  send(packet: AudioPacket): void;
  close(): void;
}

function samplesSent(turn: { sentBefore: number; link: Link | null }): number {
  return turn.sentBefore + (turn.link?.sentSamples ?? 0);
}

function secondsSent(turn: { sentBefore: number; link: Link | null }): number {
  return Math.round(samplesSent(turn) / HEARING_RATE * 10) / 10;
}

/** A new connection, or why there is none: whether asking for a key again can help. */
type Opened = { link: Link; retryable?: undefined } | { link: null; retryable: boolean };

async function textOf(data: unknown): Promise<string> {
  if (typeof data === "string") return data;
  if (data instanceof Blob) return data.text();
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data);
  return "";
}

function openLink(key: string, onMessage: (heard: HeardMessage, link: Link) => void, onLost: (why: string, link: Link) => void): Link {
  const socket = new WebSocket(liveSocketUrl(key));
  const waiting: AudioPacket[] = [];
  let settle: (ok: boolean) => void = () => {};
  const finish = () => {
    clearTimeout(late);
    waiting.length = 0;
    settle(false);
  };
  const link: Link = {
    openedAt: null,
    over: false,
    ready: new Promise<boolean>((resolve) => {
      settle = resolve;
    }),
    sentSamples: 0,
    send(packet) {
      if (link.over || document.hidden) return;
      if (link.openedAt === null) waiting.push(packet);
      else if (socket.readyState === WebSocket.OPEN) {
        socket.send(packet.message);
        link.sentSamples += packet.samples;
      }
    },
    close() {
      if (link.over) return;
      link.over = true;
      finish();
      socket.close();
    },
  };
  const lost = (why: string) => {
    if (link.over) return;
    link.over = true;
    finish();
    onLost(why, link);
  };
  // A connection that does not open in time is a lost one, so nothing waits on it for good.
  const late = setTimeout(() => {
    if (link.openedAt !== null) return;
    lost("it did not open in time");
    socket.close();
  }, LINK_WAIT_MS);
  socket.onopen = () => socket.send(setupMessage());
  // Messages are read one after another, so a message that comes as a Blob is not overtaken by the next.
  let read = Promise.resolve();
  socket.onmessage = (event: MessageEvent) => {
    read = read
      .then(() => textOf(event.data))
      .then((text) => {
        if (link.over) return;
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          return;
        }
        const heard = readMessage(parsed);
        if (heard.ready && link.openedAt === null) {
          clearTimeout(late);
          link.openedAt = performance.now();
          for (const packet of waiting.splice(0)) link.send(packet);
          settle(true);
        }
        onMessage(heard, link);
      });
  };
  socket.onerror = () => lost("error");
  socket.onclose = (event: CloseEvent) => lost(`closed, code ${event.code}${event.reason ? `: ${event.reason}` : ""}`);
  return link;
}

/** Ask the server to read a line aloud: once more if the failure can pass, and never for longer than READ_WAIT_MS. Null when there is no sound. */
async function fetchSpeech(text: string, voice: ExaminerVoice): Promise<SpokenLine | null> {
  // The route would refuse it, and does not cut a line short: it is shown without its voice.
  if (text.length > MAX_SPOKEN_CHARS) {
    console.warn(`[voice] the line is longer than ${MAX_SPOKEN_CHARS} characters and is not read aloud`);
    return null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), READ_WAIT_MS);
  const send = (input: string, init: RequestInit) => fetch(input, { ...init, signal: controller.signal });
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        return await requestSpeech(text, voice, send);
      } catch (error) {
        const again = error instanceof VoiceCallFailure && error.retryable && attempt < 2 && !controller.signal.aborted;
        if (!again) {
          console.warn("[voice] the line was not read aloud");
          return null;
        }
      }
    }
  } finally {
    clearTimeout(timer);
  }
}

/** A short-lived key from the server, never waited on for longer than KEY_WAIT_MS. A key that did not come in time can be asked for again. */
async function fetchKey(): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), KEY_WAIT_MS);
  try {
    return await requestKey((input, init) => fetch(input, { ...init, signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

/** Whether the browser plays sound now: started if it was not, and given up on after START_PLAY_MS rather than waited on for good. */
async function canPlay(context: AudioContext): Promise<boolean> {
  // Asked each time: the state changes while the browser starts.
  const running = () => context.state === "running";
  if (running()) return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, START_PLAY_MS);
  });
  await Promise.race([context.resume().catch(() => undefined), late]);
  clearTimeout(timer);
  return running();
}

export function useVoice({
  on,
  view,
  dispatch,
  phaseNow,
  silenceMs,
  auto=false,
  voice,
  driverRef,
  noteVoiceTiming,
}: {
  /** True on a server that calls the model. Elsewhere a voice round is the stand-in's. */
  on: boolean;
  view: RoundView;
  dispatch: (event: RoundEvent) => void;
  /** Where the round machine is now, ahead of the render. */
  phaseNow: () => Phase;
  silenceMs: number;
  auto?:boolean;
  voice: ExaminerVoice;
  /** Where the round's driver finds this voice. */
  driverRef: RefObject<VoiceDriver | null>;
  noteVoiceTiming: NoteVoiceTiming;
}): {
  facts: VoiceFacts | undefined;
  /** The words of a turn the learner pressed Done on that has not gone to the examiner. Null when there are none. */
  pending: () => string | null;
  /** What was heard of the learner's turn under the line on screen and not sent. "" when nothing was. */
  draft: () => string;
} {
  const active = on && view.input === "voice" && view.phase !== "idle" && view.phase !== "report";
  const { phase, lineNo } = view;
  const learnersTurn = active && (phase === "listening" || phase === "learner_speaking");
  // The line to play: the question while the examiner has the floor, and the closing line. Nothing else is read aloud.
  const toSay = active ? lineToSpeak(view) : null;
  const sayText = toSay?.text ?? null;

  const [micOffAt, setMicOffAt] = useState<number | null>(null);
  const micOn = micIsOn(micOffAt, lineNo);
  const [clock, setClock] = useState(clockText(0));
  const [finishing, setFinishing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  const [askingMic, setAskingMic] = useState(false);
  const [micRefusals, setMicRefusals] = useState(0);
  const [transcription, setTranscription] = useState<TranscriptionStatus>("idle");

  // The latest of what the callbacks below read. They outlive the render they were made in.
  const now = useRef({ view, dispatch, silenceMs, voice, micOn });
  useEffect(() => {
    now.current = { view, dispatch, silenceMs, voice, micOn };
  });

  const context = useRef<AudioContext | null>(null);
  const mic = useRef<Mic | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const wave = useRef(new Float32Array(1024));
  const level = useRef({ learner: 0, examiner: 0, at: 0 });
  /** Moves on each time the voice is let go, so a microphone the browser gives afterwards is let go too. */
  const generation = useRef(0);

  // The learner's turn now being heard.
  const turn = useRef({
    id: 0,
    /** True from the start of the turn until it ends or is stopped. */
    live: false,
    hearing: startHearing() as Hearing,
    startedAt: 0,
    /** When this hearing of the turn began, in ms from the start of the turn: 0, or later when a turn with a Done and no speech is heard again on its clock. */
    listenFrom: 0,
    /** True when Done had been pressed on these words before a pause, a lost connection or the microphone stopped the turn. */
    offered: false,
    /** When Done was pressed, in ms from the start of the turn. Null before it is, and again once the turn is sent. */
    doneAt: null as number | null,
    /** When the microphone was last switched back on, in ms from the start of the turn. Quiet before it is not silence. */
    quietFrom: 0,
    forwarding: false,
    link: null as Link | null,
    /** What was said before this turn's connection was there to take it. */
    outbox: [] as AudioPacket[],
    down: null as Downsampler | null,
    gathered: new Float32Array(0),
    sentBefore: 0,
  });
  /** A connection opened while the examiner speaks, for the turn that follows. */
  const next = useRef<Promise<Link | null> | null>(null);
  /** A turn a pause, a lost connection or the microphone stopped, kept to be heard again under the same line. `done` if Done had been pressed. */
  const stopped = useRef<{ lineNo: number; hearing: Hearing; clockFrom: number; done: boolean; sent: number } | null>(null);
  /** The line whose voice could not be played, if the one on screen is. Its turn gets the time to read it. */
  const unplayed = useRef<{ lineNo: number; text: string } | null>(null);
  /** The last Done that can be timed to playback, tied to the following line. */
  const lastDone = useRef<{ lineNo: number; at: number } | null>(null);
  const prepared = useRef(new Map<string, Promise<SpokenLine | null>>());
  const sound = useRef<{ source: AudioBufferSourceNode; slack: ReturnType<typeof setTimeout> } | null>(null);

  const sendAudio = useCallback((message: string, samples = 0) => {
    const current = turn.current;
    const packet = { message, samples };
    if (current.link) current.link.send(packet);
    else current.outbox.push(packet);
  }, []);

  /** Turn the gathered samples into a 100 ms piece and send it; with `all`, send the rest too. */
  const flush = useCallback(
    (all: boolean) => {
      const current = turn.current;
      while (current.gathered.length >= CHUNK || (all && current.gathered.length > 0)) {
        const piece = current.gathered.subarray(0, CHUNK);
        current.gathered = current.gathered.slice(piece.length);
        sendAudio(audioMessage(toBase64(toPcm16(piece))), piece.length);
      }
    },
    [sendAudio],
  );

  const onSamples = useCallback(
    (samples: Float32Array) => {
      level.current.learner = loudness(samples);
      const current = turn.current;
      if (document.hidden || !current.forwarding || !now.current.micOn || current.down === null) return;
      const down = current.down.push(samples);
      const gathered = new Float32Array(current.gathered.length + down.length);
      gathered.set(current.gathered);
      gathered.set(down, current.gathered.length);
      current.gathered = gathered;
      flush(false);
    },
    [flush],
  );

  const onHeard = useCallback((heard: HeardMessage, link: Link) => {
    const current = turn.current;
    if (link !== current.link) return;
    const at = performance.now() - current.startedAt;
    const before = spoke(current.hearing);
    current.hearing = hear(current.hearing, heard, at);
    setTranscription(transcriptionStatus(current.live, link.openedAt !== null, current.hearing));
    if (!before && spoke(current.hearing)) {
      setNotice(null);
      if (now.current.view.phase === "listening") now.current.dispatch({ type: "speech_start" });
    }
  }, []);

  const lose = useCallback((why: string) => {
    console.warn("[voice] the hearing connection was lost");
    setTranscription("idle");
    const { phase: at } = now.current.view;
    if (at === "listening" || at === "learner_speaking") now.current.dispatch({ type: "connection_lost" });
  }, []);

  const onLinkLost = useCallback(
    (why: string, link: Link) => {
      if (link === turn.current.link) lose(why);
    },
    [lose],
  );

  /** A new connection: a key from the server, then the socket. When no key could be had, whether asking again can help. */
  const openFresh = useCallback(async (): Promise<Opened> => {
    try {
      return { link: openLink(await fetchKey(), onHeard, onLinkLost) };
    } catch (error) {
      console.warn("[voice] no key to hear with");
      return { link: null, retryable: !(error instanceof VoiceCallFailure) || error.retryable };
    }
  }, [onHeard, onLinkLost]);

  const closeNext = () => {
    const waiting = next.current;
    next.current = null;
    void waiting?.then((link) => link?.close());
  };

  const stopSound = useCallback(() => {
    const playingNow = sound.current;
    sound.current = null;
    setPlaying(false);
    if (!playingNow) return;
    clearTimeout(playingNow.slack);
    try {
      playingNow.source.stop();
    } catch {
      // It had already stopped.
    }
  }, []);

  /**
   * The audio of a line, read once and kept a while: a line said again after a pause is not read again, and a
   * reading that failed is not asked for again when its line is shown. `again` asks anew for a line whose reading
   * failed before: the same words asked as a new line.
   */
  const audioFor = useCallback((text: string, again = false): Promise<SpokenLine | null> => {
    const kept = prepared.current;
    const known = kept.get(text);
    if (known && !again) return known;
    const made = fetchSpeech(text, now.current.voice);
    kept.delete(text);
    kept.set(text, made);
    for (const old of kept.keys()) {
      if (kept.size <= KEPT_LINES) break;
      kept.delete(old);
    }
    return made;
  }, []);

  const driver = useMemo<VoiceDriver>(
    () => ({
      async connect() {
        const round = generation.current;
        try {
          // Made here, inside the learner's press of Start round or Try again, so the browser lets it play.
          const made = context.current ?? new AudioContext();
          context.current = made;
          void made.resume().catch(()=>undefined);
          if (typeof navigator.mediaDevices?.getUserMedia !== "function") return false;
          // A microphone from before, which ended or was refused, is let go first.
          if (mic.current) {
            closeMic(mic.current);
            mic.current = null;
          }
          const opened = await openMic(made, onSamples, () => now.current.dispatch({ type: "mic_denied" }));
          // The round ended, or the screen went, while the browser was asking: the microphone is let go at once.
          if (round !== generation.current || document.hidden) {
            closeMic(opened);
            return false;
          }
          // Only one microphone is ever held: one that another request opened meanwhile is let go.
          if (mic.current) closeMic(mic.current);
          for(const track of opened.stream.getTracks())track.enabled=false;
          mic.current = opened;
          if (analyser.current === null) {
            const meter = made.createAnalyser();
            meter.fftSize = wave.current.length;
            meter.connect(made.destination);
            analyser.current = meter;
          }
          return true;
        } catch (error) {
          console.warn("[voice] no microphone");
          return false;
        }
      },
      async prepare(line, lineNo) {
        const known = prepared.current.get(line);
        const failedBefore = known !== undefined && (await known) === null;
        const audio = await audioFor(line, failedBefore);
        if (audio === null) return;
        const spokenS = Math.round((audio.pcm.byteLength / 2 / audio.sampleRate) * 10) / 10;
        noteVoiceTiming(lineNo, known === undefined || failedBefore
          ? { spokenS, firstAudioMs: Math.round(audio.firstAudioMs), readingMs: Math.round(audio.totalMs) }
          : { spokenS });
      },
      stop: stopSound,
    }),
    [onSamples, audioFor, noteVoiceTiming, stopSound],
  );

  useEffect(() => {
    if (!on) return;
    driverRef.current = driver;
    return () => {
      if (driverRef.current === driver) driverRef.current = null;
    };
  }, [on, driver, driverRef]);

  /**
   * Try again, from the microphone notice: the microphone is asked for again, inside the learner's press. One request
   * at a time: a second press while the browser is asking would open a second microphone. A refusal is counted, so
   * that the screen can say so.
   */
  const asking = useRef(false);
  const retryMic = useCallback(() => {
    if (asking.current) return;
    asking.current = true;
    setAskingMic(true);
    void driver.connect().then((ok) => {
      asking.current = false;
      setAskingMic(false);
      if (ok) now.current.dispatch({ type: "mic_back" });
      else setMicRefusals((count) => count + 1);
    });
  }, [driver]);
  // Each time the microphone cannot be used, the count of refusals starts again.
  useEffect(() => {
    if (phase !== "mic_blocked") setMicRefusals(0);
  }, [phase]);

  /** Close the turn's connection and stop sending. What was not sent is dropped. */
  const endTurn = useCallback(() => {
    const current = turn.current;
    // The id moves on, so a connection still being opened for this turn is closed when it arrives.
    current.id += 1;
    current.live = false;
    current.forwarding = false;
    current.link?.close();
    current.link = null;
    current.outbox = [];
    current.gathered = new Float32Array(0);
    current.doneAt = null;
    setFinishing(false);
    setTranscription("idle");
  }, []);

  /**
   * Start hearing a turn: from what it heard before it was stopped, or from nothing; and a connection, the one opened
   * ahead if there is one. `keep` carries on a turn that is heard again: where its clock goes on from (`clockAgain`),
   * the sound already sent, and whether Done had been pressed on its words.
   */
  const beginTurn = useCallback(
    (from: Hearing, keep: { clockFrom?: number; sent?: number; offered?: boolean } = {}) => {
      const current = turn.current;
      const id = current.id + 1;
      const rate = context.current?.sampleRate ?? HEARING_RATE;
      const listenFrom = keep.clockFrom ?? 0;
      const startedAt = performance.now() - listenFrom;
      Object.assign(current, {
        id,
        live: true,
        hearing: from,
        startedAt,
        listenFrom,
        offered: keep.offered ?? false,
        doneAt: null,
        quietFrom: listenFrom,
        forwarding: true,
        link: null,
        outbox: [],
        down: new Downsampler(rate, HEARING_RATE),
        gathered: new Float32Array(0),
        sentBefore: keep.sent ?? 0,
      });
      setFinishing(false);
      setTranscription("connecting");
      // The clock goes on from where the turn's clock was: it only counts up.
      setClock(clockText(turnClock(from, listenFrom)));
      const ahead = next.current;
      next.current = null;
      void (async () => {
        let link = ahead ? await ahead : null;
        if (link === null || link.over) link = (await openFresh()).link;
        // The turn ended while the connection was on its way.
        if (turn.current.id !== id || document.hidden) {
          link?.close();
          return;
        }
        if (link === null || link.over) {
          lose("no connection could be opened");
          return;
        }
        current.link = link;
        setTranscription(transcriptionStatus(true, link.openedAt !== null, current.hearing));
        for (const packet of current.outbox.splice(0)) link.send(packet);
      })();
    },
    [openFresh, lose],
  );

  // The learner's turn: hear it from the end of the examiner's line to Done, Stuck or silence.
  useEffect(() => {
    if (!learnersTurn) return;
    // A turn stopped under this line is heard again from where it stopped. One stopped under another line is gone.
    const carried = stopped.current;
    stopped.current = null;
    if (carried !== null && carried.lineNo === lineNo) beginTurn(carried.hearing, { clockFrom: carried.clockFrom, sent: carried.sent, offered: carried.done });
    else beginTurn(startHearing());
    let submitted = false;
    const tick = setInterval(() => {
      const current = turn.current;
      const at = performance.now() - current.startedAt;
      const opened = current.link?.openedAt ?? null;
      const openedAt = opened === null ? null : opened - current.startedAt;
      // A connection that does not open is a lost one: from when this hearing began, and again from Done.
      if (openedAt === null && at - (current.doneAt ?? current.listenFrom) > LINK_WAIT_MS) {
        current.forwarding = false;
        lose("the connection did not open");
        return;
      }
      if (current.doneAt === null) {
        const { micOn: listening, silenceMs: allowed, view: shown } = now.current;
        // While the microphone is off nothing goes out, and the quiet is not counted (`silent` in web/lib/hearing.ts).
        if (!listening) current.quietFrom = at;
        setClock(clockText(turnClock(current.hearing, at)));
        const missed = unplayed.current;
        const allowance = silenceAllowance(allowed, missed !== null && missed.lineNo === lineNo ? missed.text : null);
        if (allowed>0 && shown.phase === "listening" && listening && silent(current.hearing, at, openedAt, allowance, current.quietFrom)) {
          current.forwarding = false;
          now.current.dispatch({ type: "silence_timeout" });
        }
        return;
      }
      if (openedAt === null || !settled(current.hearing, current.doneAt, at)) return;
      // Done, and the words are in. A turn with none goes on, and says so; one with words is sent.
      const words = heardWords(current.hearing);
      const elapsed = { transcriptionMs: Math.round(at - current.doneAt), heardS: secondsSent(current) };
      if (words === "") {
        lastDone.current = null;
        noteVoiceTiming(lineNo + 1, { ...elapsed, status: "no-words-heard" });
        const off = !now.current.micOn;
        // Heard again on a new connection, as the same turn, its clock going on from Done. Silence no longer ends it
        // (`silent`): the learner pressed Done because they spoke, and one who spoke too softly to be heard is not
        // taken as stuck. Only Stuck sends this turn empty.
        const again = heardAgain(current.hearing, current.doneAt);
        const keep = { clockFrom: clockAgain(current.hearing, current.doneAt), sent: samplesSent(current) };
        endTurn();
        beginTurn(again, keep);
        setNotice(off ? MIC_OFF : NOTHING_HEARD);
        return;
      }
      noteVoiceTiming(lineNo + 1, elapsed);
      const signals = turnSignals(current.hearing, current.doneAt);
      current.doneAt = null;
      submitted = true;
      now.current.dispatch({ type: "tap_done", text: words, signals });
    }, 100);
    return () => {
      clearInterval(tick);
      const current = turn.current;
      const after = phaseNow();
      // Also count the samples sent on turns that ended with Stuck or silence.
      if (after === "thinking") {
        const pressedDone = lastDone.current?.lineNo === lineNo + 1;
        noteVoiceTiming(lineNo + 1, pressedDone ? { heardS: secondsSent(current) } : { heardS: secondsSent(current), transcriptionMs: null });
      }
      // A pause, a lost connection or the microphone stops the turn without ending it. No sound goes out meanwhile,
      // and what was heard is kept, so that the learner does not say it again and the turn is not sent without it.
      // The repeat button keeps a partial reply. A standalone spoken request for a repeat was
      // already submitted, so it must not become the beginning of the learner's next answer.
      const replay = after === "examiner_speaking" && !submitted;
      if (replay || after === "paused" || after === "reconnecting" || after === "mic_blocked") {
        // Stopped after Done, the learner had stopped speaking when they pressed it.
        if (current.doneAt !== null) lastDone.current = null;
        const stoppedAt = current.doneAt ?? performance.now() - current.startedAt;
        stopped.current = {
          lineNo,
          hearing: heardAgain(current.hearing, stoppedAt),
          clockFrom: clockAgain(current.hearing, stoppedAt),
          done: current.doneAt !== null || current.offered,
          sent: samplesSent(current),
        };
      }
      endTurn();
    };
  }, [learnersTurn, lineNo, beginTurn, endTurn, lose, noteVoiceTiming, phaseNow]);

  // A notice belongs to the line it came with, and to the turn as it was: a stop takes it down, and it does not come back,
  // or get read out again, when the round goes on.
  useEffect(() => setNotice(null), [lineNo]);
  useEffect(() => {
    if (phase === "paused" || phase === "reconnecting" || phase === "mic_blocked") setNotice(null);
  }, [phase]);

  /** Done: stop sending, send what is left, and ask for the last words to be written down now. */
  const onDone = useCallback(() => {
    const current = turn.current;
    const at = now.current.view.phase;
    if ((at !== "listening" && at !== "learner_speaking") || current.doneAt !== null) return;
    const pressedAt = performance.now();
    const nextLine = now.current.view.lineNo + 1;
    lastDone.current = { lineNo: nextLine, at: pressedAt };
    current.doneAt = pressedAt - current.startedAt;
    current.hearing = pressedDone(current.hearing, current.doneAt);
    current.forwarding = false;
    flush(true);
    noteVoiceTiming(nextLine, { status: "waiting-for-transcription", transcriptionMs: null, heardS: secondsSent(current) });
    sendAudio(END_OF_AUDIO);
    setNotice(null);
    setFinishing(true);
  }, [flush, noteVoiceTiming, sendAudio]);

  // The examiner's line: played when it is the examiner's turn, the closing line too. A connection is opened meanwhile for the turn that follows.
  useEffect(() => {
    if (sayText === null) return;
    const text = sayText;
    const closing = phase === "closing";
    let cancelled = false;
    if (!closing) {
      closeNext();
      next.current = openFresh().then((opened) => opened.link);
    }
    const spoken = () => {
      if (!cancelled && !closing) now.current.dispatch({ type: "line_spoken" });
    };
    // The words are on screen without their voice. The turn that follows gets the time to read them.
    const notPlayed = () => {
      unplayed.current = { lineNo, text };
      noteVoiceTiming(lineNo, { status: "audio-unavailable" });
      setNotice(NOT_PLAYED);
      spoken();
    };
    void (async () => {
      const alreadyPrepared = prepared.current.has(text);
      const requestedAt = performance.now();
      const audio = await audioFor(text);
      const made = context.current;
      const meter = analyser.current;
      if (cancelled) return;
      if (!alreadyPrepared) {
        // A microphone restored after its initial refusal has no preparation from the round driver.
        noteVoiceTiming(lineNo, {
          audioMs: Math.round(performance.now() - requestedAt),
          firstAudioMs: audio === null ? null : Math.round(audio.firstAudioMs),
          readingMs: audio === null ? null : Math.round(audio.totalMs),
        });
      }
      if (audio === null || made === null || meter === null) {
        notPlayed();
        return;
      }
      const ready = await canPlay(made);
      if (cancelled) return;
      if (!ready) {
        console.warn("[voice] the browser did not start playing the line");
        notPlayed();
        return;
      }
      const samples = fromPcm16(audio.pcm);
      const buffer = made.createBuffer(1, Math.max(1, samples.length), audio.sampleRate);
      buffer.copyToChannel(samples, 0);
      const source = made.createBufferSource();
      source.buffer = buffer;
      source.connect(meter);
      const ended = () => {
        const playingNow = sound.current;
        if (playingNow === null || playingNow.source !== source) return;
        clearTimeout(playingNow.slack);
        sound.current = null;
        // Taken as played, so whatever the browser still holds of it is stopped: it must not sound into the learner's turn.
        try {
          source.stop();
        } catch {
          // It had already stopped.
        }
        source.disconnect();
        setPlaying(false);
        spoken();
      };
      source.onended = ended;
      // A browser that never says the line ended must not hold the round.
      const slack = setTimeout(ended, buffer.duration * 1000 + PLAY_SLACK_MS);
      sound.current = { source, slack };
      try {
        source.start();
      } catch {
        stopSound();
        source.disconnect();
        console.warn("[voice] the browser did not start playing the line");
        notPlayed();
        return;
      }
      setPlaying(true);
      const before = lastDone.current;
      const waitMs = before?.lineNo === lineNo ? Math.round(performance.now() - before.at) : null;
      if (before?.lineNo === lineNo) lastDone.current = null;
      noteVoiceTiming(lineNo, {
        status: "playback-started",
        waitMs,
        spokenS: Math.round(buffer.duration * 10) / 10,
      });
      console.info(
        `[voice] line ${lineNo}: playback started${waitMs === null ? "" : ` ${waitMs} ms from Done`}`,
      );
    })();
    return () => {
      cancelled = true;
      stopSound();
    };
  }, [sayText, phase, lineNo, audioFor, noteVoiceTiming, openFresh, stopSound]);

  // While the connection is lost, try again, waiting longer each time, until it is back or the round moves on. A key
  // the server cannot make is not asked for again, and after the last try the learner is told; Try again starts over.
  useEffect(() => {
    if (!active || phase !== "reconnecting" || gaveUp) return;
    let cancelled = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const attempt = async () => {
      const opened = await openFresh();
      const ok = opened.link !== null && (await opened.link.ready);
      if (cancelled) {
        opened.link?.close();
        return;
      }
      if (ok && opened.link !== null) {
        closeNext();
        next.current = Promise.resolve(opened.link);
        now.current.dispatch({ type: "connection_back" });
        return;
      }
      opened.link?.close();
      tries += 1;
      const hopeless = opened.link === null && !opened.retryable;
      if (hopeless || tries >= RETRY_MS.length) {
        setGaveUp(true);
        return;
      }
      timer = setTimeout(attempt, RETRY_MS[tries]);
    };
    timer = setTimeout(attempt, RETRY_MS[0]);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, phase, gaveUp, openFresh]);
  // Each loss of the connection gets its own tries.
  useEffect(() => {
    if (phase !== "reconnecting") setGaveUp(false);
  }, [phase]);
  const retryLink = useCallback(() => setGaveUp(false), []);

  // Stop immediately even if rendering is deferred while the tab is hidden.
  useEffect(()=>{
    if(!active)return;
    const suspend=()=>{
      if(!document.hidden)return;
      turn.current.forwarding=false;
      turn.current.outbox=[];
      turn.current.gathered=new Float32Array(0);
      turn.current.link?.close();
      closeNext();
      stopSound();
      for(const track of mic.current?.stream.getTracks()??[])track.enabled=false;
      now.current.dispatch({type:"background"});
    };
    document.addEventListener("visibilitychange",suspend);
    suspend();
    return ()=>document.removeEventListener("visibilitychange",suspend);
  },[active,stopSound]);
  useEffect(()=>{
    for(const track of mic.current?.stream.getTracks()??[])track.enabled=learnersTurn && micOn && !document.hidden;
  },[learnersTurn,micOn,phase,lineNo]);
  useEffect(()=>{
    if(!auto||view.manualOnly||!learnersTurn||!micOn||finishing)return;
    const timer=setInterval(()=>{
      const t=turn.current;
      const h=t.hearing;
      if(!document.hidden && t.live && h.lastAt!==null && h.endedAt!==null && h.endedAt>=h.lastAt &&
        !h.interim && h.speakingSince===null && performance.now()-t.startedAt-h.endedAt>=3000)onDone();
    },200);
    return ()=>clearInterval(timer);
  },[auto,view.manualOnly,learnersTurn,micOn,finishing,onDone]);

  // The round has closed or stopped: nothing more is heard, so the microphone is let go. The closing line still plays.
  useEffect(() => {
    if (!active || (phase !== "closing" && phase !== "error")) return;
    if (mic.current) closeMic(mic.current);
    mic.current = null;
  }, [active, phase]);

  // The round is over, or went on in text: let go of the microphone, the connections and the sound.
  const release = useCallback(() => {
    generation.current += 1;
    endTurn();
    closeNext();
    stopSound();
    stopped.current = null;
    unplayed.current = null;
    if (mic.current) closeMic(mic.current);
    mic.current = null;
    analyser.current = null;
    void context.current?.close().catch(() => undefined);
    context.current = null;
    prepared.current.clear();
  }, [endTurn, stopSound]);
  useEffect(() => {
    if (!active && context.current !== null && view.phase !== "idle") release();
  }, [active, view.phase, release]);
  useEffect(() => release, [release]);

  const examinerLevel = useCallback(() => {
    const meter = analyser.current;
    const levels = level.current;
    const at = performance.now();
    let target = 0;
    if (meter && sound.current) {
      meter.getFloatTimeDomainData(wave.current);
      target = loudness(wave.current);
    }
    levels.examiner = easeLevel(levels.examiner, target, at - levels.at);
    levels.at = at;
    return levels.examiner;
  }, []);
  const learnerLevel = useCallback(() => (now.current.micOn ? level.current.learner : 0), []);
  const onMic = useCallback(() => {
    // Switched back on: the notice that said it was off is no longer true.
    if (!now.current.micOn) setNotice((shown) => (shown === MIC_OFF ? null : shown));
    setMicOffAt((at) => (at === now.current.view.lineNo ? null : now.current.view.lineNo));
  }, []);

  const draft = useCallback((): string => {
    const current = turn.current;
    if (current.live) return heardWords(current.hearing);
    const carried = stopped.current;
    return carried !== null && carried.lineNo === now.current.view.lineNo ? heardWords(carried.hearing) : "";
  }, []);
  const pending = useCallback((): string | null => {
    const current = turn.current;
    const carried = stopped.current;
    let words = "";
    if (current.live && (current.doneAt !== null || current.offered)) words = heardWords(current.hearing);
    else if (carried !== null && carried.done && carried.lineNo === now.current.view.lineNo) words = heardWords(carried.hearing);
    return words === "" ? null : words;
  }, []);

  if (!on || view.input !== "voice") return { facts: undefined, pending, draft };
  return {
    facts: {
      micOn,
      clock,
      onMic,
      examinerLevel,
      learnerLevel,
      transcription: learnersTurn && micOn ? transcription : "idle",
      onDone,
      finishing,
      notice,
      speaking: playing,
      retryMic,
      askingMic,
      micRefusals,
      gaveUp: gaveUp && phase === "reconnecting",
      retryLink,
    },
    pending,
    draft,
  };
}
