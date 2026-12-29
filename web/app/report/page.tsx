"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useInBrowser, useRounds } from "../../components/hooks.ts";
import { ConfirmDelete } from "../../components/keep.tsx";
import { Notice, Row } from "../../components/parts.tsx";
import { ReviewHistory, Transfer } from "../../components/study-progress.tsx";
import { ReportView } from "../../components/report-view.tsx";
import { TurnLogTable } from "../../components/turn-log.tsx";
import { DEV_TOOLS } from "../../lib/build.ts";
import { KEPT_HERE } from "../../lib/copy.ts";
import { reportProgress } from "../../lib/progress-model.ts";
import { buildReport } from "../../lib/report-model.ts";
import { type Again, saveClip, removeRound, setAgain, temporaryRound, discardTemporary, setExcluded } from "../../lib/rounds.ts";
import { armStart, followOn } from "../../lib/study.ts";
import { thisServersExaminer } from "../../lib/examiner.ts";
import { SAMPLES } from "../../lib/samples.ts";

function Report() {
  const id = useSearchParams().get("id");
  const rounds = useRounds();
  const inBrowser = useInBrowser();
  const [version, refresh] = useState(0);
  const temporary = temporaryRound();
  const privateView = temporary && temporary.id === id;
  useEffect(() => {
    if (!privateView) return;
    const leave = () => discardTemporary();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      queueMicrotask(() => {
        if (location.pathname !== "/report" || new URLSearchParams(location.search).get("id") !== id) leave();
      });
    };
  }, [privateView, id]);
  const found = useMemo(
    () => (privateView ? temporary : [...rounds, ...(DEV_TOOLS ? SAMPLES : [])].find((round) => round.id === id)),
    [rounds, id, temporary, privateView, version],
  );
  const record = found?.record;
  const unsent = found?.unsent;
  const unseen = found?.unseen;
  const voiceTimings = found?.voiceTimings;
  // Built from the round's record, not from the whole entry: keeping the second answer does not rebuild the report.
  const report = useMemo(
    () => (record ? buildReport(record, { unsent, unseen, voiceTimings }) : null),
    [record, unsent, unseen, voiceTimings],
  );
  const router = useRouter();
  const sample = found !== undefined && !rounds.includes(found);
  const next = useMemo(
    () => (found && !sample ? followOn(rounds, found, Date.now(), thisServersExaminer() === "live" ? "live" : "demo") : null),
    [found, sample, rounds],
  );
  const [opening, setOpening] = useState(false);
  const history = useMemo(() => (found && !sample ? reportProgress(rounds, found) : []), [found, rounds, sample]);
  // A sample round is not kept, so its second answer lasts as long as this screen.
  const [tried, setTried] = useState<{ id: string; answer: Again } | null>(null);
  // The round was deleted here and History is on its way: nothing is said about a round that is not in the browser.
  const [leaving, setLeaving] = useState(false);

  // The report is rendered after hydration. Reveal its target even on a direct link to a closed section.
  const ready = Boolean(inBrowser && found && !leaving);
  useEffect(() => {
    if (!ready) return;
    const reveal = () => {
      const anchor = location.hash.slice(1);
      const isTurn = /^turn-[1-9]\d*$/.test(anchor);
      if (!isTurn && !["rehearse", "record", "again", "practice", "profile", "charts"].includes(anchor)) return;
      const target = document.getElementById(anchor);
      if (!target) return;
      const section = target.closest("details");
      if (section) section.open = true;
      target.scrollIntoView({ block: "start" });
      const focus = target instanceof HTMLDetailsElement ? target.querySelector("summary") : target;
      focus?.focus({ preventScroll: true });
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [id, ready]);

  // Rounds live in the browser, so the server and the first paint cannot know whether this one exists.
  if (!inBrowser || leaving) return <Row>{null}</Row>;
  if (!found || !report) {
    return (
      <Row>
        <Notice
          actions={
            <Link href="/round" className="btn">
              New round
            </Link>
          }
        >
          {`This round is not in this browser. ${KEPT_HERE}`}
        </Notice>
      </Row>
    );
  }
  return (
    <>
      <ReportView
        key={found.id}
        record={found.record}
        id={sample ? undefined : found.id}
        privateView={Boolean(privateView)}
        exclude={
          sample && !privateView
            ? undefined
            : (turn, excluded) => {
                setExcluded(found.id, turn, excluded);
                refresh((n) => n + 1);
              }
        }
        followUps={!sample ? <ReviewHistory item={found} /> : null}
        nextPractice={
          next ? (
            <div>
              <p className="label">
                Next · {next.training.mode} · {next.training.mode === "Speech" ? "1 minute + Q&A" : "3 turns"}
              </p>
              <p className="noted pb-3">{next.motion}</p>
              {found.again ? <Transfer goal={next.training.focus ?? report.review.headline} topic={next.motion} /> : null}
              <button
                type="button"
                disabled={opening}
                className={found.again ? "btn btn--primary" : "btn"}
                onClick={() => {
                  if (opening) return;
                  setOpening(true);
                  router.push("/round?go=" + armStart(next, Date.now()));
                }}
              >
                {opening ? "Opening round…" : "Try on a new topic"}
              </button>
            </div>
          ) : null
        }
        report={report}
        history={history}
        again={found.again ?? (tried?.id === found.id ? tried.answer : null)}
        onAgain={(text, turn, clip) => {
          const answer = { text, turn, at: new Date().toISOString() };
          if (sample) setTried({ id: found.id, answer });
          else {
            if (!setAgain(found.id, answer)) {
              window.alert("The round changed in another tab. This attempt was not saved.");
              return;
            }
            if (clip && !saveClip(found.id, "again", clip)) window.alert("Audio could not be kept. Check browser storage.");
          }
        }}
        remove={
          sample ? undefined : (
            <ConfirmDelete
              label="Delete this round"
              question="Delete this round? It cannot be brought back."
              onDelete={() => {
                setLeaving(true);
                removeRound(found.id);
                router.replace("/history");
              }}
            />
          )
        }
      />
      {DEV_TOOLS ? (
        <div className="report-actions">
          <Row ruled>
            <TurnLogTable log={found.record.log} />
          </Row>
        </div>
      ) : null}
    </>
  );
}

export default function ReportPage() {
  return (
    <Suspense fallback={<Row>{null}</Row>}>
      <Report />
    </Suspense>
  );
}
