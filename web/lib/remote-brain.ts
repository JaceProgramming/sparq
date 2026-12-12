import { LlmFailure } from "../../src/harness/failure.ts";
import type { Brain, CallMeta, ObserveInput, WriteInput } from "../../src/harness/types.ts";
import { BRAIN_PATH, type BrainReply, type BrainRequest } from "./brain-wire.ts";

/**
 * A brain call that did not come back: the server or the API could not be
 * reached, or answered with an error. `retryable` says whether sending the
 * same turn again can help: the server decides it for the API's errors
 * (`passingFault` in src/harness/failure.ts), and a request that never came
 * back can help too. The session was not changed, so the turn can be sent
 * again as it was.
 */
export class BrainCallFailure extends Error {
  retryable: boolean;

  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = "BrainCallFailure";
    this.retryable = retryable;
  }
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/**
 * What a reply means for the session: the result, an LlmFailure the session
 * handles itself, or a BrainCallFailure for the screen. Exported for its tests.
 */
export function unwrap(reply: BrainReply, call: BrainRequest["call"]): unknown {
  if (reply.ok) {
    if (reply.call !== call) throw new BrainCallFailure(`asked to ${call}, answered for ${reply.call}`, false);
    return reply.result;
  }
  if ("llm" in reply) {
    const { failure_class, message, model, usage } = reply.llm;
    throw new LlmFailure(failure_class, message, model, usage);
  }
  throw new BrainCallFailure(reply.error.message, reply.error.retryable);
}

/**
 * The examiner's brain on the server (docs/DECISIONS.md D-026): the same two
 * calls as the model brain, sent to the route that makes them.
 */
export class RemoteBrain implements Brain {
  private send: Fetch;
  // A retry after a failed writer can reuse this round's last successful reading.
  private lastReading?: { key: string; result: ReturnType<Brain["observe"]> };

  constructor(send: Fetch = (input, init) => fetch(input, init)) {
    this.send = send;
  }

  private async call(request: BrainRequest): Promise<unknown> {
    let response: Response;
    try {
      response = await this.send(BRAIN_PATH, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(45000),
      });
    } catch (error) {
      // The request did not leave or did not come back: the connection, not the turn.
      throw new BrainCallFailure(error instanceof Error ? error.message : String(error), true);
    }
    let reply: BrainReply;
    try {
      reply = (await response.json()) as BrainReply;
    } catch {
      // The route always answers with a reply. A page without one is the app itself failing, which sending again does not mend.
      throw new BrainCallFailure(`the server answered ${response.status} with no reply in it`, false);
    }
    return unwrap(reply, request.call);
  }

  async observe(input: ObserveInput) {
    const key = JSON.stringify(input);
    if (this.lastReading?.key === key) return this.lastReading.result;
    const result = this.call({ call: "observe", input }) as ReturnType<Brain["observe"]>;
    this.lastReading = { key, result };
    try {
      return await result;
    } catch (error) {
      if (this.lastReading?.result === result) this.lastReading = undefined;
      throw error;
    }
  }

  async write(input: WriteInput) {
    return (await this.call({ call: "write", input })) as { text: string; meta: CallMeta };
  }
}
