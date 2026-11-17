# Changelog

## Unreleased

### Added
- Right-of-way situations (`js/sim/situations.js`): several road users reach a junction together with the player –
  right before left from both sides, turning left with oncoming car and cyclist, leaving a side road with traffic
  from both sides, pedestrians crossing the street the player turns into. Up to 4 per exam, more in practice drives,
  where the examiner explains the order afterwards.
- Examiner rule: pedestrians crossing the street you turn into have priority (§ 9 (3) StVO). AI traffic, the
  demonstration driver and the test bot give way to them too.

## 1.0.0 – 2026-11-17

First version in this repository.

### Added
- Exam, practice, free driving and demonstration modes in generated German towns with country roads and an Autobahn.
- Examiner with spoken directions and grading by the official task catalogue; report sheet like the test form.
- Head tracking with any webcam: mirrors, side view and shoulder checks with a clear on/off threshold.
- Live drive log (`?live`) for checking examiner decisions.
- Tests: 107 logic tests (with 3 full exams headless), 8 browser tests, the test bot for full routes, ESLint.
- Content Security Policy and checked settings storage.

### Changed
- The code is ES modules in layers (core, sim, input, render, audio, ui, app); the simulation runs without a browser.

### Fixed
- False faults found in real drives: pull-out indicator that cancelled itself, "wrong shoulder" text for a late
  check, keep-right next to parked cars, the narrow-section check, a double speeding fault, the shoulder check made
  while waiting at the line, the pull-out check for a car that had already left, and others (see the git history).
- Head tracking: no shoulder view from a small turn or a lost face, no stuck view, no jump to the other side.
- Demonstration drive: smooth turning, and the view shows its mirror and shoulder looks again.
- The Autobahn entry is signposted and announced; a missed instruction no longer leads into a loop.
