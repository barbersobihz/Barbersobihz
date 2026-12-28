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
