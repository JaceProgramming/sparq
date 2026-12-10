// Look at a screen the way a learner would: drive headless Chrome through a list of steps and save pictures.
//
//   node scripts/shoot.mjs steps.json --out /path/outside/the/repo [--base http://localhost:3000] [--chrome /path/to/chrome]
//
// The app must already be running (npm run web:dev). steps.json is a list of steps, each a list:
//
//   ["size", 390, 844]            the viewport, in CSS pixels. Under 600 wide it is laid out as a phone
//   ["goto", "/round"]            open a path and wait (third item: milliseconds, default 1500)
//   ["click", "Start round"]      click the button, link or label with exactly this text ({"sel": "..."} for a selector)
//   ["type", "textarea", "..."]   focus the element and type
//   ["key", "Enter"]              press Enter, Tab or Escape
//   ["keys", "Remote teams"]      press one key after another with nothing focused (the voice stand-in hears them)
//   ["media", "prefers-reduced-motion", "reduce"]   make the page see this setting of the reader's system
//   ["wait", 1000]
//   ["eval", "document.activeElement.tagName", "focus"]   print a value from the page
//   ["shot", "report-390"]        save the whole page, in parts of 1500px so each can be read ("view": the viewport only)
//
// Why not `chrome --screenshot`: it lays a 390px window out wider than 390px, and it takes its picture before a
// page that draws itself in the browser has done so. Nothing here is part of `npm run check`.

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? fallback : args[at + 1];
};
const stepsFile = args.find((arg, index) => !arg.startsWith("--") && !(args[index - 1] ?? "").startsWith("--"));
const out = flag("out");
if (!stepsFile || !out) {
  console.error("usage: node scripts/shoot.mjs steps.json --out DIR [--base URL] [--chrome PATH]");
  process.exit(2);
}
const base = flag("base", "http://localhost:3000");
// The owner's live server plays each round with the model and the owner's key (npm run web:live). Pictures are taken
// on the free server only, so a round driven from here never costs anything.
const livePort = /--port\s+(\d+)/.exec(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts["web:live"] ?? "")?.[1];
if (livePort && new URL(base).port === livePort) {
  console.error(`${base} is the live server, which calls the model. Take pictures on the free one: npm run web:dev, then --base http://localhost:3000`);
  process.exit(2);
}
const chromePath = flag("chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
const steps = JSON.parse(readFileSync(stepsFile, "utf8"));
mkdirSync(resolve(out), { recursive: true });

const PART = 1500;
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), "sparq-shoot-"));
const chrome = spawn(chromePath, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--hide-scrollbars", "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

let target;
for (let tries = 0; tries < 50 && !target; tries++) {
  await sleep(200);
  try {
    target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((entry) => entry.type === "page");
  } catch {
    // Chrome is not listening yet.
  }
}
if (!target) {
  chrome.kill();
  console.error(`Chrome did not start: ${chromePath}`);
  process.exit(1);
}

const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((open) => (socket.onopen = open));
let sent = 0;
const waiting = new Map();
const complaints = [];
socket.onmessage = (message) => {
  const data = JSON.parse(message.data);
  if (data.id && waiting.has(data.id)) {
    waiting.get(data.id)(data);
    waiting.delete(data.id);
  }
  if (data.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(data.params.type)) {
    complaints.push(`${data.params.type}: ${data.params.args.map((arg) => arg.value ?? arg.description).join(" ")}`);
  }
  if (data.method === "Runtime.exceptionThrown") {
    complaints.push(`exception: ${data.params.exceptionDetails.exception?.description ?? data.params.exceptionDetails.text}`);
  }
};
const send = (method, params = {}) =>
  new Promise((done, fail) => {
    const id = ++sent;
    waiting.set(id, (data) => (data.error ? fail(new Error(`${method}: ${data.error.message}`)) : done(data.result)));
    socket.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => {
  const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
};
const find = (by) =>
  `(() => { const by = ${JSON.stringify(by)}; if (by.sel) return document.querySelector(by.sel); return [...document.querySelectorAll("button, a, label, summary")].find((el) => el.textContent.trim() === by.text && !el.disabled); })()`;

await send("Page.enable");
await send("Runtime.enable");
let size = [1365, 900];
const setSize = (width, height) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 });
await setSize(...size);

/**
 * Whatever its address, a page whose server has the model as the examiner is not driven or pictured from here:
 * each turn would cost. Looked at before every step, so a page reached by a click or an eval step counts too.
 */
const refuseLive = async () => {
  if ((await evaluate("document.documentElement.dataset.examiner ?? ''")) === "live") {
    throw new Error(`${await evaluate("location.origin")} has the model as the examiner (npm run web:live). Take pictures on the free server: npm run web:dev`);
  }
};

try {
  for (const [op, a, b] of steps) {
    await refuseLive();
    if (op === "size") {
      size = [a, b];
      await setSize(a, b);
    } else if (op === "goto") {
      await send("Page.navigate", { url: base + a });
      await sleep(b ?? 1500);
      await refuseLive();
    } else if (op === "wait") {
      await sleep(a);
    } else if (op === "click") {
      const clicked = await evaluate(`(() => { const el = ${find(typeof a === "string" ? { text: a } : a)}; if (!el) return false; el.click(); return true; })()`);
      if (!clicked) throw new Error(`nothing to click: ${JSON.stringify(a)}`);
      await sleep(b ?? 300);
    } else if (op === "type") {
      await evaluate(`(${find({ sel: a })}).focus()`);
      await send("Input.insertText", { text: b });
      await sleep(150);
    } else if (op === "key") {
      const code = { Enter: 13, Tab: 9, Escape: 27 }[a];
      const event = { key: a, code: a, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, modifiers: b ?? 0, ...(a === "Enter" ? { text: "\r" } : {}) };
      await send("Input.dispatchKeyEvent", { type: "keyDown", ...event });
      await send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
      await sleep(300);
    } else if (op === "media") {
      await send("Emulation.setEmulatedMedia", { features: [{ name: a, value: b }] });
    } else if (op === "keys") {
      for (const char of a) {
        await send("Input.dispatchKeyEvent", { type: "keyDown", key: char, text: char });
        await send("Input.dispatchKeyEvent", { type: "keyUp", key: char });
        await sleep(25);
      }
      await sleep(200);
    } else if (op === "eval") {
      console.log(`eval ${b ?? ""}:`, JSON.stringify(await evaluate(a)));
    } else if (op === "shot") {
      const height = b === "view" ? size[1] : Math.ceil(await evaluate("document.documentElement.scrollHeight"));
      await setSize(size[0], Math.max(height, 200));
      await sleep(200);
      const parts = b === "view" || height <= PART * 1.2 ? 1 : Math.ceil(height / PART);
      for (let part = 0; part < parts; part++) {
        const clip = parts === 1 ? undefined : { x: 0, y: part * PART, width: size[0], height: Math.min(PART, height - part * PART), scale: 1 };
        const { data } = await send("Page.captureScreenshot", { format: "png", ...(clip ? { clip } : {}) });
        writeFileSync(join(resolve(out), parts === 1 ? `${a}.png` : `${a}-${part + 1}.png`), Buffer.from(data, "base64"));
      }
      await setSize(...size);
      console.log(`shot ${a} ${size[0]}x${height}${parts > 1 ? ` in ${parts} parts` : ""}`);
    } else {
      throw new Error(`unknown step: ${op}`);
    }
  }
} catch (error) {
  console.log("FAILED:", error.message);
  process.exitCode = 1;
}
if (complaints.length > 0) console.log(`console:\n${[...new Set(complaints)].join("\n")}`);
socket.close();
// Chrome is still writing to its profile until it has gone.
const gone = new Promise((exited) => chrome.once("exit", exited));
chrome.kill();
await gone;
try {
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
} catch {
  // A throwaway profile left in the system's temporary directory is not worth failing a run over.
}
