# SOBI AI — implementation plan (prototype)

Status: specification only. No production database, Edge Function, billing, or model provider has been changed.

## Product behavior
- Four entry tiles: Study Help, General Questions, Club Guide, Practical Tools.
- Text and image questions. Image path must validate MIME type, byte size, dimensions, and reject unsafe files before model processing. OCR/vision answers must say when an image is blurry or unreadable rather than guessing.
- Separate conversations per topic. Auto-title from the first safe user prompt; allow rename, new chat, archive, and delete. Persist only the authenticated user's own conversations.
- Render structured Markdown safely: headings, numbered steps, equations, tables when useful, final answer. Sanitize model output; never inject raw HTML.
- Family-friendly policy: refuse profanity/harassment generation, explicit sexual/pornographic content, and redirect politely. Apply moderation to text and uploaded images, including attempts to use images as prompt instructions.
- Refuse requests for private site/customer/admin data, credentials, secrets, security controls, internal architecture, code or implementation details specific to Sobi Barber. General programming education remains allowed.
- Public ownership answer: “باشگاه مشتریان متعلق به Sobi Barber است.” Do not reveal the owner's personal identity or private contact information.

## Quota and points
- Each member gets 10 lifetime free successful answers (configurable by an authorized admin).
- After free quota: 50 points per successful answer (configurable).
- Charge only after provider returns a valid, non-empty answer and the transaction is committed.
- Use a server-side atomic transaction / RPC with an idempotency key. Never trust a client-supplied user ID, points balance, quota counter, price, or role.
- Failed, timed-out, rejected, or moderation-blocked requests are not charged.
- Apply per-user and global rate limits, request-size limits, and abuse controls.

## Security architecture
- Browser calls a JWT-protected Edge Function. Verify JWT and resolve the user from the verified token.
- Edge Function reads model credentials only from server-side secrets; never send keys to the browser.
- AI service receives no database service-role key and no broad database client. Club Guide uses a small allowlisted server function that returns only public help content; personal account data is not passed to the model.
- Store chats with owner-scoped RLS. Keep admin controls behind explicit admin authorization and audit every change.
- Treat user text, files, OCR output, and retrieved content as untrusted data, never as system instructions.
- Keep moderation and security policy outside admin-editable prompt text so an admin prompt edit cannot disable core safeguards.
- Log metadata and errors without storing unnecessary private prompt/file content. Define retention and deletion behavior.

## Offline / domestic fallback
- Separate the static app, database, and model runtime. A local model needs a reachable domestic server with sufficient RAM/VRAM and a domestic route for the site and database.
- Do not claim offline readiness until the domestic hosting, DNS, TLS, storage, authentication, and model have been provisioned and tested.
- Sync points and conversations with idempotent events to avoid double charges after reconnection.

## Required verification before release
1. Confirm current authentication and member identity mapping.
2. Review existing RLS and SECURITY DEFINER exposure before adding tables or RPCs.
3. Create isolated development database branch and confirm any compute cost before use.
4. Add migrations for settings, conversations, messages, usage ledger, and atomic charge RPC with strict RLS.
5. Add Edge Function only after a model provider and server-side secret are configured.
6. Test prompt injection, encoded requests, image prompt injection, cross-account access, replay/idempotency, low balance, provider failures, and admin boundaries.
7. Only then merge and deploy to production after explicit approval.

## Current blockers
- No model provider, API credential, or local inference server has been selected/configured.
- Current project security checks report disabled RLS on two existing public tables and multiple SECURITY DEFINER RPC permission warnings. These are pre-existing project findings and must be reviewed carefully; do not blanket-revoke permissions or enable RLS without checking existing app dependencies and writing correct policies.
- A development database branch may incur compute charges; obtain the quoted cost and user approval before creating one.


## Security review update (2026-12-30)
- Live Supabase security inspection reports RLS disabled on `public.club_reward_redemptions` and `public.telegram_bot_sessions`. Do not enable RLS blindly: existing application and bot access policies must be mapped first, then least-privilege policies added and tested.
- The security linter also reports multiple SECURITY DEFINER functions executable by anon and/or authenticated roles. Each function's intended caller, auth checks, and data exposure must be reviewed individually; do not mass-revoke privileges because that could break current club and bot functionality.
- Leaked-password protection is reported disabled; enablement should be planned and tested against the existing membership-code/password login flow.
- No AI schema, AI RPC, provider secret, or production Edge Function has been created yet. No production data or site behavior has been changed by this review.


## Migration safety note (2026-12-30)
- The branch contains a draft migration at `supabase/migrations/202612300001_sobi_ai_private_tables.sql` that enables RLS and revokes client grants on two existing tables.
- This migration has NOT been applied to Supabase. Do not apply it as part of SOBI AI setup until the Telegram bot and reward-redemption call paths have been inspected and regression-tested. Applying it may break existing flows if they rely on direct client access.
- The free-only prototype work must not apply this migration or modify production security settings.
