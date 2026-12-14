# WebGPU renderer

## Simulator update, 2026-12-14

The main simulator now selects native WebGPU on supported browsers. Use `?webgpu=0` for the WebGL renderer or `?aa=0` to skip WebGPU multisampling. The active backend appears in the main canvas's `data-renderer` attribute. If WebGPU initialization fails, the original canvas remains available for WebGL. Device loss during a drive still requires a reload.

The scene, mirrors, lighting, sky, rain, windscreen, tyre paths and vegetation use the same GPU device. Material implementations live in `js/render/gpu-*.js`. The two backends have different shaders. The native renderer caps pixel ratio at 1.5, uses a 2048-square sun shadow map, and enables multisampling at display ratios up to 1.5. The WebGL path uses a 4096-square shadow map and a pixel ratio cap of 2. Compare screenshots as well as timings.

A local headless Chrome run at 1280 × 760 held W for 520 animation intervals starting from the museum preview in clear daylight, seed 7. The WebGPU run covered 76.3 metres at 59.7 FPS, compared with 75.3 metres at 60.1 FPS on WebGL with WebGPU hidden. The 95th percentile animation interval was 16.8 ms in both runs. These are short, refresh-limited measurements from one machine. They do not measure uncapped GPU throughput or long drives. Run `npm run build` and `node --test test/e2e/webgpu.test.js` to check both startup paths.

## Original trial, 2026-12-09

The earlier generated-town results below describe the previous prototype. Its recommendation has been superseded for the main simulator.

Researched and measured on 2026-12-09 with three.js 0.187.0 (r187). The question from the owner: can three's `WebGPURenderer` make Glowlane better and faster?

### Original recommendation

**No, not now.** For this game, WebGPURenderer is **slower** than the `WebGLRenderer` we use, and a full port is large.

- On our generated town, the trial costs about **1.9× the CPU time per frame** (8.1 ms against 4.2 ms) and **+23 % frame time** (12.5 ms against 10.2 ms), at the same draw calls and triangles. And that is with most of our custom shading switched off in the trial, so the real gap would be larger. Our frames are CPU-bound: hundreds of meshes, a shadow pass and up to three mirror views. That is exactly the case where three's WebGPU path is known to be slower (see [Speed](#speed)).
- The WebGL 2 fallback inside WebGPURenderer is slower again. Linux and some Firefox users would get that path.
- We have about a dozen custom shader sites (one large one, `envPatch`) that WebGPURenderer silently ignores or cannot draw. Each must be rewritten in TSL. Estimate: **16–20 working days** before the picture matches, plus a long tail of visual checks.
- Nothing in the game needs a WebGPU-only feature today (compute, storage buffers, indirect draws).

Recommendation: **stay on WebGLRenderer.** Keep the `?gpu=webgpu` switch as a cheap probe. Measure again when three closes [issue #30560](https://github.com/mrdoob/three.js/issues/30560) (per-object uniform cost) or when we need a WebGPU-only feature.

## 1. State of WebGPURenderer in r187

- **Still "experimental".** The three.js manual says the renderer "is still in an experimental state", that WebGLRenderer "is still maintained and the recommended choice for pure WebGL 2 applications", and that some scenes show "a better performance with WebGLRenderer". [Manual: WebGPURenderer](https://threejs.org/manual/pages/webgpurenderer.html). No release note calls it production ready.
- **One renderer, two backends.** `new WebGPURenderer()` tries the WebGPU backend in `await renderer.init()`. If `navigator.gpu` or an adapter is missing, it falls back to its own WebGL 2 backend and logs "WebGPU is not available, running under WebGL2 backend". `forceWebGL: true` always uses the WebGL 2 backend. (Source: `src/renderers/common/Renderer.js` and `src/renderers/webgpu/WebGPURenderer.js` in r187.)
- **The WebGL 2 backend is not WebGLRenderer.** It runs the same node system and is slower than WebGLRenderer on many-object scenes (numbers below). Render bundles (`BundleGroup`) give no gain on it, and compute is limited there.
- **Must call `await renderer.init()`** before the first `render()`. `render()` throws otherwise. Shader pipelines are built with `compileAsync`. The first frame is several times slower than with WebGLRenderer ([forum report, r183](https://discourse.threejs.org/t/webgpurenderer-2x-slower-cpu-and-5-10x-slower-first-frame-than-webglrenderer-on-many-mesh-scenes-r183-same-on-both-backends/91904)).

### What does not carry over from WebGLRenderer

| Our code uses | In WebGPURenderer (r187) |
|---|---|
| `material.onBeforeCompile` GLSL patches | **Silently ignored.** Must be TSL nodes on a node material. [Manual](https://threejs.org/manual/pages/webgpurenderer.html) |
| `ShaderMaterial` (sky, mirrors, rain, glow, windscreen) | **Not supported.** It logs `Material "ShaderMaterial" is not compatible` and draws nothing. |
| Edits to `THREE.ShaderChunk` (our "no IBL diffuse" change) | No effect. Needs a custom lighting node. |
| Built-in `MeshStandardMaterial`, `MeshLambertMaterial`, `MeshBasicMaterial` | Converted to the matching `*NodeMaterial` automatically. Plain materials work. |
| `renderer.extensions`, `renderer.capabilities`, `renderer.properties`, `renderer.state` | Do not exist. `getMaxAnisotropy()` is on the renderer. |
| `renderer.shadowMap.autoUpdate` / `needsUpdate` | Do not exist. Use `light.shadow.autoUpdate` / `needsUpdate`. A shadow map updates at most once per node frame per camera. |
| `PMREMGenerator` from `three` | WebGL only. WebGPU has its own `PMREMGenerator` and turns `scene.environment` into PMREM by itself. |
| `renderer.info.render.calls` = draw calls | `calls` counts `render()` calls. Draw calls are `info.render.drawCalls`. |
| Sync `readPixels` | Only `readRenderTargetPixelsAsync`. |
| PCF shadows, `WebGLRenderTarget`, several targets per frame | Work. (`PCFSoftShadowMap` is already gone in r187 for both renderers.) |

## 2. Browser support on desktop, late 2026

From the [gpuweb implementation status](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status) (edited 2 Oct 2026) and [web.dev](https://web.dev/blog/webgpu-supported-major-browsers):

| Browser | WebGPU on by default |
|---|---|
| Chrome / Edge | Windows, macOS, ChromeOS since 113. Linux only on Intel Gen12+ (144+) and NVIDIA on Wayland (147+). Windows on ARM needs a flag. |
| Firefox | Windows since 141. macOS Apple Silicon since 145 (macOS 26) / 147 (all). Intel Macs and Linux: Nightly only. |
| Safari | Safari 26 on macOS Tahoe 26. Older Safari: no. |

[caniuse](https://caniuse.com/webgpu) gives about 88 % global support (all devices). No primary source gives a desktop-only share. Most Windows and Mac users would get WebGPU. Many Linux users, Intel-Mac Firefox users and Safari < 26 users would get the slower WebGL 2 backend.

## Speed

### What three's own issues say

- [#30560](https://github.com/mrdoob/three.js/issues/30560) "Current UBO system has severe performance issues with many render items" is **open, high priority**. Each object gets its own uniform buffer and bind. A maintainer measured 20k cubes: WebGLRenderer about 60 FPS, the WebGPU renderer's WebGL 2 backend 12–28 FPS. A report on r186 (Sep 2026) still shows 31 % more CPU submit time.
- [Forum, r183](https://discourse.threejs.org/t/webgpurenderer-2x-slower-cpu-and-5-10x-slower-first-frame-than-webglrenderer-on-many-mesh-scenes-r183-same-on-both-backends/91904): 4,000 meshes, WebGLRenderer 4.5 ms CPU per frame, WebGPU backend 9.7 ms, `forceWebGL` 10.3 ms. First frame 32 ms against 167 ms.
- What helps on WebGPU: `BundleGroup` (render bundles, static objects only), `object.static = true`, `InstancedMesh`, `BatchedMesh`, compute and indirect draws. Each extra pass (shadow, each mirror) pays the per-object CPU cost again. No three source measures shadows plus several views; our numbers below do.

### Our measurements

Setup: `GLOWLANE_GPU=webgpu node tools/views.js bench town-7` (and `webgl2`, and the default WebGL run), headless Chrome on this Mac (Apple Silicon, Metal; `--enable-unsafe-webgpu` added only in the WebGPU runs), 1280×800, the same six views, tag / klar. 60 measured frames per view, median. Three alternating rounds; the table shows the median of the rounds. Other agents used the machine at the same time, so treat ±1 ms as noise.

- **cpu ms**: time until our `render()` returns (main view, mirrors, shadow pass all submitted).
- **frame ms**: until the GPU is done (WebGL: a 1-pixel `readPixels`; WebGPU: `queue.onSubmittedWorkDone()`).
- **calls**: draw calls per frame, shadow pass and mirrors included.

| view | draw calls (WebGL / WebGPU / WebGPU on WebGL 2) | WebGLRenderer cpu / frame ms | WebGPURenderer cpu / frame ms | WebGPURenderer, WebGL 2 backend cpu / frame ms |
|---|---|---|---|---|
| 0 start | 717 / 718 / 718 | 4.3 / 10.8 | 8.3 / 12.8 | 7.3 / 14.0 |
| 1 A0>l1 | 378 / 379 / 379 | 3.7 / 9.1 | 6.8 / 10.9 | 5.7 / 11.7 |
| 2 K31>h31 | 618 / 619 / 619 | 4.2 / 10.1 | 8.0 / 12.2 | 6.9 / 13.1 |
| 3 K32>h22 | 783 / 784 / 784 | 4.4 / 10.7 | 9.1 / 13.5 | 7.6 / 15.0 |
| 4 K03>h03 | 798 / 799 / 799 | 4.4 / 10.4 | 8.5 / 13.4 | 7.4 / 14.3 |
| 5 Sh36>h36a | 606 / 607 / 607 | 4.0 / 10.0 | 8.1 / 12.1 | 6.9 / 13.2 |
| **mean** | | **4.2 / 10.2** | **8.1 / 12.5** | **7.0 / 13.5** |

p95 frame time, mean of the six views: WebGL 12.9 ms, WebGPU 15.9 ms, WebGL 2 backend 17.2 ms. GPU: Apple M1 Pro. WebGL runs on ANGLE over Metal; WebGPU got the hardware adapter (`vendor: apple`, `architecture: metal-3`, `isFallbackAdapter: false`), not a software one.

How to read it:

- **CPU per frame almost doubles** (+93 %). This is the time the main thread is busy in `render()` and cannot run physics, traffic and the examiner. On slower laptops this is the number that limits the frame rate.
- **Frame time is 23 % worse** on WebGPU and 32 % worse on the fallback, even though the trial draws **simpler** shaders (no `envPatch`, no lamp loop, no IBL). With the full port the GPU side would cost more, not less.
- The extra draw call in the trial is the gradient sky that stands in for the photo sky.
- Caveats: one machine, headless Chrome, one generated town. The real towns (streaming city, more objects) were not measured, but they have more objects, which is where the per-object cost grows.

Draw calls and triangles are the same in all three modes, so the work is the same. The difference is renderer overhead.

## 3. The trial in this branch

`?gpu=webgpu` (or `?gpu=webgl2` for the fallback backend). Off by default. With the switch off, the game draws the same: `node tools/views.js shots` against a main build gives 0.00 % on all 18 views. The default download grows by about 6.5 KB uncompressed: the `three` chunk keeps about 4 KB of core code that the WebGPU chunk shares, and `view` has about 2.4 KB for the switch.

What it does (`js/render/gpu.js`):

- `three/webgpu` and `three/tsl` load only when the switch is on (own chunk `three-gpu`, 750 KB, loaded only through a dynamic import, not preloaded and not in the loading-bar list). The renderer is created and `await init()`-ed in `preload.js` before `init3D()`.
- Small shims so the rest of the code runs: `extensions`, `capabilities.getMaxAnisotropy`, and `shadowMap.needsUpdate` forwarded to the sun's own shadow (`autoUpdate` off, as in the WebGL path).
- **TSL port of the sky and its horizon haze** (`envSkyMaterial`): zenith-to-horizon gradient, sun glow and disk, and the haze that fades the sky into the fog colour near the horizon and in fog weather. The same uniform names, so `env.js` drives it unchanged. Stars, moon and clouds are left out.
- Mirrors drawn with a small `MeshBasicNodeMaterial` (texture × tint, with the WebGPU UV flip).
- `warmUp` uses `compileAsync`.
- `tools/views.js bench` and `shots` take `GLOWLANE_GPU=webgpu|webgl2`. The bench now also records `cpuMs` and holds the game's own animation frame while it measures.

Left out (the picture differs, about 25–35 % of pixels on the town views):

- every `onBeforeCompile` patch (list below): no wet roads, no lamp and headlight light, no lit windows, no leaf wind, no tree impostor atlas, no ground variation;
- the photo day sky (a gradient stands in), `envReflect` (no `scene.environment`, so car paint and glass look different), rain, lamp glow sprites, windscreen drops and wipers;
- the "no IBL diffuse" ShaderChunk change;
- the streaming city (`stream*.js`): real towns were not tried. Its precompile and shadow pass use WebGL-only calls (`renderer.state`, a WebGL depth target);
- analytics `gpuName()` returns "unknown" on WebGPU.

## 4. What a full port costs

| # | Patch / shader | File | What it does | TSL work |
|---|---|---|---|---|
| 1 | `envPatch` lit + basic (also copied to surface and detail materials, and to every streamed city material) | `env.js` | wet roads and puddles, up to N lamp point lights and headlight spots in a custom loop, lit windows / shops / signs per instance seed, retro-reflective signs | **Large.** Custom light loop over uniform arrays, instance attributes, per-material variants. Best done as a custom `lightsNode` or an `emissiveNode` + `colorNode` pair. 4–6 days. |
| 2 | ShaderChunk "no IBL diffuse" | `env.js` | keeps the env map out of diffuse light | Custom lighting model or a different env setup. 1 day, with look review. |
| 3 | `envReflect` with `PMREMGenerator` and the HDR sky scene | `env.js` | the environment map for reflections | Port the HDR sky to TSL, use the WebGPU PMREM. 1 day. |
| 4 | Day photo sky (`view.js`) and the HDR sky (`envHdrMat`) | `view.js`, `env.js` | photo sky with rotation | Small. 0.5 day. |
| 5 | Condition sky (`envSkyMaterial`) | `env.js` | gradient, sun, stars, moon, clouds, haze | **Done in this trial without stars, moon, clouds.** 0.5 day left. |
| 6 | Rain streaks, lamp glow sprites, windscreen drops and wipers | `env.js` | weather and night effects | Three ShaderMaterials, mostly vertex work. 2 days. |
| 7 | Mirror display | `cockpit.js` | mirror image with mip blur and edge darkening | Trial has a basic version. 0.5 day for blur. |
| 8 | Tree wind (`windMaterial`) and impostor atlas | `trees.js` | leaf and trunk sway, instanced impostors | `positionNode` with instance data. 1 day. |
| 9 | Ground macro variation | `scenery.js` | breaks up texture tiling | Small `colorNode`. 0.25 day. |
| 10 | Renderer plumbing | `view.js`, `stream.js`, `trees.js`, `cockpit.js`, tools | async init, warm-up, shadow target for the city, uploads, bench and test tools that read `gl` | 2 days. |
| 11 | Visual matching | all | the owner does not accept visual regressions: 18 views × 6 conditions must match | 3–5 days. |

Total: roughly **16–20 working days**, and the result would be slower than today until three fixes the per-object cost.

## 5. Risks if we switched

- **Slower frames** on our CPU-bound scene (measured), and a much slower first frame / warm-up.
- **Two code paths** for a long time: WebGPU users and fallback users get different backends with different bugs.
- **An experimental renderer**: breaking changes between three releases are still common (for example `renderAsync` deprecated in r181, shadow regressions in r182).
- **Visual drift**: shadow bias, colour space and tone mapping differ in small ways; every view needs a new baseline.
- **Test tools** read the WebGL context directly (`views.js`, `citybench.js`, `botdrive.js`, analytics).

## 6. When to look again

Measure again with this switch when any of these is true:

- three closes [#30560](https://github.com/mrdoob/three.js/issues/30560) or ships grouped uniform buffers;
- we need compute (for example many particles, GPU traffic, GPU culling) or indirect draws;
- WebGLRenderer stops getting fixes.

If a later measurement shows WebGPU at least as fast on the six town-7 views and on a real town, a staged plan would be: (1) port the sky, mirror and HDR environment; (2) port `envPatch` as nodes behind the switch and match the 18 views; (3) weather and trees; (4) streaming city; (5) make WebGPU the default with the WebGL 2 backend as fallback, and keep the old WebGLRenderer path one release for rollback.
