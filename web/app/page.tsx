"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useRounds, useInBrowser, useSettings } from "../components/hooks.ts";
import { Row } from "../components/parts.tsx";
import { modes, notes } from "../lib/coach.ts";
import { thisServersExaminer } from "../lib/examiner.ts";
import { RecallDrill } from "../components/recall.tsx";
import { duePractice } from "../lib/practice-cycle.ts";
import { topicTitle } from "../lib/goals.ts";
import { armStart, dailyPlan, nextPractice, studyWeek, type Plan } from "../lib/study.ts";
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
  const [now, setNow] = useState(0);
  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    window.addEventListener("focus", update);
    const timer = setInterval(update, 60000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, []);
  const server = demo ? "demo" : "live";
  const due = useMemo(() => duePractice(rounds, now, server), [rounds, now, server]);
  const [task, setTask] = useState<(typeof due)[number]>();
  const routine = useMemo(() => dailyPlan(rounds, now, server), [rounds, now, server]);
  const { mode, difficulty, focus } = plan.training;
  const start = (chosen: Plan) => {
    if (opening) return;
    setOpening(true);
    router.push("/round?go=" + armStart(chosen, Date.now()));
  };
  const [canSave, setCanSave] = useState<boolean | null>(null);
  useEffect(() => setCanSave(storageReady()), [rounds]);
  const temporary = browser && (!canSave || retention() === "private" || hasDamagedRounds());
  const voice = plan.input === "voice";
  const title = mode === "Speech" ? "Start a 1-minute talk" : "Start a 3-turn round";
  const heading = topicTitle(mode, plan.motion, area);
  const pending = due[0];
  const dailyButton = (
    <button
      type="button"
      disabled={!now || opening || canSave === null}
      className="btn study-go"
      onClick={() => (pending && !task ? setTask(pending) : start(routine))}
    >
      {opening ? "Opening round…" : task ? "Continue to today’s round" : pending ? "Start with review" : "Start today’s routine"}
    </button>
  );
  const dailyDetails = (
    <div className="daily-plan">
      <div className="study-split">
        <h2 className="part">Daily practice</h2>
        <span className="label">About 15 min</span>
      </div>
      <p className="label">
        {routine.training.mode} · {routine.training.difficulty} ·{" "}
        {routine.training.mode === "Speech" ? routine.training.minutes + " min + Q&A" : routine.turns + " turns"}
      </p>
      <p className="noted">{routine.motion}</p>
      <p className="taken">
        {routine.training.focus ?? "Repeat a previous topic"} · {routine.input === "voice" ? "Voice" : "Text"} ·{" "}
        {demo ? "Local demo" : routine.input === "voice" ? "Google receives voice and text" : "Google receives text"} ·{" "}
        {temporary ? "Report only" : "Saved here"}
        {routine.input === "voice" && routine.training.mode !== "Speech" ? " " + silenceNotice(settings.silenceMs) : null}
      </p>
      <details className="picker">
        <summary>Practice steps</summary>
        <ol className="routine-steps">
          <li>
            <span>3 min</span>Recall a previous answer or plan your first point.
          </li>
          <li>
            <span>5 min</span>Answer the questions aloud.
          </li>
          <li>
            <span>3 min</span>Read one exchange in the report.
          </li>
          <li>
            <span>2 min</span>Record a second version and compare.
          </li>
          <li>
            <span>2 min</span>Apply your goal on another topic.
          </li>
        </ol>
      </details>
    </div>
  );
  if (task)
    return (
      <RecallDrill task={task} close={() => setTask(undefined)}>
        {dailyDetails}
        {dailyButton}
      </RecallDrill>
    );
  return (
    <div className="study-home">
      {pending ? (
        <Row>
          <p className="label">Today’s practice · {due.length} due</p>
          <h1 className="question pt-2">{pending.stage === 3 ? "Apply your goal to a new topic." : "Answer again from memory."}</h1>
          <p className="lede">Day {pending.stage} · Your original answer stays hidden until you finish.</p>
          <button type="button" className="btn btn--primary study-go" onClick={() => setTask(pending)}>
            Start today’s practice
          </button>
        </Row>
      ) : null}
      {review && !pending ? (
        <Row>
          <p className="label">From your last round · Turn {review.turn}</p>
          <h1 className="question pt-2">{review.headline}</h1>
          <blockquote className="study-quote">
            {review.excerpt.length > 170 ? review.excerpt.slice(0, 167) + "…" : review.excerpt}
          </blockquote>
          <Link className="btn btn--primary" href={"/report?id=" + encodeURIComponent(review.id) + "#rehearse"}>
            Practise this answer
          </Link>
        </Row>
      ) : null}
      <Row ruled={!!review || !!pending}>
        <div className="study-split">
          <p className="label">
            {review || pending ? "Next topic" : "Today’s practice"} · {area}
          </p>
          <Link className="study-link" href={"/round?today=1&browse=1"}>
            Change topic
          </Link>
        </div>
        {review || pending ? <h2 className="part">{heading}</h2> : <h1 className="question">{heading}</h1>}
        {heading !== plan.motion ? <p className="noted pt-2">Topic · {plan.motion}</p> : null}
        <p className="lede">{focus ? "Practice focus · " + focus : "Answer in English. Rework one reply and compare both versions."}</p>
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
          className={review || pending ? "btn study-go" : "btn btn--primary study-go"}
          onClick={() => start(plan)}
        >
          {opening ? "Opening round…" : title}
        </button>
      </Row>
      <Row ruled>
        {dailyDetails}
        {dailyButton}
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
