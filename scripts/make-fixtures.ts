import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defaultConfig } from "../src/harness/config.ts";
import { SparSession } from "../src/harness/engine.ts";
import { LlmFailure } from "../src/harness/failure.ts";
import { fallbackLine } from "../src/harness/guards.ts";
import { type Observation, neutralObservation } from "../src/harness/observation.ts";
import { type SessionRecord, sessionRecord } from "../src/harness/record.ts";
import { type Brain, type CallMeta, ZERO_USAGE } from "../src/harness/types.ts";

/**
 * The three session records the screens are built against (docs/UX_GUIDE.md,
 * section 13): an ordinary round, twelve turns of long answers, and a round in
 * which the learner hardly spoke. Each is a real SparSession run on a scripted
 * stand-in, so the states, moves and ledger are what the harness produces; only
 * what the learner said and how it was observed is written here. Every line is
 * invented. No one's session was copied.
 *
 *   node scripts/make-fixtures.ts     write web/fixtures/*.json
 *
 * test/fixtures.test.ts fails when the files no longer match what this builds.
 */

type Reading = Partial<Observation> | "unreadable";

interface ScriptedTurn {
  /** What the learner says. "" is a turn with no words. */
  said: string;
  /** What the observer reports, over a neutral observation. "unreadable": the observer call fails. */
  seen?: Reading;
  /** The writer's draft for the reply. Without one the writer gives the fixed line for the move. */
  draft?: string;
}

interface Script {
  name: string;
  motion: string;
  maxTurns: number;
  startedAt: string;
  /** Minutes the round took. */
  minutes: number;
  turns: ScriptedTurn[];
}

const META: CallMeta = { model: "fixture", usage: ZERO_USAGE, latencyMs: 0 };

/** Run one script through a session and return its record, with the measured times set to fixed values. */
export async function build(script: Script): Promise<SessionRecord> {
  const cfg = defaultConfig({ maxTurns: script.maxTurns, resilient: true });
  let index = 0;
  const brain: Brain = {
    async observe({ userText }) {
      const seen = script.turns[index]?.seen;
      if (seen === "unreadable") throw new LlmFailure("unparsed", "fixture: the observer's reply could not be read", META.model, META.usage);
      return { observation: { ...neutralObservation(userText.slice(0, 120)), ...seen }, meta: META };
    },
    async write({ move, ledger, rejected }) {
      const draft = rejected ? undefined : script.turns[index]?.draft;
      return { text: draft ?? fallbackLine(move, ledger.topic, cfg.maxWords), meta: META };
    },
  };
  const session = new SparSession(brain, cfg, script.motion);
  session.open();
  for (const [i, turn] of script.turns.entries()) {
    if (session.done) throw new Error(`${script.name}: the round closed before scripted turn ${i + 1}`);
    index = i;
    await session.respond(turn.said);
  }
  const started = new Date(script.startedAt);
  const record = sessionRecord(session, {
    input: "text",
    startedAt: started.toISOString(),
    endedAt: new Date(started.getTime() + script.minutes * 60_000).toISOString(),
  });
  // Times are measured while the script runs. Fixed values keep the files the same from run to run.
  for (const entry of record.log) {
    const calls = entry.calls.length;
    entry.ms = entry.turn === 0 ? { observe: 0, write: 0, rewrite: 0, total: 0 } : { observe: entry.silent ? 0 : 420, write: 380, rewrite: calls > 2 ? 360 : 0, total: (entry.silent ? 0 : 420) + 380 + (calls > 2 ? 360 : 0) };
  }
  return record;
}

const stated = (thesis: string, more: Partial<Observation> = {}): Partial<Observation> => ({ stance: "states", thesis, ...more });
const DODGE: Partial<Observation> = { addresses_question: "no" };
const STUCK: Partial<Observation> = { engagement: "stuck", addresses_question: "no", stance: "none" };

export const SCRIPTS: Script[] = [
  {
    name: "normal",
    motion: "Remote work makes teams less creative.",
    maxTurns: 8,
    startedAt: "2026-12-05T09:30:00.000Z",
    minutes: 11,
    turns: [
      {
        said: "Um, I think remote work is basically bad for creative teams, you know, because people share fewer ideas.",
        seen: stated("Remote teams come up with fewer new ideas.", { vague_terms: ["creative"], summary: "They said remote teams share fewer ideas." }),
      },
      {
        said: "By creative I mean the team produces good ideas that change the product, not small fixes.",
        seen: {
          summary: "They defined creative as ideas that change the product.",
          resolved_terms: [{ term: "creative", meaning: "ideas that change the product, not small fixes" }],
          vague_terms: ["good ideas"],
        },
      },
      {
        said: "Well, the bigger question is whether offices even make sense any more, honestly.",
        seen: { ...DODGE, summary: "They asked whether offices still make sense." },
      },
      {
        said: "Good ideas are, like I said, the ones that are really new. It is kind of hard to say more than that.",
        seen: { summary: "They said good ideas are the ones that are new." },
      },
      {
        said: "In my last team we had maybe two new product ideas in a whole year of working from home.",
        seen: { support: "anecdote", summary: "They gave their last team as an example.", new_claims: ["My last team had about two new product ideas in a year at home."] },
        draft: "Good example. What is one specific case, with a name or a number, that shows it for other teams?",
      },
      {
        said: "I think a lot of teams are the same. Everybody I know says things got quieter.",
        seen: { support: "anecdote", summary: "They said people they know report the same." },
      },
      {
        said: "A 2021 study of about 60,000 Microsoft staff found that people talked to fewer colleagues outside their own group after going remote. Some remote teams still do well, but those already know the work.",
        seen: { support: "concrete", summary: "They cited a 2021 study of Microsoft staff.", new_claims: ["Remote staff talked to fewer colleagues outside their group."] },
      },
      {
        said: "My claim now is that remote work cuts new ideas in teams that are still learning the product. Teams that know the work lose less.",
        seen: { stance: "revises", thesis: "Remote work cuts new ideas in teams that are still learning the product.", summary: "They narrowed the claim to teams still learning the product." },
      },
    ],
  },
  {
    name: "long",
    motion: "A startup should charge for its product from the first day.",
    maxTurns: 12,
    startedAt: "2026-12-06T18:05:00.000Z",
    minutes: 17,
    turns: [
      {
        said:
          "I agree with the motion, and I would go further than that. A startup that gives its product away for free in the first months is basically collecting compliments, not information, because people will say nice things about anything that costs them nothing. The only real signal that a product solves a problem is that somebody pays for it, even a small amount, and the earlier a founder sees that signal the less time and money is wasted on building the wrong thing.",
        seen: stated("A startup should charge from day one because payment is the only real signal of value.", {
          vague_terms: ["real signal", "value"],
          summary: "They said payment is the only real signal that a product has value.",
        }),
      },
      {
        said:
          "By a real signal I mean a decision that costs the customer something. When a person fills in a survey or clicks a button that says they are interested, it costs them nothing, so it tells you nothing about what they will do later. When they type in a card number, they have compared your product with the other things they could buy with that money. That comparison is the signal. It does not have to be a large amount, I think even five dollars a month is enough to separate people who are curious from people who have the problem.",
        seen: {
          summary: "They defined a real signal as a decision that costs the customer something.",
          resolved_terms: [{ term: "real signal", meaning: "a decision that costs the customer something, such as paying" }],
          new_claims: ["Even five dollars a month separates curious people from people with the problem."],
        },
      },
      {
        said:
          "Value is harder to define, honestly. I would say a product has value for a customer when it saves them more time or money than it costs, and they can see that themselves without the founder explaining it. So value is not what the founder thinks the product is worth, it is the gap between the price and the cost of the customer's problem. If that gap is not visible to the customer in the first week, then for that customer there is no value yet, whatever the product does.",
        seen: {
          summary: "They defined value as the visible gap between the price and the cost of the customer's problem.",
          resolved_terms: [{ term: "value", meaning: "the gap between the price and what the problem costs the customer, visible to the customer" }],
        },
      },
      {
        said:
          "The evidence I have is mostly from my own work. I worked at a small company that built a scheduling tool for clinics. For eight months it was free and we had about four hundred clinics using it, and we thought that was a lot. When we started charging thirty dollars a month, around three hundred and fifty of them left in the first two months. The fifty that stayed told us exactly which two features they were paying for, and those were not the features we had spent most of our time on.",
        seen: {
          support: "concrete",
          summary: "They described a scheduling tool that lost 350 of 400 free clinics when it began to charge.",
          new_claims: ["A free scheduling tool lost about 350 of 400 clinics when it started charging."],
        },
      },
      {
        said:
          "What do you think, though? You must have seen more of these cases than I have. Is it not obvious that charging early is the safer choice for a founder?",
        seen: { asks_examiner_opinion: true, summary: "They asked what the examiner thinks." },
      },
      {
        said:
          "The strongest case against my claim is a product that only works when many people use it, like a messaging app or a marketplace. If you charge from the first day, nobody joins, and a network with nobody in it has no value for anybody, so you never get the signal at all. I accept that. But I think those products are a small share of startups, and even there you can charge one side, for example the sellers in a marketplace, from the first day and keep the other side free.",
        seen: {
          summary: "They named network products as the strongest case against and said one side can still be charged.",
          new_claims: ["In a marketplace one side can be charged from the first day."],
        },
      },
      {
        said:
          "I already said this. Payment is the only signal that matters, and a startup should charge from the first day because payment is the only signal that matters. Free users tell you nothing.",
        seen: { repeats_without_new_support: true, summary: "They restated that payment is the only signal that matters." },
      },
      {
        said:
          "Free users are useful for one thing, which is finding bugs, and I admit that a free period of a few weeks with a small group can make the product stable before anybody pays. So free users do tell you something, just not whether the product is worth money. I would still not call that a launch. The day the product is offered to the public is the day it should have a price.",
        seen: {
          summary: "They said a short free period with a small group is useful for finding bugs.",
          contradiction: { claim_id: "c1", why: "they now say a free period before charging is useful, which the first claim ruled out" },
          new_claims: ["A free period of a few weeks with a small group can make the product stable."],
        },
      },
      {
        said:
          "It fits if I am more careful about the words. From day one of the public launch the product should have a price. Before the launch, a closed test with a few users can be free, because the purpose of that test is to find faults and not to learn about demand. I did not make that difference at the start, and I should have, so I take back the part where I said free use is always a waste.",
        seen: {
          stance: "revises",
          thesis: "A startup should charge from the first day of its public launch; a closed test before that can be free.",
          summary: "They revised the claim: charge from public launch, a closed test before can be free.",
        },
      },
      {
        said: "The scheduling tool I mentioned is the case. Thirty dollars a month, four hundred clinics, fifty stayed.",
        seen: "unreadable",
      },
      {
        said:
          "My position now, in two sentences. A startup should put a price on its product from the first day it is offered to the public, because only a payment shows that the customer's problem costs them more than the price. A short closed test before that can be free, and products that need a network should charge at least one side.",
        seen: { summary: "They gave the revised position in two sentences." },
      },
      {
        said:
          "Yes, that is my final position. Charge from the public launch, test for free only in a closed group, and for network products charge one side. The clinic case is my main evidence and I know it is only one company.",
        seen: { summary: "They confirmed the final position and said the evidence is one company." },
      },
    ],
  },
  {
    name: "quiet",
    motion: "Junior developers learn more in a large company than in a small one.",
    maxTurns: 12,
    startedAt: "2026-12-07T07:45:00.000Z",
    minutes: 6,
    turns: [
      { said: "" },
      { said: "Um, maybe.", seen: { stance: "none", summary: "They said maybe." } },
      { said: "" },
      { said: "I don't know.", seen: { ...STUCK, summary: "They said they do not know." } },
      { said: "" },
      { said: "" },
      { said: "" },
      { said: "Big company. More people.", seen: { stance: "none", summary: "They said a big company has more people." } },
      { said: "" },
    ],
  },
];

export const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "../web/fixtures");

/** A record as it is written to its file. */
export function fileText(record: SessionRecord): string {
  return `${JSON.stringify(record, null, 2)}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(FIXTURE_DIR, { recursive: true });
  for (const script of SCRIPTS) {
    const record = await build(script);
    writeFileSync(join(FIXTURE_DIR, `${script.name}.json`), fileText(record));
    const moves = record.log.map((e) => `${e.turn}:${e.kind ?? "-"}>${e.move.kind}${e.repair === "none" ? "" : `(${e.repair})`}`).join(" ");
    console.log(`${script.name}: ${record.ended}, ${record.ledger.counters.turn} turns\n  ${moves}\n  weak: ${record.ledger.weakPoints.map((w) => `${w.kind}@${w.turn}${w.resolvedTurn ? `→${w.resolvedTurn}` : ""}`).join(", ")}`);
  }
}
