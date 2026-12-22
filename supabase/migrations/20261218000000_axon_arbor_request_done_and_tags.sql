-- Axon Arbor, Richa's 18 Dec feedback on request statuses. Additive.
-- 1. A final "Done" status: decision taken, dates fixed, contract closed, and the
--    company and consultant are in touch.
-- 2. The team's own tags on a request (e.g. "Awaiting PO", "Follow up Monday"),
--    chosen from a list the team adds to and removes from. Never shown to companies.

alter table public.axon_arbor_requests drop constraint if exists axon_arbor_requests_status_check;
alter table public.axon_arbor_requests add constraint axon_arbor_requests_status_check
  check (status in ('new', 'sourcing', 'in_progress', 'on_hold', 'recommended', 'meeting', 'done', 'closed', 'cancelled'));

alter table public.axon_arbor_requests
  add column if not exists tags text[] not null default '{}';

create table if not exists public.axon_arbor_request_tags (
  name text primary key check (char_length(name) between 1 and 40),
  created_at timestamptz not null default now()
);
comment on table public.axon_arbor_request_tags is
  'Tags the Axon Arbor team uses on requests. Admin only: RLS on with no policies, read with the secret key.';
alter table public.axon_arbor_request_tags enable row level security;
