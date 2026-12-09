import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const here = dirname(fileURLToPath(import.meta.url));

const config: NextConfig = {
  // The harness core lives one level up, in src/harness. The app imports it as source.
  turbopack: { root: join(here, "..") },
  devIndicators: false,
  // This repository has its own agent guide at the top (AGENTS.md). Next is not to write a second one here.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Which examiner the screens have, written into their code when the server starts (web/lib/examiner.ts).
  // SPARQ_LIVE itself is not: the brain's route reads it on the server for each call.
  env: { SPARQ_EXAMINER: process.env.SPARQ_LIVE === "1" ? "live" : "stand-in" },
  // Next lets one development server use a build folder at a time. The owner's live server has its own,
  // so the free one can run beside it, and nobody is pointed at the live one when the free one starts.
  distDir: process.env.SPARQ_LIVE === "1" ? ".next-live" : ".next",
};

export default config;
