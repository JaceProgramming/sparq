/** Motions a round can be about: one statement each, with two sides. Invented for this product. */
export const MOTIONS: readonly string[] = [
  "Remote work makes teams less creative.",
  "A startup should charge for its product from the first day.",
  "Junior developers learn more in a large company than in a small one.",
  "Meetings should be replaced by written documents.",
  "Universities should stop requiring attendance at lectures.",
  "Cities should close their centres to private cars.",
];

/** Fewest learner turns the web app offers, enough for an opening answer and a synthesis. */
export const MIN_TURNS = 2;

/** Round lengths offered in setup and Settings, including the harness default. */
export const TURN_CHOICES: readonly number[] = [MIN_TURNS, 3, 6, 8, 12, 16];

/**
 * Whether a motion the learner wrote can open a round. The opening line reads
 * the motion out as it is and no guard checks it, so the screen takes only one
 * statement with no question mark (docs/UX_GUIDE.md, section 4).
 */
export function motionProblem(text: string): "empty" | "question" | "many" | null {
  const motion = text.trim();
  if (motion === "") return "empty";
  if (motion.includes("?")) return "question";
  // A full stop or an exclamation mark with more text after it starts a second sentence.
  if (/[.!]\s+\S/.test(motion)) return "many";
  return null;
}
