# Security

## Reporting a problem

This is a private repository. Please report a security problem directly to the owner, not in a public place.

## What is in place

- **No server, no accounts.** The game is static files; everything runs in the browser. Anonymous usage statistics
  (PostHog EU) are loaded only after the visitor agrees; see `docs/ANALYTICS.md` for exactly what is sent.
- **Camera privacy.** Head tracking analyses the camera picture on the device (MediaPipe); the picture is never
  stored or sent. The developer live log (`js/dev/livelog.js`) sends drive data only to `http://localhost:8766`, only
  with `?live`, and it is not part of the public build (`npm run build`).
- **Content Security Policy** (`index.html`): scripts only from the site itself and the pinned face-tracking library
  on cdn.jsdelivr.net, the face model from storage.googleapis.com, no `eval`, no plugins, no forms.
- **No HTML from data.** Texts that come from settings or faults are escaped (`escHtml` in `js/core/util.js`).
- **Stored settings are checked** (`js/ui/settings.js`): only a plain object, no prototype keys, key bindings only as
  key codes. A browser test tries a crafted entry (`test/e2e/game.test.js`).
- **Local servers bind to 127.0.0.1 only** (the Vite dev server, `tools/livelog_server.py`); the log server accepts
  requests only from the game's local address and limits the request size.
- **Dependencies** are only test tools (ESLint, Playwright). `npm audit` reports no known problem; Dependabot
  checks them weekly.

## Known limits

- The face-tracking library is loaded at run time from a CDN by a pinned version; a script loaded with `import()`
  cannot carry a Subresource Integrity hash. The Content Security Policy limits it to that one host.
- **Dependencies.** CI fails when a package that ships to players has a known vulnerability
  (`npm audit --omit=dev`). Advisories in developer-only tools (Vite, ESLint, Playwright) are shown in CI but do not
  block, because none of their code reaches the published game; Dependabot proposes the fixes.
