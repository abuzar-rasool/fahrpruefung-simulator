# Physical lighting review (issue #78)

The baseline is `daaf077` (v1.0.1). Captures use town 7, a fixed car and camera, Chrome at 1280 × 800,
with day/clear, night/clear, day/rain and day/fog. The consent overlay is dismissed before capture.

## Lighting and colour

Daylight presets are authored in lux. A common 1/10000 scene pre-exposure keeps values in the range of the
existing materials. The default sun is 65000 lux and the hemispherical sky approximation is 33000 lux. Weather
multiplies these values. Twilight uses 9.4/19.5 lux with an explicit adaptation factor of 1000; night uses
0.2/0.27 lux with adaptation 10000. These are authored lighting presets, not measured photographic calibration.

Street lamps use 1100 cd (road lamps) and 460 cd (small lamps), with the **same pre-exposure and adaptation** as
the sun and sky. Diffuse lighting uses inverse-square attenuation in metres, Lambertian 1/pi and cosine incidence.
The existing 20-light shader pool and 30 m range fade remain. No light objects, shadow passes or postprocessing
passes were added. Headlight beams, window emission and wet-road highlights retain artistic approximations.

Automatic three.js colour management is enabled. Hex colours enter Linear-sRGB once; vertex and instance colours
are linear, and glTF colours stay linear. Colour maps and canvas colour textures are sRGB. Normal/roughness maps
and window masks remain data textures; HDR reflection textures are Linear-sRGB. Fog is converted once from the
sRGB weather palette and stays linear in main views, mirrors and reflections. The procedural sky palette is
converted into linear output and passes through standard tone-mapping/output-colour chunks in all views. Mirror
surfaces apply the same tone mapping as the main view. Their targets use half-float storage on supported hardware
to preserve bright highlights before tone mapping; unsupported hardware retains the byte-buffer fallback.
The CSS contrast and saturation boost has been removed.

The colour-space assignments follow the [three.js colour-management guide](https://threejs.org/manual/pages/color-management.html).

## Tone mapping

The `after-*-aces.png`, `after-*-agx.png` and `after-*-neutral.png` files compare all three operators at the same
exposure. AgX reduces saturation and dashboard/paint contrast, while Neutral produces stronger contrast on sunlit
surfaces. ACES remains the default, keeping familiar dashboard and road-sign colours. The alternatives stay in
this review rather than adding a player-facing setting.

## Before and after (ACES)

| Condition | Before | After |
| --- | --- | --- |
| Day | ![Day before](before-day.png) | ![Day after](after-day-aces.png) |
| Night | ![Night before](before-night.png) | ![Night after](after-night-aces.png) |
| Rain | ![Rain before](before-rain.png) | ![Rain after](after-rain-aces.png) |
| Fog | ![Fog before](before-fog.png) | ![Fog after](after-fog-aces.png) |

Run `npm run build`, then `node tools/lighting-review.js after` to capture the candidate. To capture another built
revision, pass its dist directory as the second argument:
`node tools/lighting-review.js before /absolute/path/to/baseline/dist`. The script also saves diagnostic paused
render-throughput samples in `before.json` / `after.json`; these are not the issue's FPS acceptance measurement.

## Laptop FPS check

Run `node tools/lighting-benchmark.js /absolute/path/to/baseline/dist` after building the candidate. This opens
visible hardware-accelerated Chrome/Metal on the local **MacBook Pro, Apple M1 Pro (MacBookPro18,3)**, at
1280 × 800 CSS pixels and device scale 2 (2560 × 1600 render pixels). Each run uses the normal game animation loop and simulation in free driving,
with town 7, seeded random input, fixed time/weather, normal traffic and a parked cockpit. Automatic rendering
is never disabled. Software renderers, hidden pages, stopped drives, lost GPU contexts and shader errors reject
a run.

For each condition, the script runs baseline/candidate/candidate/baseline, warming for four seconds and sampling
ten seconds of foreground animation-frame intervals each time. `paired-benchmark.json` stores the raw intervals,
hardware renderer, simulated time and draw calls. The FPS comparison uses the mean of the two runs per variant.
An optional condition argument, such as `night`, appends another balanced block without discarding previous
samples. Night was repeated once to check sample variability, giving four runs per build; the other conditions
have two runs per build. This measures the normal game loop at this camera position; it does not guarantee every route or camera pose,
and the laptop display's refresh ceiling may cap both variants.

Earlier paused throughput checks varied with shared-machine load and an earlier two-context benchmark lost
Chrome after macOS display-link failures. They were insufficient to judge the frame-rate criterion. The normal
foreground FPS procedure above replaces that acceptance method.

Measured foreground FPS (10-second runs, normal 120 Hz laptop display, Retina scale 2):

| Condition | Baseline runs (FPS) | Candidate runs (FPS) | Mean FPS change |
| --- | ---: | ---: | ---: |
| day | 90.76, 89.32 | 91.26, 93.50 | +2.60% |
| night | 65.32, 60.30, 59.88, 55.76 | 57.35, 61.33, 54.28, 57.05 | -4.66% |
| rain | 71.90, 77.54 | 78.60, 77.97 | +4.78% |
| fog | 83.67, 64.50 | 85.57, 68.81 | +4.19% |

All four conditions meet the no-greater-than-10% FPS-loss criterion. The largest measured reduction is
4.66% (night). Every run used the Apple M1 Pro Metal renderer, advanced the driving simulation, and
reported positive draw calls with no shader errors or context loss. This is evidence for the stated laptop and
camera/traffic configuration, not a guarantee across all devices or scenes.
