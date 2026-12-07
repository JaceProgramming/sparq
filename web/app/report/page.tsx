"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";
import { useInBrowser, useRounds } from "../../components/hooks.ts";
import { Notice, Row } from "../../components/parts.tsx";
import { ReportView } from "../../components/report-view.tsx";
import { TurnLogTable } from "../../components/turn-log.tsx";
import { DEV_TOOLS } from "../../lib/build.ts";
import { buildReport } from "../../lib/report-model.ts";
import { SAMPLES } from "../../lib/samples.ts";

function Report() {
  const id = useSearchParams().get("id");
  const rounds = useRounds();
  const inBrowser = useInBrowser();
  const found = useMemo(() => [...rounds, ...(DEV_TOOLS ? SAMPLES : [])].find((round) => round.id === id), [rounds, id]);
  const report = useMemo(() => (found ? buildReport(found.record, found.unsent) : null), [found]);

  // Rounds live in the tab, so the server and the first paint cannot know whether this one exists.
  if (!inBrowser) return <Row>{null}</Row>;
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
          This round is not in this tab any more. Rounds are kept in this tab only, until it is closed or reloaded.
        </Notice>
      </Row>
    );
  }
  return (
    <>
      <ReportView report={report} />
      {DEV_TOOLS ? (
        <Row ruled>
          <TurnLogTable log={found.record.log} />
        </Row>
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
