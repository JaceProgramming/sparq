import { limited } from "../../../lib/budget.ts";
import { ModelBrain } from "../../../../src/harness/brain.ts";
import { defaultConfig } from "../../../../src/harness/config.ts";
import { answerCall, type BrainReply } from "../../../lib/brain-wire.ts";

/**
 * The brain's two calls, on the server (docs/DECISIONS.md D-026). The session
 * runs in the browser and sends the input of one call; this route makes the
 * call with the key the SDK finds in the server's environment, and sends back
 * the result. It calls the model only when the server was started for it
 * (`npm run web:live`, which the owner starts), and never for a page of
 * another site (`foreignRequest` in web/lib/brain-wire.ts). Otherwise it refuses.
 *
 * What it prints to the server's terminal is the cost of each call and how
 * long it took, and for a call that failed, how it failed (`answerCall`).
 * Never the learner's words.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let brain: ModelBrain | undefined;

export async function POST(request: Request) {
  // Read on each call, on the server only. The screens learn which examiner they have from web/next.config.ts.
  if (process.env.SPARQ_LIVE !== "1") {
    const refused: BrainReply = { ok: false, error: { retryable: false, message: "This server was not started to call the model." } };
    return Response.json(refused, { status: 403 });
  }
  return limited(request, 196608, bounded => answerCall(bounded, () => (brain ??= new ModelBrain(defaultConfig())), console.log));
}
