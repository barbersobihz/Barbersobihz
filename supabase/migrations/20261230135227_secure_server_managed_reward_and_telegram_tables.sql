-- Server-managed tables: never expose direct CRUD to browser roles.
-- Telegram Edge Functions use the service role; no client policies are created.
begin;

alter table public.club_reward_redemptions enable row level security;
alter table public.telegram_bot_sessions enable row level security;

revoke all on table public.club_reward_redemptions from anon, authenticated, public;
revoke all on table public.telegram_bot_sessions from anon, authenticated, public;

commit;
