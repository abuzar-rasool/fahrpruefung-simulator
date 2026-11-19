# Analytics plan

What the simulator measures, why, and what it does not measure. Analytics run on **PostHog EU Cloud**
(`js/app/analytics.js`). Nothing is loaded before the player decides. After "yes" everything below is sent; after
"no" PostHog runs in cookieless mode (`cookieless_mode: 'on_reject'`, project setting "cookieless server hash mode"
stateful) and only `$pageview`, `$pageleave` and `consent_decided` are sent, with nothing stored on the device. On a
phone (see `js/app/device.js`) the game does not start: the page shows "Please open Fahrsim on a computer", no banner
is shown, and PostHog is loaded in the same cookieless way (or with consent, if it was given before) to send
`$pageview` and `unsupported_device_shown`. Without
a project key in `ANALYTICS.key` nothing is loaded at all.

Layer rule: `ui`, `sim`, `input` and `render` never import `app`. They emit bus events (`busEmit` from
`js/core/events.js`); `js/app/analytics.js` listens (`busOn`) and calls `track`. Per frame it only does cheap checks
(car moved, junction entered) inside the existing `step` handler.

## The questions we want answered

| Question | Why it matters | Answered by |
|---|---|---|
| Do people start driving after they open the page? | The first minute decides if the simulator is understood | `$pageview` → `drive_started` funnel |
| How long and how far do they drive, and where do they stop? | Shows if routes are too long, too hard or boring | `drive_progress`, `drive_ended.route_progress_pct`, `reason` |
| Which faults are most common? | Tells us what learners struggle with (and where the examiner may be too strict) | `fault.code`, `severity`, `road`, `speed_kmh` |
| Do the same people make fewer faults over time? | The core promise: practising helps | `fault` per `drive_number` per person |
| Which basic tasks fail most? | Parking, reversing, turning round: worth extra help | `task_result.code` |
| Which modes, styles and settings are used? | Where to spend effort (head tracking, manual gearbox, demo) | `drive_started` properties |
| Do people come back? | Retention: is it worth paying for later? | PostHog retention on `drive_started` |

## Events

| Event | When | Properties |
|---|---|---|
| `$pageview`, `$pageleave` | Page opened or left (PostHog); also after "no" (cookieless) | – |
| `unsupported_device_shown` | A phone opens the page and sees "Please open Fahrsim on a computer" instead of the game; also without consent (cookieless) | `device_type` (mobile) |
| `consent_decided` | The player answers the banner or changes the setting; also after "no" (cookieless) | `choice` (yes, no), `where` (banner, settings) |
| `intro_viewed` | The intro pages are closed | `page` (last page seen), `pages`, `skipped` |
| `mode_selected` | A mode button in the menu | `mode` |
| `car_moved` | First time the car rolls (over 1 m/s) in a drive | `mode`, `seconds_to_first_move` |
| `junction_reached` | The car enters a junction; only the first 3 per drive | `mode`, `index` (1–3) |
| `drive_paused`, `drive_resumed` | Pause menu opened or closed | `mode`, `minutes` |
| `instruction_repeated` | I key or click on the instruction card | `mode` |
| `tip_opened` | A fault tip opens | `code`, `mode` |
| `report_viewed` | The report sheet opens | `mode`, `verdict`, `minor_faults`, `serious_faults`, `ended_early` |
| `setting_changed` | A select or checkbox in the settings changes (sliders are not sent) | `setting` (option key), `value` (option value or true/false; never free text) |
| `town_style_changed` | The town style is changed (sent right away, the page reloads) | `value` |
| `head_tracking_started` | The camera start finishes | `result` (granted, denied, error) |
| `face_found` | First face after a successful start | `seconds` |
| `head_tracking_setup_completed` | The guided set-up reaches its last page | `guided_looks_completed`, `head_tracking_mode` |
| `head_tracking_lost` | The face comes back after 2 s or more without it, during a drive; at most once a minute | `mode`, `seconds` |
| `webgl_context_lost` | The browser drops the WebGL context | `mode` |
| `drive_started` | A drive starts | `mode` (exam, train, free, demo), `town`, `town_style`, `drive_number`, `transmission`, `head_tracking`, `time_of_day`, `weather`, `traffic`; `$set` `drives_total`, `head_tracking_used`; `$set_once` `first_seen_version`, `first_drive_at` |
| `drive_progress` | Every 2 minutes of driving | `mode`, `town`, `town_style`, `minutes`, `km`, `route_progress_pct` |
| `fault` | Every minor, serious or test-ending fault | `code`, `severity` (1–3), `category` (VB, FP, GA, KO, FB), `mode`, `road` (zone, town, main, land, ramp, autobahn), `speed_kmh`, `minute`, `town`, `sim_caused` (true for a priority fault `row`/`rowH` when the other car stood still in the 6 s before it, so the simulator may have made the gap) |
| `slow_driving` | The examiner judges driving far below the limit: `hint` (practice only, "Sie können schneller fahren") or `fault` (`slow`) | `outcome` (hint, fault), `mode`, `road`, `town`, `limit_kmh`, `speed_kmh`, `slow_seconds` (slow and unexcused in the last 25 s), `excused` (seconds slow per good reason since the last fault: lead, traffic, vulnerable, children, narrow, rail, bus, siren, weather, task, stop), `last_excuse`, `seconds_since_excuse` |
| `task_result` | A basic task is judged | `code` (for example `parkok`, `revBad`, `umkehrok`, `gbok`), `severity`, `mode`, `minute` |
| `drive_ended` | The drive ends, exactly once per drive | `reason` (finished, left, restarted, closed), `verdict`, `minor`, `serious`, `ending`, `minutes`, `km`, `route_progress_pct`, `mode`, `town`, `town_style`, `last_fault_code`, `seconds_since_last_fault`, `instructions_repeated`; after a finished exam `$set` `exams_finished`, `exams_passed`, `best_verdict` |
| `drive_summary` | With every `drive_ended` (same `reason`), numbers only, accumulated in the `step` handler | `mode`, `reason`, `drive_number`, `minutes`, `avg_speed_ratio` (speed ÷ limit while moving), `seconds_over_limit`, `max_over_limit_kmh`, `hard_brakes` (over 4 m/s²), `kerb_touches`, `lane_swerves` (sideways over 2 m/s), `steering_reversals_per_min`, `stops`, `stalls`, `crashes`, `mirror_checks_per_turn`, `shoulder_checks_per_turn`, `turns`, `seconds_stationary`, `input_device`, `head_tracking_on` |
| `drive_finished` | With `drive_ended` when `reason` is `finished` (exam or practice, not the demonstration); shows the feedback survey | `mode`, `verdict` |
| `perf_sample` | Once per drive, 60 s after the start | `mode`, `town_style`, `frame_ms` (median), `fps`, `frames`, `gpu` (`WEBGL_debug_renderer_info` if the browser gives it, else `unknown`; nothing else about the device) |
| `$web_vitals` | Page load (PostHog web vitals) | LCP, FCP, INP, CLS |
| `$exception` | An uncaught JavaScript error or unhandled promise rejection | message, type and stack (PostHog error tracking) |
| `survey shown`, `survey sent`, `survey dismissed` | The feedback survey (PostHog surveys) | the answers: realism 1–5, free text |

Every event also carries the super properties `app_lang`, `town_style_choice`, `app_version` (`APP_VERSION` in
`js/app/analytics.js`, kept equal to the `package.json` version by `test/unit/app-version.test.js`), `input_device`
(keyboard, mouse, gamepad), `device_type` and `head_tracking_on`. `device_type` is `desktop`, `mobile` or `tablet`
from `deviceType()` in `js/app/device.js` (primary pointer coarse and short screen side under 600 px is `mobile`, coarse
and larger is `tablet`, else `desktop`). PostHog also sends its own `$device_type` (Desktop, Mobile, Tablet) from
the user agent on every event; ours follows the same check that blocks phones, so an iPad that says it is a Mac still
counts as a tablet. Desktop and mobile visitors: Web analytics or a trend of `$pageview` broken down by `device_type`. The person counters live in `localStorage` (`fahrsimDrives`,
`fahrsimStats`) only with consent and are deleted on "no".

Every event above is fired in `test/e2e/analytics-consent.test.js`, `analytics-events.test.js` and
`analytics-quality.test.js` (shared setup in `test/helpers/analytics.js`) with a fake PostHog script, which checks names, property
shapes, that nothing is sent before a decision or game events after "no", that `drive_ended` fires once per drive,
that `junction_reached` stops at 3 and `head_tracking_lost` is rate-limited, and that a blocked PostHog script changes
nothing in the game.

## PostHog features in use

All of them only after consent, on the EU cloud, configured in `loadPosthog()` in `js/app/analytics.js`.

| Feature | How | Where to look |
|---|---|---|
| Product analytics | The events above | Dashboard "Fahrsim – Overview" |
| Web analytics | `$pageview` and `$pageleave` (page, referrer, device, browser, country) | Web analytics |
| Web vitals | `capture_performance: { web_vitals: true, network_timing: false }` | [Fahrsim – Performance](https://eu.posthog.com/project/57361/dashboard/1126320) |
| Frame rate | `perf_sample` once per drive | [Fahrsim – Performance](https://eu.posthog.com/project/57361/dashboard/1126320) |
| Error tracking | `window` `error` and `unhandledrejection` → `posthog.captureException()`, grouped by `$exception_fingerprint` = `name: message`, with `app_version` | Error tracking, ["Errors by message"](https://eu.posthog.com/project/57361/insights/DnpkaQgG); hourly e-mail alert on any error |
| Surveys | `disable_surveys: false`; popover survey "Fahrt-Feedback", shown on `drive_finished`, at most once per person | Surveys |
| Feature flags | `js/app/analytics.js` copies the flags in `FLAGS` into `SIM.flags` when PostHog has loaded them; `SIM.flags` stays empty without consent or PostHog, so the code reads a default (`SIM.flags[key] !== false` for default-on); never blocks the game | Feature flags: `practice-lane-hints` (on) gates the lane hints in practice drives |
| Alerts | E-mail alerts: daily drive starts drop by half; any JavaScript error (hourly) | [Alerts](https://eu.posthog.com/project/57361/alerts) |
| Cohorts | Defined in PostHog, for filtering insights | [New learners](https://eu.posthog.com/project/57361/cohorts/335068) (`drives_total` = 1), [Regular learners](https://eu.posthog.com/project/57361/cohorts/335069) (`drives_total` ≥ 3), [Struggling with kerb](https://eu.posthog.com/project/57361/cohorts/335070) (2+ `fault` with `code` `kerb`/`kerbTouch` in 90 days), [Finished an exam](https://eu.posthog.com/project/57361/cohorts/335071) (`drive_ended`, `reason` `finished`, `mode` `exam`) |
| Annotations | One per release-worthy merge that changes behaviour, at the time its Pages deploy finished | [Annotations](https://eu.posthog.com/project/57361/data-management/annotations); first: "Analytics live" |
| Early access | An early access feature with its own flag, stage `draft` (hidden) until it is built | [Fault replay (beta)](https://eu.posthog.com/project/57361/early_access_features/01a1eb62-1409-0000-cb40-7a316f61e6a6), flag `fault-replay-beta` |
| Session replay | Only during drives of consenting players: `startSessionRecording()` on drive start, `stopSessionRecording()` at drive end; project sampling 20 %, minimum 30 s (the API's maximum), retention 30 days (free plan); canvas at 2 fps, quality 0.4; `maskAllInputs`; `#cam`, `#obCv`, `#ob` and every `video` blocked (`ph-no-capture` and `blockSelector`). Free plan: 5,000 recordings a month, hard cap | Session replay |
| Heatmaps, autocapture, console logs | **Off**, see "Later" | – |

To add another early access item: create it in PostHog (Early access features → New, stage `draft`), which also
creates its flag; add its key to `FLAGS` in `js/app/analytics.js` and read `SIM.flags['<flag-key>'] === true` in the code; when the feature is built, move
the stage to `beta` so opted-in players get it. To annotate a release: after the Pages deploy of a merge that changes
behaviour, add a project annotation with the PR title at the deploy time.

## What we do not collect, on purpose

- No names, e-mail addresses or accounts, and no camera pictures or head-tracking data.
- No autocapture of clicks and no heatmaps: they would record more than we need. Session replay only during drives,
  sampled, never the camera.
- Nothing before the player decides. "No" means a cookieless count of the visit only (page view, page leave, the
  choice); no game events. The choice can be changed in the settings.
- No free text except the optional survey answer; settings are sent only as fixed option values.
- Client IP addresses are discarded in the PostHog project settings ("Discard client IP data").

## Later, when needed

- Tips opened and replays watched, once those features exist.
- Paywall and pricing events, if a paid version comes.
- Heatmaps, autocapture and console-log capture stay **off** (in the code and in the project settings): they record
  far more than these questions need and would need a much broader privacy notice. Session replay is on only in the
  narrow form above; note that a WebGL canvas without `preserveDrawingBuffer` may replay as blank frames.

## Dashboards in PostHog

Project "Fahrprüfung Simulator" (EU, id 57361). All tiles are on one dashboard,
[Fahrsim – Overview](https://eu.posthog.com/project/57361/dashboard/1126277):

1. **Overview**: [active players (daily and weekly)](https://eu.posthog.com/project/57361/insights/wNDDzqWF),
   [drives started per mode](https://eu.posthog.com/project/57361/insights/PA2esJxb), [median minutes per drive](https://eu.posthog.com/project/57361/insights/Cr3JAZoM).
2. **Activation funnel** ([insight](https://eu.posthog.com/project/57361/insights/HLa79txc)): `$pageview` → `drive_started` → `drive_progress`
   (2 min) → `drive_progress` (10 min) → `drive_ended` with `reason = finished`.
3. **Where drives stop**: [`drive_ended` by `reason`](https://eu.posthog.com/project/57361/insights/CuT0fDUl),
   [histogram of `route_progress_pct` for drives that were left](https://eu.posthog.com/project/57361/insights/6CdIkUNI).
4. **Most common faults**: [top 20 `fault.code` for severity ≥ 1, split by `severity`](https://eu.posthog.com/project/57361/insights/g6e5HPbp);
   [trend per week](https://eu.posthog.com/project/57361/insights/lWO4778D).
5. **Learning curve** ([insight](https://eu.posthog.com/project/57361/insights/nYp5x0oO)): average faults per drive by drive number (1, 2, 3–5, 6+),
   from the person property `drives_total` at the time of `drive_ended`.
6. **Basic tasks** ([insight](https://eu.posthog.com/project/57361/insights/gEYzctMT)): share of good results per task.
7. **Retention** ([insight](https://eu.posthog.com/project/57361/insights/AAZzVzNB)): players who start a drive and come back within 1, 7 and 30
   days.
8. **Health**: [drives started (daily)](https://eu.posthog.com/project/57361/insights/4XiTYiM6) with an e-mail alert when they drop by half from one
   day to the next, and [JavaScript errors (daily)](https://eu.posthog.com/project/57361/insights/L6Kh1p23) with an hourly e-mail alert on any error.

Surveys: [Fahrt-Feedback](https://eu.posthog.com/project/57361/surveys/01a1eb5c-afb9-0000-1341-47333a21247a). Feature flags:
[`practice-lane-hints`](https://eu.posthog.com/project/57361/feature-flags/367554).

## Project settings

Discard client IP data: on. Autocapture, heatmaps, session replay, web vitals, console logs, performance and dead
clicks: off (the client also switches them off in `posthog.init`, so a project setting cannot turn them on). Data
retention: 12 months, the maximum of the free plan. Timezone Europe/Berlin, weeks start on Monday.
