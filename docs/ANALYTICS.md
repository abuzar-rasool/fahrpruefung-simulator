# Analytics plan

What the simulator measures, why, and what it does not measure. Analytics run on **PostHog EU Cloud** and only after
the player says yes (`js/app/analytics.js`). Without a project key in `ANALYTICS.key` nothing is loaded at all.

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
| `$pageview`, `$pageleave` | Page opened or left (PostHog) | – |
| `drive_started` | A drive starts | `mode` (exam, train, free, demo), `town`, `town_style`, `drive_number`, `transmission`, `head_tracking`, `time_of_day`, `weather`, `traffic`; sets the person property `drives_total` |
| `drive_progress` | Every 2 minutes of driving | `mode`, `town`, `town_style`, `minutes`, `km`, `route_progress_pct` |
| `fault` | Every minor, serious or test-ending fault | `code`, `severity` (1–3), `category` (VB, FP, GA, KO, FB), `mode`, `road` (zone, town, main, land, ramp, autobahn), `speed_kmh`, `minute`, `town` |
| `task_result` | A basic task is judged | `code` (for example `parkok`, `revBad`, `umkehrok`, `gbok`), `severity`, `mode`, `minute` |
| `drive_ended` | The drive ends | `reason` (finished, left, restarted, closed), `verdict`, `minor`, `serious`, `ending`, `minutes`, `km`, `route_progress_pct`, `mode`, `town`, `town_style` |
| `drive_finished` | With `drive_ended` when `reason` is `finished` (exam or practice, not the demonstration); shows the feedback survey | `mode`, `verdict` |
| `perf_sample` | Once per drive, 60 s after the start | `mode`, `town_style`, `frame_ms` (median), `fps`, `frames`, `gpu` (`WEBGL_debug_renderer_info` if the browser gives it, else `unknown`; nothing else about the device) |
| `$web_vitals` | Page load (PostHog web vitals) | LCP, FCP, INP, CLS |
| `$exception` | An uncaught JavaScript error or unhandled promise rejection | message, type and stack (PostHog error tracking) |
| `survey shown`, `survey sent`, `survey dismissed` | The feedback survey (PostHog surveys) | the answers: realism 1–5, free text |

Every event also carries `app_lang`, `town_style_choice` and `app_version` (`APP_VERSION` in `js/app/analytics.js`,
kept equal to the `package.json` version by `test/unit/app-version.test.js`).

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
| Session replay, heatmaps, autocapture, console logs | **Off**, see "Later" | – |

To add another early access item: create it in PostHog (Early access features → New, stage `draft`), which also
creates its flag; add its key to `FLAGS` in `js/app/analytics.js` and read `SIM.flags['<flag-key>'] === true` in the code; when the feature is built, move
the stage to `beta` so opted-in players get it. To annotate a release: after the Pages deploy of a merge that changes
behaviour, add a project annotation with the PR title at the deploy time.

## What we do not collect, on purpose

- No names, e-mail addresses or accounts, and no camera pictures or head-tracking data.
- No autocapture of clicks and no session recordings: they would record more than we need.
- No tracking before the player agrees. "No" means nothing is loaded. The choice can be changed in the settings.
- Client IP addresses are discarded in the PostHog project settings ("Discard client IP data").

## Later, when needed

- Head-tracking set-up success and failures (camera permission, face found).
- Tips opened and replays watched, once those features exist.
- Performance (frame rate) on low-end machines.
- Paywall and pricing events, if a paid version comes.
- Session replay, heatmaps, autocapture and console-log capture stay **off** (in the code and in the project settings): they record far
  more than these questions need, they would need a much broader privacy notice, and a WebGL canvas does not replay
  usefully anyway.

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
