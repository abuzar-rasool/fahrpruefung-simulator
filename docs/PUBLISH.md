# Publish Glowlane

Glowlane is a browser simulator for the German practical driving test (Klasse B). It is static HTML and JavaScript: no server code
and no accounts. It sends usage statistics only with the visitor's consent (see `privacy.html`). The camera picture never leaves the
device.

## Where it is hosted

The game is at https://abuzar-rasool.github.io/fahrpruefung-simulator/. Pushing a version tag such as `v1.4.0` starts
`.github/workflows/pages.yml`. It builds the game with `tools/make_dist.sh` and puts it on GitHub Pages. If the deploy fails, it tries
once more. A missing or broken map stops it. A merge into `main` or a release page does not deploy.

**To put an existing version live again:** *Actions › Pages › Run workflow*, branch `main`, then the version tag. Its checks must be
green. An older tag brings the older version back.

## Host it somewhere else

You need written permission first: see the licence. Then run `npm run build` and upload the content of `dist/` to a static web host.

- **HTTPS is required.** Browsers allow the camera only there.
- Start page: `index.html`. Game: `drive.html`. All paths are relative, so a subfolder works.
- Opening `drive.html` as a file does not work. The game needs a web server.
- Turn on gzip or brotli. The build prints the size at its end.
- With the camera on, the browser loads MediaPipe from `cdn.jsdelivr.net` and the face model from `storage.googleapis.com`.

## Test it locally

    npm run preview      # builds, then serves dist/ on http://localhost:8765/

## Address options

- `?town=offenbach&city=1&route=exam&seed=123`: a fixed route in Offenbach. `seed` without a town opens a made-up
  practice town.
- `?world=rhein-main&place=frankfurt-start`: the joined map of Frankfurt and Offenbach, with a place from `js/data/places.js`.
- `?nointro`: no introduction on the first visit.

## Browsers

Use the current Chrome or Edge on a computer. Firefox and Safari are not part of the automated tests. Tablets work held sideways;
phones are not supported. Keyboard, gamepad, steering wheel and webcam work.

See CREDITS.md for the licences of others.
