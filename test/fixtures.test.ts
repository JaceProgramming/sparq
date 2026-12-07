import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { FIXTURE_DIR, SCRIPTS, build, fileText } from "../scripts/make-fixtures.ts";
import { check } from "../src/harness/guards.ts";
import { isSessionRecord } from "../web/lib/record-check.ts";

// The screens are built against three session records. They are only worth building against while they are
// what the harness produces today, so each file is rebuilt here and compared.

test("the fixture records are what the harness produces from their scripts today", async () => {
  for (const script of SCRIPTS) {
    const path = join(FIXTURE_DIR, `${script.name}.json`);
    assert.ok(existsSync(path), `${script.name}.json is missing: run node scripts/make-fixtures.ts`);
    const built = fileText(await build(script));
    assert.ok(readFileSync(path, "utf8") === built, `${script.name}.json is out of date: run node scripts/make-fixtures.ts and look at the screens again`);
  }
});

test("the fixture records have the shape a screen checks for, and every examiner line in them passes the guards", async () => {
  for (const script of SCRIPTS) {
    const record: unknown = JSON.parse(readFileSync(join(FIXTURE_DIR, `${script.name}.json`), "utf8"));
    assert.ok(isSessionRecord(record), `${script.name}.json is not a session record`);
    for (const entry of record.log) {
      assert.deepEqual(check(entry.final, entry.move, record.settings.maxWords).violations, [], `${script.name}, turn ${entry.turn}: ${entry.final}`);
    }
  }
  assert.ok(!isSessionRecord({ version: 2 }), "a record of another version is not drawn");
  assert.ok(!isSessionRecord(null));
});

test("the three records are the three cases a screen has to hold: ordinary, long, and hardly any words", async () => {
  const [normal, long, quiet] = await Promise.all(SCRIPTS.map(build));
  assert.ok(normal && long && quiet);

  assert.equal(normal.ended, "closed");
  assert.ok(normal.ledger.weakPoints.some((w) => w.resolvedTurn === null), "something is left open");
  assert.ok(normal.ledger.weakPoints.some((w) => w.resolvedTurn !== null), "something was closed later");
  assert.ok(normal.log.some((e) => e.repair !== "none"), "one draft was repaired, for the debug view");

  assert.equal(long.ledger.counters.turn, 12);
  assert.ok(long.stats.wordsPerTurn > 50, "the answers are long");
  assert.ok(long.log.some((e) => e.observerFailed), "one turn was not read");
  assert.ok(long.ledger.contradictions.some((c) => c.raised), "two statements were set side by side");
  assert.equal(long.ledger.thesisHistory.filter((t) => t.from === "learner").length, 2, "the claim moved once");

  assert.equal(quiet.ended, "stopped");
  assert.ok(quiet.stats.silentTurns >= 5 && quiet.stats.words < 12, "hardly any words");
  assert.equal(quiet.ledger.thesisHistory.at(-1)?.from, "motion", "the motion stood in for a claim");
  assert.ok(quiet.ledger.weakPoints.some((w) => w.kind === "unanswered"));
});
