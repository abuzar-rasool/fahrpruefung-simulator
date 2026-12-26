---
name: heavy-work
description: Run big Glowlane jobs on GitHub's free computers. Load before a full test run, city drives, map fidelity, browser or layout tests, bot exams or a check of all cities.
---

# Run heavy work on GitHub

| Work | Command |
|---|---|
| One test file, lint, types, format | on your computer |
| Every test that your change can reach, stored drives, map fidelity, layout | `npm run test:online` |
| Bot exams, long drives, routes | `npm run test:online -- deep` |
| Check of every city | `npm run test:online -- cities` |
| Build and check cities | `npm run city:online -- <id> <id>` |
| Speed, real pictures | on your computer: they need a graphics card |

With an open pull request its checks are enough: they are the same tests as `npm run test:online`. For map, traffic, examiner or
car physics always run `-- deep` too.

1. Finish the work, run the quick checks and commit.
2. Take in the newest `main`: `git fetch origin && git merge origin/main`. In a fork, press **Sync fork** first.
3. Start the command in the background. It uploads one snapshot without history, waits, shows the result and removes the branch.
   `-- check` only shows what would go up. `-- clean` removes the branch after a stop.
4. If a job failed, read it with the `gh run view` command that is printed. Repair it, run that test file, commit, start again.

**`STOP` means stop.** It names a secret, a personal path, too much data, an old `main` or a release that goes first. Repair the
cause; never change the tool to get past it. The project is public: anybody can read an upload.

Everybody shares 20 jobs. Start a run when the work is finished, not after each commit.

First use, forks and limits: [CONTRIBUTING.md](../../CONTRIBUTING.md#heavy-work-runs-on-github).
