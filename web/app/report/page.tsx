"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { useInBrowser, useRounds } from "../../components/hooks.ts";
import { ConfirmDelete } from "../../components/keep.tsx";
import { Notice, Row } from "../../components/parts.tsx";
import { ReportView } from "../../components/report-view.tsx";
import { TurnLogTable } from "../../components/turn-log.tsx";
import { DEV_TOOLS } from "../../lib/build.ts";
import { KEPT_HERE } from "../../lib/copy.ts";
import { reportProgress } from "../../lib/progress-model.ts";
import { buildReport } from "../../lib/report-model.ts";
import { removeRound, setAgain } from "../../lib/rounds.ts";
import { SAMPLES } from "../../lib/samples.ts";

function Report() {
  const id = useSearchParams().get("id");
  const rounds = useRounds();
  const inBrowser = useInBrowser();
  const found = useMemo(() => [...rounds, ...(DEV_TOOLS ? SAMPLES : [])].find((round) => round.id === id), [rounds, id]);
  const record = found?.record;
  const unsent = found?.unsent;
  const unseen = found?.unseen;
  const voiceTimings = found?.voiceTimings;
  // Built from the round's record, not from the whole entry: keeping the second answer does not rebuild the report.
  const report = useMemo(() => (record ? buildReport(record, { unsent, unseen, voiceTimings }) : null), [record, unsent, unseen, voiceTimings]);
  const router = useRouter();
  const sample = found !== undefined && !rounds.includes(found);
  const history = useMemo(() => found ? reportProgress(sample ? SAMPLES : rounds, found) : [], [found, rounds, sample]);
  // A sample round is not kept, so its second answer lasts as long as this screen.
  const [tried, setTried] = useState<{ id: string; text: string } | null>(null);
  // The round was deleted here and History is on its way: nothing is said about a round that is not in the browser.
  const [leaving, setLeaving] = useState(false);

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
        report={report}
        history={history}
        again={found.again?.text ?? (tried?.id === found.id ? tried.text : null)}
        onAgain={(text) => (sample ? setTried({ id: found.id, text }) : setAgain(found.id, { text, at: new Date().toISOString() }))}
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
