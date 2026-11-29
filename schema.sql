create extension if not exists pgcrypto;

create table if not exists public.drafts (
  id uuid primary key default gen_random_uuid(),
  owner_chat_id text not null,
  media_type text not null check (media_type in ('photo', 'text')),
  file_id text,
  caption text not null,
  status text not null default 'pending'
    check (status in ('pending', 'published', 'rejected')),
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  constraint photo_requires_file check (
    (media_type = 'photo' and file_id is not null) or
    (media_type = 'text' and file_id is null)
  )
);

create index if not exists drafts_owner_status_idx
  on public.drafts (owner_chat_id, status, created_at desc);

alter table public.drafts enable row level security;

-- The application uses the service-role key only on the server.
-- Never expose SUPABASE_SERVICE_ROLE_KEY in browser code or public repos.