import type { TurnLog } from "../../src/harness/engine.ts";

/**
 * The debug view (docs/UX_GUIDE.md, section 12): what the harness did on each
 * turn, straight from the turn log. Development builds only. Nothing here is
 * worked out by the screen.
 */
export function TurnLogTable({ log }: { log: TurnLog[] }) {
  return (
    <details>
      <summary className="link inline-flex min-h-12 cursor-pointer items-center text-sm">Turn log (development only)</summary>
      <ol className="pt-2">
        {log.map((entry) => (
          <li key={entry.turn} className="border-b border-rule py-3 text-sm">
            <p className="font-mono">
              {`${entry.turn}  ${entry.stateBefore} > ${entry.stateAfter}  ${entry.kind ?? "-"}${entry.silent ? " (silent)" : ""}${entry.observerFailed ? " (observer call did not parse)" : ""}  >  ${entry.move.kind}`}
            </p>
            {entry.observation ? <p className="noted text-soft">{`observed: ${entry.observation.summary}`}</p> : null}
            {entry.repair === "none" ? null : (
              <p className="noted text-soft">{`draft: ${entry.draft}  [${entry.draftViolations.join(", ")}] repaired by: ${entry.repair}`}</p>
            )}
            <p className="noted">{`final: ${entry.final}`}</p>
            <p className="font-mono text-muted">{`observe ${Math.round(entry.ms.observe)} ms, write ${Math.round(entry.ms.write)} ms, rewrite ${Math.round(entry.ms.rewrite)} ms, total ${Math.round(entry.ms.total)} ms`}</p>
          </li>
        ))}
      </ol>
    </details>
  );
}
