import type { SessionRecord } from "../../src/harness/record.ts";
import long from "../fixtures/long.json";
import normal from "../fixtures/normal.json";
import quiet from "../fixtures/quiet.json";
import { isSessionRecord } from "./record-check.ts";
import type { StoredRound } from "./rounds.ts";

/**
 * The three invented rounds the screens are built against. They are drawn in a
 * development build only; scripts/make-fixtures.ts writes the files.
 */
function sample(id: string, value: unknown): StoredRound {
  if (!isSessionRecord(value)) throw new Error(`web/fixtures/${id}.json is not a session record: run node scripts/make-fixtures.ts`);
  const record: SessionRecord = value;
  return { id: `sample-${id}`, record, unsent: null, unseen: false, again: null };
}

export const SAMPLES: readonly StoredRound[] = [sample("normal", normal), sample("long", long), sample("quiet", quiet)];
