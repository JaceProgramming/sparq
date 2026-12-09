/**
 * Which examiner this server's screens have (docs/DECISIONS.md D-026). The
 * owner's live server (`npm run web:live`, SPARQ_LIVE=1) has the model; every
 * other server has the stand-in. web/next.config.ts writes the answer into the
 * screens' code when the server starts, so a screen knows it before it draws
 * anything and never has to ask.
 */
export type Examiner = "stand-in" | "live";

export function thisServersExaminer(): Examiner {
  // Written out whole: Next puts the value in place of these exact words when it builds the page.
  return process.env.SPARQ_EXAMINER === "live" ? "live" : "stand-in";
}
