"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Training } from "../../../src/harness/types.ts";
import { goals, scenarios, difficultyNotes, turnNames, lengthNote } from "../../lib/goals.ts";
import { Row } from "../../components/parts.tsx";
import { useRounds } from "../../components/hooks.ts";
import { RecordingPanel } from "../../components/practice-rehearsal.tsx";
import { buildReport } from "../../lib/report-model.ts";
import { carryGoal, modes, notes } from "../../lib/coach.ts";
import { examinerNote, silenceNotice, VOICE_SENT, TEXT_INPUT, VOICE_INPUT } from "../../lib/copy.ts";
import type { Examiner } from "../../lib/examiner.ts";
import { nextPractice, repeatPlan, takeStart } from "../../lib/study.ts";
import { topics, TURN_CHOICES, motionProblem } from "../../lib/motions.ts";
import { getRounds, hasDamagedRounds, retention, storageReady } from "../../lib/rounds.ts";
import type { InputMode } from "../../lib/round-machine.ts";

const areas = [...new Set(topics.map((t) => t.area))];
const plans = ["Guided", "Standard", "Challenge"] as const;
const FAVOURITES = "sparq.favourites";
export type Options = { training: Training; temporary: boolean; auto: boolean };

export function Setup({
  defaultTurns,
  voiceInput,
  silenceMs,
  examiner,
  onStart,
}: {
  defaultTurns: number;
  voiceInput: "voice" | "stand-in" | null;
  silenceMs: number;
  examiner: Examiner;
  onStart: (motion: string, turns: number, input: InputMode, options: Options) => void;
}) {
  const [mode, setMode] = useState<Training["mode"]>("Conversation");
  const [difficulty, setDifficulty] = useState<Training["difficulty"]>("Standard");
  const [area, setArea] = useState("");
  const [query, setQuery] = useState("");
  const [fav, setFav] = useState<string[]>([]);
  const [stars, setStars] = useState(false);
  const [fresh, setFresh] = useState(false);
  const [chosen, setChosen] = useState("");
  const [custom, setCustom] = useState(false);
  const [own, setOwn] = useState("");
  const [audience, setAudience] = useState("");
  const [turns, setTurns] = useState<number>();
  const [minutes, setMinutes] = useState(1);
  const [input, setInput] = useState<InputMode>(voiceInput === "voice" ? "voice" : "text");
  const [temporary, setTemporary] = useState(false);
  const [canStore, setCanStore] = useState(true);
  const [auto, setAuto] = useState(false);
  const [error, setError] = useState("");
  const [offset, setOffset] = useState(0);
  const [focus, setFocus] = useState("");
  const rounds = useRounds();
  const library = useRef<HTMLDetailsElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  const [fixedTest, setFixedTest] = useState("");
  const [ready, setReady] = useState(false);
  const server = examiner === "live" ? "live" : "demo";
  function selectTopic(topic: string) {
    if (scenarios.some((s) => s.motion === own && s.role === audience)) setAudience("");
    setCustom(false);
    setChosen(topic);
    setError("");
    if (library.current) library.current.open = false;
    current.current?.focus();
  }
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const records = getRounds();
    const available = storageReady() && !hasDamagedRounds();
    const privateMode = !available || retention() === "private";
    setCanStore(available);
    setTemporary(privateMode);
    setOffset(Math.floor(Date.now() / 86400000) % topics.length);
    setMode(modes.find((m) => m === params.get("mode")) ?? "Conversation");
    const item = topics.find((t) => t.motion === params.get("topic"));
    if (item) setChosen(item.motion);
    const previous = records.find((r) => r.id === params.get("from") && r.record.ledger.training?.source === server);
    if (previous) {
      const review = buildReport(previous.record).review;
      if (review.evidence) setFocus(carryGoal(review));
      if (previous.record.ledger.training?.mode !== "Speech") setTurns(previous.record.settings.maxTurns);
      else setMinutes(previous.record.ledger.training.minutes);
      if (previous.record.input === "text" || voiceInput === "voice") setInput(previous.record.input);
      setFresh(true);
      setDifficulty(previous.record.ledger.training?.difficulty ?? "Standard");
    }
    const repeat = records.find((r) => r.id === params.get("repeat"));
    const plan = repeat
      ? repeatPlan(repeat, server, voiceInput === "voice")
      : params.has("today")
        ? nextPractice(records, Date.now(), server).plan
        : null;
    if (plan) {
      setMode(plan.training.mode);
      setDifficulty(plan.training.difficulty);
      setTurns(plan.turns);
      setInput(plan.input);
      setMinutes(plan.training.mode === "Speech" ? plan.training.minutes : 1);
      setAudience(repeat ? (plan.training.audience ?? "") : "");
      setFocus(plan.training.focus ?? "");
      if (plan.training.mode === "Level Test") setFixedTest(plan.motion);
      if (topics.some((t) => t.motion === plan.motion)) setChosen(plan.motion);
      else {
        setCustom(true);
        setOwn(plan.motion);
      }
    } else if (params.has("repeat")) setError("This setup is unavailable here. Choose a new round.");
    const goal = goals.find((g) => g.name === params.get("goal"));
    if (goal) {
      setFocus(goal.cue);
      if (item) setChosen(item.motion);
    }
    if (params.has("browse") && library.current) library.current.open = true;
    try {
      const items: unknown = JSON.parse(localStorage.getItem(FAVOURITES) ?? "[]");
      if (Array.isArray(items)) setFav(items.filter((v) => typeof v === "string"));
    } catch {
      /* Preferences are optional. */
    }
    setReady(true);
    // Wait for the active mount. A direct visit or reload only shows setup.
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const quick = takeStart(params.get("go"), Date.now());
      if (quick && quick.training.source === server && (quick.input === "text" || voiceInput === "voice"))
        onStart(quick.motion, quick.turns, quick.input, { training: quick.training, temporary: privateMode, auto: false });
    });
    return () => {
      active = false;
    };
  }, []);
  const recent = rounds.slice(-10).map((r) => r.record.motion);
  const speech = mode === "Speech";
  const diagnostic = mode === "Level Test";
  const matches = topics.filter(
    (t) =>
      (!area || t.area === area) &&
      (!stars || fav.includes(t.motion)) &&
      (!fresh || !recent.includes(t.motion)) &&
      (t.area + " " + t.motion).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const recommended = Array.from(
    { length: 3 },
    (_, i) => matches[(offset + i * Math.max(1, Math.floor(matches.length / 3))) % matches.length],
  ).filter((t, i, a) => t && a.indexOf(t) === i);
  const selected = matches.find((t) => t.motion === chosen) ?? recommended[0];
  const motion = diagnostic
    ? fixedTest ||
      topics.filter((t) => t.area === "Education" || t.area === "Leadership")[
        rounds.filter((r) => r.record.ledger.training?.mode === "Level Test").length % 20
      ]!.motion
    : custom
      ? own.trim().normalize("NFKC")
      : (selected?.motion ?? "");
  const scene = mode === "Simulation" ? scenarios.find((s) => s.motion === motion) : undefined;
  const role = audience.trim() || scene?.role || (!custom && selected?.role) || "a colleague";
  const length = diagnostic ? 6 : speech ? 3 : (turns ?? defaultTurns);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const issue = motionProblem(motion);
    if (issue) {
      setError(
        issue === "length"
          ? "Use at most 14 words and 160 characters."
          : "Choose a topic or write one neutral statement without a question mark.",
      );
      if (library.current) library.current.open = true;
      document.getElementById("own-motion")?.focus();
      return;
    }
    onStart(motion, length, input, {
      temporary,
      auto: input === "voice" && auto && !speech && !diagnostic,
      training: {
        mode,
        difficulty: diagnostic ? "Standard" : difficulty,
        minutes: diagnostic ? 1.5 : speech ? minutes : 0,
        source: examiner === "live" ? "live" : "demo",
        ...(speech || mode === "Simulation" ? { audience: role } : {}),
        ...(focus && !diagnostic ? { focus } : {}),
      },
    });
  };
  return (
    <form
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
      }}
      onSubmit={submit}
      className="training"
    >
      <Row>
        <div className="study-split">
          <h1 className="part">New round</h1>
          <select
            className="study-select"
            aria-label="Training mode"
            value={mode}
            onChange={(e) => {
              setMode(e.target.value as Training["mode"]);
              setFocus("");
              setError("");
              setAudience("");
            }}
          >
            {modes.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </div>
        <p className="taken">{notes[mode]}</p>
        {!diagnostic ? (
          <details className="picker">
            <summary>{focus ? "Focus · " + focus : "Choose a practice goal"}</summary>
            <label className="label">
              Practice goal
              <select className="field field--plain" value={focus} onChange={(e) => setFocus(e.target.value)}>
                <option value="">Use the round feedback</option>
                {focus && !goals.some((g) => g.cue === focus) ? <option value={focus}>{focus}</option> : null}
                {goals.map((g) => (
                  <option value={g.cue} key={g.name}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
          </details>
        ) : null}
      </Row>
      {diagnostic ? (
        <Row ruled>
          <h2 className="label">Response structure · About 8 minutes</h2>
          <p className="noted">Six replies including a 90-second talk. Aim for at least 80 words overall.</p>
          <p className="taken">
            {examiner === "live"
              ? "Use one input method. Replay, help, skipping or thinking time makes this a self-review only."
              : "This preview includes a self-review. Levels require six unaided live replies."}
          </p>
        </Row>
      ) : (
        <Row ruled>
          {mode === "Simulation" ? (
            <label className="label block pb-3">
              Work scenario
              <select
                className="field field--plain"
                value={scene?.name ?? ""}
                onChange={(e) => {
                  const s = scenarios.find((scene) => scene.name === e.target.value);
                  setCustom(!!s);
                  setOwn(s?.motion ?? "");
                  setAudience("");
                  setError("");
                }}
              >
                <option value="">Use the topic library</option>
                {scenarios.map((s) => (
                  <option key={s.name}>{s.name}</option>
                ))}
              </select>
            </label>
          ) : null}
          <div className="topic-spot">
            <div className="study-split">
              <span className="label">{custom ? "Your topic" : (selected?.area ?? "Topic")}</span>
              {!custom && selected ? (
                <button
                  type="button"
                  className="btn btn--quiet"
                  aria-pressed={fav.includes(motion)}
                  onClick={() => {
                    const next = fav.includes(motion) ? fav.filter((m) => m !== motion) : [...fav, motion];
                    setFav(next);
                    try {
                      localStorage.setItem(FAVOURITES, JSON.stringify(next));
                    } catch {
                      setCanStore(false);
                      setTemporary(true);
                    }
                  }}
                >
                  {fav.includes(motion) ? "Unsave" : "Favourite"}
                </button>
              ) : null}
            </div>
            <p aria-live="polite" className="noted font-medium">
              {motion || (custom ? "Write a statement below." : "No topics match. Clear a filter or enter a topic.")}
            </p>
          </div>
          {mode === "Simulation" ? (
            <div className="scene-brief">
              <p className="label">Your role · {scene?.adviser ?? "Adviser"}</p>
              <p className="noted">{scene?.objective ?? "Identify one constraint and agree on the next step."}</p>
            </div>
          ) : null}
          <details ref={library} className="picker">
            <summary>Change topic · {topics.length} topics</summary>
            <label className="choice">
              <input
                type="checkbox"
                checked={custom}
                onChange={(e) => {
                  setCustom(e.target.checked);
                  setError("");
                }}
              />
              Write your own topic
            </label>
            {custom ? (
              <>
                <input
                  id="own-motion"
                  className="field field--plain"
                  aria-label="Your motion"
                  maxLength={160}
                  value={own}
                  onChange={(e) => {
                    setOwn(e.target.value);
                    setError("");
                  }}
                />
                <p className="taken">One statement, up to 14 words. Avoid personal details.</p>
              </>
            ) : null}

            <div className="pair pt-2">
              <input
                className="field field--plain"
                type="search"
                aria-label="Search topics"
                placeholder="Search topics"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setCustom(false);
                }}
              />
              <select
                className="field field--plain"
                aria-label="Topic area"
                value={area}
                onChange={(e) => {
                  setArea(e.target.value);
                  setCustom(false);
                }}
              >
                <option value="">All areas</option>
                {areas.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </div>
            <div className="options">
              <label className="choice">
                <input
                  type="checkbox"
                  checked={stars}
                  onChange={(e) => {
                    setStars(e.target.checked);
                    setCustom(false);
                  }}
                />
                Favourites
              </label>
              <label className="choice">
                <input
                  type="checkbox"
                  checked={fresh}
                  onChange={(e) => {
                    setFresh(e.target.checked);
                    setCustom(false);
                  }}
                />
                Hide recent
              </label>
              <button
                className="btn btn--quiet"
                type="button"
                disabled={matches.length < 2}
                onClick={() => {
                  const next = Math.floor(Math.random() * (matches.length - 1)) + 1;
                  setChosen(matches[(matches.indexOf(selected!) + next) % matches.length]!.motion);
                  setCustom(false);
                }}
              >
                Shuffle
              </button>
            </div>

            {!custom && matches.length > 0 ? (
              <div className="topic-list">
                {matches.map((t) => (
                  <button key={t.motion} type="button" className="rowlink" onClick={() => selectTopic(t.motion)}>
                    {t.motion}
                  </button>
                ))}
              </div>
            ) : null}
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (library.current) library.current.open = false;
                current.current?.focus();
              }}
            >
              Use current topic
            </button>
          </details>
          {mode === "Simulation" || speech ? (
            <label className="label block pt-3">
              {speech ? "Audience" : "Your counterpart"}
              <input
                className="field field--plain"
                placeholder={role}
                value={audience}
                maxLength={70}
                onChange={(e) => setAudience(e.target.value)}
              />
            </label>
          ) : null}
        </Row>
      )}
      <Row ruled>
        {!diagnostic ? (
          <div className="study-pair">
            <label className="label">
              Difficulty
              <select
                className="field field--plain"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as Training["difficulty"])}
              >
                {plans.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
            <label className="label">
              {speech ? "Talk length" : "Turns"}
              <select
                className="field field--plain"
                value={speech ? minutes : length}
                onChange={(e) => (speech ? setMinutes(Number(e.target.value)) : setTurns(Number(e.target.value)))}
              >
                {(speech ? [1, 3, 5] : TURN_CHOICES).map((n) => (
                  <option key={n} value={n}>
                    {speech ? n + " min + Q&A" : turnNames[n] + " · " + n}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}
        {!diagnostic ? (
          <p className="taken pt-2" aria-live="polite">
            {difficultyNotes[difficulty]} {lengthNote(mode, length)}
          </p>
        ) : null}
        {voiceInput ? (
          <div className="options">
            <label className="choice">
              <input
                type="radio"
                name="input"
                value="text"
                aria-description={TEXT_INPUT}
                checked={input === "text"}
                onChange={() => setInput("text")}
              />
              Text
            </label>
            <label className="choice">
              <input
                type="radio"
                name="input"
                value="voice"
                aria-description={voiceInput === "voice" ? VOICE_INPUT : "Type to simulate speech. No microphone is used."}
                checked={input === "voice"}
                onChange={() => setInput("voice")}
              />
              {voiceInput === "voice" ? "Voice" : "Voice stand-in"}
            </label>
          </div>
        ) : null}
        {input === "voice" ? (
          <>
            <p className="taken">
              {voiceInput === "voice" ? VOICE_SENT : "Type to simulate speech. No microphone is used."}{" "}
              {speech || diagnostic ? "Press Done when ready." : silenceNotice(silenceMs)}
            </p>
            {!speech && !diagnostic && voiceInput === "voice" ? (
              <label className="choice">
                <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
                Auto-send after a finished transcript and 3 quiet seconds
              </label>
            ) : null}
          </>
        ) : null}

        <label className="choice">
          <input type="checkbox" disabled={!canStore} checked={temporary} onChange={(e) => setTemporary(e.target.checked)} />
          Report only · skip history
        </label>
        {!canStore ? <p role="alert">Storage is unavailable. Keep this tab open.</p> : null}
        <p className="taken">
          {examiner === "live" ? examinerNote(examiner) : "Demo · Word rules and local practice. No model is called."}
        </p>
        {error ? (
          <p className="noted" role="alert">
            {error}
          </p>
        ) : null}
        <div className="pt-4">
          <button className="btn btn--primary study-go" ref={current} type="submit" disabled={!ready || !motion}>
            Start round
          </button>
        </div>
      </Row>
      <Row ruled>
        <RecordingPanel
          title="Check microphone and playback"
          note="Optional local recording. Play it back to check the sound. Closing this panel or starting the round discards audio."
        />
      </Row>
    </form>
  );
}
