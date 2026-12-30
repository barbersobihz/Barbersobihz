-- Remove implicit PUBLIC/anon execution from privileged award RPCs.
-- Authenticated calls remain available because both functions perform
-- their own authorization checks; service_role remains available for server jobs.
begin;

revoke execute on function public.club_admin_award_monthly_top3(date) from public, anon;
grant execute on function public.club_admin_award_monthly_top3(date) to authenticated, service_role;

revoke execute on function public.club_redeem_monthly_award(bigint) from public, anon;
grant execute on function public.club_redeem_monthly_award(bigint) to authenticated, service_role;

commit;
