// Loaded before anything else by the free gate: package.json starts the tests,
// the harness checks and the eval self-test with `node --import` and this file.
//
// The gate is meant to cost nothing, and the stop hook runs it unasked at the
// end of a turn. With this loaded, code that reaches for a real model by
// mistake fails here instead of calling the API on the owner's account: the
// Anthropic SDK sends every request through the global fetch.
//
// It covers the processes started with it. `node --test` hands the flag to the
// process it starts for each test file; a process a test starts on its own does
// not get it, and neither does code that opens a connection some other way
// (node:http, a curl in a child process). docs/QUALITY_GATES.md section 1.

function refuse(input) {
  const target = typeof input === "string" ? input : (input?.url ?? String(input));
  throw new Error(
    `Sparq offline guard: the free gate does not use the network, and something tried to fetch ${target}. ` +
      "A test that needs a model uses the stand-in brain in eval/mock-brain.ts.",
  );
}

// Not writable, so a test cannot put the real fetch back by accident either.
Object.defineProperty(globalThis, "fetch", { value: refuse, writable: false, configurable: false, enumerable: true });
