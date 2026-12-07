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
};

export default config;
