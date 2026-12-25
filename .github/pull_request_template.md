## What and why

What changes for the player or developer, and why? Link the issue. What is still open?

## Checks

- [ ] `npm run format`, `npm run lint` and `npm run typecheck` pass
- [ ] All tests are green on GitHub: the checks of this pull request, or `npm run test:online` before it
      ([how](../CONTRIBUTING.md#heavy-work-runs-on-github))
- [ ] Examiner or traffic changed: `npm run test:online -- deep` gives no new fault
- [ ] Stored city drives changed only on purpose, with the reason in the commit message
- [ ] A new rule or a repaired false fault has a test
- [ ] New texts are in German and English and contain no key letters (`keyLabel`)
- [ ] New assets or data: the licence fits [LICENSE](../LICENSE), the source is in `docs/CREDITS.md`, and the licence text is in
      `public/licenses/` if required
- [ ] A new `localStorage` key or statistics event is in `privacy.html`
- [ ] README and CHANGELOG name everything a player notices
