# Shared SOBI AI switch — backend patch (reviewed, not deployed)

The admin toggle already stores `data.sobiAiEnabled` through the existing admin `save` action into `club_settings.app_state`. The current `club-api` Edge Function's customer `load` response builds a `safeShared` allowlist but does not include this flag. Therefore the customer interface cannot reliably receive the admin's shared setting from the backend.

## Minimal customer-load allowlist change

In `club-api`, inside the customer `load` branch, add this property to `safeShared`:

```ts
sobiAiEnabled: shared.sobiAiEnabled === true,
```

This is deliberately a strict boolean. Missing, null, malformed, or non-true values resolve to `false` (fail closed).

## Client behavior

The client UI must read the value from the authenticated `load` response's `shared.sobiAiEnabled` field and update its local in-memory display state. Do not use localStorage as the authority. The admin toggle continues to save through the existing admin-only `save` path.

## Important boundary

The draft Worker now calls the authenticated `club-api` `load` action before any Gemini request and requires all of the following: HTTP success, `ok === true`, `is_admin === false`, and `shared.sobiAiEnabled === true`. Missing, malformed, unavailable, or false values fail closed. The Worker also retains its independent `AI_ENABLED` environment kill-switch. The live Edge Function still needs the one-field allowlist addition above, and the Worker still needs deployment configuration; until both are completed and tested, the end-to-end global switch is not live.

## Regression tests required before deployment

- Admin changes the switch to off; a fresh member session receives `shared.sobiAiEnabled === false` and AI controls are disabled.
- Admin changes it to on; a fresh member session receives `true`.
- A non-admin cannot change `club_settings.app_state` or the shared flag.
- Missing setting defaults to off.
- Existing booking, messages, reward redemption, profile load/save, Telegram login, and admin dashboard paths remain unchanged.
- Worker endpoint rejects requests while server-side kill switch is off, even if the browser is manipulated.

## Worker integration now present in the prototype

The Worker requires `CLUB_API_URL` and calls it using the member's existing bearer token plus the public Supabase anon key. It does not send a service-role key. A member response must explicitly include `shared.sobiAiEnabled: true` before the Worker can call Gemini. The automated tests cover the off and missing-flag cases and assert that Gemini is not called.
