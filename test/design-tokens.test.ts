import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, extname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// The design system's rules, checked: contrast, the type scale, and that UI
// files take their colours and sizes from tokens. docs/DESIGN_GUIDE.md states
// the rules; this file is what makes a change that breaks one fail.

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const css = readFileSync(join(root, "design-system/tokens.css"), "utf8");

type Theme = "light" | "dark";
/** Where a token is read: on the page, or inside the notice strip, which re-points the ink for its yellow. */
type Surface = "page" | "notice";
type Block = { selector: string; decls: Map<string, string> };

const DARK = ':root[data-theme="dark"]';
const NOTICE = '[data-surface="notice"]';

/** The declarations of every innermost rule block of a stylesheet, in file order. */
function blocks(text: string): Block[] {
  return [...text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: (m[1] ?? "").trim(),
    decls: new Map(
      (m[2] ?? "")
        .split(";")
        .map((d) => d.trim())
        .filter((d) => d.startsWith("--"))
        .map((d) => {
          const i = d.indexOf(":");
          return [d.slice(0, i).trim(), d.slice(i + 1).replace(/\s+/g, " ").trim()] as [string, string];
        }),
    ),
  }));
}

const all = blocks(css);
const base = all.find((b) => b.selector === ":root")?.decls;
const darkOverrides = all.find((b) => b.selector === DARK)?.decls;
const noticeOverrides = all.find((b) => b.selector === NOTICE)?.decls;
assert.ok(base, "tokens.css has no :root block");
assert.ok(darkOverrides, `tokens.css has no ${DARK} block`);
assert.ok(noticeOverrides, `tokens.css has no ${NOTICE} block`);

/** The value a token ends up with: the strip's own value if it is read there, then the theme's, then the base. */
function resolve(name: string, theme: Theme, on: Surface = "page", depth = 0): string {
  assert.ok(depth < 8, `${name} does not resolve to a value`);
  const value = (on === "notice" ? noticeOverrides?.get(name) : undefined) ?? (theme === "dark" ? darkOverrides?.get(name) : undefined) ?? base?.get(name);
  assert.ok(value !== undefined, `${name} is not defined`);
  const ref = /^var\((--[\w-]+)\)$/.exec(value);
  return ref?.[1] ? resolve(ref[1], theme, on, depth + 1) : value;
}

function luminance(hex: string): number {
  assert.match(hex, /^#[0-9a-f]{6}$/i, `${hex} is not a 6-digit hex colour`);
  const [r, g, b] = [1, 3, 5].map((i) => {
    const s = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio of two tokens in a theme, on the page or inside the notice strip. */
function contrast(fg: string, bg: string, theme: Theme, on: Surface = "page"): number {
  const [hi, lo] = [luminance(resolve(fg, theme, on)), luminance(resolve(bg, theme, on))].sort((a, b) => b - a) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Every pairing the product relies on, with the least contrast it may have. */
const PAIRS: [fg: string, bg: string, min: number][] = [
  ["--color-text", "--color-paper", 7],
  ["--color-text", "--color-desk", 7],
  ["--color-text-soft", "--color-paper", 4.5],
  ["--color-text-soft", "--color-desk", 4.5],
  ["--color-text-muted", "--color-paper", 4.5],
  ["--color-text-muted", "--color-desk", 4.5],
  ["--color-examiner", "--color-paper", 4.5],
  ["--color-examiner", "--color-desk", 4.5],
  ["--color-voice", "--color-paper", 4.5],
  ["--color-voice", "--color-desk", 4.5],
  ["--color-on-voice", "--color-voice", 4.5],
  ["--color-on-action", "--color-action", 7],
  ["--color-on-notice", "--color-notice", 7],
  ["--color-rule-strong", "--color-paper", 3],
  ["--color-focus", "--color-paper", 3],
];

const row = (fg: string, bg: string, min: number) =>
  `| \`${fg}\` | \`${bg}\` | ${min} | ${contrast(fg, bg, "light").toFixed(2)} | ${contrast(fg, bg, "dark").toFixed(2)} |`;

test("every colour pairing meets its minimum contrast in both themes", () => {
  for (const [fg, bg, min] of PAIRS) {
    for (const theme of ["light", "dark"] as const) {
      const ratio = contrast(fg, bg, theme);
      assert.ok(ratio >= min, `${fg} on ${bg} is ${ratio.toFixed(2)}:1 in the ${theme} theme; it needs ${min}:1`);
    }
  }
});

test("the contrast table in docs/DESIGN_GUIDE.md matches the tokens", () => {
  const guide = readFileSync(join(root, "docs/DESIGN_GUIDE.md"), "utf8");
  const expected = PAIRS.map(([fg, bg, min]) => row(fg, bg, min));
  const missing = expected.filter((line) => !guide.includes(line));
  assert.deepEqual(missing, [], `docs/DESIGN_GUIDE.md is out of date. The table rows should read:\n${expected.join("\n")}\n`);
});

test("the notice strip stands out from the page in both themes, by its fill or by its border", () => {
  for (const theme of ["light", "dark"] as const) {
    const edge = Math.max(contrast("--color-notice", "--color-paper", theme), contrast("--color-on-notice", "--color-paper", theme));
    assert.ok(edge >= 3, `the notice strip's edge is ${edge.toFixed(2)}:1 against the page in the ${theme} theme; it needs 3:1`);
  }
});

/** Every pairing a component can make inside the notice strip, with the least contrast it may have. */
const ON_NOTICE: [fg: string, bg: string, min: number][] = [
  ["--color-text", "--color-notice", 7],
  ["--color-text-soft", "--color-notice", 4.5],
  ["--color-text-muted", "--color-notice", 4.5],
  ["--color-rule-strong", "--color-notice", 3],
  ["--color-focus", "--color-notice", 3],
  ["--color-action", "--color-notice", 3],
  ["--color-on-action", "--color-action", 7],
];

/** The roles that are ink or a line. A surface with a fill of its own has to set every one of them. */
const isInk = (name: string) => /^--color-(?:text|rule|focus$|action$|on-action$)/.test(name);

const noticeRow = (fg: string, bg: string, min: number) => `| \`${fg}\` | \`${bg}\` | ${min} | ${contrast(fg, bg, "light", "notice").toFixed(2)} |`;

test("inside the notice strip every ink and line is the strip's own, and readable on its yellow in both themes", () => {
  const inks = [...(base?.keys() ?? [])].filter(isInk);
  assert.ok(inks.length >= 8, "the ink roles were not found");
  const inherited = inks.filter((name) => !noticeOverrides?.has(name));
  assert.deepEqual(inherited, [], `inside ${NOTICE} these still take the theme's value, which was chosen for the page and not for yellow`);
  for (const name of inks) {
    assert.equal(resolve(name, "light", "notice"), resolve(name, "dark", "notice"), `${name} inside the notice strip changes with the theme; the strip is the same yellow in both`);
  }
  for (const [fg, bg, min] of ON_NOTICE) {
    const ratio = contrast(fg, bg, "light", "notice");
    assert.ok(ratio >= min, `${fg} on ${bg} is ${ratio.toFixed(2)}:1 inside the notice strip; it needs ${min}:1`);
  }
});

test("the notice strip's contrast table in docs/DESIGN_GUIDE.md matches the tokens", () => {
  const guide = readFileSync(join(root, "docs/DESIGN_GUIDE.md"), "utf8");
  const expected = ON_NOTICE.map(([fg, bg, min]) => noticeRow(fg, bg, min));
  const missing = expected.filter((line) => !guide.includes(line));
  assert.deepEqual(missing, [], `docs/DESIGN_GUIDE.md is out of date. The notice strip's rows should read:\n${expected.join("\n")}\n`);
});

test("a bordered button's border changes when the pointer is over it, on the page and inside the notice strip", () => {
  // The guide's hover state takes the border from --color-rule-strong to --color-text. Where the two are one colour, nothing happens.
  for (const on of ["page", "notice"] as const) {
    for (const theme of ["light", "dark"] as const) {
      assert.notEqual(resolve("--color-rule-strong", theme, on), resolve("--color-text", theme, on), `on the ${on} in the ${theme} theme the hover border is the resting border`);
    }
  }
});

test("the type scale has six sizes, none under 14px, and three weights", () => {
  const sizes = [...(base?.entries() ?? [])].filter(([name]) => name.startsWith("--text-"));
  const rems = sizes.map(([name, value]) => {
    const m = /^([\d.]+)rem$/.exec(value);
    assert.ok(m?.[1], `${name} should be a rem value, got ${value}`);
    return Number(m[1]);
  });
  assert.equal(sizes.length, 6, "the type scale is six sizes; add a size only by changing docs/DESIGN_GUIDE.md first");
  assert.ok(Math.min(...rems) * 16 >= 14, "no text is smaller than 14px");
  assert.deepEqual(rems, [...rems].sort((a, b) => a - b), "the sizes are listed smallest first");
  const weights = [...(base?.keys() ?? [])].filter((name) => name.startsWith("--weight-"));
  assert.equal(weights.length, 3, "three font weights");
});

/** Tokens that hold a raw colour. UI code never uses these; it uses the --color-* roles. */
const PRIMITIVES = [...(base?.entries() ?? [])].filter(([name, value]) => /^#[0-9a-f]{6}$/i.test(value) && !name.startsWith("--color-")).map(([name]) => name);
const DEFINED = new Set(all.flatMap((b) => [...b.decls.keys()]));

// Colour words that would bypass the tokens. A net for the common ones.
const COLOUR_NAMES =
  "black|white|red|green|blue|yellow|orange|purple|pink|brown|gr[ae]y|silver|gold|navy|teal|cyan|magenta|lime|maroon|olive|crimson|tomato|coral|salmon|indigo|violet|beige|ivory|khaki|lavender|turquoise";
const NAMED_COLOUR = new RegExp(`\\b(?:${COLOUR_NAMES})\\b`, "i");
/** A colour written out in any notation CSS has for one, other than by name. */
const COLOUR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/;

/** Hue in degrees and saturation (0..1) of a 6-digit hex colour. */
function hueAndSaturation(hex: string): [number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return [0, 0];
  const lightness = (max + min) / 2;
  const hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hue * 60, d / (1 - Math.abs(2 * lightness - 1))];
}

/** Green enough to read as "correct": from yellow-green through teal, short of cyan, and not a grey. */
function isGreen(hex: string): boolean {
  const [hue, saturation] = hueAndSaturation(hex);
  return hue >= 70 && hue < 180 && saturation > 0.2;
}

/**
 * What a token stylesheet does that this file's checks could not see through, or that the guide rules out.
 * Empty for one that follows the rules.
 *
 * A colour is written once, as a six-digit hex in a primitive token of :root, so the contrast and green checks
 * can compute with it wherever it ends up. A --color-* role refers to another token in every block, and a
 * theme or a surface changes roles only.
 */
function tokenProblems(text: string): string[] {
  const problems: string[] = [];
  for (const { selector, decls } of blocks(text)) {
    for (const [name, value] of decls) {
      const where = `${selector} { ${name}: ${value} }`;
      if (name.startsWith("--color-")) {
        if (!/^var\(--[\w-]+\)$/.test(value)) problems.push(`${where}: a colour role refers to another token`);
        continue;
      }
      if (selector !== ":root") problems.push(`${where}: a theme or a surface changes --color-* roles only`);
      const named = new RegExp(`^(?:${COLOUR_NAMES}|transparent|currentcolor)$`, "i").test(value);
      if (!named && !COLOUR_LITERAL.test(value)) continue;
      if (!/^#[0-9a-f]{6}$/i.test(value)) problems.push(`${where}: write a colour as a six-digit hex, so its contrast and hue can be checked`);
      else if (isGreen(value)) problems.push(`${where}: this is green. The product sends no approval signal; see docs/DESIGN_GUIDE.md section 2`);
    }
  }
  return problems;
}

test("there is no green, and no colour the checks cannot read: in every block of tokens.css", () => {
  assert.ok(isGreen("#2e9e5b") && isGreen("#a3e635") && isGreen("#14b8a6"), "the green check misses a green");
  assert.ok(!isGreen("#ffd23f") && !isGreen("#2343d9") && !isGreen("#8a92a3"), "the green check stops a colour that is not green");
  assert.ok(PRIMITIVES.length >= 10, "the colour primitives were not found");
  assert.deepEqual(tokenProblems(css), []);

  const caught: [css: string, says: RegExp][] = [
    [":root { --mint-500: #2e9e5b; }", /this is green/],
    [":root { --mint-500: rgb(46 158 91); }", /six-digit hex/],
    [":root { --mint-500: #2e9; }", /six-digit hex/],
    [":root { --mint-500: oklch(60% 0.2 150); }", /six-digit hex/],
    [":root { --ok: green; }", /six-digit hex/],
    [":root { --color-paper: #ffffff; }", /refers to another token/],
    [':root[data-theme="dark"] { --color-examiner: #2e9e5b; }', /refers to another token/],
    [':root[data-theme="dark"] { --ink-0: #000000; }', /roles only/],
    ['[data-surface="notice"] { --color-text: rgb(20 27 45); }', /refers to another token/],
  ];
  for (const [text, says] of caught) {
    assert.ok(tokenProblems(text).some((problem) => says.test(problem)), `the check said nothing about: ${text}`);
  }
  assert.deepEqual(tokenProblems(':root { --ink-0: #ffffff; --font-sans: "Atkinson Hyperlegible Next", sans-serif; --space-1: 0.25rem; --color-paper: var(--ink-0); }'), []);
});

test("every colour primitive is used by a role, and every role is drawn by a UI file or used by another token", () => {
  const referenced = new Set(all.flatMap((b) => [...b.decls.values()]).flatMap((v) => [...v.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1])));
  const dead = PRIMITIVES.filter((name) => !referenced.has(name));
  assert.deepEqual(dead, [], "remove colour primitives that no role uses");

  const drawn = uiFiles().map((path) => readFileSync(path, "utf8")).join("\n");
  const roles = [...(base?.keys() ?? [])].filter((name) => name.startsWith("--color-"));
  const unused = roles.filter((name) => !referenced.has(name) && !drawn.includes(`var(${name})`));
  assert.deepEqual(unused, [], "a colour role that nothing draws: show it in design-system/preview.html and docs/DESIGN_GUIDE.md section 5, or remove it");
});

/** Files that draw UI: the preview now, and everything under web/ once it exists. */
function uiFiles(): string[] {
  const files = [join(root, "design-system/preview.html")];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if ([".css", ".html", ".tsx", ".jsx", ".ts"].includes(extname(entry.name))) files.push(path);
    }
  };
  if (existsSync(join(root, "web"))) walk(join(root, "web"));
  return files;
}

/** The parts of a file where a style value can appear. For HTML that is the style blocks and style attributes. */
function styleText(path: string): string {
  const text = readFileSync(path, "utf8");
  if (extname(path) !== ".html") return text;
  const blocksOfStyle = [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1] ?? "");
  const attrs = [...text.matchAll(/\sstyle="([^"]*)"/g)].map((m) => `${m[1] ?? ""};`);
  return [...blocksOfStyle, ...attrs].join("\n");
}

// docs/COPY_GUIDE.md, section 2. A net for the common praise and apology, not the whole list: the other
// rows of that table are words a motion or a quoted learner line may rightly contain.
const BANNED_COPY =
  /\b(?:great|awesome|well done|good job|nice work|congratulations|congrats|keep it up|oops|sorry|unfortunately|something went wrong)\b/i;

/** The banned wording in a UI file's visible text, or null. */
function bannedCopy(fileText: string): string | null {
  return BANNED_COPY.exec(fileText.replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/g, " "))?.[0] ?? null;
}

/**
 * What a piece of CSS does that docs/DESIGN_GUIDE.md rules out. Empty when it follows the guide.
 * Written for CSS and style attributes; style objects in script code are not parsed.
 */
function styleProblems(source: string, defined: Set<string>): string[] {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const problems: string[] = [];
  for (const m of css.matchAll(new RegExp(COLOUR_LITERAL.source, "g"))) {
    problems.push(`raw colour ${m[0]} (use a --color-* token)`);
  }
  for (const m of css.matchAll(/(?:^|[;{\s])(?:color|background(?:-color)?|border(?:-[a-z]+)*|outline(?:-color)?|fill|stroke|text-decoration(?:-color)?|caret-color|accent-color)\s*:\s*([^;}"]+)/g)) {
    const named = NAMED_COLOUR.exec(m[1] ?? "");
    if (named) problems.push(`colour name "${named[0]}" (use a --color-* token)`);
  }
  const local = new Set([...css.matchAll(/(?:^|[;{\s])(--[\w-]+)\s*:/g)].map((m) => m[1]));
  for (const m of css.matchAll(/var\((--[\w-]+)/g)) {
    const token = m[1] ?? "";
    if (PRIMITIVES.includes(token)) problems.push(`colour primitive ${token} (use a --color-* token)`);
    else if (!defined.has(token) && !local.has(token)) problems.push(`${token} is not in design-system/tokens.css`);
  }
  // Type comes from the tokens one property at a time. The shorthand would carry a size, a face and a weight past these checks.
  const TYPE: [property: string, token: string][] = [
    ["font-size", "--text-"],
    ["font-family", "--font-"],
    ["font-weight", "--weight-"],
  ];
  for (const [property, token] of TYPE) {
    for (const m of css.matchAll(new RegExp(`(?:^|[;{\\s])${property}\\s*:\\s*([^;}"]+)`, "g"))) {
      const value = (m[1] ?? "").trim();
      // A step of the scale, or a component token that is set to one (--question-size is var(--text-2xl)).
      const name = /^var\((--[\w-]+)\)$/.exec(value)?.[1] ?? "";
      const onScale = name.startsWith(token) || (base?.get(name) ?? "").startsWith(`var(${token}`);
      if (value !== "inherit" && !onScale) problems.push(`${property} ${value} (use a ${token}* token)`);
    }
  }
  for (const m of css.matchAll(/(?:^|[;{\s])font\s*:\s*([^;}"]+)/g)) {
    const value = (m[1] ?? "").trim();
    if (value !== "inherit") problems.push(`font shorthand ${value} (set font-family, font-size and font-weight from tokens)`);
  }
  for (const m of css.matchAll(/(?:^|[;{\s])letter-spacing\s*:\s*([^;}"]+)/g)) {
    const value = (m[1] ?? "").trim();
    if (!/^(?:normal|0|inherit)$/.test(value)) problems.push(`letter-spacing ${value} (docs/DESIGN_GUIDE.md section 3)`);
  }
  for (const m of css.matchAll(/\b(?:box-shadow|text-shadow)\s*:(?!\s*none\b)|\b(?:linear|radial|conic)-gradient\(|text-transform\s*:\s*uppercase/g)) {
    problems.push(`${m[0].trim()} (docs/DESIGN_GUIDE.md section 8)`);
  }
  for (const m of css.matchAll(/(?:^|[;{\s])((?:padding|margin)(?:-[a-z]+)*|gap|row-gap|column-gap)\s*:\s*([^;}"]+)/g)) {
    const value = (m[2] ?? "").trim();
    const steps = value.replace(/var\(--[\w-]+\)/g, "0").replace(/calc\([^()]*\)/g, "0").split(/\s+/);
    if (!steps.every((step) => step === "0" || step === "auto" || step === "inherit")) {
      problems.push(`${m[1]}: ${value} (use the --space-* scale)`);
    }
  }
  return [...new Set(problems)];
}

/** Colours set through presentation attributes on inline SVG. */
function svgProblems(html: string): string[] {
  return [...html.matchAll(/\s(?:fill|stroke|stop-color|flood-color)="([^"]*)"/g)]
    .map((m) => m[1] ?? "")
    .filter((value) => !/^(?:none|currentColor|var\(--color-[\w-]+\))$/.test(value))
    .map((value) => `SVG colour "${value}" (use currentColor or a --color-* token)`);
}

/**
 * What a component file does to step around the tokens. The app's Tailwind theme (web/app/theme.css) holds
 * only the tokens, so a utility class can only name one of them, unless it carries its own value in square
 * brackets or the element takes a style of its own.
 */
function markupProblems(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const problems: string[] = [];
  for (const m of code.matchAll(/(?:^|[\s"'`])((?:[\w-]+:)*!?-?[a-z][\w-]*-\[[^\]\s]+\])/g)) {
    problems.push(`utility with its own value ${m[1]} (use a class backed by a token)`);
  }
  if (/\sstyle=\{/.test(code)) problems.push("style prop (use a class from web/app/ui.css or a token utility)");
  return problems;
}

test("the checks on UI files catch what they are for and leave token-only styles alone", () => {
  assert.deepEqual(markupProblems('<p className="max-w-measure pt-4 wide:flex text-soft">{items[0]} {list.at(-1)}</p>'), []);
  assert.deepEqual(markupProblems("// p-[3px] in a comment is not a class\nconst a = b[c];"), []);
  for (const [markup, says] of [
    ['<p className="p-[3px]">', /own value p-\[3px\]/],
    ['<p className="wide:text-[#00aa00]">', /own value wide:text-\[#00aa00\]/],
    ["<p className={`mt-[var(--space-4)]`}>", /own value mt-\[var\(--space-4\)\]/],
    ["<p style={{ color: tone }}>", /style prop/],
  ] as const) {
    assert.ok(markupProblems(markup).some((problem) => says.test(problem)), `the check said nothing about: ${markup}`);
  }


  const fine =
    "a { color: var(--color-text); background: transparent; border: var(--border-hair) solid var(--color-rule); " +
    "padding: 0 var(--space-4); margin: 0 auto; gap: calc(-1 * var(--space-2)); font-size: var(--text-sm); box-shadow: none; " +
    "font: inherit; font-family: var(--font-mono); font-weight: var(--weight-bold); letter-spacing: normal; } " +
    "b { font-size: var(--question-size); font-weight: var(--question-weight); }";
  assert.deepEqual(styleProblems(fine, DEFINED), []);
  assert.deepEqual(styleProblems(".frame { --frame-width: 390px; width: var(--frame-width); }", DEFINED), [], "a file may define its own custom property");

  const caught: [css: string, says: RegExp][] = [
    ["a { color: #fff; }", /raw colour/],
    ["a { background: rgb(0 0 0 / 0.5); }", /raw colour/],
    ["a { color: oklch(60% 0.2 140); }", /raw colour/],
    ["a { background: color-mix(in srgb, var(--color-text), var(--color-paper)); }", /raw colour/],
    ["a { color: green; }", /colour name/],
    ["a { border: 1px solid black; }", /colour name/],
    ["a { color: var(--ink-900); }", /colour primitive/],
    ["a { font-size: 13px; }", /font-size/],
    ["a { font: 11px/1.2 sans-serif; }", /font shorthand/],
    ["a { font-family: Arial, sans-serif; }", /font-family/],
    ["a { font-weight: 600; }", /font-weight/],
    ["a { font-size: var(--space-2); }", /font-size/],
    ["a { letter-spacing: 0.08em; }", /letter-spacing/],
    ["a { color: var(--colr-text); }", /not in design-system\/tokens\.css/],
    ["a { box-shadow: 0 1px 2px var(--color-rule); }", /box-shadow/],
    ["a { background: linear-gradient(var(--color-paper), var(--color-desk)); }", /gradient/],
    ["a { text-transform: uppercase; }", /uppercase/],
    ["a { padding: 12px; }", /--space-\*/],
    ["a { margin-top: 1.5rem; }", /--space-\*/],
    ["a { gap: 8px; }", /--space-\*/],
  ];
  for (const [css, says] of caught) {
    assert.ok(styleProblems(css, DEFINED).some((problem) => says.test(problem)), `the check said nothing about: ${css}`);
  }

  assert.deepEqual(svgProblems('<path fill="currentColor" stroke="none" /><rect fill="var(--color-voice)" />'), []);
  assert.equal(svgProblems('<path fill="#00aa00" /><path stroke="green" />').length, 2);

  for (const praise of ["Well done.", "Great work on that turn", "Sorry, something went wrong"]) {
    assert.ok(bannedCopy(`<p>${praise}</p>`), `the copy check said nothing about: ${praise}`);
  }
  for (const plain of ["Your turn", "Taken as: not an answer to the question", "The claim again, 2 turns in a row", "No specific evidence when asked"]) {
    assert.equal(bannedCopy(`<p>${plain}</p>`), null, `the copy check stopped: ${plain}`);
  }
  assert.equal(bannedCopy("<style>.great { }</style><p>Your turn</p>"), null, "class names are not copy");
});

test("UI files do not praise or apologise", () => {
  const problems: string[] = [];
  for (const path of uiFiles()) {
    const hit = bannedCopy(readFileSync(path, "utf8"));
    if (hit) problems.push(`${relative(root, path)}: "${hit}" (see docs/COPY_GUIDE.md)`);
  }
  assert.deepEqual(problems, []);
});

test("UI files take colour, type, space and tokens from design-system/tokens.css, with no shadow, gradient or upper-case label", () => {
  const problems: string[] = [];
  for (const path of uiFiles()) {
    const found = [...styleProblems(styleText(path), DEFINED), ...(extname(path) === ".html" ? svgProblems(readFileSync(path, "utf8")) : [])];
    problems.push(...found.map((problem) => `${relative(root, path)}: ${problem}`));
  }
  assert.deepEqual(problems, []);
});

test("component files style with token-backed classes only: no utility with its own value, no style prop", () => {
  const problems: string[] = [];
  for (const path of uiFiles().filter((file) => [".tsx", ".jsx"].includes(extname(file)))) {
    const found = [...markupProblems(readFileSync(path, "utf8")), ...svgProblems(readFileSync(path, "utf8"))];
    problems.push(...found.map((problem) => `${relative(root, path)}: ${problem}`));
  }
  assert.deepEqual(problems, []);
});

test("the app's utility classes can only name tokens: Tailwind's own theme is not loaded", () => {
  const globals = readFileSync(join(root, "web/app/globals.css"), "utf8");
  const imported = [...globals.matchAll(/@import\s+"([^"]+)"/g)].map((m) => m[1] ?? "");
  const tailwind = imported.filter((name) => name.startsWith("tailwindcss"));
  // Its default theme brings a palette, a type scale and a spacing scale that are not this product's.
  assert.deepEqual(tailwind.sort(), ["tailwindcss/preflight.css", "tailwindcss/utilities.css"]);
  assert.ok(imported.includes("../../design-system/tokens.css"), "the app reads the tokens from design-system/tokens.css");

  const theme = readFileSync(join(root, "web/app/theme.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  // A breakpoint is the one literal: a media query cannot read a custom property.
  const literal = [...theme.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].filter(([, name, value]) => !(name ?? "").startsWith("--breakpoint-") && !/^var\(--[\w-]+\)$/.test((value ?? "").trim()));
  assert.deepEqual(literal.map(([, name, value]) => `${name}: ${value}`), [], "every theme key in web/app/theme.css is a token, by var()");
});

test("the preview draws every control state in the guide's table", () => {
  // docs/DESIGN_GUIDE.md section 5 says its table of control states is all in the preview. A cell that reads
  // "no change" has no rule. A disabled state is only seen when an element is in it.
  const preview = join(root, "design-system/preview.html");
  const style = styleText(preview);
  const rules = [
    ...[":focus-visible", ".btn:hover", ".btn:active", ".btn:disabled"],
    ...[".btn--primary:hover", ".btn--primary:disabled", ".btn--quiet:hover", ".btn--quiet:disabled", ".mic:active", ".mic:disabled"],
  ];
  const escaped = (selector: string) => selector.replace(/[\\.:-]/g, "\\$&");
  const unruled = rules.filter((selector) => !new RegExp(`(?:^|[\\s,}])${escaped(selector)}\\s*[,{]`).test(style));
  assert.deepEqual(unruled, [], "the guide's table lists these states and the preview has no rule for them");

  const disabled = [...readFileSync(preview, "utf8").matchAll(/<button\b[^>]*\bclass="([^"]*)"[^>]*\bdisabled\b/g)].map((m) => (m[1] ?? "").split(/\s+/));
  const kinds: [name: string, is: (classes: string[]) => boolean][] = [
    ["a bordered button", (c) => c.includes("btn") && !c.includes("btn--primary") && !c.includes("btn--quiet")],
    ["the primary button", (c) => c.includes("btn--primary")],
    ["an underlined button", (c) => c.includes("btn--quiet")],
    ["the microphone", (c) => c.includes("mic")],
  ];
  const unseen = kinds.filter(([, is]) => !disabled.some(is)).map(([name]) => name);
  assert.deepEqual(unseen, [], "the preview shows no disabled example of these");
});
