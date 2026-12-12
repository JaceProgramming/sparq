import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultConfig } from "../src/harness/config.ts";
import { SparSession } from "../src/harness/engine.ts";
import { LlmFailure, passingFault } from "../src/harness/failure.ts";
import { check } from "../src/harness/guards.ts";
import { createLedger } from "../src/harness/reducer.ts";
import type { Brain, CallMeta } from "../src/harness/types.ts";
import { answerCall, BRAIN_PATH, type BrainReply, failureReply, foreignRequest, readRequest } from "../web/lib/brain-wire.ts";
import { thisServersExaminer } from "../web/lib/examiner.ts";
import { BrainCallFailure, RemoteBrain, unwrap } from "../web/lib/remote-brain.ts";
import { StandInBrain, standInPlan } from "../web/lib/standin-brain.ts";

const MOTION = "Remote work makes teams less creative.";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
/** What a browser adds to a request from this app's own page on the live server. */
const OWN_PAGE = { host: "127.0.0.1:3100", origin: "http://127.0.0.1:3100", "sec-fetch-site": "same-origin" };

/**
 * A stand-in for the brain's server route: the request crosses as JSON, the
 * stand-in brain answers it, and the answer crosses back as JSON. What the route
 * adds (the live switch, the API) is tested on the route itself below.
 */
function fakeServer(override?: (call: string) => Response | Promise<Response> | undefined) {
  const brain = new StandInBrain({ ...standInPlan(), delayMs: 0 }, defaultConfig().maxWords);
  const calls: string[] = [];
  const send = async (path: string, init: RequestInit): Promise<Response> => {
    assert.equal(path, BRAIN_PATH);
    const headers = new Headers(init.headers);
    for (const [name, value] of Object.entries(OWN_PAGE)) headers.set(name, value);
    assert.equal(foreignRequest(headers), null, "the route would refuse the request the browser sends");
    const asked = readRequest(JSON.parse(String(init.body)));
    assert.notEqual(typeof asked, "string", `the browser sent a request the route would refuse: ${String(asked)}`);
    if (typeof asked === "string") throw new Error(asked);
    calls.push(asked.call);
    const instead = await override?.(asked.call);
    if (instead) return instead;
    if (asked.call === "observe") return json({ ok: true, call: "observe", result: await brain.observe(asked.input) } satisfies BrainReply);
    return json({ ok: true, call: "write", result: await brain.write(asked.input) } satisfies BrainReply);
  };
  return { send, calls };
}

test("a round runs on the remote brain: each turn crosses as an observe call and a write call, and the line passes the guards", async () => {
  const { send, calls } = fakeServer();
  const session = new SparSession(new RemoteBrain(send), defaultConfig({ resilient: true }), MOTION);
  session.open();
  const turn = await session.respond("I agree. Remote teams lose the chance meetings where ideas start.");
  assert.deepEqual(calls, ["observe", "write"]);
  assert.equal(turn.turn, 1);
  assert.equal(check(turn.final, turn.move, defaultConfig().maxWords).ok, true, `the line that came back is one the harness would say: ${turn.final}`);
});

test("a turn that did not reach the model leaves the session as it was, and the same turn can be sent again", async () => {
  let down = true;
  const { send } = fakeServer(() => (down ? json({ ok: false, error: { retryable: true, message: "503 from the API" } } satisfies BrainReply, 502) : undefined));
  const session = new SparSession(new RemoteBrain(send), defaultConfig({ resilient: true }), MOTION);
  session.open();
  await assert.rejects(session.respond("I agree."), (error: unknown) => error instanceof BrainCallFailure && error.retryable);
  assert.equal(session.ledger.counters.turn, 0);
  assert.equal(session.transcript.length, 1);
  down = false;
  const turn = await session.respond("I agree.");
  assert.equal(turn.turn, 1);
});

test("a model that came back with nothing usable is handled by the session, as with the model brain on the server", async () => {
  // The observer was cut off: a live session carries on with a neutral reading.
  const { send } = fakeServer((call) => (call === "observe" ? json({ ok: false, llm: { failure_class: "truncated", message: "cut off" } } satisfies BrainReply) : undefined));
  const session = new SparSession(new RemoteBrain(send), defaultConfig({ resilient: true }), MOTION);
  session.open();
  const turn = await session.respond("I agree.");
  assert.equal(turn.observerFailed, true);
  assert.equal(turn.turn, 1);
});

test("a reply is the result, a failure the session handles, or a failure for the screen", () => {
  const meta = { model: "m", usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, latencyMs: 5 };
  assert.deepEqual(unwrap({ ok: true, call: "write", result: { text: "Why?", meta } }, "write"), { text: "Why?", meta });
  assert.throws(() => unwrap({ ok: true, call: "write", result: { text: "Why?", meta } }, "observe"), BrainCallFailure);
  assert.throws(
    () => unwrap({ ok: false, llm: { failure_class: "refusal", message: "declined", model: "m" } }, "write"),
    (error: unknown) => error instanceof LlmFailure && error.failure_class === "refusal" && error.model === "m",
  );
  assert.throws(
    () => unwrap({ ok: false, error: { retryable: false, message: "not started for the model" } }, "write"),
    (error: unknown) => error instanceof BrainCallFailure && !error.retryable,
  );
});

test("a request that never came back can be sent again; a page with no reply in it cannot", async () => {
  const input = { ledger: createLedger(MOTION), userText: "I agree.", recent: [] };
  const offline = new RemoteBrain(async () => {
    throw new TypeError("fetch failed");
  });
  await assert.rejects(offline.observe(input), (error: unknown) => error instanceof BrainCallFailure && error.retryable);
  // The route always answers with a reply; a page without one is the app failing, the same way each time.
  const page = new RemoteBrain(async () => new Response("<html>Internal Server Error</html>", { status: 500 }));
  await assert.rejects(page.observe(input), (error: unknown) => error instanceof BrainCallFailure && !error.retryable);
  const refused = new RemoteBrain(async () => new Response("Forbidden", { status: 403 }));
  await assert.rejects(refused.observe(input), (error: unknown) => error instanceof BrainCallFailure && !error.retryable);
});

/** An error the way the SDK throws one for an HTTP status. */
function apiError(status: number, message = `got status: ${status}`): Error {
  return Object.assign(new Error(message), { name: "ApiError", status });
}

test("only a call that could not get through, or that met a timeout, a rate limit or the API's own trouble, is worth sending again", () => {
  const abort = Object.assign(new Error("This operation was aborted"), { name: "AbortError" });
  for (const error of [new TypeError("fetch failed"), abort, apiError(408), apiError(429), apiError(500), apiError(503)]) {
    assert.equal(passingFault(error), true, `${error.name} ${error.message}`);
  }
  // A missing or refused key, a request the API rejects, a fault in this code: the same again every time.
  const missingKey = new Error("API key must be set when using the Gemini API.");
  const bug = new TypeError("Cannot read properties of undefined (reading 'ledger')");
  for (const error of [apiError(400, "API key not valid"), apiError(401), apiError(403), apiError(404), missingKey, bug, new LlmFailure("empty", "no text"), "a string"]) {
    assert.equal(passingFault(error), false, String(error));
  }
});

test("the route sends back a call that came back empty as itself, and any other failure with whether to send again", () => {
  const empty = failureReply(new LlmFailure("truncated", "cut off", "m"));
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body, { ok: false, llm: { failure_class: "truncated", message: "No usable model output.", model: "m", usage: undefined } });
  const busy = failureReply(apiError(503));
  assert.equal(busy.status, 502);
  assert.equal("error" in busy.body && busy.body.error.retryable, true);
  for (const error of [apiError(400, "API key not valid"), new Error("API key must be set when using the Gemini API.")]) {
    const reply = failureReply(error);
    assert.equal("error" in reply.body && reply.body.error.retryable, false, String(error));
  }
  // What the route sends, the browser reads back to the same meaning.
  assert.throws(() => unwrap(empty.body, "observe"), (error: unknown) => error instanceof LlmFailure && error.failure_class === "truncated");
  assert.throws(() => unwrap(busy.body, "observe"), (error: unknown) => error instanceof BrainCallFailure && error.retryable);
});

test("the route serves this app's own page on this computer and no other site", () => {
  const request = (headers: Record<string, string>) => new Headers({ "content-type": "application/json", ...headers });
  assert.equal(foreignRequest(request(OWN_PAGE)), null);
  assert.equal(foreignRequest(request({ host: "localhost:3100", origin: "http://localhost:3100", "sec-fetch-site": "same-origin" })), null);
  // A program on this computer sends neither header, and is not refused here. An agent's command that names the
  // live server's port is stopped by the hook before it runs (docs/HARNESS_ENGINEERING.md section 4).
  assert.equal(foreignRequest(request({ host: "127.0.0.1:3100" })), null);

  const refused = [
    { ...OWN_PAGE, "sec-fetch-site": "cross-site" },
    { ...OWN_PAGE, "sec-fetch-site": "same-site" },
    { ...OWN_PAGE, origin: "https://pages.example" },
    { ...OWN_PAGE, origin: "null" },
    // A name of another site that is made to point at this computer.
    { host: "pages.example:3100", origin: "http://pages.example:3100", "sec-fetch-site": "same-origin" },
    { host: "192.168.0.7:3100" },
  ];
  for (const headers of refused) assert.equal(typeof foreignRequest(request(headers)), "string", JSON.stringify(headers));
  // A page of another site can send a plain-text body without asking; it cannot send JSON without asking.
  assert.equal(typeof foreignRequest(new Headers({ ...OWN_PAGE, "content-type": "text/plain;charset=UTF-8" })), "string");
  assert.equal(typeof foreignRequest(new Headers({ host: "127.0.0.1:3100" })), "string");
});

test("the live route answers each call with its result or its failure, and prints the cost but never the learner's words", async () => {
  const words = "I agree. Remote teams lose the hallway talk where ideas start.";
  const meta: CallMeta = { model: "gemini-test", usage: { input_tokens: 120, output_tokens: 30, cache_read_input_tokens: 80, cache_creation_input_tokens: 0 }, latencyMs: 412.4 };
  const plain = new StandInBrain({ ...standInPlan(), delayMs: 0 }, defaultConfig().maxWords);
  const ledger = createLedger(MOTION);
  const observe = JSON.stringify({ call: "observe", input: { ledger, userText: words, recent: [] } });
  const write = JSON.stringify({ call: "write", input: { ledger, move: { kind: "probe_definition", term: "creative" }, userText: words, recent: [] } });
  const answer = async (body: string, brain: () => Brain) => {
    const lines: string[] = [];
    const request = new Request("http://127.0.0.1:3100/api/brain", { method: "POST", body, headers: { "content-type": "application/json", ...OWN_PAGE } });
    const response = await answerCall(request, brain, (line) => lines.push(line));
    for (const line of lines) assert.ok(!line.includes("hallway"), `the terminal shows the learner's words: ${line}`);
    return { status: response.status, reply: (await response.json()) as BrainReply, lines };
  };
  const brainThat = (fail: (call: "observe" | "write") => unknown): Brain => ({
    observe: async (input) => {
      const failure = fail("observe");
      if (failure !== undefined) throw failure;
      return { observation: (await plain.observe(input)).observation, meta };
    },
    write: async (input) => {
      const failure = fail("write");
      if (failure !== undefined) throw failure;
      return { text: (await plain.write(input)).text, meta };
    },
  });
  const working = brainThat(() => undefined);

  const observed = await answer(observe, () => working);
  assert.equal(observed.status, 200);
  assert.equal(observed.reply.ok && observed.reply.call, "observe");
  assert.deepEqual(observed.lines, ["[brain] observe gemini-test in 200 out 30 412 ms"]);
  const written = await answer(write, () => working);
  assert.equal(written.reply.ok && written.reply.call === "write" && typeof written.reply.result.text, "string");
  assert.deepEqual(written.lines, ["[brain] write gemini-test in 200 out 30 412 ms"]);

  // A model that came back with nothing usable crosses as itself, for the session to handle.
  const refused = await answer(observe, () => brainThat(() => new LlmFailure("refusal", "declined", "gemini-test")));
  assert.equal(refused.status, 200);
  assert.equal(!refused.reply.ok && "llm" in refused.reply && refused.reply.llm.failure_class, "refusal");
  assert.deepEqual(refused.lines, ["[brain] observe gemini-test refusal"]);
  // A reply cut off at the output limit was still paid for, and its tokens are counted with the rest.
  const cut = await answer(write, () => brainThat(() => new LlmFailure("truncated", "cut off", "gemini-test", { ...meta.usage, output_tokens: 1024 })));
  assert.deepEqual(cut.lines, ["[brain] write gemini-test truncated in 200 out 1024"]);

  const busy = await answer(write, () => brainThat((call) => (call === "write" ? apiError(429, "Resource exhausted") : undefined)));
  assert.equal(busy.status, 502);
  assert.equal(!busy.reply.ok && "error" in busy.reply && busy.reply.error.retryable, true);
  assert.deepEqual(busy.lines, ["[brain] write failed: ApiError 429, can be sent again."]);

  // A brain that cannot be made, as when the server finds no key, fails the call the same way each time.
  const unmade = await answer(observe, () => {
    throw new Error("API key must be set when using the Gemini API.");
  });
  assert.equal(unmade.status, 502);
  assert.equal(!unmade.reply.ok && "error" in unmade.reply && unmade.reply.error.retryable, false);
  assert.deepEqual(unmade.lines, ["[brain] observe failed: Error no status."]);
});

test("the live route makes no call for a request it refuses", async () => {
  let made = 0;
  const brain = (): Brain => {
    made++;
    throw new Error("no call should have been made");
  };
  const body = JSON.stringify({ call: "observe", input: { ledger: createLedger(MOTION), userText: "I agree.", recent: [] } });
  const send = (sent: string, headers: Record<string, string>) =>
    answerCall(new Request("http://127.0.0.1:3100/api/brain", { method: "POST", body: sent, headers }), brain, () => {});
  assert.equal((await send(body, { "content-type": "application/json", ...OWN_PAGE, "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await send(body, { ...OWN_PAGE, "content-type": "text/plain" })).status, 403);
  assert.equal((await send("not json", { "content-type": "application/json", ...OWN_PAGE })).status, 400);
  assert.equal((await send(JSON.stringify({ call: "observe", input: {} }), { "content-type": "application/json", ...OWN_PAGE })).status, 400);
  assert.equal(made, 0);
});

test("the route acts only on the shape of a brain call", () => {
  const ledger = createLedger(MOTION);
  assert.notEqual(typeof readRequest({ call: "observe", input: { ledger, userText: "I agree.", recent: [] } }), "string");
  assert.notEqual(typeof readRequest({ call: "write", input: { ledger, move: { kind: "probe_definition", term: "creative" }, userText: null, recent: [] } }), "string");
  for (const bad of [null, [], "observe", { call: "delete", input: { ledger, recent: [] } }, { call: "observe", input: { ledger, recent: [] } }, { call: "write", input: { ledger, recent: [] } }, { call: "write", input: { ledger, move: "probe_definition", userText: null, recent: [] } }, { call: "observe", input: { userText: "x", recent: [] } }]) {
    assert.equal(typeof readRequest(bad), "string", JSON.stringify(bad));
  }
});

test("the screens have the model as the examiner only on a server started for it", async () => {
  const before = { live: process.env.SPARQ_LIVE, examiner: process.env.SPARQ_EXAMINER };
  try {
    // web/next.config.ts writes the answer into the screens' code from the same switch the route reads.
    // The live server builds into a folder of its own: Next lets one development server use a folder at a time.
    const configured = async (live: string | undefined) => {
      if (live === undefined) delete process.env.SPARQ_LIVE;
      else process.env.SPARQ_LIVE = live;
      const file = `../web/next.config.ts?live=${String(live)}`;
      const { env, distDir } = ((await import(file)) as { default: { env?: Record<string, string>; distDir?: string } }).default;
      return [env?.SPARQ_EXAMINER, distDir];
    };
    assert.deepEqual(await configured("1"), ["live", ".next-live"]);
    assert.deepEqual(await configured(undefined), ["stand-in", ".next"]);
    assert.deepEqual(await configured("0"), ["stand-in", ".next"]);
    assert.deepEqual(await configured("true"), ["stand-in", ".next"]);

    process.env.SPARQ_EXAMINER = "live";
    assert.equal(thisServersExaminer(), "live");
    for (const other of ["stand-in", "", "1"]) {
      process.env.SPARQ_EXAMINER = other;
      assert.equal(thisServersExaminer(), "stand-in", other);
    }
    delete process.env.SPARQ_EXAMINER;
    assert.equal(thisServersExaminer(), "stand-in");
  } finally {
    for (const [name, value] of [["SPARQ_LIVE", before.live], ["SPARQ_EXAMINER", before.examiner]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("the route calls nothing unless the server was started for it, and refuses another site and a body that is not a brain call", async () => {
  const before = process.env.SPARQ_LIVE;
  const route = await import("../web/app/api/brain/route.ts");
  const call = JSON.stringify({ call: "observe", input: { ledger: createLedger(MOTION), userText: "I agree.", recent: [] } });
  const post = (body: string, headers: Record<string, string> = OWN_PAGE) =>
    route.POST(new Request("http://127.0.0.1:3100/api/brain", { method: "POST", body, headers: { "content-type": "application/json", ...headers } }));
  try {
    delete process.env.SPARQ_LIVE;
    const off = await post(call);
    assert.equal(off.status, 403);
    assert.equal(((await off.json()) as BrainReply).ok, false);
    assert.equal((route as Record<string, unknown>).GET, undefined, "the screens learn which examiner they have from the config, not from the route");

    process.env.SPARQ_LIVE = "1";
    const elsewhere = await post(call, { ...OWN_PAGE, origin: "https://pages.example", "sec-fetch-site": "cross-site" });
    assert.equal(elsewhere.status, 403);
    assert.deepEqual(await elsewhere.json(), { ok: false, error: { retryable: false, message: "the request comes from another site" } });
    assert.equal((await post("not json")).status, 400);
    assert.equal((await post(JSON.stringify({ call: "observe", input: {} }))).status, 400);
  } finally {
    if (before === undefined) delete process.env.SPARQ_LIVE;
    else process.env.SPARQ_LIVE = before;
  }
});

test("a retried writing failure reuses the observation for the same unchanged turn",async()=>{
 let fail=true;
 const {send,calls}=fakeServer(call=>call==="write" && fail ?json({ok:false,error:{retryable:true,message:"Unavailable"}} satisfies BrainReply,502):undefined);
 const session=new SparSession(new RemoteBrain(send),defaultConfig(),MOTION);
 session.open();
 await assert.rejects(session.respond("I agree."));
 fail=false;
 await session.respond("I agree.");
 assert.deepEqual(calls,["observe","write","write"]);
});
