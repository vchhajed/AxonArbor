-- Axon Arbor Phase 3: a company's request can ask for several areas of
-- expertise. Additive; `expertise` keeps the first one, so existing rows and
-- older code are unaffected.

alter table public.axon_arbor_requests
  add column if not exists expertise_list text[] not null default '{}'
  check (cardinality(expertise_list) <= 10);

update public.axon_arbor_requests set expertise_list = array[expertise] where cardinality(expertise_list) = 0;
