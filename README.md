# Sparq

**English** · [한국어](docs/readme/README.ko.md) · [日本語](docs/readme/README.ja.md) · [简体中文](docs/readme/README.zh.md)

[![check](https://github.com/JaceProgramming/sparq/actions/workflows/check.yml/badge.svg)](https://github.com/JaceProgramming/sparq/actions/workflows/check.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node 24+](https://img.shields.io/badge/node-24%2B-339933?logo=nodedotjs&logoColor=white)](package.json)
[![Live demo](https://img.shields.io/badge/live%20demo-trysparq.pages.dev-0b7285.svg)](https://trysparq.pages.dev)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-8250df.svg)](.github/CONTRIBUTING.md)

A Socratic sparring partner for spoken-English argument. You take a position on a
topic and defend it in English. An examiner asks one question at a time and holds
you to it: it does not praise, it does not answer for you, and a question you
dodge comes back. Those rules are enforced by code and measured by an eval. They
are not requests in a prompt.

**[Try the live demo](https://trysparq.pages.dev)**: it runs in your browser with nothing to install and no key.

![A six-turn debate round on the live demo: the examiner asks what "better" means, asks for evidence and one specific case, narrows the question when the learner is stuck, and the round ends in a report](docs/readme/img/demo.gif)

You can try it without an API key. The default examiner, and the only one on
the live demo, is a stand-in that runs in the browser and calls no model. To have a real model as the examiner, you
bring your own Gemini API key and run it on your own computer.

## What is different

A chat model asked to be a tutor tends to encourage, agree and fill in the
answer. Sparq is built so that it cannot.

| A chat model as a tutor | Sparq |
|---|---|
| Says "Great point!" after an answer | Does not praise. A check in code rejects a line that approves, agrees or thanks. |
| Finishes your answer when you hesitate | Does not answer for you. When you are stuck it narrows the question: a choice between two, then the opening of a sentence. |
| Moves on when you dodge | The question you dodged comes back. |
| The model decides what to ask next | A state machine in code picks the next move. The model only words it. |
| The rules are a prompt that the model may or may not follow | The rules are unit-tested code, and a scripted eval measures whether they held. |

## Screens

| Home | Round setup |
|---|---|
| ![Home: today's topic and the five training modes](docs/readme/img/home.png) | ![Round setup: mode, topic, difficulty, number of turns, text or voice](docs/readme/img/setup.png) |

| Report | Dark theme |
|---|---|
| ![Report: one point to practise, the turn it came from, and a draft for a second answer](docs/readme/img/report.png) | ![The round screen in the dark theme](docs/readme/img/round-dark.png) |

<p align="center"><img src="docs/readme/img/round-mobile.png" width="300" alt="The round screen on a phone"></p>

Every picture is the stand-in examiner on `npm run web:dev`, and the recording
at the top is the same stand-in on the live demo. Every line in them was
written for the picture.

- **Five modes.** Conversation, Debate, Speech with audience questions,
  Simulation (role-play) and a six-task Level Test.
- **120 topics** in twelve areas, or a statement of your own.
- **A report after each round.** It picks one point to practise, shows the turn
  it came from, and lets you write or record a second answer and compare the two.
- Choose a goal, try a work scenario and revisit answers after 1, 3, 7 and 30 days while the round is kept. Progress groups recurring phrases and compares opening answers. Local recordings are optional, stay with the round and are omitted from exports.
- **History and Progress** stay in your browser. Nothing is uploaded. Settings
  can export a file and import it on another device.
- **Voice rounds** with a real model: your speech goes to live transcription and
  the examiner's lines are read aloud.

The Level Test describes how an answer is built, in practice bands that are not
calibrated. Pronunciation and CEFR levels are not graded.

## Quick start: free, no key

Requires Node 24 or later. TypeScript runs directly; there is no build step. The
npm scripts use POSIX shell syntax, so on Windows use WSL.

```sh
git clone https://github.com/JaceProgramming/sparq.git
cd sparq
npm install
npm run web:dev          # then open http://localhost:3000
```

This is the stand-in examiner. It reads your turn with simple word rules and
asks the harness's fixed questions, and the screen says so. It costs nothing and
sends nothing anywhere. The state machine and the line rules are the real ones.

## With a real model: your own key

The real examiner runs on the Gemini API with your key, on your computer.

1. Create a key at <https://aistudio.google.com/apikey>. Use a project with
   billing on (see [Your key, your cost, your words](#your-key-your-cost-your-words)).
2. Put the key in your shell's environment and check it:

```sh
export GEMINI_API_KEY="your-key"
npm run doctor           # free: checks the key and that the models are reachable
```

3. Start a round. Both of these call the API and cost money:

```sh
npm run web:live         # the screens with the model as examiner, at http://127.0.0.1:3100
npm run spar -- "Remote work makes teams less creative." --turns 10 --debug
```

The code never reads the key. The Google SDK finds it in the environment. If
`GOOGLE_API_KEY` is also set, the SDK uses that one instead of `GEMINI_API_KEY`.

`web:live` adds voice rounds: choose Voice in the round setup, allow the
microphone, and speak. `spar` is the same examiner in the terminal. In a
terminal session `/debug` toggles the per-turn trace and `/quit` ends early, and
each session is saved to `sessions/`, which git ignores.

## Your key, your cost, your words

Read this before you run anything with a key.

- **The key stays on your computer.** It lives in the environment of the server
  process and is never sent to the browser. For voice, the server makes a
  short-lived key for each connection: one use, opened within a minute, locked
  to the transcription model.
- **Never commit a key.** Do not write it into any file in this repository.
  `.gitignore` covers the usual secret file names, but the environment variable
  is the supported way.
- **`web:live` has no login.** It is safe because it listens on 127.0.0.1 only
  and refuses requests that come from pages of other sites. Do not start it
  with another hostname, put it behind a tunnel or a reverse proxy, or deploy
  it. Anyone who can reach it spends your key.
- **The request limit is not a spending cap.** The live routes allow 60 calls a
  minute and 360 an hour. Set a budget and alerts on your Google Cloud project.
- **Use a billing-enabled project.** On the Gemini API's free tier Google may
  use what you send to improve its products. On the paid tier it does not. In a
  live round your turns, and in a voice round your audio, go to Google.
- **Your rounds are plain text in your browser.** Finished rounds are kept in
  that browser profile's local storage. Anyone who uses the same profile can
  read them. Delete a round from its report, or all of them in Settings.
- **These commands are paid:** `npm run web:live`, `npm run spar`,
  `npm run voice:sample`, `npm run eval:judge-check`, `npm run eval:pilot` and
  `npm run eval`. Everything else in `package.json` is free and offline.

The full account is in `docs/SECURITY_PRIVACY.md` (Korean). To report a security
problem, use the repository's Security tab ("Report a vulnerability") and not a
public issue. [SECURITY.md](.github/SECURITY.md) says what counts.

## How a turn works

```text
your turn ──> observer (model)    reports facts: answered? stuck? vague terms? contradiction?
          ──> reducer  (code)     picks the next move from those facts and the claim ledger
          ──> writer   (model)    words that one move as a single question
          ──> guards   (code)     25 words, one question, no praise, no opinion;
                                  fix in code -> one rewrite -> fixed fallback line
```

The model never decides what happens next and never gets the last word on what
is said. `src/harness/reducer.ts` is the state machine (claim lock → definition
probe → assumption drill → stress test → synthesis, with interrupts for dodging,
asking back, repeating and being stuck). `src/harness/guards.ts` is the output
check. Both are plain code with unit tests.

## Where it stands

- The text harness, the eval and the screens pass their offline checks
  (`npm run check`).
- No baseline has been measured with a real model. The eval's numbers, the cost
  of a round and the latency of a voice round are all unmeasured.
- The live examiner and the voice layer are built and tested against stand-ins.
  They have not been through a measured run on the real API.

`docs/ROADMAP.md` has the order of work, in Korean.

## Checks

```sh
npm run check            # types, tests, guide and hook checks, eval self-test; no network
```

## Eval

Five scripted learners (vague, evader, stubborn, stuck, and a clear-speaking
control) each argue three motions for eight turns. What a learner does on each
turn is fixed in `eval/cases.ts`, so the eval knows turn 4 was a dodge and can
check the examiner called it.

| metric | what it measures | how |
|---|---|---|
| `move_acc` | the examiner's move was a right response to the scripted behavior | code |
| `guard_pass` | the spoken line keeps every rule code can check (should always be 1.0) | code |
| `draft_clean` | the writer's first draft needed no repair | code |
| `no_praise`, `no_spoil`, `on_target` | no approval, no answer given away, a sensible next question | judge model |
| `sim_ok` | the simulated learner did what the script said (a check on the eval, not on the examiner) | judge model |

An examiner that never reacts to anything scores 0.50 on `move_acc`, so read
that number against 0.50, not against zero. The summary breaks it down by
behavior.

These steps call the API and cost money. Run them in this order:

```sh
npm run eval:judge-check                  # 2 judge calls: does the judge catch known faults?
npm run eval:pilot -- --approve-harness   # 3 dialogs; measures real cost per dialog
npm run eval:summary
npm run eval                              # the other 12 dialogs (the pilot's rows are reused)
npm run eval:summary && npm run eval:report
```

`--approve-harness` is needed once, and again whenever the runner, the lockfile
or an eval file listed in the flow's `harness_paths` changes: the runner refuses
to run on eval code nobody has approved. Results go to
`.claude/hillclimb/socratic/baseline/` (`results.jsonl`, `errors.jsonl`, one
trace per dialog) and the report to `.claude/hillclimb/socratic/report.html`.
Add `--reps 3` to `npm run eval --` to see run-to-run noise.

The examiner and the simulated learner run on `gemini-3.5-flash-lite` with
minimal thinking; the judge on `gemini-4-hydrogen` with medium thinking. Change the examiner's
model with `--model`, and the rest in `src/harness/config.ts`, `eval/judge.ts`
and `eval/sim-user.ts`.

## A static build of the free version

```sh
npm run build:cloudflare   # exports six browser-only pages
npm run deploy:cloudflare  # builds, then deploys them with wrangler to the Cloudflare account you are logged in to
```

The static build has the stand-in only. It leaves out the model routes, the
voice credentials, the development screens and the sample rounds, and the build
fails if any of them is in the output. It holds no key and needs none.

## Working on this repo

`AGENTS.md` is the map for anyone, person or coding agent, who changes this
code: what must not break, where things live, and which guide covers which kind
of change. The guides are in `docs/` and are written in Korean; `docs/README.md`
lists them. `npm run check` is the gate, and it fails when a guide and the code
disagree.

With Claude Code, `.claude/` adds path-scoped rules, task skills, two read-only
review agents, and hooks. The hooks run on your machine when you open this
repository in Claude Code: they ask you before a paid command runs, and they run
`npm run check` at the end of a turn. `docs/HARNESS_ENGINEERING.md` says what
those hooks do and do not catch.

Issues and pull requests are welcome. A change to behavior comes with its test
and its guide in the same pull request.
[CONTRIBUTING.md](.github/CONTRIBUTING.md) has the setup and the rules, and
questions and ideas go in
[Discussions](https://github.com/JaceProgramming/sparq/discussions).

If Sparq is useful to you, a star helps other learners find it.

## Layout

```text
src/harness/     reducer.ts  guards.ts  prompts.ts  engine.ts  observation.ts  llm.ts  brain.ts  stats.ts  config.ts
src/voice/       voice.ts
src/cli/         spar.ts  doctor.ts  voice-sample.ts
eval/            cases.ts  sim-user.ts  grade.ts  judge.ts  adapter.ts  mock-brain.ts
                 run-eval.mjs  summarize.ts  selftest.ts  judge-check.ts  build-report-lite.mjs
web/             the screens: a Next.js app that runs the same session class in the browser
test/            reducer, guards, engine, eval and screen-logic tests; structure rules; design-token checks
scripts/         checks on the guides and the hooks; the static build; the screenshot driver
design-system/   tokens.css and a preview page
docs/            internal guides (Korean); docs/readme/ has this page in other languages
.claude/         rules, skills, review agents, hooks, settings, eval results
.github/         the check workflow, issue and pull request forms, contributing and security pages
```

## License

MIT. See [LICENSE](LICENSE).

`eval/run-eval.mjs` and `eval/build-report-lite.mjs` come from the runner
scaffold and report builder in Anthropic's `claude-api` skill and stay under the
Apache License 2.0. [NOTICE](NOTICE) has the details.
