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
| Suggest a feature, city, lesson or scenario | Use the **Idea or new content** template and describe the situation from the driver's point of view. |
| Improve the docs | Pull requests welcome; small ones are the best ones. |
| Write code | Pick an issue, say in it that you are on it, then follow this guide. |

## Getting started

```bash
git clone <this repository>
cd fahrpruefung-simulator
npm install
npm start
```

`npm install` installs `three` along with the developer tools (Vite, TypeScript, ESLint, Prettier, Playwright).
`npm start` runs the Vite dev server on http://localhost:8765/ (it reloads on every change). You need Node.js 20 or
newer; Python 3 only for the developer drive log (`npm run log`). Browser tests use
Google Chrome when it is installed, otherwise Playwright's Chromium (`npx playwright install chromium`).

Read [AGENTS.md](AGENTS.md) first: the commands, the hard rules and step-by-step recipes for adding a city, a lesson,
an examiner rule or a setting, for people and AI coding agents alike. Then read
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before your first change: it shows the layers, one frame of the game and
where to add a rule, a sign, a task or a setting.

## How we work

- `main` is always green and always playable. Every change goes through a pull request.
- Branch names say what the branch is: `feature/lane-guidance`, `fix/pull-out-indicator`, `docs/readme-images`,
  `chore/update-eslint`.
- One topic per pull request. Small pull requests are reviewed fast; large ones wait.
- Every pull request that changes what a player sees updates the [README](README.md) and the
  [CHANGELOG](CHANGELOG.md) (section *Unreleased*).
- Pull requests are squash-merged when CI is green.
- Releases are tagged `vX.Y.Z` (first release: v1.0.0). New entries go under *Unreleased* in the CHANGELOG; a release
  renames that section to the version and date. To release:
  1. On a branch `release/vX.Y.Z` from `main`, bump the version (`npm version X.Y.Z --no-git-tag-version` and
     `APP_VERSION` in `js/app/analytics.js`), rename *Unreleased* in the CHANGELOG, and update the README release
     and test-count badges.
  2. Open the pull request "Release vX.Y.Z". CI runs every browser test on it. Squash-merge it when it is green.
  3. Tag the merge commit `vX.Y.Z`, push the tag, and publish a GitHub release for it with that CHANGELOG section.
     Publishing the release deploys the game to GitHub Pages.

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
npm run test:city   # the 3 stored Offenbach city drives replay exactly
npm run fidelity    # the Offenbach map against OSM and the LoD2 buildings
npm run test:e2e    # the real page in headless Chrome
npm run test:bot    # the test bot drives 10 full exams with real car physics (about 15 minutes)
```

- Run `npm run lint && npm run typecheck && npm test && npm run test:e2e` before you push.
- Changed the map, kerbs, traffic, examiner or car physics? Also run `npm run test:city` and `npm run fidelity`.
- Changed the examiner, the traffic or the route? Also run `npm run test:bot`: a careful driver must still finish
  every route without a fault.
- **Every new rule gets a test, every fixed false fault gets the test that would have caught it.** Test what a driver
  would notice, not how the code is built inside.
- No flaky tests: tests use simulation steps, never real time.
- **What CI runs.** CI minutes are limited, so the heavy browser tests run only when asked for:
  - **Draft pull requests:** nothing. Mark the pull request ready for review when you want CI.
  - **Every push to a ready pull request, and every push to `main`:** lint, type check, logic tests and the build
    (about 3 minutes). A change to Markdown files or `docs/` only (except `docs/PUBLISH.md` and `docs/CREDITS.md`,
    which ship with the game) starts no CI at all.
  - **Release pull requests** (branch `release/vX.Y.Z`, see below): **all** browser tests, automatically. This is
    the full check before a version goes out.
  - **Other browser tests:** only on a pull request with the label **`browser-tests`**, or when the CI workflow is
    started by hand (*Actions → CI → Run workflow*, which runs all of them). Adding the label starts them; while the label
    stays on, every new push runs them again, so remove it while you keep pushing. Run `npm run test:e2e` on your
    computer before you push instead, and add the label once before merging a change to game code, the page or
    the build.

  With the label, `tools/ci_plan.js` picks the browser tests from the changed files:
  - game code, the page, assets, packages, test helpers, the build and CI itself (and any file it does not know):
    **all** browser tests;
  - a file in `test/e2e/`: **only that file**;
  - docs, logic tests, lint settings and developer tools (`tools/*.py`, the test bot): **no** browser tests.

  The job summary of "Pick the browser tests" lists each changed file and why it did or did not start browser tests.
- The browser tests run in up to 4 parallel jobs, balanced by the time of each file in `test/e2e/durations.json`
  (`node tools/e2e_shards.js 4` shows the plan). Every job pays for its own setup and is rounded up to whole
  minutes, so more jobs cost more minutes. A new file in `test/e2e/` needs its time there; take it from the
  `duration_ms` lines of its CI job. Keep each file under about 3 minutes in CI: split a file that grows past that.
- **Deploys.** GitHub Pages is deployed when a GitHub release is published, or by hand with *Actions → Pages → Run
  workflow*. A push to `main` does not deploy.

## Commits and pull requests

**Commit messages** have a short summary in the imperative ("Fix the pull-out indicator check"), a blank line, then
a few lines on what changed and why. The why is the important part: it replaces the comment that the code does not
have.

**Pull requests** use the template: what and why, and the checks you ran. Screenshots help for anything visible.
Before review:

- [ ] Lint, type check, logic tests and browser tests pass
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

This project is published under a **Source-Available (All Rights Reserved)** licence — see [LICENSE](LICENSE).
You may view the code, run it locally for personal non-commercial practice, and open pull requests, but copying,
redistribution, hosting mirrors, or commercial use is not permitted without written permission.

By opening a pull request or submitting code, assets, or documentation to this repository, you certify that you have
the right to submit the contribution and grant the project owner (Abuzar Rasool) a perpetual, irrevocable, worldwide,
non-exclusive, royalty-free licence to use, modify, publish, and distribute your contribution as part of Glowlane
under [LICENSE](LICENSE) and any future licence chosen for the project.
