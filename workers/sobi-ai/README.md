# SOBI AI — text-only Cloudflare Worker (draft)

**Not deployed. Not connected to the live website. No points are charged and no chats are persisted.**

The Worker is provider-neutral and accepts an OpenAI-compatible Chat Completions endpoint. This lets the project evaluate DeepSeek, Iranian providers, or another officially supported API without rewriting the authentication/security layer.

## Configuration (Cloudflare Worker settings only; never commit secrets)
- `SUPABASE_URL`: Supabase project URL.
- `SUPABASE_ANON_KEY`: public anon key only; never service_role.
- `CLUB_API_URL`: exact authenticated club-api Edge Function URL.
- `ALLOWED_ORIGIN`: exact site origin.
- `AI_API_URL`: full HTTPS Chat Completions endpoint.
- `AI_API_KEY`: provider key, stored as an encrypted Worker secret.
- `AI_MODEL`: exact provider model identifier.
- `AI_ENABLED`: exact string `true` to permit requests; otherwise fail-closed.

The Worker validates the Supabase access token, checks the management-controlled shared switch and member role, and only then calls the configured provider. It does not trust a member ID from the browser.

## Text-only contract
POST JSON: `{"prompt":"Your question"}`. Any extra field (including image/file data) is rejected. Maximum prompt: 6,000 characters. Success: `{"answer":"...","charged":false,"persisted":false}`.

## Not implemented yet
No point quota/charging, 10-free-answer counter, chat history, conversation persistence, durable rate limiting, moderation service, or admin statistics. These must be implemented server-side with atomic/idempotent transactions and abuse controls before public launch. No payment is enabled by this draft.

## Tests
Run from repository root: `node --test workers/sobi-ai/worker.test.mjs`. Tests are contract checks, not a full security audit. Do not deploy until the active club-api contract is verified, tests pass, privacy/security review is complete, and all existing login, booking, points, Telegram and admin flows pass regression tests.
