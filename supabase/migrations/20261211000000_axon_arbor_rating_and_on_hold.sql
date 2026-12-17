-- Axon Arbor, Richa's 10 Dec demo feedback. Additive.
-- 1. Axon Arbor rates each consultant out of 5. Only well-rated consultants are
--    suggested to companies (see MIN_RATING in src/lib/requests/match.ts).
-- 2. A request can be put on hold.
-- 3. Every company's account manager is Richa for now.

alter table public.axon_arbor_consultant_profiles
  add column if not exists rating numeric(2,1) check (rating between 1 and 5);

alter table public.axon_arbor_requests drop constraint if exists axon_arbor_requests_status_check;
alter table public.axon_arbor_requests add constraint axon_arbor_requests_status_check
  check (status in ('new', 'sourcing', 'in_progress', 'on_hold', 'recommended', 'meeting', 'closed', 'cancelled'));

update public.axon_arbor_company_profiles set account_manager = 'Richa Singh' where account_manager is null;
