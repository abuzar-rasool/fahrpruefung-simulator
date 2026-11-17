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
- **No version is released yet.** `main` is the work towards v1.0.0; the version stays 0.x until that release is
  tagged. New entries go under *Unreleased (towards v1.0.0)* in the CHANGELOG.

## Coding conventions

The full rules, with units, coordinates and the names used across the simulation, are in
[docs/CONVENTIONS.md](docs/CONVENTIONS.md). The short version follows.

### No comments in code

Code has **no comments**: not in JavaScript, Python, shell scripts, workflow files or the page. ESLint
(`house/no-comments`) and `test/unit/conventions.test.js` fail on any comment.

The reason: comments drift. Code changes, the comment stays, and soon it tells the next reader something that is no
longer true. AI tools that read and write this code make the drift faster, not slower. So the code has to explain
itself, and the explanations that are worth keeping go where they are reviewed and versioned:

| What you want to explain | Where it goes |
|---|---|
| What a piece of code does | A clear name. Split the function until each part has a name that says it. |
| Why the code is like this | The commit message and the pull request description. |
| How the parts fit together | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). |
| Which traffic rule the examiner checks | The fault text the player sees (with the StVO paragraph), and its tip in `js/ui/tips.js`. |
| A tricky case that must keep working | A test with a name that reads like a sentence. |

### Structure

- **Layers.** Import only from your own layer or from the layers above it in the
  [layer table](docs/ARCHITECTURE.md#layers). The simulation (`core`, `sim`, `input`) must run without a browser.
- **One job per file.** If a file does two things (for example physics and drawing), split it.
- **No dead code.** ESLint fails on unused variables and imports. Delete what is not used; git remembers it.
- **Generated files are not edited by hand.** `js/data/*.js` comes from the scripts in `tools/`; change the script
  and run it again.

### Style

- **Prettier formats everything**: run `npm run format` before you commit; `npm run lint` fails on unformatted code.
- ES modules with named exports, `const` by default, one variable per declaration, `===` (ESLint enforces it).
- Names are full words: `apDist` is fine because it is used everywhere, `x2` is not.
- German traffic terms stay German where the test uses them (`Einordnen`, `Vorfahrt`, `Grundfahraufgabe`); everything
  else is English.
- **Texts the player sees** are in German with an English translation, in simple words.
- **Rules of the road** name their source in the player's fault text (StVO §, FeV, Fahraufgabenkatalog).

### Safety and privacy

- No inline scripts and no new script hosts: the page has a strict Content Security Policy.
- Text from outside (settings, URL) goes through `escHtml` before it reaches HTML.
- The camera picture never leaves the device. Nothing is sent anywhere without the player's explicit choice.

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
