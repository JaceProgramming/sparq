import { limited } from "../../../../lib/budget.ts";
import { hearingKey } from "../../../../../src/voice/voice.ts";
import { type KeyReply, answerKey } from "../../../../lib/voice-wire.ts";

/**
 * A short-lived key for hearing the learner (docs/DECISIONS.md D-026). The
 * browser opens its live transcription connection with this key, so the
 * owner's own key stays on the server. The key opens one connection, within a
 * minute, to the transcription model with its settings locked
 * (`hearingKeyRequest` in src/harness/llm.ts). As with the brain's route, it is
 * made only on a server started for it (`npm run web:live`), and never for a
 * page of another site.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (process.env.SPARQ_LIVE !== "1") {
    const refused: KeyReply = { ok: false, error: { retryable: false, message: "This server was not started to call the model." } };
    return Response.json(refused, { status: 403 });
  }
  return limited(request, 128, bounded => answerKey(bounded, hearingKey, console.log));
}
