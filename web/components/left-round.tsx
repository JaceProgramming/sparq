"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { stoppedAndKept } from "../lib/copy.ts";
import { clearLeft } from "../lib/rounds.ts";
import { useLeftRound } from "./hooks.ts";
import { Notice, Row } from "./parts.tsx";

/**
 * The round the learner walked away from: where it stopped, that it is kept,
 * and the way to its report (docs/UX_GUIDE.md, section 5.3). It is shown on
 * every screen until the report is opened or another round starts, because the
 * learner may have gone anywhere.
 */
function LeftRound() {
  const left = useLeftRound();
  const path = usePathname();
  const id = useSearchParams().get("id");
  const onItsReport = left !== null && path === "/report" && id === left.id;

  // Its report is open: the learner has found it, however they got there.
  useEffect(() => {
    if (onItsReport) clearLeft();
  }, [onItsReport]);

  if (!left || onItsReport) return null;
  const { counters } = left.record.ledger;
  const { maxTurns } = left.record.settings;
  return (
    <Row>
      <Notice
        actions={
          <Link href={`/report?id=${left.id}`} className="btn">
            Open report
          </Link>
        }
      >
        {stoppedAndKept(Math.min(counters.turn + 1, maxTurns), maxTurns)}
      </Notice>
    </Row>
  );
}

export function LeftRoundNotice() {
  // The address is read in the browser, so a server render draws nothing here.
  return (
    <Suspense fallback={null}>
      <LeftRound />
    </Suspense>
  );
}
