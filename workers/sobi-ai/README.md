# SOBI AI Worker adapter — draft only

**Not deployed. Not connected to the live website. No points are charged.**

This Worker is a small server-side adapter between the authenticated member browser and Gemini. It keeps the Gemini key out of GitHub and the browser. It verifies the Supabase session by calling Supabase Auth's `/auth/v1/user` endpoint and never trusts a client-supplied member ID.

## Required configuration

Set these only in a separate Cloudflare Worker test project:

- `SUPABASE_URL` — Supabase project URL.
- `SUPABASE_ANON_KEY` — existing public anon key (not the service-role key).
- `GEMINI_API_KEY` — secret created in Google AI Studio; never put it in source code, GitHub, or chat.
- `GEMINI_MODEL` — exact model identifier after confirming that the account has a genuinely free tier for it.
- `ALLOWED_ORIGIN` — exact origin of the site, without a trailing slash.
- `AI_ENABLED` — set to the exact string `true` to allow requests; any other value keeps the endpoint disabled (fail-closed).
- `CLUB_API_URL` — the exact Supabase `club-api` Edge Function URL. Before calling Gemini, the Worker sends the member's bearer token to the authenticated `load` action and requires `shared.sobiAiEnabled === true` and `is_admin === false`. Missing or unavailable shared settings block inference.

Do not add a payment method, enable pay-as-you-go, or create a paid plan. If free-tier eligibility or billing requirements are unclear, stop and do not deploy.

## Request contract

POST JSON:
```json
{
  "prompt": "Explain this question",
  "image": {
    "mimeType": "image/jpeg",
    "data": "BASE64_WITHOUT_DATA_URL_PREFIX"
  }
}
```

Image is optional. Allowed image MIME types: JPEG, PNG, WebP. Maximum decoded image size: 4 MiB. Text limit: 6,000 characters. The browser must send the existing Supabase access token in `Authorization: Bearer ...`.

Success returns `{ "answer": "...", "charged": false, "persisted": false }`.

## Explicit limitations

- No points/quota implementation, chat history, conversation persistence, database access, club-account lookup, dashboard-linked admin controls, durable rate limit, or moderation service.
- Prompt policy is defense-in-depth, not a guarantee. Production requires a separate moderation layer and abuse/rate controls.
- Client-supplied MIME types are not proof of actual file type. Before public release, add byte-signature validation and image decode/re-encode in a trusted environment.
- This draft has no automatic billing fallback and does not expose provider error bodies.
- Do not use this endpoint in production until independent security review, free-tier verification, abuse controls, privacy review, and regression testing are complete.

## Local smoke-test checklist

- [ ] Missing/expired Supabase token returns 401.
- [ ] Wrong Origin returns 403.
- [ ] GET returns 405.
- [ ] Invalid JSON / empty prompt / oversized prompt are rejected.
- [ ] Unsupported MIME / malformed base64 / oversized image are rejected.
- [ ] Gemini 429 returns a no-charge temporary-capacity error.
- [ ] Provider timeout / 5xx / empty answer returns an error and no charge.
- [ ] Successful text and image questions return a non-empty answer.
- [ ] Secrets do not appear in source, logs, browser requests, or responses.
- [ ] Confirm the Worker cannot access private club records or admin endpoints.

## Automated contract tests

The prototype includes dependency-free Node.js tests for the origin boundary, CORS preflight, server-side kill switch, Supabase session rejection, successful no-charge response, and provider quota exhaustion. Run them from the repository root with:

```sh
node --test workers/sobi-ai/worker.test.mjs
```

A GitHub Actions workflow is also included at `.github/workflows/sobi-ai-tests.yml`. GitHub only starts push-triggered workflows that exist on the repository's default branch, so this branch-only workflow will not run automatically until it is reviewed and merged to the default branch. No deployment step is defined.

These tests are contract checks, not a full security audit. They do not prove rate limiting, moderation, image byte-signature validation, provider free-tier eligibility, or production readiness.

## Live backend change status

A one-field patch was staged from the currently active Supabase `club-api` source into `supabase/functions/club-api/index.ts`: the authenticated member `safeShared` allowlist now includes `sobiAiEnabled: shared.sobiAiEnabled === true`. This source is staged in the prototype branch only; it has not been deployed to the active Supabase function. Do not deploy the function or the Worker until the existing booking, member login, Telegram, rewards, and admin flows have been regression-tested.
