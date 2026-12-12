import library from "./library.ts";
import { check, openingLine } from "../../src/harness/guards.ts";

export const topics = library.flatMap(({area,role,items}) => items.map(item => ({area,role,motion:item+"."})));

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

/** Keep the entire opening within the same limits as follow-up questions. */
export function motionProblem(text: string): "empty" | "question" | "many" | "length" | "wording" | null {
  const motion = text.trim().normalize("NFKC");
  if (!motion) return "empty";
  if (motion.length > 160 || motion.split(/\s+/).length > 14) return "length";
  if (/[?¿؟]/u.test(motion)) return "question";
  const plain = motion.replace(/\b(?:[a-z]\.){2,}(?=\s|$)/gi, "abbr").replace(/\b(Mr|Ms|Mrs|Dr|Prof)\.(?=\s)/g,"$1").replace(/(\d)\.(?=\d)/g,"$1");
  if (/[.!。]\s*\S|[\n\r]/u.test(plain)) return "many";
  return check(openingLine(motion), {kind:"open"},25).ok ? null : "wording";
}
