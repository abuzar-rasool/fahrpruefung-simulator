---
name: verify-release
description: Prepare and check a Glowlane release. Load before you change the version, open a release pull request or push a version tag.
---

# Prepare a release

Follow the release steps in [How we work](../../CONTRIBUTING.md#how-we-work). Before the tag, check also:

1. **Version:** `node --test test/unit/app-version.test.js test/unit/documents.test.js` is green.
2. **Rights and privacy:** new assets are in `docs/CREDITS.md`, with their licence text in `public/licenses/`. New storage keys are
   in `privacy.html`, in both languages.
3. **Files:** every new module, asset and city file is committed. No secret, log or private file is in the commits.
4. **Build:** after `npm run build`, `dist/licenses/` holds every file of `public/licenses/`.
5. **Tests:** `npm run test:online` and `npm run test:online -- deep` are green on the last commit.
6. **Speed:** `npm run test:speed` on a computer with a graphics card ends with "Not slower".

Push the tag only when the owner says so: it puts the game live and publishes the release notes.
