## What and why

What does this change, and why? Link the issue.

## Checks

- [ ] `npm run format`, `npm run lint` (with the no-comments rule) and `npm run typecheck` pass
- [ ] `npm test` passes
- [ ] `npm run test:e2e` passes (game code, page or build changed)
- [ ] Map, kerbs, traffic, examiner or car physics changed: `npm run test:city` and `npm run fidelity` pass, or the
      stored drives were rewritten on purpose and the reason is in the commit message
- [ ] Examiner or traffic changed: `npm run test:bot` gives no new fault
- [ ] A new rule or a fixed false fault has a test
- [ ] New texts in German and English; key names through `keyLabel`, no hardcoded letters
- [ ] New assets or data: licence compatible with [LICENSE](../LICENSE), credited in `docs/CREDITS.md`, licence text in
      `public/licenses/` where required
- [ ] New `localStorage` key or analytics event listed in `privacy.html`
- [ ] README and CHANGELOG updated for anything a player notices
