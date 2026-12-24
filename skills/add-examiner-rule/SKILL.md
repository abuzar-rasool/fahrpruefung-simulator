---
name: add-examiner-rule
description: Add or repair a rule of the driving examiner in Glowlane (StVO rule, fault, tip, spoken sentence). Load when the examiner misses a mistake or gives a wrong one.
---

# Add or repair an examiner rule

1. **Check.** Add it to `js/sim/examiner.js` and call
   `exFault(code, severity, category, german, english, cooldownSeconds)`. Values:
   [Faults, praise and texts](../../docs/CONVENTIONS.md#faults-praise-and-texts). The German text names the rule (StVO §).
2. **Title and icon.** In `js/ui/faulttitles.js`, add the code to `FAULT_TITLES` (at most 5 words and 24 characters per
   language) and to `ICON_CODES`.
3. **Tip.** Add one to `js/ui/tips.js`. If a lesson trains the rule, add the code to `FAULT_TO_LESSON` in
   `js/data/lessons.js`.
4. **Key hint on the screen,** if needed: `js/ui/prompts.js`. Never write a key letter; use `keyLabel()` or `withKeys()`.
5. **Spoken sentence,** only for a new `exSay(german, english)`. If code builds the sentence, add it to `tools/phrases.js`.
   Record it with `python3 tools/make_voices.py <folder with the two voices>` (needs macOS and Piper;
   [voices](../../docs/CREDITS.md#examiner-voice-publicaudiom4a)). If you cannot record it, say so.
6. **Tests.** In `test/unit/examiner.test.js` or a similar file, show that the mistake gives the fault and that correct driving
   and a valid excuse do not. Then run `node --test` on it and on `test/unit/faulttitles.test.js` and `test/unit/voice.test.js`.
7. **No false faults.** Commit, then run `npm run test:online` and `npm run test:online -- deep`. A careful driver must get
   no new fault. If the stored drives change, see rule 8 in [AGENTS.md](../../AGENTS.md#hard-rules).
