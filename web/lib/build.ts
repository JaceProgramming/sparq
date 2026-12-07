/**
 * True in a development build. The dev panel, the sample rounds and the page of
 * live states are drawn only then; a build for learners does not carry them
 * (docs/UX_GUIDE.md, section 12).
 */
export const DEV_TOOLS = process.env.NODE_ENV === "development";

/** After this long the waiting line changes, so a slow turn does not look like a stopped screen. */
export const SLOW_AFTER_MS = 3000;
