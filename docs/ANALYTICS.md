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

Every event also carries `app_lang` and `town_style_choice`.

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

## Dashboards in PostHog

1. **Overview**: daily and weekly active players, drives started per mode, median minutes per drive.
2. **Activation funnel**: `$pageview` → `drive_started` → `drive_progress` (2 min) → `drive_progress` (10 min) →
   `drive_ended` with `reason = finished`.
3. **Where drives stop**: `drive_ended` by `reason`, histogram of `route_progress_pct` for drives that were left.
4. **Most common faults**: top 20 `fault.code` for severity ≥ 1, split by `severity`; trend per week.
5. **Learning curve**: average faults per drive by `drive_number` (1, 2, 3–5, 6+).
6. **Basic tasks**: share of good results per task.
7. **Retention**: players who start a drive and come back within 1, 7 and 30 days.

## Setting it up

The PostHog MCP server is already added to Claude Code (`claude mcp add --transport http posthog
https://mcp.posthog.com/mcp -s user`). Then:

1. In a new Claude Code session run `/mcp`, choose `posthog` and log in with the PostHog **EU** account in the
   browser.
2. Ask Claude Code, in that session, to:
   1. create (or pick) the project "Fahrprüfung Simulator" in PostHog EU Cloud;
   2. turn on "Discard client IP data" and set data retention to 2 years (as the privacy policy says);
   3. put the project API key (`phc_…`, public by design) into `ANALYTICS.key` in `js/app/analytics.js`, open a pull
      request and merge it when CI is green;
   4. create the insights and dashboards listed above, with the event and property names from the table above.
3. Open the live site, accept the statistics, drive for a few minutes and check that `drive_started`,
   `drive_progress` and `fault` arrive in PostHog's activity view.
