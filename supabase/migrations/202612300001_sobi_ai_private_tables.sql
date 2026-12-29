-- SOBI AI security preparation
-- Review only: do NOT apply to production until current bot and reward flows
-- have been regression-tested. These tables have no direct SELECT/INSERT/UPDATE/
-- DELETE grants for anon/authenticated in the inspected project. service_role
-- and postgres retain their existing privileges.

begin;

alter table public.club_reward_redemptions enable row level security;
alter table public.telegram_bot_sessions enable row level security;

-- Remove residual client privileges (including TRUNCATE/REFERENCES/TRIGGER).
-- Server-side service_role and postgres grants are intentionally untouched.
revoke all on table public.club_reward_redemptions from anon, authenticated, public;
revoke all on table public.telegram_bot_sessions from anon, authenticated, public;

-- No client policies are created: these tables are server-managed only.
-- Existing SECURITY DEFINER functions must be reviewed individually for
-- authorization and must be the only intended access path for client actions.

commit;
