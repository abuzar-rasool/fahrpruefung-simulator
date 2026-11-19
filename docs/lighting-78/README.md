# Physical lighting review (issue #78)

The baseline is `daaf077` (v1.0.1). Captures use town 7, a fixed car and camera, Chrome at 1280 × 800,
with day/clear, night/clear, day/rain and day/fog. The consent overlay is dismissed before capture.

## Lighting and colour

Daylight presets are authored in lux and pre-exposed by 1/10000 before being passed to three.js. This keeps
scene values within the range of the existing materials and procedural emissive effects. The default sun is
65000 lux and the hemispherical sky approximation is 33000 lux. Weather multiplies these values. Dusk and night
retain deliberately lifted illumination for learner-driver visibility; these are adapted daylight equivalents,
not measurements of moonlight. This is a scene-referred lighting model, not a calibrated photographic simulation.

Street lamps use 1100 cd (road lamps) and 460 cd (small lamps). Their diffuse contribution uses inverse-square
attenuation in metres and the Lambertian 1/pi factor. The existing 20-light shader pool, 30 m range fade,
headlight beams, window emission and wet-road reflection treatment remain; no light objects, shadow passes or
postprocessing passes were added. Those emission and reflection effects are artistic approximations.

Automatic three.js colour management is enabled. Hex colours enter Linear-sRGB once; vertex and instance colours
are linear, and glTF colours stay linear. Colour maps and canvas colour textures are sRGB. Normal/roughness maps
and window masks remain data textures; HDR reflection textures are Linear-sRGB. Fog is converted once from the
sRGB weather palette and is identical during main and mirror renders. The procedural sky remains display-referred;
its mirror/reflection conversion now uses the exact sRGB transfer function. Mirror surfaces apply the same tone
mapping and output colour conversion as the main view, replacing the old gamma approximation. The CSS contrast
and saturation boost has been removed.

## Tone mapping

The `after-*-aces.png`, `after-*-agx.png` and `after-*-neutral.png` files compare all three operators at the same
exposure. In these captures AgX reduces saturation and flattens the dashboard/paint contrast, while Neutral
produces stronger contrast on the sunlit surfaces. ACES keeps the existing dashboard and road-sign appearance,
so it remains the default. The alternatives stay in this review rather than adding a player-facing setting.

## Reproduce

Run `npm run build`, then `node tools/lighting-review.js after`. To compare another built revision, pass its dist
directory as the second argument: `node tools/lighting-review.js before /absolute/path/to/baseline/dist`.
The script records five warmed batches of 100 full render calls per condition, including mirrors, and synchronizes
the GPU at the end of each batch. JSON files contain milliseconds per rendered frame and browser errors. Add `--timings-only` after the dist
directory to skip screenshot capture. This is a
render-throughput check on the current machine, not a claim about a representative laptop's display frame rate.

The colour-space assignments follow the [three.js colour-management guide](https://threejs.org/manual/pages/color-management.html).

## Before and after (ACES)

| Condition | Before | After |
| --- | --- | --- |
| Day | ![Day before](before-day.png) | ![Day after](after-day-aces.png) |
| Night | ![Night before](before-night.png) | ![Night after](after-night-aces.png) |
| Rain | ![Rain before](before-rain.png) | ![Rain after](after-rain-aces.png) |
| Fog | ![Fog before](before-fog.png) | ![Fog after](after-fog-aces.png) |

## Paired performance check

For a comparison less sensitive to shared-machine load, run
`node tools/lighting-benchmark.js /absolute/path/to/baseline/dist`. This opens both builds in one Chrome/Metal
browser at 1280 × 800 on the local ARM64 Mac, disables their automatic animation loops, warms each with 100
renders, then alternates eight 100-render batches per build (reversing order each batch). Each batch includes the
mirrors and synchronizes the GPU. `paired-benchmark.json` preserves all samples and reports the change in inverse
median render time; negative numbers mean lower rendering throughput. It is a fixed-camera rendering comparison,
not a measurement of simulation or display refresh rate. The independent `before.json` and `after.json` runs are
also retained; their changing host-load conditions make them less suitable for a regression threshold.

The alternating check could not complete on this shared host: Chrome exited during rendering after macOS
`CVDisplayLinkCreateWithCGDisplay` errors. There is no completed paired result. The sequential measurements below
include changes greater than 10%; concurrent host load prevents attributing them to the implementation. The
issue's performance acceptance criterion remains **unverified**, and requires a controlled laptop run.

| Condition | Before median ms | After median ms | Inverse-time change |
| --- | ---: | ---: | ---: |
| day | 4.202 | 5.244 | -19.9% |
| night | 4.872 | 5.877 | -17.1% |
| rain | 4.957 | 5.055 | -1.9% |
| fog | 5.038 | 6.116 | -17.6% |
