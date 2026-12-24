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
- [Heavy work runs on GitHub](#heavy-work-runs-on-github)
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

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before your first change: it shows the layers, one frame of the game
and where to add a city, a lesson, a rule, a sign, a task or a setting.

AI agents start with [AGENTS.md](AGENTS.md), the rules in short. The folder [skills/](skills/) has a guide for each common
task, for example [adding a city](skills/add-city/SKILL.md). Both also help people.

## How we work

- `main` is always green and always playable. Every change goes through a pull request.
- Branch names say what the branch is: `feature/lane-guidance`, `fix/pull-out-indicator`, `docs/readme-images`,
  `chore/update-eslint`.
- One topic per pull request. Small pull requests are reviewed fast; large ones wait.
- Every pull request that changes what a player sees updates the [README](README.md) and the
  [CHANGELOG](CHANGELOG.md) (section *Unreleased*), short and simple:
  [how to write documents](docs/CONVENTIONS.md#documents-and-release-notes).
- Pull requests are squash-merged when CI is green.
- Releases are tagged `vX.Y.Z` (first release: v1.0.0). New entries go under *Unreleased* in the CHANGELOG; a release
  renames that section to the version and date. To release:
  1. On a branch `release/vX.Y.Z` from `main`, bump the version (`npm version X.Y.Z --no-git-tag-version` and
     `APP_VERSION` in `js/app/usage.js`), rename *Unreleased* in the CHANGELOG, and update the version badge
     in the README. Then go through the list *In every release* below.
  2. Open the pull request "Release vX.Y.Z". CI runs every browser test, the layout on Windows and the
     deep checks on it. Squash-merge it when it is green.
  3. Tag the merge commit `vX.Y.Z` and push the tag: that deploys the game to GitHub Pages and then publishes
     a GitHub release with that CHANGELOG section.

  In every release:
  - [ ] Read the README, the CHANGELOG, the guides in `docs/`, the credits and the privacy page again
  - [ ] Take new pictures when a screen looks different
  - [ ] Update the short description of the project on GitHub
  - [ ] Update the roadmap and close the issues that are done

  `test/unit/documents.test.js` finds a wrong version, dead links, file names and commands, missing cities and unused
  pictures. It cannot tell whether a text is still true, so a person reads them.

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
npm run test:layout # the few browser tests that find a text that does not fit
npm run test:bot    # the test bot drives 10 full exams with real car physics (about 15 minutes)
npm run test:online # all of this on the computers of GitHub
```

- **First the quick checks on your computer:** `npm run format && npm run lint && npm run typecheck`, and the test files
  of the part you changed, for example `node --test test/unit/examiner.test.js`.
- **Then everything else on GitHub:** `npm run test:online`. See
  [Heavy work runs on GitHub](#heavy-work-runs-on-github).
- Changed the examiner, the traffic or the route? Also run `npm run test:online -- deep`: a careful driver must still
  finish every route without a fault.
- **Every new rule gets a test, every fixed false fault gets the test that would have caught it.** Test what a driver
  would notice, not how the code is built inside.
- No flaky tests: tests use simulation steps, never real time.
- **What CI runs.** One short job looks at lint, types and the build. If it fails, nothing else starts. Then the tests run
  side by side.
  - **Draft pull requests:** nothing. Mark the pull request ready for review when you want CI.
  - **Every push to a ready pull request, and every push to `main`:** all logic tests, the stored city drives, the map
    fidelity, the browser tests, and the layout tests on Windows. A change to Markdown files or `docs/` only (except
    `docs/PUBLISH.md` and `docs/CREDITS.md`, which ship with the game) starts no CI at all.
  - **Every night if `main` changed, and on release pull requests** (`deep.yml`): 25 more city drives and exams, 50
    planned routes and 10 bot exams in the browser. The bot exams are shown but do not block yet.
  - **Every night** (`deep.yml`): 40 new drives with numbers that no night had before. A drive that fails does not
    block anything. The summary of the run gives the command that repeats it.
  - **When a city or a city tool changes** (`cities.yml`): one job for each city in `js/data/cities.js`. A new city
    needs no change here.

  On a normal pull request and in an online run `tools/ci_plan.js` picks the browser tests from the files that are
  different from `main`:
  - game code, the page, assets, packages, test helpers, the build and CI itself (and any file it does not know):
    **all** browser tests;
  - a file in `test/e2e/`: **only that file**;
  - docs, logic tests, lint settings and developer tools (`tools/*.py`, the test bot): **no** browser tests.

  The summary of "Lint, types, build and plan" lists each changed file and why it did or did not start browser tests.
- **Keep the limits of work.** `test/unit/speed-limits.test.js` counts the work to load a town and to drive, so it gives the
  same answer on a busy computer. If it fails, make your change cheaper. Raise a limit only on purpose and give the reason
  in the commit message.
- **Keep CI quick.** The jobs are balanced by the time of each test file: `test/durations.json` (logic tests from 5
  seconds) and `test/e2e/durations.json` (every browser test file). `node tools/test_times.js <run number>` takes new
  times from a finished run. A logic test fails when a job is planned too long: then split the slowest file, or raise
  the number of jobs in `SIZES` in `tools/ci_plan.js`.
- **Deploys.** GitHub Pages is deployed when a version tag (`vX.Y.Z`) is pushed, and only after CI has passed for that
  commit. A push to `main` does not deploy. An existing tag can be deployed again by hand
  ([docs/PUBLISH.md](docs/PUBLISH.md#where-it-is-hosted)).

## Heavy work runs on GitHub

The computers of GitHub are free for a public project. Your own computer stays free for the work.

| On your computer | On GitHub |
|---|---|
| format, lint, types, the test files of your change | all logic tests, city drives, map fidelity, browser tests |
| look at the game with `npm start` | layout on Windows and Linux, long drives, bot exams, all cities |
| measure speed and take pictures: this needs a real graphics card | |

Commit your work, then:

```bash
npm run test:online            # all tests
npm run test:online -- deep    # the long drives and the bot exams
npm run test:online -- cities  # the check of every city
```

The command uploads one snapshot of your last commit to the branch `wip/<your branch>`, waits, shows the result and
removes the branch. It needs the [GitHub command line tool](https://cli.github.com) and one `gh auth login`.
`npm run test:online -- check` only shows what would go up. If you stopped the command, `-- clean` removes the branch.

Your branch must contain the newest `main`; otherwise the command says `STOP`: merge `main` first.

**Without write access** it uses your own fork. Do this once: `gh repo fork abuzar-rasool/fahrpruefung-simulator`, open
the **Actions** tab of your fork and switch the workflows on. Later, press **Sync fork** when `main` has moved on.

**A job failed?** The command prints its name and the line to read the reason: `gh run view <number> --log-failed`.
Look for `✖`. Run that one test file on your computer, repair it, commit, and start again.

**What is different from a pull request?** To save time, an online run does not draw the 3D picture in tests that only
check menus, texts and rules. Tests that look at the picture still draw it. A pull request draws it in every test.

**The limits.** 20 jobs run at the same time for everybody together. Runs of unfinished work share 15 of them, so
some of your jobs may say *pending*. A new run of the same branch stops the old one. A release goes first: then the
command says `STOP`, and you try again later. Start a run when the work is finished, not after each commit.

**Never upload** passwords or keys, private notes, real photos of people or places, addresses, or paths with your name.
The project is public, and an upload can be read by everybody at once. The command leaves out files that git ignores
(`.gitignore` and `.git/info/exclude`) and stops when it finds a key, a personal path or your address. It cannot
recognise everything. You can add words of your own: `git config --add online.refuse <word>`. When it says `STOP`, repair
the cause.

No workflow has a secret, may change the project, or uses a paid service. Keep it so.

## Commits and pull requests

**Commit messages** have a short summary in the imperative ("Fix the pull-out indicator check"), a blank line, then
a few lines on what changed and why. The why is the important part: it replaces the comment that the code does not
have.

**Pull requests** use the template: what and why, and the checks you ran. Screenshots help for anything visible.
Before review:

- [ ] Lint and type check pass, and `npm run test:online` is green
- [ ] Examiner or traffic changed: `npm run test:online -- deep` gives no new fault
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
the right to submit the contribution and grant the project owners (Abuzar Rasool and Faaz) a perpetual, irrevocable,
worldwide, non-exclusive, royalty-free licence to use, modify, publish, and distribute your contribution as part of
Glowlane under [LICENSE](LICENSE) and any future licence chosen for the project.
