-- Spreads v2.0: Cloud Sync, Live Realtime & Public Read-Only Sharing
-- Safe to run multiple times in your Supabase SQL Editor.

-- 1. Boards table (metadata + JSON annotations + optional public share token)
create table if not exists public.boards (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Untitled desk',
  camera jsonb not null default '{"x":120,"y":120,"zoom":0.85}'::jsonb,
  content jsonb not null default '{"chapters":[],"pages":[],"strokes":[],"notes":[],"arrows":[],"shapes":[],"pdfs":[]}'::jsonb,
  is_public boolean not null default false,
  share_token text unique,
  created_at bigint not null,
  updated_at bigint not null
);

-- Upgrade existing v1.5 tables safely if columns are missing
alter table public.boards
  add column if not exists is_public boolean not null default false;
alter table public.boards
  add column if not exists share_token text unique;

create index if not exists boards_user_updated_idx
  on public.boards (user_id, updated_at desc);

create index if not exists boards_share_token_idx
  on public.boards (share_token)
  where is_public = true;

alter table public.boards enable row level security;
alter table public.boards replica identity full;

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.boards to authenticated;
grant select on table public.boards to anon;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'boards'
  ) then
    alter publication supabase_realtime add table public.boards;
  end if;
end $$;

drop policy if exists "Users can view own boards" on public.boards;
create policy "Users can view own boards"
  on public.boards for select
  using (auth.uid() = user_id);

drop policy if exists "Anyone can view shared public boards" on public.boards;
create policy "Anyone can view shared public boards"
  on public.boards for select
  using (is_public = true and share_token is not null);

drop policy if exists "Users can insert own boards" on public.boards;
create policy "Users can insert own boards"
  on public.boards for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own boards" on public.boards;
create policy "Users can update own boards"
  on public.boards for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own boards" on public.boards;
create policy "Users can delete own boards"
  on public.boards for delete
  using (auth.uid() = user_id);

-- 2. Private Storage bucket for textbook PDFs (<user_id>/<pdf_id>.pdf)
insert into storage.buckets (id, name, public)
values ('pdfs', 'pdfs', false)
on conflict (id) do nothing;

drop policy if exists "Users can read own PDFs" on storage.objects;
create policy "Users can read own PDFs"
  on storage.objects for select
  using (
    bucket_id = 'pdfs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Anyone can read PDFs of shared public boards" on storage.objects;
create policy "Anyone can read PDFs of shared public boards"
  on storage.objects for select
  using (
    bucket_id = 'pdfs'
    and exists (
      select 1
      from public.boards b
      where b.is_public = true
        and b.share_token is not null
        and b.user_id::text = (storage.foldername(name))[1]
        and (b.content->'pdfs') @> jsonb_build_array(
          jsonb_build_object('id', regexp_replace(storage.filename(name), '\.pdf$', ''))
        )
    )
  );

drop policy if exists "Users can upload own PDFs" on storage.objects;
create policy "Users can upload own PDFs"
  on storage.objects for insert
  with check (
    bucket_id = 'pdfs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users can update own PDFs" on storage.objects;
create policy "Users can update own PDFs"
  on storage.objects for update
  using (
    bucket_id = 'pdfs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users can delete own PDFs" on storage.objects;
create policy "Users can delete own PDFs"
  on storage.objects for delete
  using (
    bucket_id = 'pdfs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Refresh PostgREST schema cache immediately so new columns are visible
notify pgrst, 'reload schema';
