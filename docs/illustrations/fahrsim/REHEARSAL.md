# Product illustration: how a test drive goes

Source of `docs/images/story-*.jpg`, built with the Stageshow kit (React). The kit itself is not in this repository:
put this folder into a Stageshow checkout as `examples/fahrsim/`, run `npm run dev` there and film it with
`node scripts/film.mjs "<preview>/?capture=fahrsim" --select '#example .ss-stage' --still --at <menu|drive|report>`.

- Gold copied: `dark-hero` (dark browser window, corner bleed), cursor beats from `hero-demo`.
- Story: the cursor picks "Prüfungsfahrt", the 3D view comes into focus, the examiner says "Bitte fahren Sie los.",
  the record sheet arrives with "Bestanden", and "Nochmal" brings back the menu (the visible cause of the loop).
- The 3D frame (`drive.jpg`) is a real capture of the game (seed 43051, demonstration drive), not a drawing.
- Rehearsal gate: passed at 760 px and at 390 px (compact design 358 × 352).
- Not checked: a light theme (the product is dark only) and reduced motion beyond the poster frame.
