# Working on the code

## Set-up

```bash
npm install     # ESLint and Playwright, for checks only; the game itself needs nothing
npm start       # http://localhost:8765/
```

Use a recent Node.js (20 or newer) and Python 3 for the local server. Browser tests use Google Chrome when it is
installed, else Playwright's Chromium (`npx playwright install chromium`).

## Before a commit

```bash
npm run lint && npm test && npm run test:e2e
```

When you change the examiner or the traffic, also run `npm run test:bot` (10 full exams, about 15 minutes): a careful
driver must still finish every route without a fault.

## Rules

- **Layers** (see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)): import only from your own layer or the layers
  below. The simulation (`core`, `sim`, `input`) must run without a browser.
- **One job per file.** If a file does two things (for example physics and drawing), split it.
- **No dead code.** ESLint fails on unused variables and imports.
- **Tests with every rule change.** A new examiner rule gets a unit test; a fixed false fault gets a test that would
  have caught it.
- **Comments say why**, in plain English. Rules of the road name their source (StVO §, Fahraufgabenkatalog).
- **Texts the player sees** are in German with an English translation.

## Branches and commits

- Work on a branch, `main` stays green.
- Commit messages: a short summary line in the imperative ("Fix the pull-out indicator check"), then a few lines on
  what and why.

## Reporting a wrong examiner decision

Open an issue with the **"Examiner was wrong"** template. The fastest way to give all the facts: drive with `?live`
(`npm run log` first) and attach the output of `node tools/drivelog.js <fault number>` and its screenshot.
