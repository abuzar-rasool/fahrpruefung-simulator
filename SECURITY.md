# Security

## Reporting a problem

Please do **not** report a security problem in a public issue. Use the private form on GitHub (**Security → Advisories → Report a
vulnerability**) or contact the maintainer directly.

## What is in place

- **No server, no accounts.** The game is static files and runs in the browser. Nothing is stored for statistics until the visitor
  decides. "No" sends only an anonymous visit count and stores nothing for it. "Yes" turns on anonymous usage statistics on PostHog EU.
  Details: `privacy.html`.
- **Camera.** MediaPipe reads the picture on the device. The picture is never stored or sent.
- **Drive log for developers** (`js/dev/livelog.js`). It sends drive data only to `http://localhost:8766` and only with `?live`. It is
  not part of the public build.
- **Content Security Policy** (`index.html`, `drive.html`). Scripts come only from the site itself, `cdn.jsdelivr.net` (face tracking,
  fixed version) and PostHog EU (`eu-assets.i.posthog.com`). The face model comes from `storage.googleapis.com`. No `eval`, no plugins,
  no forms.
- **No HTML from data.** `escHtml` in `js/core/util.js` makes texts from settings and faults safe.
- **Stored settings are checked** (`js/ui/settings.js`): only a plain object, no prototype keys, and only key codes as keys.
  `test/e2e/game-safety.test.js` tries a bad entry.
- **Local servers use 127.0.0.1 only** (Vite, `tools/livelog_server.py`). The log server accepts only requests from the local game and
  limits their size.
- **Packages.** Only `three` ships to players. CI fails if it has a known vulnerability (`npm audit --omit=dev`). Dependabot checks all
  packages each week.

## Known limits

- The face-tracking library loads from a CDN by a fixed version. A script loaded with `import()` cannot have an integrity hash. The
  Content Security Policy allows only that host.
- CI shows problems in developer tools (Vite, ESLint, Playwright) but does not stop. None of their code reaches the published game.
