# Contributing to Glowlane

Thank you for helping. Two things matter most: **the examiner must be right**, and **the game must stay easy to run**.

- [Ways to help](#ways-to-help)
- [Getting started](#getting-started)
- [How we work](#how-we-work)
- [Tests](#tests)
- [Heavy work runs on GitHub](#heavy-work-runs-on-github)
- [Commits and pull requests](#commits-and-pull-requests)
- [Licence of contributions](#licence-of-contributions)

**Code of conduct.** Be kind and patient. Many people here still learn to drive or to code, or write in a second language.
Criticise code, never people. We accept no harassment.

## Ways to help

| You want to … | Do this |
|---|---|
| Report a bug | Open an issue with the form **Bug** |
| Report a wrong examiner decision | Use the form **Examiner was wrong** ([more facts](#reporting-a-wrong-examiner-decision)) |
| Suggest a feature, city or lesson | Use the form **Idea or new content** |
| Improve a text | Open a small pull request |
| Write code | Choose an issue, write there that you work on it, then follow this guide |
| Report a security problem | Never in a public issue: see [SECURITY.md](SECURITY.md) |

## Getting started

You need Node.js 20 or newer.

```bash
git clone <this repository>
cd fahrpruefung-simulator
npm install
npm start
```

The game runs on http://localhost:8765/ and reloads when you change a file. Browser tests use Google Chrome, or Playwright's
Chromium (`npx playwright install chromium`). Only the drive log (`npm run log`) needs Python 3.

Read before your first change:

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the parts fit together and where to add things
- [docs/CONVENTIONS.md](docs/CONVENTIONS.md): code style, names, units and texts
- [AGENTS.md](AGENTS.md): the rules in short, for AI agents and people. The folder [skills/](skills/) has a guide for each common
  task, for example [adding a city](skills/add-city/SKILL.md).

## How we work

- `main` always works. Every change comes through a pull request and is squash-merged when CI is green.
- One topic for each pull request. Small ones are reviewed fast.
- Branch names say what the branch is: `feature/lane-guidance`, `fix/pull-out-indicator`, `docs/readme-images`.
- If a player notices the change, update the [README](README.md) and the [CHANGELOG](CHANGELOG.md) (*Unreleased*):
  [how to write documents](docs/CONVENTIONS.md#documents-and-release-notes).

**To release version X.Y.Z:**

1. Make the branch `release/vX.Y.Z` from `main`.
2. Set the version: `npm version X.Y.Z --no-git-tag-version`, `APP_VERSION` in `js/app/usage.js`, and the badge in the README.
3. In the CHANGELOG, rename *Unreleased* to the version and the date.
4. Go through the list below.
5. Open the pull request "Release vX.Y.Z". CI also runs the deep checks on it. Squash-merge it when it is green.
6. Tag the merge commit `vX.Y.Z` and push the tag. This puts the game live and publishes the CHANGELOG section as release notes.

In every release:

- [ ] Read the README, the CHANGELOG, the guides in `docs/`, the credits and the privacy page again
- [ ] Take new pictures when a screen looks different
- [ ] Update the short description of the project on GitHub
- [ ] Update the roadmap and close the issues that are done

`test/unit/documents.test.js` finds wrong versions, dead links, wrong file names and commands. Only a person can see if a text
is still true.

## Tests

| Command | What it runs |
|---|---|
| `npm run format` | formats the code |
| `npm run lint` | ESLint and the format check |
| `npm run typecheck` | type check of the game code |
| `npm run test:quick` | only the logic tests that read something you changed |
| `npm test` | logic: rules, traffic, routes, examiner, 3 mock tests without a browser |
| `npm run test:city` | the 3 stored city drives must replay exactly |
| `npm run fidelity` | the Offenbach map against OpenStreetMap and the official buildings |
| `npm run test:e2e` | the real page in headless Chrome |
| `npm run test:layout` | the browser tests that find a text that does not fit |
| `npm run test:bot` | a test bot drives 10 full mock tests (about 15 minutes) |
| `npm run test:speed` | is the game slower than the last release? (about 3 minutes) |
| `npm run test:online` | the same on the computers of GitHub: every test that your change can reach |

1. On your computer, run format, lint, typecheck and `npm run test:quick`. The first quick run takes longer: it skips only tests that
   passed before on this computer.
2. Run everything else [on GitHub](#heavy-work-runs-on-github). If you changed the examiner, traffic or route, also run
   `npm run test:online -- deep`: a careful driver must still finish without a fault.

Rules for tests:

- Every new rule gets a test. Every repaired false fault gets the test that would have found it.
- Test what a driver notices, not how the code is built.
- Use simulation steps, never real time.
- Use fixed random numbers, never chance.
- Break the rule on purpose: a good test fails then.
- A test file needs at most 30 seconds of processor time. Load a town once, and start a drive near the place of the test.
- `test/unit/speed-limits.test.js` counts work, not time. If it fails, make your change cheaper. Raise a limit only on purpose and
  give the reason in the commit message.

### What CI runs

| When | What |
|---|---|
| Draft pull request, or only Markdown and `docs/` changed | nothing. `docs/PUBLISH.md` and `docs/CREDITS.md` start CI, because they ship with the game |
| Ready pull request, `npm run test:online` | lint, types and build, and every test that the change can reach |
| Push to `main` | lint, types and build, and every test, without earlier results |
| Release pull request, a new version on `main`, and each night | every test, with the 3D picture, without earlier results |
| Release pull request, and each night if `main` changed (`deep.yml`) | 25 more city drives and mock tests, 50 planned routes, drives that count the traffic situations, 10 bot exams (shown, not blocking) |
| Each night (`deep.yml`) | 48 new drives that no night had before (not blocking). The summary has the command to repeat a failed one |
| A city or a city tool changed (`cities.yml`) | one job for each city in `js/data/cities.js` |
| Version tag | deploys the game after CI has passed ([docs/PUBLISH.md](docs/PUBLISH.md#where-it-is-hosted)) |

**Which tests run?** A test runs again when something that it used has changed since it passed: a file that it read, or a function of
the game that it called. The CI summary gives the reason for each test. When the tool is not sure, the test runs: a new test, a test that
cannot be followed, or no notes from `main`. New packages and changes of CI or of these tools run every test.

- In a file of the game, a change inside a function counts only for the tests that called it. Everything outside of functions counts for all
  tests that load the file. For data, styles, pictures and test helpers the whole file counts.
- Only runs on `main` note what passed, and pull requests only read these notes. So neither a fork nor a branch can fake a pass.
- Pull requests and usual pushes to `main` do not draw the 3D picture in tests that only check menus, texts and rules. The full runs do.
- If exactly the same files already passed on a pull request or with `npm run test:online`, nothing runs again. The summary links to that
  run.
- A tag goes live only after a full run of exactly the same files. The run of the release pull request counts when `main` has the same
  files after the merge. If there is none, start CI by hand for the tag (**Actions**, **CI**, **Run
  workflow**).
- To run every test before you merge a risky change, start CI by hand for your branch.

The jobs are balanced with the times in `test/durations.json`, `test/e2e/durations.json` and `test/e2e/title-durations.json`. A long
browser test file is split between jobs by the titles of its tests, so each test must work alone. A new file without a time gets a guess.
`node tools/test_times.js <run number> <run number> <run number>` reads new times from finished runs. Runs that draw the 3D picture have
their own browser times (`drawn-…`): put `drawn` before the numbers of runs of a release or of the night. If a test says that a job is too
long, split the slowest file, or raise the number of jobs in `SIZES` in `tools/ci_plan.js`.

## Heavy work runs on GitHub

GitHub's computers are free for a public project. Speed and real pictures still need your computer and its graphics card.

`npm run test:online` is for work without a pull request. With an open pull request its checks are enough: they are the same tests.
For map, traffic, examiner or car physics always run `-- deep` too.

Commit your work, then:

```bash
npm run test:online            # every test that your change can reach
npm run test:online -- deep    # the long drives and the bot exams
npm run test:online -- cities  # the check of every city
npm run test:online -- check   # only show what would go up
npm run test:online -- clean   # remove the branch after you stopped the command
```

The command uploads one snapshot of your last commit to the branch `wip/<your branch>`, waits, shows the result and removes the
branch.

- **First time:** install the [GitHub command line tool](https://cli.github.com) and run `gh auth login`.
- **Without write access** it uses your fork. Run `gh repo fork abuzar-rasool/fahrpruefung-simulator` once, open the **Actions** tab
  of your fork and switch the workflows on. Press **Sync fork** when `main` has moved on.
- **`STOP`** means: repair the cause. For example, merge the newest `main`, or wait because a release goes first.
- **A job failed?** Run the `gh run view` command that is printed and look for `✖`. Repair that test on your computer, commit, start
  again.
- **Limits:** everybody shares 20 jobs; unfinished work gets 15 of them. A new run of a branch stops its old one. Start a run when the
  work is finished, not after each commit.

**Never upload** passwords, keys, private notes, real photos, addresses or paths with your name: everybody can read an upload. The
command leaves out ignored files and stops when it finds a key, a personal path or your address. It cannot find everything. Add your
own words with `git config --add online.refuse <word>`.

No workflow has a secret, may change the project or uses a paid service. Keep it so.

## Commits and pull requests

- **Commit:** a short title that says what to do ("Fix the pull-out indicator check"), then one to three sentences with the reason.
  The code has no comments, so the reason must be here.
- **Pull request:** fill in the template. Add pictures for everything that a player sees.

## Reporting a wrong examiner decision

Use the form **Examiner was wrong** and say which rule applies. A drive log gives us all facts:

1. Run `npm run log` and drive with `?live` in the address.
2. Attach the output of `node tools/drivelog.js <fault number>` and its screenshot.

## Licence of contributions

This project has a **Source-Available (All Rights Reserved)** licence: see [LICENSE](LICENSE). You may view the code, run it locally
for personal non-commercial practice, and open pull requests. Copying, redistribution, hosting mirrors, commercial use and AI training
need written permission. You may use AI tools to understand the code and to prepare a pull request here, but not to copy or rewrite it
for another project.

By opening a pull request or submitting code, assets, or documentation to this repository, you certify that you have
the right to submit the contribution and grant the project owners (Abuzar Rasool and Faaz) a perpetual, irrevocable,
worldwide, non-exclusive, royalty-free licence to use, modify, publish, and distribute your contribution as part of
Glowlane under [LICENSE](LICENSE) and any future licence chosen for the project.
