"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useRounds, useInBrowser, useSettings } from "../components/hooks.ts";
import { Row } from "../components/parts.tsx";
import { modes, notes } from "../lib/coach.ts";
import { thisServersExaminer } from "../lib/examiner.ts";
import { armStart, nextPractice, studyWeek } from "../lib/study.ts";
import { retention, hasDamagedRounds, storageReady } from "../lib/rounds.ts";
import { silenceNotice } from "../lib/copy.ts";

export default function HomePage() {
  const rounds = useRounds();
  const browser = useInBrowser();
  const settings = useSettings();
  const router = useRouter();
  const [opening, setOpening] = useState(false);
  const demo = thisServersExaminer() !== "live";
  const { plan, review, suggested, area } = useMemo(
    () => nextPractice(rounds, browser ? Date.now() : 0, demo ? "demo" : "live"),
    [rounds, browser, demo],
  );
  const week = useMemo(() => studyWeek(rounds, browser ? Date.now() : 0), [rounds, browser]);
  const { mode, difficulty, focus } = plan.training;
  const start = () => {
    if (opening) return;
    setOpening(true);
    router.push("/round?go=" + armStart(plan, Date.now()));
  };
  const [canSave, setCanSave] = useState<boolean | null>(null);
  useEffect(() => setCanSave(storageReady()), [rounds]);
  const temporary = browser && (!canSave || retention() === "private" || hasDamagedRounds());
  const voice = plan.input === "voice";
  const title = mode === "Speech" ? "Start a 1-minute talk" : "Start a 3-turn round";
  return (
    <div className="study-home">
      {review ? (
        <Row>
          <p className="label">From your last round · Turn {review.turn}</p>
          <h1 className="question pt-2">{review.headline}</h1>
          <blockquote className="study-quote">{review.excerpt.length > 170 ? review.excerpt.slice(0, 167) + "…" : review.excerpt}</blockquote>
          <Link className="btn btn--primary" href={"/report?id=" + encodeURIComponent(review.id) + "#rehearse"}>
            Practise this answer
          </Link>
        </Row>
      ) : null}
      <Row ruled={!!review}>
        <div className="study-split">
          <p className="label">
            {review ? "Next topic" : "Today’s practice"} · {area}
          </p>
          <Link className="study-link" href={"/round?today=1&browse=1"}>
            Change topic
          </Link>
        </div>
        {review ? <h2 className="part">{plan.motion}</h2> : <h1 className="question">{plan.motion}</h1>}
        <p className="lede">{focus && !review ? "Practice focus · " + focus : notes[mode]}</p>
        <div className="study-split study-settings">
          <span className="label">
            {mode} · {difficulty} · {voice ? "Voice" : "Text"}
          </span>
          <Link className="study-link" href="/round?today=1">
            Adjust
          </Link>
        </div>
        {suggested ? <p className="taken">Difficulty suggested from your last two comparable rounds.</p> : null}
        <p className="taken">
          {demo
            ? "Demo · Word rules and local practice."
            : voice
              ? "Live · Google receives your voice and text."
              : "Live · Google receives your text."}{" "}
          {canSave === null ? "" : temporary ? "Report only." : "History stays in this browser."}
          {voice && mode !== "Speech" ? " " + silenceNotice(settings.silenceMs) : null}
        </p>
        <button
          type="button"
          disabled={!browser || canSave === null || opening}
          className={review ? "btn study-go" : "btn btn--primary study-go"}
          onClick={start}
        >
          {opening ? "Opening round…" : title}
        </button>
      </Row>
      {week.rounds ? (
        <Row ruled>
          <Link href="/progress" className="study-split study-week">
            <span>
              <b>Last 7 days</b>
              <span className="taken block">
                {week.rounds} {week.rounds === 1 ? "round" : "rounds"} · {week.words} words · {week.again}{" "}
                {week.again === 1 ? "second answer" : "second answers"}
              </span>
            </span>
            <span className="link">View progress</span>
          </Link>
        </Row>
      ) : null}
      <Row ruled>
        <h2 className="label">Training modes</h2>
        <div className="mode-list">
          {modes.map((m, i) => (
            <Link key={m} className="rowlink" href={"/round?mode=" + encodeURIComponent(m)}>
              <span className="label font-mono">0{i + 1}</span>
              <span>
                <b>{m === "Level Test" && demo ? "Level Test · preview" : m}</b>
                <span className="taken block">{notes[m]}</span>
              </span>
              <span aria-hidden="true">→</span>
            </Link>
          ))}
        </div>
      </Row>
    </div>
  );
}
