# Contributing to Sparq

Issues and pull requests are welcome. This page says how to get a change in
without a round trip.

## Set up

Requires Node 24 or later. On Windows use WSL.

```sh
git clone https://github.com/JaceProgramming/sparq.git
cd sparq
npm install
npm run check            # types, tests, guide and hook checks, eval self-test; no network
npm run web:dev          # the screens with the stand-in examiner, at http://localhost:3000
```

Everything a contribution needs is free and offline. You do not need an API key,
and a pull request is never expected to include a paid run.

## What a change needs

- **`npm run check` passes.** The same command runs on every pull request.
- **Behavior, test and guide move together.** If you change what the examiner
  does or what a screen shows, the same pull request changes the test and the
  guide that describe it. `npm run check` fails when a guide and the code
  disagree.
- **A failing test first** for a change to behavior, so the pull request shows
  what was wrong.
- **One topic per pull request.** A small one gets read sooner.

`AGENTS.md` is the map: the rules that must not break, where things live, and
which guide covers which kind of change. Read it before a change to
`src/harness/` or `eval/`.

## The rules that are easy to break

- **The next move is decided by code.** `src/harness/reducer.ts` and
  `src/harness/guards.ts` are pure functions: no model call, no I/O, no clock,
  no randomness. Do not move policy into a prompt.
- **Nothing in the product praises.** That covers the examiner's lines and also
  screen copy, color and motion.
- **When a turn is ambiguous, read it in the learner's favor.**
- **The eval's answer key is independent of the reducer.** Do not derive
  scripts or policy tables from the code they grade.
- **Measured and unmeasured stay apart.** Do not write an estimate as if it
  were a result.

## Language

Code, comments, test names, prompts, screen copy and `README.md` are in
English. The guides in `docs/` are in Korean. If you do not write Korean,
describe the guide change in English in the pull request and a maintainer will
write it into the guide.

`README.md` has Korean, Japanese and Chinese versions in `docs/readme/`. A
change to its commands or pictures has to be made in all four in the same
commit; `npm run check` compares them. For the prose, translate what you can
and say in the pull request which versions still need a translator.

## Never in a commit, an issue or a pull request

- An API key, a token, or any file that holds one.
- A real session: anything from `sessions/`, an eval trace, or a transcript of
  a real person's round. To reproduce a bug, write a new short example.

## Reporting a security problem

Not in a public issue. See [SECURITY.md](SECURITY.md).

## Places to start

- Topics: the topic list and its twelve areas.
- The stand-in examiner's word rules, which decide what the free version asks.
- Accessibility of the screens.
- A translation of `README.md` into another language.

By contributing you agree that your contribution is licensed under the MIT
License, the license of this repository.
