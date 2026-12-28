# Sobi Barber — «داداش فقط یه کوچولو!»

## Project status
Design and isolated development branch. This project is intentionally kept off the live `main` branch until the game and integration tests pass.

## Audience and creative direction
- Primary audience: ages 17–40.
- Tone: sharp, situational, shareable Iranian barbershop comedy; not a children's game.
- Visual direction: polished stylized 3D characters and a cinematic barbershop, with expressive facial/body animation. Do not ship a slideshow or static-image substitute.
- Target: mobile-first, touch controls, Persian RTL, sound enabled only after a user gesture where browser policy requires it.

## Core loop
1. A distinct customer arrives and sits in the barber chair.
2. The player uses touch gestures to trim/shape hair while managing changing requests.
3. Dialogue, interruptions, and events are selected from weighted pools with cooldowns and conflict rules.
4. Customer satisfaction, haircut quality, time, and chaos affect the result.
5. Results produce a branded share card and optional leaderboard entry.

## Character roster (initial)
- Regular customer: contradictory requests and changing preferences.
- Bandar-style customer: lively, playful, locally flavored dialogue. Avoid caricature or insulting regional stereotypes; use authentic supplied voice recordings and user-approved wording.
- Fussy customer: mirror checks and precise demands.
- Rushed customer: countdown pressure and interruptions.
- Stylish customer: social-media references and photo requests.
- Child customer: a secondary, family-safe character only; not the target audience or overall tone.
- Barber/player character: expressive reactions and fatigue.

## Variation system
Content must be data-driven, not hard-coded into a fixed sequence. Each event record should support:
- unique id, category, character eligibility, dialogue/voice key
- weight/probability, minimum game time, cooldown, and once-per-run flag
- prerequisites and mutually-exclusive tags
- gameplay effect, animation cue, and result/stat effect

Use seeded random selection for reproducible debugging. Prevent repetitive lines and incompatible events from firing together. Include common, uncommon, rare, and very-rare events. A run should have a long-form mode; difficulty and event frequency are tunable.

## Audio
- Accept user-provided recordings from 2–3 consenting adult voice actors.
- Store each line as a separate audio asset with metadata (speaker, character, line, emotion, format).
- Reuse voices across characters only with distinct acting direction and effects; do not claim voice cloning or create new spoken lines from a short sample.
- Add barber tools, door, phone, chair, ambience, and UI effects as separate layers.
- Preload critical audio, lazy-load optional packs, and provide mute/volume controls.

## Admin panel requirements
The admin panel must be authenticated and separate from the public game bundle. It should manage:
- characters and availability
- dialogue and audio uploads/replace/preview
- event creation, categories, weights, cooldowns, prerequisites, and rarity
- difficulty, round/long-mode settings, timers, and gameplay balance
- leaderboard moderation/reset and anti-cheat limits
- share-card text/branding and feature toggles
- game analytics and asset health

Do not expose Supabase service-role keys or privileged credentials in browser code. Admin writes must be server-authorized using the existing project's secure auth/RLS approach. Do not add or alter database tables until the current Supabase schema and policies are inspected.


## Advanced barber simulator direction (required design target)
The long-term game must teach recognizable barbering fundamentals while remaining fun. This is a product direction, not a claim that the current prototype already implements it.

### Hair and beard model
- Represent hair as editable regions with per-region length/density and direction, rather than only a uniform visual cap.
- Support separate scalp zones: sides, back, crown, fringe, and transitions; beard zones: cheek, sideburn, jaw, chin, moustache, and neckline.
- Make cut results persistent during a round: repeated passes shorten only contacted regions; missed spots, uneven lengths, harsh lines, and overcutting remain visible.
- Add strand/tuft detail, hairline edges, temple corners, beard grain, stubble, and skin/hair contrast. Detail must remain performant on mid-range phones.
- Provide visual inspection angles and close-up mode for hairline, fade transition, beard edge, and neckline.

### Clipper and guard mechanics
- The clipper is a tool with state, not just a cursor. Its displayed settings must match the actual cutting result.
- Lever closed is the zero setting; lever open adds approximately 0.5 mm. Show the selected setting clearly on the clipper.
- Support detachable guards with explicit lengths and labels. The initial teaching set should include common guard sizes, with the exact millimetre conversions documented in-game.
- A pass changes hair only when blade/guard contact, angle, pressure, movement direction, and selected length allow it. Guard length sets a cutting floor; it must not cut shorter than its physical setting.
- Teach flick-out motion for fades; straight horizontal passes can create visible weight lines. Allow controlled overlap between lengths.
- Include clipper-over-comb as a later advanced technique, with comb placement and clipper path as separate inputs.
- Prevent impossible settings and communicate tool state accessibly; do not silently change the selected guard.

### Fade workflow and learning mode
- Teach a gradual sequence from the shortest baseline upward through guard/lever combinations, blending each transition.
- Evaluate guideline placement, transition width, symmetry, bulk removal, and remaining dark spots. A fade score must explain what needs correction, not only give a number.
- Add guided lessons with short explanations, ghost guides, practice heads, undo/reset, and a step-by-step assessment. Separate training mode from timed comedy rounds.
- Lessons should explain that guard labels and exact cutting lengths vary by clipper/guard brand; use documented approximate values and let the player choose a machine profile.
- Provide safe beginner guidance: no skin cuts, no pressure-based reward, and clear warnings that the simulation is educational rather than a substitute for supervised hands-on training.

### Implementation gates
1. Prototype one head with persistent region-based hair length and a close-up camera before expanding the full character roster.
2. Implement clipper state (lever + guard) and verify that every setting produces a visibly distinct, physically plausible result.
3. Implement a single low-to-high fade lesson with measurable transition quality and corrective feedback.
4. Profile on real iPhone and mid-range Android hardware; reduce strand density or detail adaptively without changing haircut logic.
5. Only then expand beard detailing, additional techniques, lessons, and customer archetypes.

## Integration and safety
- Keep all game CSS/JS namespaced under a dedicated game root.
- Do not modify existing booking, login, wallet, loyalty-card, audio, or admin flows as part of the isolated prototype.
- First build and test the game independently; integrate a single entry point into the club only after review.
- Test iOS Safari, Android Chrome, and Instagram in-app browser, including sound unlock, performance, reduced-motion behavior, and touch handling.

## Milestones
1. Asset/animation feasibility and visual prototype.
2. Playable core loop and touch controls.
3. Character/event/dialogue engine.
4. Audio integration using supplied recordings.
5. Authenticated admin panel and persistence.
6. Share cards, leaderboard, analytics, and mobile QA.
7. Controlled integration into the customer club.
