## What and why

What does this change, and why? Link the issue.

## Checks

- [ ] `npm run format`, `npm run lint` (with the no-comments rule) and `npm run typecheck` pass
- [ ] `npm run test:online` is green: all logic, city, map and browser tests, on the computers of GitHub
      ([how](../CONTRIBUTING.md#heavy-work-runs-on-github))
- [ ] Map, kerbs, traffic, examiner or car physics changed: the stored city drives still pass, or
      they were rewritten on purpose and the reason is in the commit message
- [ ] Examiner or traffic changed: `npm run test:online -- deep` gives no new fault
- [ ] A new rule or a fixed false fault has a test
- [ ] New texts in German and English; key names through `keyLabel`, no hardcoded letters
- [ ] New assets or data: licence compatible with [LICENSE](../LICENSE), credited in `docs/CREDITS.md`, licence text in
      `public/licenses/` where required
- [ ] New `localStorage` key or analytics event listed in `privacy.html`
- [ ] README and CHANGELOG updated for anything a player notices
