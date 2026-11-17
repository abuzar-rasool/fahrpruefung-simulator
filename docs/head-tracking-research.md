# Head tracking for mirror and shoulder checks: research and recommendation

Date: 2026-11-16. Scope: how Fahrsim should turn webcam head/eye tracking into mirror checks and shoulder checks (Schulterblick) that build a habit that transfers to the real car.

## (a) Short answer

**The real problem is the habit and its timing, not the size of the movement.** Every learner can turn their head 80°. They forget to do it, or do it too late, inside the chain *mirror → indicator → mirror → shoulder check → act*. That is the #1 item in `docs/student-notes.md`. Habit research says the habit is a link between a cue (for example, "I will change lane" or "I will turn left") and a response. You build that link by repeating it in a stable context. The sim must train **when**, **which side** and **in what order**. It does not need to reproduce the full 80° neck rotation.

So Snap-Look is the right core idea, with one change. **Do not accept a tiny flick. Ask for the first part of the real movement**: a real head turn to the correct side that is large enough to feel like the start of a shoulder check, but small enough that the eyes can stay on the screen. Then animate the rest. This keeps the movement close to the real one (specificity of practice), and it stays possible on a laptop.

Build in this order:

1. **Partial-movement Snap-Look (shoulder check).**
   - Trigger: real head yaw of at least **20°** to the side, held for at least **120 ms**. Alternative trigger: peak yaw speed of at least **80°/s** that reaches at least **15°**.
   - Animate the view to about **80° view yaw** (1.4 rad; Fice et al. measured real shoulder checks at about 80–85°). Ease in over about **150 ms** and hold for **500 ms**. Ease back over about **200 ms** automatically, even if the head is already back. The learner must never have to hold the view.
   - The check counts only if the head turns to the **correct side** and the check happens **at the right moment**: after the indicator, and at most **2 s** before the steering input.
   - Wrong side: count it as a missed check. Do not show a hint during the drive.
   - Keep the existing hysteresis so the check cannot flicker on and off.
2. **Amplified continuous mapping for mirrors.**
   - Use a non-linear curve: dead zone **2–3°**, then a power curve (exponent about 1.5), so that **12–15° real yaw reaches the left mirror** (≈ 40° view) and **20° real yaw** brings the view to the Snap-Look threshold.
   - Keep `htGain` user-adjustable. The current default (4, exponent 1.6, maximum 2.3 rad) is in the right range for a flat screen.
   - Count a mirror check after the view or gaze stays in the mirror cone for **≥ 200 ms**. The current value is correct. Real mirror glances are about 0.5–1 s.
3. **Eye glance as an optional supplement, never the only signal.**
   - Count a mirror check if the head turns at least **6–8° toward the mirror** and the eyes (iris offset or `eyeLook*` blendshapes) point the same way.
   - Use only **coarse zones**: left, centre-up (interior mirror) and right. Each zone must be at least **10° visual angle** (≈ 10–12 cm at 60 cm). Do not try to hit the on-screen mirror pixels.
   - Calibrate each zone once with 3–5 points in onboarding. Turn eye mode off automatically if confidence is low.
4. **Consequences instead of prompts.**
   - Sometimes put a cyclist or a car in the blind spot. The learner sees it only during the check.
   - Use quiet **spatial audio** from that side (a tyre or bicycle-chain sound). Play it only in early training stages.
   - If the learner misses the check, the "examiner" ends or marks the drive, as in the real exam.
5. **Feedback after the drive** (examiner voice plus report): a timeline of each manoeuvre showing **missing / late / wrong order / OK**, and a "ghost replay" of where the view went. Keep feedback during the drive rare, and remove it step by step (see the ladder in section (d)).
6. **Optional: phone or second screen as the mirror or side window.** Use it only as an "advanced" stage. With it, the learner can make a real 45–60° turn to look at another screen.

## (b) Evidence

**Q1: Motor learning and transfer.**
- Habits form when the same response is repeated in the same cue context. Repetition, a stable context and reward build automaticity, and complex behaviours become automatic more slowly ([Wood & Neal 2007, Psych Review](https://dornsife.usc.edu/wendy-wood/wp-content/uploads/sites/183/2023/10/wood.neal_.2007psychrev_a_new_look_at_habits_and_the_interface_between_habits_and_goals.pdf); [Neal, Wood & Quinn 2006](https://dornsife.usc.edu/wendy-wood/wp-content/uploads/sites/183/2023/10/Neal.Wood_.Quinn_.2006_Habits_a_repeat_performance.pdf)). Automaticity grows along an asymptotic curve over weeks (Lally et al. 2010, *Eur J Soc Psychol*). For Fahrsim this means: many short drives with many lane changes and left turns, the cue always tied to the manoeuvre, and the same action each time.
- Training that is only on a PC changed real on-road glance behaviour. With RAPT, trained novices made correct anticipatory glances on the road in about 64% of cases, against 37% for controls ([Pradhan et al. 2009, summary](https://pubs.lib.uiowa.edu/driving/article/28448/galley/136740/view); [PMC2563434](https://pmc.ncbi.nlm.nih.gov/articles/PMC2563434)). What transferred was *where and when to look*, not neck movement. This is the strongest support for "timing over amplitude".
- With simulator training plus feedback on blind-spot checks, older drivers changed their on-road behaviour. Exposure alone without feedback did not change it ([search summary; older drivers, by analogy](https://pubs.lib.uiowa.edu/driving/article/id/28641/)). So feedback on the check itself is necessary.
- Simulator transfer is not automatic. A Dutch army study found that low-cost simulator training was worse than normal training for some tasks ([SWOV](https://swov.nl/en/publicatie/simulators-driving-education-field-study-transfer-training-behalf-royal-netherlands-army)). The sim must train the right thing, not only "driving".
- Specificity of practice and partial practice (motor-learning standard results): practice transfers best when it is close to the target movement. Practising one segment of a movement transfers when that segment is part of the real movement, and the start of a head turn is part of the real one. A key press or a random small flick is a *different* action. It trains the decision but not the motor pattern. This is why Snap-Look should ask for 20° to the correct side, not 5°.
- Contextual interference (Shea & Morgan 1979): mixed, unpredictable practice (lane change, then left turn, then a cyclist track, in random order) is worse during practice but gives better retention. Generate the manoeuvres in a random order.
- The exam fault is "fehlende/unzureichende Verkehrsbeobachtung". German practice guides list a forgotten Schulterblick as a reason to end the exam ([web.de](https://web.de/magazine/auto/praktische-fuehrerscheinpruefung-fehler-fuehren-sofortigen-abbruch-32659230)). TÜV reports a practical fail rate of about 30% ([ADAC interview](https://www.adac.de/news/interview-richard-goebelt/)). I found no official TÜV/DEKRA breakdown by fault type. The examiner checks whether the head turned at the right moment, not how far.

**Q2: Amplified head rotation.**
- Seated users cannot detect a rotation gain between **0.89 and 1.28**. They still accept gains up to about **2.5** as usable ([Zhang et al., arXiv 2203.02750](https://arxiv.org/abs/2203.02750)). These are HMD values. On a monitor the visual–vestibular conflict is much weaker, so higher gains are acceptable.
- High amplification in an HMD caused sickness and worse spatial orientation. In a CAVE (a fixed screen, with the room still visible) orientation was easier. Some amplification levels made training transfer worse ([Ragan et al. 2017, TVCG](https://katalog.dhi-paris.fr/vufind/Record/NLM268251355/Description); [Sargunam et al. VR 2017](https://www.cise.ufl.edu/~eragan/papers/ShyamSargunam_VR2017.pdf)). For a laptop this means amplification is acceptable for sickness, but keep the mapping stable (no changing gain during the drive), and keep the car interior (A-pillar, frame) in view as an orientation anchor.
- *Guided* rotation, which brings the view back to "forward" automatically, gave lower sickness ([Sargunam 2017](https://www.cise.ufl.edu/~eragan/papers/ShyamSargunam_VR2017.pdf)). This supports the automatic return in Snap-Look.
- TrackIR and Tobii users of flight and racing sims use the same approach: a small dead zone, a steep non-linear curve and a re-centre key. The eyes stay on the screen because about 15–25° of head turn with counter-rotation of the eyes is comfortable. This is common practice, not a peer-reviewed result.

**Q3: Cognitive load.**
- An action that is the same as the real action (turn the head to the left to look left) has no extra mapping to remember. Keys and held views add a mapping, and when the learner must hold a view, the posture adds strain. The lowest load is an automatic animation started by a natural partial movement, with no holding.
- Guidance hypothesis: frequent feedback during the task improves practice performance but creates dependency. Less frequent, faded feedback gives better retention ([Frontiers 2010](https://www.frontiersin.org/articles/10.3389/fpsyg.2010.00190/full); [Frontiers 2016](https://www.frontiersin.org/article/10.3389/fnins.2016.00251)). Some auditory (sonified) feedback is an exception and can help. So use quiet spatial audio early, then remove it. Summary feedback after the drive is the main channel.

**Q4: Webcam eye tracking.**
- MediaPipe face mesh with a 5-point per-user calibration reached about **1.1–1.3°** in lab conditions ([IEEE Access 2024](https://doaj.org/article/21ad3ac72299486a9497a31f1eb60713)). Without calibration, webcam methods often give 3–10° error ([SciTePress 2016](https://www.scitepress.org/Papers/2016/56763/56763.pdf)). MediaPipe Iris publishes iris depth error, not gaze error ([Google](https://research.google/blog/mediapipe-iris-real-time-iris-tracking-depth-estimation/)).
- In practice, expect 3–5° at home. So zones must be at least 10° wide, and only 3 zones are reliable.
- Failure modes: glasses (reflections, frame hides the iris), low light or backlight, a laptop camera below the eyes (when looking down the iris is half covered and pitch is biased), squinting, and head roll. Blink detection also uses eyelid blendshapes, so an `eyeBlink` value above about 0.5 must suspend the gaze signal.

## (c) Risks and how to test them

| Risk | Test |
|---|---|
| A 20° trigger is too large for some setups (screen width, glasses) | Onboarding measures the comfortable maximum yaw with eyes on screen. Set the trigger to 60–70% of that, minimum 12°. |
| False triggers when the learner looks at the keyboard or speedometer | Log trigger events with yaw and pitch. Target fewer than 1 false trigger per 10 minutes. Ignore turns with pitch below −15°. |
| The habit stays "small" and does not transfer | A/B test with 6–10 users: Snap-Look at 20° against key presses. Measure in the real car: driving-instructor tally of missed Schulterblicke over 2 lessons. |
| Amplified view causes nausea or disorientation | SSQ (Simulator Sickness Questionnaire) after a 15-minute drive. Provide a gain slider and a "comfort" preset with gain 2.5. |
| Eye mode gives wrong mirror credit | Ground-truth session: the user looks at named targets on prompt. Measure zone accuracy. Turn eye mode off if accuracy is below 90%. |
| Learner checks at the wrong moment, but the sim gives credit | Credit only inside the time window (after the indicator, at most 2 s before the action). Show late checks in the report. |

## (d) Training ladder for muscle memory

1. **Learn the chain (declarative, 1–2 drives).** Keys or Snap-Look with on-screen prompts and spoken sequence: "mirror, indicator, shoulder". Blind-spot vehicles are frequent.
2. **Head only, with cues (3–5 drives).** Keys off. Snap-Look at 15° real yaw. Spatial audio from the blind spot. Prompts appear only after a miss.
3. **Head only, no cues (until miss rate < 10%).** Trigger at 20° (or the personal value). No prompts and no audio. Hidden cyclists happen randomly. Feedback only in the report.
4. **Exam mode.** Random route and exam rules. A miss gives an exam fault or ends the drive. Examiner debrief after the drive.
5. **Progressive amplitude (optional).** Each time the miss rate stays below 5% for 3 drives, raise the trigger by 5° up to the personal comfortable maximum. With a phone or second monitor as the side mirror or blind-spot screen, ask for a real 45–60° turn.
6. **Transfer drill (real life).** Before each real lesson, do one 10-minute Fahrsim drive (priming). In the car, the learner says "Spiegel, Blinker, Schulter" quietly for the first lessons. A sticky dot on the real B-pillar or window is a cheap physical cue, and the learner removes it after one week.

Rated against transfer value and strain, these ideas are not worth the effort: full eye-only mirror checks (unreliable), a held head turn (strain, sickness), and a large constant gain without an automatic return (disorientation).
