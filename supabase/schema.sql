-- The Booth: live chat, profiles and "Ask Pat" callouts.
-- Paste this whole file into Supabase > SQL Editor > New query, and run it once.
-- Safe to run again: it only creates what is missing.

-- ---------- profiles ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  avatar_preset text not null default 'football',  -- one of the built-in 80s icons
  avatar_url text,                                  -- uploaded picture, if any
  color text not null default '#f4c542',            -- name color in chat
  role text not null default 'viewer' check (role in ('viewer', 'mod', 'admin')),
  banned_until timestamptz,
  accepted_rules_at timestamptz,
  created_at timestamptz not null default now(),
  constraint username_shape check (username ~ '^[A-Za-z0-9_]{3,20}$')
);
create unique index if not exists profiles_username_key on public.profiles (lower(username));

-- ---------- chat ----------
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  game_id text not null,                 -- ESPN event id; each game has its own room
  user_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 300),
  kind text not null default 'chat' check (kind in ('chat', 'callout')),
  hidden boolean not null default false, -- removed by a moderator
  created_at timestamptz not null default now()
);
create index if not exists messages_room on public.messages (game_id, created_at desc);

-- ---------- Ask Pat callouts ----------
-- Only the callout server (Edge Function, service role) writes here.
create table if not exists public.callouts (
  id bigint generated always as identity primary key,
  game_id text not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  message_id bigint references public.messages (id) on delete set null,
  body text not null check (char_length(body) between 1 and 160),
  status text not null default 'pending'
    check (status in ('pending', 'awaiting_payment', 'approved', 'rejected', 'aired')),
  reason text,                     -- why it was turned down, shown only to the sender
  pat_lines jsonb,                 -- [{who:'PAT', text:'...'}], written once so every viewer hears the same thing
  audio_url text,                  -- filled by the voice worker when studio voices are on
  amount_cents int not null default 0,
  payment_ref text,
  created_at timestamptz not null default now()
);
create index if not exists callouts_room on public.callouts (game_id, created_at desc);

-- ---------- reports ----------
create table if not exists public.reports (
  id bigint generated always as identity primary key,
  message_id bigint not null references public.messages (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (char_length(reason) <= 200),
  created_at timestamptz not null default now(),
  unique (message_id, reporter_id)
);

-- ---------- helpers ----------
create or replace function public.is_mod() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role in ('mod', 'admin'));
$$;

create or replace function public.can_chat() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles
    where id = auth.uid() and accepted_rules_at is not null
      and (banned_until is null or banned_until < now())
  );
$$;

-- Slow mode in the database too, so nobody can flood by skipping the page: 1 message / 2 s, 20 / minute.
create or replace function public.chat_slow_mode() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from messages where user_id = new.user_id and created_at > now() - interval '2 seconds') then
    raise exception 'slow mode: wait a moment';
  end if;
  if (select count(*) from messages where user_id = new.user_id and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'slow mode: too many messages';
  end if;
  return new;
end $$;
drop trigger if exists chat_slow_mode on public.messages;
create trigger chat_slow_mode before insert on public.messages for each row execute function public.chat_slow_mode();

-- Viewers can't change their own role or ban.
create or replace function public.protect_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod() and auth.role() <> 'service_role' then
    new.role := old.role;
    new.banned_until := old.banned_until;
  end if;
  return new;
end $$;
drop trigger if exists protect_profile on public.profiles;
create trigger protect_profile before update on public.profiles for each row execute function public.protect_profile();

-- ---------- row rules ----------
alter table public.profiles enable row level security;
alter table public.messages enable row level security;
alter table public.callouts enable row level security;
alter table public.reports enable row level security;

drop policy if exists "profiles are public" on public.profiles;
create policy "profiles are public" on public.profiles for select using (true);
drop policy if exists "make my profile" on public.profiles;
create policy "make my profile" on public.profiles for insert with check (id = auth.uid() and role = 'viewer' and banned_until is null);
drop policy if exists "edit my profile" on public.profiles;
create policy "edit my profile" on public.profiles for update using (id = auth.uid() or public.is_mod());

drop policy if exists "read chat" on public.messages;
create policy "read chat" on public.messages for select using (not hidden or public.is_mod() or user_id = auth.uid());
drop policy if exists "send chat" on public.messages;
create policy "send chat" on public.messages for insert with check (user_id = auth.uid() and kind = 'chat' and hidden = false and public.can_chat());
drop policy if exists "mods hide chat" on public.messages;
create policy "mods hide chat" on public.messages for update using (public.is_mod());

drop policy if exists "read callouts" on public.callouts;
create policy "read callouts" on public.callouts for select using (status in ('approved', 'aired') or user_id = auth.uid() or public.is_mod());
-- no insert/update policy: only the callout server (service role) writes callouts

drop policy if exists "file a report" on public.reports;
create policy "file a report" on public.reports for insert with check (reporter_id = auth.uid());
drop policy if exists "mods read reports" on public.reports;
create policy "mods read reports" on public.reports for select using (public.is_mod());

-- ---------- what the website's keys may touch (row rules above still apply) ----------
-- New Supabase projects don't expose tables automatically, so grant exactly what the site needs.
grant usage on schema public to anon, authenticated;
grant select on public.profiles, public.messages, public.callouts to anon, authenticated;
grant insert, update on public.profiles to authenticated;
grant insert, update on public.messages to authenticated;
grant insert, select on public.reports to authenticated;
grant execute on function public.is_mod(), public.can_chat() to anon, authenticated;

-- ---------- live updates ----------
do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.callouts;
exception when duplicate_object then null; end $$;

-- ---------- profile pictures ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "upload my avatar" on storage.objects;
create policy "upload my avatar" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "replace my avatar" on storage.objects;
create policy "replace my avatar" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "remove my avatar" on storage.objects;
create policy "remove my avatar" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_mod()));
