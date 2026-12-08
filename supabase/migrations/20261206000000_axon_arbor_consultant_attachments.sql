-- Axon Arbor Phase 2 (Richa's 4 Dec review): consultants attach a CV,
-- certificates, samples of work and client testimonials. Additive; existing
-- rows are unaffected.
--
-- attachments: [{ id, kind, name, path?, url?, added_at }]
--   kind: 'cv' | 'certificate' | 'work_sample' | 'testimonial'
--   path: a file in the private bucket below; url: a link the consultant pasted.

alter table public.axon_arbor_consultant_profiles
  add column if not exists attachments jsonb not null default '[]'::jsonb
  check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 40);

-- Private bucket: no public read and no policies, so files are only reachable
-- through short-lived signed URLs issued by the server (the consultant
-- uploading, or an admin viewing).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'axon-arbor-consultant-files', 'axon-arbor-consultant-files', false, 10485760,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/png', 'image/jpeg', 'image/webp'
  ]
)
on conflict (id) do nothing;
