"use client";

import { useEffect, useState } from "react";
import { quietGaps } from "../lib/practice-cycle.ts";
import { deleteClip, type Clip } from "../lib/rounds.ts";
import { useRounds } from "./hooks.ts";

/** Only an explicit request to keep a recording starts conversion. */
async function encode(audio: Blob): Promise<Clip> {
  const type = audio.type.split(";")[0]!;
  if (audio.size > 449900 || !/^audio\/(webm|mp4|ogg|wav)$/.test(type)) throw new Error();
  const bytes = await audio.arrayBuffer();
  let binary = "";
  const data = new Uint8Array(bytes);
  for (let i = 0; i < data.length; i += 8192) binary += String.fromCharCode(...data.subarray(i, i + 8192));
  const url = "data:" + type + ";base64," + btoa(binary);
  try {
    const decoded = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(bytes);
    const samples = decoded.getChannelData(0);
    const step = Math.round(decoded.sampleRate / 10);
    const levels = [];
    for (let i = 0; i + step <= samples.length; i += step) {
      let sum = 0;
      for (let j = i; j < i + step; j++) sum += samples[j]! ** 2;
      levels.push(Math.sqrt(sum / step));
    }
    return { url, seconds: Math.round(decoded.duration * 10) / 10, gaps: quietGaps(levels) };
  } catch {
    return { url, seconds: null, gaps: null };
  }
}

export function KeepClip({ audio, onKeep, label }: { audio: Blob; onKeep: (clip: Clip | null | "busy") => void; label: string }) {
  const [state, set] = useState<"off" | "busy" | "ready" | "error">("off");
  const [selected, setSelected] = useState<Clip | null>(null);
  useEffect(() => {
    if (state !== "busy") return;
    let active = true;
    encode(audio).then(
      (clip) => {
        if (!active) return;
        setSelected(clip);
        set("ready");
      },
      () => {
        if (active) {
          onKeep(null);
          set("error");
        }
      },
    );
    return () => {
      active = false;
    };
  }, [audio, state, onKeep]);
  useEffect(() => {
    if (selected) onKeep(selected);
  }, [selected, onKeep]);
  useEffect(() => () => onKeep(null), [onKeep]);
  return (
    <div>
      <label className="choice">
        <input
          type="checkbox"
          checked={state === "ready" || state === "busy"}
          onChange={(e) => {
            onKeep(e.target.checked ? "busy" : null);
            setSelected(null);
            set(e.target.checked ? "busy" : "off");
          }}
        />
        {label}
      </label>
      <p className="taken" role="status">
        {state === "error"
          ? "Could not prepare audio. Try a shorter recording."
          : state === "busy"
            ? "Preparing audio. Wait before submitting."
            : state === "ready"
              ? "Ready. Audio stays in this browser with the round. Exports omit audio."
              : "Optional. Saved audio is removed with the round."}
      </p>
    </div>
  );
}

export function SavedClip({ id, slot, label }: { id: string; slot: string; label: string }) {
  const clip = useRounds().find((r) => r.id === id)?.clips?.[slot];
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!clip) return;
    const [header, payload] = clip.url.split(",");
    try {
      const bytes = Uint8Array.from(atob(payload!), (c) => c.charCodeAt(0));
      const local = URL.createObjectURL(new Blob([bytes], { type: header!.slice(5, -7) }));
      setUrl(local);
      return () => URL.revokeObjectURL(local);
    } catch {
      setUrl("");
    }
  }, [clip?.url]);
  if (!clip) return null;
  return (
    <div className="clip-player">
      <p className="label">{label}</p>
      <audio controls preload="none" className="block w-full" src={url || undefined} aria-label={label} />
      {clip.gaps !== null ? (
        <p className="taken">
          {clip.seconds} s · {clip.gaps} quiet gaps of 2 s or more (estimated)
        </p>
      ) : null}
      <button
        className="btn btn--quiet"
        type="button"
        onClick={() => {
          if (window.confirm("Delete this saved recording? The text stays.")) deleteClip(id, slot);
        }}
      >
        Delete saved audio
      </button>
    </div>
  );
}
