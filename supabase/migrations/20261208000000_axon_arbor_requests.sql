-- Axon Arbor Phase 3: a company's request for a coach or facilitator, the
-- platform's suggested top 3 (anonymised to the company), and Axon Arbor's
-- handling of it. Additive. Server-only: RLS on, no policies.

create table if not exists public.axon_arbor_requests (
  id uuid primary key default gen_random_uuid(),
  company_account_id uuid not null references public.axon_arbor_accounts (id) on delete cascade,
  expertise text not null check (char_length(expertise) between 1 and 80),
  topic text not null check (char_length(topic) between 1 and 160),
  details text check (details is null or char_length(details) <= 1500),
  delivery_mode text check (delivery_mode is null or delivery_mode in ('In person', 'Online', 'Both')),
  city text check (city is null or char_length(city) <= 80),
  preferred_dates text check (preferred_dates is null or char_length(preferred_dates) <= 120),
  participants text check (participants is null or char_length(participants) <= 40),
  seniority text check (seniority is null or char_length(seniority) <= 200),
  language text check (language is null or char_length(language) <= 60),
  budget_band text check (budget_band is null or char_length(budget_band) <= 60),
  -- [{ consultant_id, score, reason }], best first, worked out when the request is posted
  matches jsonb not null default '[]'::jsonb check (jsonb_typeof(matches) = 'array'),
  status text not null default 'new'
    check (status in ('new', 'sourcing', 'in_progress', 'recommended', 'meeting', 'closed', 'cancelled')),
  -- consultants the company marked "I'd like to know more"
  interested_consultant_ids uuid[] not null default '{}',
  recommended_consultant_id uuid references public.axon_arbor_accounts (id) on delete set null,
  note_to_company text check (note_to_company is null or char_length(note_to_company) <= 1000),
  admin_note text check (admin_note is null or char_length(admin_note) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.axon_arbor_requests is
  'Company requests for a coach or facilitator with the suggested top 3. Companies only ever see consultants anonymised. Server-only (no RLS policies).';
create index if not exists axon_arbor_requests_company_idx on public.axon_arbor_requests (company_account_id, created_at desc);
create index if not exists axon_arbor_requests_status_idx on public.axon_arbor_requests (status, created_at desc);
alter table public.axon_arbor_requests enable row level security;
