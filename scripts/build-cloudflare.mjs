// Public builds get browser-only routes. Do not stage the owner's server, developer pages or saved rounds.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve, relative, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const stage = resolve(root, ".sparq-build");
const web = join(stage, "web");
if (existsSync(stage) && !existsSync(join(stage, ".generated-by-sparq"))) throw Error("Unrecognised build directory.");
rmSync(stage, { recursive: true, force: true });
mkdirSync(web, { recursive: true });
writeFileSync(join(stage, ".generated-by-sparq"), "");
for (const path of [
  "design-system/tokens.css",
  "src/harness",
  "web/app",
  "web/components",
  "web/lib",
  "web/postcss.config.mjs",
  "web/tsconfig.json",
  "web/package.json",
]) {
  cpSync(join(root, path), join(stage, path), {
    recursive: true,
    filter: (file) =>
      !/^(?:web\/app\/(?:api|dev)|web\/lib\/samples\.ts)$/.test(relative(root, file)) &&
      !relative(root, file)
        .split("/")
        .some((part) => part.startsWith(".")),
  });
}
writeFileSync(join(web, "lib/samples.ts"), 'import type { StoredRound } from "./rounds.ts"; export const SAMPLES: readonly StoredRound[] = [];');
writeFileSync(
  join(web, "next.config.mjs"),
  `import { resolve } from "node:path";
export default { output: "export", devIndicators: false, agentRules:false,
  turbopack: {root:resolve(import.meta.dirname,"../..")}, env: { SPARQ_EXAMINER: "stand-in" } };`,
);
const css = join(web, "app/globals.css");
writeFileSync(css, readFileSync(css, "utf8") + '\n@source "./";\n@source "../components";\n');
const result = spawnSync(process.execPath, [join(root, "node_modules/next/dist/bin/next"), "build"], {
  cwd: web,
  stdio: "inherit",
  env: { ...process.env, SPARQ_LIVE: "0", NEXT_TELEMETRY_DISABLED: "1" },
});
if (result.status !== 0) throw Error("Static export failed.");
const out = join(web, "out");
for (const file of ["index", "history", "round", "progress", "settings", "report"]) {
  const page = readFileSync(join(out, file + ".html"), "utf8");
  if (!page.includes('data-examiner="stand-in"')) throw Error("Unexpected examiner on " + file);
}
if (readdirSync(out, { recursive: true }).some((file) => /^(?:api|dev|sessions)(?:\/|\.|$)|\.map$/.test(String(file))))
  throw Error("Unexpected export contents.");
writeFileSync(
  join(out, "_headers"),
  `/*
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Permissions-Policy: camera=(), geolocation=(), microphone=(self)
  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'
`,
);
