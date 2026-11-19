# Contributing to Fahrprüfung Simulator

Thank you for helping. This simulator helps learner drivers practise the German driving test, so two things matter
more than anything else: **the examiner must be right**, and **the game must stay easy to run** (open a page, drive).

## Contents

- [Code of conduct](#code-of-conduct)
- [Ways to help](#ways-to-help)
- [Getting started](#getting-started)
- [How we work](#how-we-work)
- [Coding conventions](#coding-conventions)
- [Tests](#tests)
- [Commits and pull requests](#commits-and-pull-requests)
- [Reporting a wrong examiner decision](#reporting-a-wrong-examiner-decision)
- [Security](#security)
- [Licence of contributions](#licence-of-contributions)

## Code of conduct

Be kind, be patient, assume good intent. Many people here are still learning to drive, to code, or both, and many
write in a second language. Criticise code and decisions, never people. Harassment of any kind is not accepted.

## Ways to help

| You want to … | Do this |
|---|---|
| Report a bug | Open an issue with the **Bug report** template: what you did, what happened, what you expected. |
| Report a wrong examiner decision | Use the **Examiner was wrong** template (see [below](#reporting-a-wrong-examiner-decision)). |
| Suggest a feature | Open an issue and describe the situation from the driver's point of view. |
| Improve the docs | Pull requests welcome; small ones are the best ones. |
| Write code | Pick an issue, say in it that you are on it, then follow this guide. |

## Getting started

```bash
git clone <this repository>
cd fahrpruefung-simulator
npm install
npm start
```

`npm install` only brings the developer tools (ESLint, Playwright); the game itself has no dependencies.
`npm start` runs the Vite dev server on http://localhost:8765/ (it reloads on every change). You need Node.js 20 or
newer; Python 3 only for the developer drive log (`npm run log`). Browser tests use
Google Chrome when it is installed, otherwise Playwright's Chromium (`npx playwright install chromium`).

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before your first change: it shows the layers, one frame of the
game and where to add a rule, a sign, a task or a setting.

## How we work

- `main` is always green and always playable. Every change goes through a pull request.
- Branch names say what the branch is: `feature/lane-guidance`, `fix/pull-out-indicator`, `docs/readme-images`,
  `chore/update-eslint`.
- One topic per pull request. Small pull requests are reviewed fast; large ones wait.
- Every pull request that changes what a player sees updates the [README](README.md) and the
  [CHANGELOG](CHANGELOG.md) (section *Unreleased*).
- Pull requests are squash-merged when CI is green.
- Releases are tagged `vX.Y.Z` (first release: v1.0.0). New entries go under *Unreleased* in the CHANGELOG; a release
  renames that section to the version and date.

## Coding conventions

All rules are in **[docs/CONVENTIONS.md](docs/CONVENTIONS.md)**: no comments in code, Prettier and ESLint, layers,
names, units and coordinates, faults and texts, tests. The tools check most of them: `npm run format` before you
commit, `npm run lint` must pass.

## Tests

```bash
npm run lint        # ESLint (with the no-comments rule) and the Prettier check
npm run format      # format all code with Prettier
npm run typecheck   # TypeScript type check of the game code
npm test            # logic: rules, traffic, route, examiner, 3 full demo exams headless
npm run test:e2e    # the real page in headless Chrome
npm run test:bot    # the test bot drives 10 full exams with real car physics (about 15 minutes)
```

- Run `npm run lint && npm test && npm run test:e2e` before you push.
- Changed the examiner, the traffic or the route? Also run `npm run test:bot`: a careful driver must still finish
  every route without a fault.
- **Every new rule gets a test, every fixed false fault gets the test that would have caught it.** Test what a driver
  would notice, not how the code is built inside.
- No flaky tests: tests use simulation steps, never real time.
- **What CI runs.** Lint, type check and logic tests run on every push. Browser tests are picked by
  `tools/ci_plan.js` from the files a pull request changes:
  - game code, the page, assets, packages, test helpers, the build and CI itself (and any file it does not know):
    **all** browser tests;
  - a file in `test/e2e/`: **only that file**;
  - docs (except `docs/PUBLISH.md` and `docs/CREDITS.md`, which ship with the game), logic tests, lint settings and
    developer tools (`tools/*.py`, the test bot): **no** browser tests.

  A push to `main` always runs everything. The job summary of "Pick the browser tests" lists each changed file and
  why it did or did not start browser tests.
- The browser tests run in up to 10 parallel jobs, balanced by the time of each file in `test/e2e/durations.json`
  (`node tools/e2e_shards.js 10` shows the plan). A new file in `test/e2e/` needs its time there; take it from the
  `duration_ms` lines of its CI job. Keep each file under about 3 minutes in CI: split a file that grows past that.

## Commits and pull requests

**Commit messages** have a short summary in the imperative ("Fix the pull-out indicator check"), a blank line, then
a few lines on what changed and why. The why is the important part: it replaces the comment that the code does not
have.

**Pull requests** use the template: what and why, and the checks you ran. Screenshots help for anything visible.
Before review:

- [ ] Lint, logic tests and browser tests pass
- [ ] Examiner or traffic changed: the test bot gives no new fault
- [ ] README and CHANGELOG updated for anything a player notices

## Reporting a wrong examiner decision

Open an issue with the **Examiner was wrong** template. The fastest way to give all the facts:

```bash
npm run log
```

Then drive with `?live` in the address, and attach the output of `node tools/drivelog.js <fault number>` and its
screenshot. Say which rule you think applies and why.

## Security

Please do not report security problems in public issues. See [SECURITY.md](SECURITY.md).

## Licence of contributions

The project does not have an open-source licence yet. By opening a pull request you agree that your contribution may
be used and published under the licence the project chooses later.
