# Sparq

Practise English through conversation, Socratic debate, a timed speech with audience questions,
role-play or a six-task level check. Choose from 120 topics or enter a statement.
Run `npm run web:dev` for the free stand-in. Its replies follow word rules.
You can record and replay locally, type an answer, review wording and practise a second answer.
Report-only mode skips browser history. Saved transcripts are readable in the browser profile.

Home offers a short round with one click or the answer left to review. A finished
text round opens its report directly. Save a revision next to the original turn
and use the same goal on a different topic. History searches topics and replies.
Progress shows seven days of practice, wording to revisit and eligible live
comparisons. The level check describes response structure
using uncalibrated practice bands. Pronunciation and CEFR levels are not graded.

This repo holds the text harness (step 1), its eval (step 2), the internal
guides and development harness that keep both honest, and the screens (step 3)
in `web/`. The screens run the same session class in the browser, on a
stand-in examiner by default, so they call no model. On the owner's live
server the model is the examiner and a round can be spoken: what you say goes
to live transcription and the examiner's lines are read aloud (step 5). `docs/ROADMAP.md` has the order.

## How a turn works

```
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

## Run it

Requires Node 24 or later (TypeScript runs directly; there is no build step).

```sh
npm install
npm run check            # types, tests, guide and hook checks, eval self-test; no network
npm run doctor           # checks credentials and model access, free
npm run spar -- "Remote work makes teams less creative." --turns 10 --debug
```

`spar` needs a Gemini API key from a project with billing on; `doctor` says
how to set it. In a
session, `/debug` toggles the per-turn trace and `/quit` ends early. Each
session is saved to `sessions/` with the ledger, the transcript and counts of
your crutch words, hedges and vague words.

## Screens

```sh
npm run web:dev          # a text round in the browser, from setup to report; no model is called
npm run web:live         # the model as the examiner, and voice rounds, on 127.0.0.1:3100 only (paid)
npm run web:build        # the production build; nothing is deployed
```

On `web:dev` the examiner is a stand-in: it reads your turn with simple word
rules and asks the harness's fixed questions, and the screen says so. On
`web:live` each turn goes to Gemini through a local route, and in a voice round
your audio goes from the browser to Gemini's live transcription with a
short-lived key, while each examiner line is read aloud by a speech model
through another local route. The API key stays on the server. A finished round
is kept in this browser only. The development build adds a turn log, three
invented sample rounds under History, every state of the live screen on one
page at `/dev/states`, and on `web:dev` a voice stand-in that takes typed keys
as speech.

## Public practice build

`npm run build:cloudflare` exports six browser-only pages. The public build
uses the stand-in and omits model routes, voice credentials, development
screens and example sessions. Run `npm run deploy:cloudflare` with the intended
Cloudflare account selected to build and deploy those assets to Workers.

History belongs to this origin and browser profile. Use Settings to export
and import a local Sparq file when moving between devices or origins. Report-only
rounds and local recordings are temporary. On supported devices with English
recognition already installed, optional on-device dictation fills an editable
draft. It never sends the answer on its own.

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

## Working on this repo

`AGENTS.md` is the map for anyone, person or coding agent, who changes this
code: what must not break, where things live, and which guide covers which kind
of change. The guides are in `docs/` and are written in Korean; `docs/README.md`
lists them. `npm run check` is the gate, and it fails when a guide and the code
disagree.

With Claude Code, `.claude/` adds path-scoped rules, task skills, two read-only
review agents, and hooks that put paid runs and eval approvals in front of the
owner. `docs/HARNESS_ENGINEERING.md` says what those hooks do and do not catch.

## Layout

```
src/harness/     reducer.ts  guards.ts  prompts.ts  engine.ts  observation.ts  llm.ts  brain.ts  stats.ts  config.ts
src/cli/         spar.ts  doctor.ts
eval/            cases.ts  sim-user.ts  grade.ts  judge.ts  adapter.ts  mock-brain.ts
                 run-eval.mjs  summarize.ts  selftest.ts  judge-check.ts  build-report-lite.mjs
test/            reducer, guards, engine and eval tests; structure rules; design-token checks
scripts/         checks on the guides and the hooks
design-system/   tokens.css and a preview page
docs/            internal guides
.claude/         rules, skills, review agents, hooks, settings, eval results
```

`eval/run-eval.mjs` and `eval/build-report-lite.mjs` are copies of the runner
scaffold and report builder from Anthropic's `claude-api` skill; only the four
hooks at the top of the runner are ours.
