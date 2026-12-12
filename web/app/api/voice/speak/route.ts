import { limited } from "../../../../lib/budget.ts";
import { readAloud } from "../../../../../src/voice/voice.ts";
import { type SpeakReply, answerSpeak } from "../../../../lib/voice-wire.ts";

/**
 * The examiner's line read aloud, on the server (docs/DECISIONS.md D-010,
 * D-026). The browser sends the line the session gave and the voice the
 * learner chose; this route has the speech model read it with the key the SDK
 * finds in the server's environment, and sends back the audio. As with the
 * brain's route, it calls the model only on a server started for it
 * (`npm run web:live`), and never for a page of another site.
 *
 * What it prints to the server's terminal is the model, the voice, the length
 * of the line and how long the reading took (`answerSpeak`). Never the line.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (process.env.SPARQ_LIVE !== "1") {
    const refused: SpeakReply = { ok: false, error: { retryable: false, message: "This server was not started to call the model." } };
    return Response.json(refused, { status: 403 });
  }
  return limited(request, 8192, bounded => answerSpeak(bounded, readAloud, console.log));
}
