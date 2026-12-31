# SOBI AI — text-only Cloudflare Worker (draft)

**Not deployed. Not connected to the live website. No points are charged and no chats are persisted.**

The Worker uses Cloudflare Workers AI directly. The initial model is `@cf/zai-org/glm-4.7-flash`, a multilingual chat model. The Cloudflare Workers Free plan currently includes a daily free Workers AI allocation; once the allocation is exhausted, requests fail until the daily reset. Do not enable paid billing or upgrade the account for this project without explicit owner approval.

## Cloudflare configuration
Create a Workers AI binding named `AI` for the Worker (Dashboard > Worker > Settings > Bindings > Workers AI). If deploying with Wrangler, add:

```toml
[ai]
binding = "AI"
```

Set these Worker variables (not secrets):
- `SUPABASE_URL`: Supabase project URL.
- `SUPABASE_ANON_KEY`: public anon key only; never service_role.
- `CLUB_API_URL`: exact authenticated club-api Edge Function URL.
- `ALLOWED_ORIGIN`: exact site origin.
- `AI_ENABLED`: exact string `true` to permit requests; otherwise fail-closed.

No external model API key, paid API account, or provider URL is required.

The Worker validates the Supabase access token, checks the management-controlled shared switch and member role, and only then calls the configured Cloudflare model. It does not trust a member ID from the browser.

## Text-only contract
POST JSON: `{"prompt":"Your question"}`. Any extra field (including image/file data) is rejected. Maximum prompt: 6,000 characters. Success: `{"answer":"...","charged":false,"persisted":false}`.

## Not implemented yet
No point quota/charging, 10-free-answer counter, chat history, conversation persistence, durable rate limiting, moderation service, or admin statistics. These must be implemented server-side with atomic/idempotent transactions and abuse controls before public launch. No payment is enabled by this draft.

## Tests
Run from repository root: `node --test workers/sobi-ai/worker.test.mjs`. Tests are contract checks, not a full security audit. Do not deploy until the active club-api contract is verified, tests pass, privacy/security review is complete, and all existing login, booking, points, Telegram and admin flows pass regression tests.
