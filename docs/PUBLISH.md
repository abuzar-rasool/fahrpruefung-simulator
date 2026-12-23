# Fahrprüfung Simulator — publish

A browser simulator for the German practical driving test (Klasse B). Static HTML and JavaScript, built with Vite: no
server code, no accounts, and anonymous usage statistics only with the visitor's consent (see privacy.html). Everything runs in the visitor's browser; the camera picture for head tracking
never leaves the device.

## Where it is hosted

The game is published at https://abuzar-rasool.github.io/fahrpruefung-simulator/ by the workflow
`.github/workflows/pages.yml`: pushing a version tag (`v1.4.0`, `v1.4.1`, …) builds this folder with
`tools/make_dist.sh` and deploys it to GitHub Pages (HTTPS included). Nothing else deploys: merging into `main`,
publishing a release page or running the workflow by hand does not.

## Host it somewhere else

Upload the contents of this folder to any static web host **with HTTPS** (GitHub Pages, Netlify, Cloudflare Pages,
your own web server). HTTPS is required: browsers allow the camera (head tracking) only on HTTPS pages.

- Entry pages: `index.html` (start page) and `drive.html` (the game). All paths are relative, so a sub-folder works too.
- The game is made of ES modules, so it needs a web server; opening `drive.html` as a file does not work.
- Size: about 13 MB (most of it the embedded 3D models and textures in `js/models*.js`). Turn on gzip/brotli if your
  host does not do it by itself.
- Head tracking loads MediaPipe from `cdn.jsdelivr.net` and the face model from `storage.googleapis.com` when the user
  switches the camera on.

## Test it locally

    npm run preview      # builds, then serves dist/ on http://localhost:8765/

## Address options

- `?seed=123` — a fixed town and route (the same number always gives the same town).
- `?nointro` — skip the first-visit introduction.

## Browsers

Recommended: the current version of Chrome or Edge on a computer. Firefox and Safari use WebGL and are not part of the
automated tests. Keyboard, gamepad or steering wheel; head tracking with any webcam. Tablets work held sideways with
the on-screen controls; phones are not supported.

See CREDITS.md for third-party licences.
