/**
 * Sound as numbers, for the voice round: the microphone's samples made into
 * what the transcription model takes (16-bit mono PCM at 16 kHz), the speech
 * model's PCM made into samples to play, and how loud a stretch of either is.
 * Pure: no audio device, no network. The browser and the server both load it.
 */

/** What the live transcription model takes: 16-bit little-endian mono PCM at this rate. */
export const HEARING_RATE = 16_000;
export const HEARING_MIME = `audio/pcm;rate=${HEARING_RATE}`;

/**
 * Lowers the sample rate of a stream that arrives in pieces. Each output
 * sample is the mean of the input samples in its stretch of time, so the
 * pitch of speech is kept and the hiss above the new rate is mostly averaged
 * away. Where each stretch begins is worked out from its number, not added up
 * as the stream goes, so a stream cut into pieces gives exactly the samples it
 * gives whole: what a piece ends with waits for the next.
 */
export class Downsampler {
  private from: number;
  private to: number;
  /** Input samples not used yet. The first of them is input sample number `carryAt`. */
  private carry: Float32Array<ArrayBuffer> = new Float32Array(0);
  private carryAt = 0;
  /** Output samples made so far. */
  private made = 0;

  constructor(fromRate: number, toRate: number) {
    if (!(fromRate > 0 && toRate > 0)) throw new Error(`sample rates must be positive: ${fromRate}, ${toRate}`);
    this.from = fromRate;
    this.to = toRate;
  }

  /** Where output sample `k`'s stretch begins, as an input sample number with a fraction. */
  private edge(k: number): number {
    return (k * this.from) / this.to;
  }

  push(piece: Float32Array): Float32Array<ArrayBuffer> {
    const input = new Float32Array(this.carry.length + piece.length);
    input.set(this.carry);
    input.set(piece, this.carry.length);
    const end = this.carryAt + input.length;
    const out: number[] = [];
    for (let begin = this.edge(this.made), next = this.edge(this.made + 1); next <= end; begin = next, next = this.edge(this.made + 1)) {
      const low = Math.floor(begin);
      const high = Math.floor(next);
      let sum = 0;
      for (let i = low; i < high; i++) sum += input[i - this.carryAt] ?? 0;
      // A rate raised rather than lowered has stretches shorter than a sample: the nearest sample stands in.
      out.push(high > low ? sum / (high - low) : (input[low - this.carryAt] ?? 0));
      this.made += 1;
    }
    const keepFrom = Math.floor(this.edge(this.made));
    this.carry = input.slice(keepFrom - this.carryAt);
    this.carryAt = keepFrom;
    return Float32Array.from(out);
  }
}

/** Samples from -1 to 1 as 16-bit little-endian PCM bytes. Louder than full scale is held at full scale. */
export function toPcm16(samples: Float32Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  samples.forEach((sample, index) => {
    const held = Math.max(-1, Math.min(1, sample));
    view.setInt16(index * 2, Math.round(held < 0 ? held * 0x8000 : held * 0x7fff), true);
  });
  return bytes;
}

/** 16-bit little-endian PCM bytes as samples from -1 to 1. A last odd byte is not a sample and is left out. */
export function fromPcm16(bytes: Uint8Array): Float32Array<ArrayBuffer> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samples = new Float32Array(Math.floor(bytes.byteLength / 2));
  for (let index = 0; index < samples.length; index++) samples[index] = view.getInt16(index * 2, true) / 0x8000;
  return samples;
}

/** How many seconds of sound a number of samples is. */
export function seconds(samples: number, rate: number): number {
  return samples / rate;
}

/** Bytes as base64, the way the APIs carry audio in JSON. Built a slice at a time, so a long line does not overflow the call stack. */
export function toBase64(bytes: Uint8Array): string {
  let text = "";
  const SLICE = 0x8000;
  for (let at = 0; at < bytes.length; at += SLICE) text += String.fromCharCode(...bytes.subarray(at, at + SLICE));
  return btoa(text);
}

export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** The quietest and the loudest a level is drawn for, in decibels below full scale. */
const FLOOR_DB = -50;
const CEILING_DB = -10;

/**
 * How loud a stretch of samples is, from 0 to 1, for the examiner's orb and
 * the learner's input bar. Measured as power (root mean square) on a decibel
 * scale, as the ear hears it: room noise near 0, ordinary speech high in the
 * range, shouting at 1.
 */
export function loudness(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let power = 0;
  for (const sample of samples) power += sample * sample;
  const rms = Math.sqrt(power / samples.length);
  if (rms <= 0) return 0;
  const db = 20 * Math.log10(rms);
  return Math.max(0, Math.min(1, (db - FLOOR_DB) / (CEILING_DB - FLOOR_DB)));
}
