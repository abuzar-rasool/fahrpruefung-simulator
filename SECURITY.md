# Security

## Reporting a problem

Please do **not** report security vulnerabilities in public GitHub issues. Use GitHub Private Vulnerability Reporting
(**Security → Advisories → Report a vulnerability**) or contact the maintainer directly.

## What is in place

- **No server, no accounts.** The game is static files; everything runs in the browser. Nothing is stored for
  analytics until the visitor decides; choosing "No" sends only an anonymous visit count with no device storage,
  while choosing "Yes" enables anonymous usage statistics on PostHog EU. See `docs/ANALYTICS.md` and `privacy.html`
  for exact details.
- **Camera privacy.** Head tracking analyses the camera picture on the device (MediaPipe); the picture is never
  stored or sent. The developer live log (`js/dev/livelog.js`) sends drive data only to `http://localhost:8766`, only
  with `?live`, and it is not part of the public build (`npm run build`).
- **Content Security Policy** (`index.html`): scripts only from the site itself, the pinned face-tracking library on
  `cdn.jsdelivr.net`, and PostHog EU (`eu-assets.i.posthog.com`); the face model from `storage.googleapis.com`;
  no `eval`, no plugins, no forms.
- **No HTML from data.** Texts that come from settings or faults are escaped (`escHtml` in `js/core/util.js`).
- **Stored settings are checked** (`js/ui/settings.js`): only a plain object, no prototype keys, key bindings only as
  key codes. A browser test tries a crafted entry (`test/e2e/game.test.js`).
- **Local servers bind to 127.0.0.1 only** (the Vite dev server, `tools/livelog_server.py`); the log server accepts
  requests only from the game's local address and limits the request size.
- **Dependencies:** `three` is the sole runtime dependency; all other packages are development/test tools (Vite,
  TypeScript, ESLint, Prettier, Playwright). `npm audit --omit=dev` runs in CI and Dependabot checks dependencies
  weekly.

## Known limits

- The face-tracking library is loaded at run time from a CDN by a pinned version; a script loaded with `import()`
  cannot carry a Subresource Integrity hash. The Content Security Policy limits it to that one host.
- **Dependencies.** CI fails when a package that ships to players has a known vulnerability
  (`npm audit --omit=dev`). Advisories in developer-only tools (Vite, ESLint, Playwright) are shown in CI but do not
  block, because none of their code reaches the published game; Dependabot proposes the fixes.
