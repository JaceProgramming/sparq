import type { SessionRecord } from "../../src/harness/record.ts";

/** Whether a value read from a file has the shape of a session record this code can draw. */
export function isSessionRecord(value: unknown): value is SessionRecord {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  const ledger = v.ledger as Record<string, unknown> | null | undefined;
  return (
    v.version === 1 &&
    typeof v.motion === "string" &&
    typeof v.startedAt === "string" &&
    Array.isArray(v.log) &&
    Array.isArray(v.transcript) &&
    typeof ledger === "object" &&
    ledger !== null &&
    Array.isArray(ledger.weakPoints) &&
    Array.isArray(ledger.thesisHistory) &&
    typeof v.stats === "object" &&
    v.stats !== null
  );
}
