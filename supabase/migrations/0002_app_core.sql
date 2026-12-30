-- Steps 2 and 3: profiles, habits and squads.
-- Run this once in Supabase → SQL Editor, after 0001_push_test.sql.

-- ---------- Tables ----------

-- One row per person, made automatically when they first sign in.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '' check (char_length(name) <= 40),
  handle text unique check (handle ~ '^[a-z0-9._]{3,20}$'),
  color text not null default '#2442ff' check (color ~ '^#[0-9a-fA-F]{6}$'),
  oath text not null default '' check (char_length(oath) <= 80),
  tone text check (tone in ('gentle', 'brutal')),
  adult_at timestamptz,
  backup_me boolean not null default false,
  backup_help boolean not null default false,
  setup_done boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  area text not null check (area in ('fitness', 'sleep', 'diet', 'work', 'mind')),
  unit text not null check (char_length(unit) between 1 and 20),
  kind text not null check (kind in ('count', 'once', 'sleep', 'meal', 'weigh')),
  goal numeric not null check (goal > 0),
  step numeric not null default 1 check (step > 0),
  days smallint[] not null default '{0,1,2,3,4,5,6}',
  ramp jsonb,
  position smallint not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists habits_user on public.habits (user_id, position);

create table if not exists public.squads (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  captain_id uuid not null references public.profiles(id) on delete cascade,
  invite_code text not null unique default lower(substr(md5(gen_random_uuid()::text), 1, 10)),
  created_at timestamptz not null default now()
);

create table if not exists public.squad_members (
  squad_id uuid not null references public.squads(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (squad_id, user_id)
);
-- In the beta, a person is in one squad at a time.
create unique index if not exists one_squad_per_person on public.squad_members (user_id);

-- The notification test's phones can now belong to a signed-in person.
alter table public.push_subscriptions add column if not exists user_id uuid references public.profiles(id) on delete cascade;

-- ---------- A profile for every new sign-in ----------

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Who can see what ----------

alter table public.profiles enable row level security;
alter table public.habits enable row level security;
alter table public.squads enable row level security;
alter table public.squad_members enable row level security;

-- The squad the signed-in person is in, or null.
create or replace function public.my_squad_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select squad_id from public.squad_members where user_id = auth.uid()
$$;

drop policy if exists "read own profile and squadmates" on public.profiles;
create policy "read own profile and squadmates" on public.profiles for select to authenticated
  using (id = auth.uid() or id in (select user_id from public.squad_members where squad_id = public.my_squad_id()));

drop policy if exists "update own profile" on public.profiles;
create policy "update own profile" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "own habits" on public.habits;
create policy "own habits" on public.habits for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "members read their squad" on public.squads;
create policy "members read their squad" on public.squads for select to authenticated
  using (id = public.my_squad_id());

drop policy if exists "captain renames squad" on public.squads;
create policy "captain renames squad" on public.squads for update to authenticated
  using (captain_id = auth.uid()) with check (captain_id = auth.uid());

drop policy if exists "members read their squad's members" on public.squad_members;
create policy "members read their squad's members" on public.squad_members for select to authenticated
  using (squad_id = public.my_squad_id());

-- Starting and joining squads only happen through the functions below, which check the rules.

-- ---------- Squad functions ----------

create or replace function public.create_squad(p_name text) returns public.squads
language plpgsql security definer set search_path = '' as $$
declare s public.squads;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if char_length(trim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'Give the squad a name of up to 40 characters.'; end if;
  if exists (select 1 from public.squad_members where user_id = auth.uid()) then raise exception 'You are already in a squad. Leave it first.'; end if;
  insert into public.squads (name, captain_id) values (trim(p_name), auth.uid()) returning * into s;
  insert into public.squad_members (squad_id, user_id) values (s.id, auth.uid());
  return s;
end;
$$;

create or replace function public.join_squad(p_code text) returns public.squads
language plpgsql security definer set search_path = '' as $$
declare s public.squads; n int;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  -- Locking the squad row stops two people taking the last spot at the same moment.
  select * into s from public.squads where invite_code = lower(trim(p_code)) for update;
  if not found then raise exception 'That invite link does not work. Ask for a new one.'; end if;
  if exists (select 1 from public.squad_members where user_id = auth.uid() and squad_id = s.id) then return s; end if;
  if exists (select 1 from public.squad_members where user_id = auth.uid()) then raise exception 'You are already in a squad. Leave it first.'; end if;
  select count(*) into n from public.squad_members where squad_id = s.id;
  if n >= 5 then raise exception 'squad_full'; end if;
  insert into public.squad_members (squad_id, user_id) values (s.id, auth.uid());
  return s;
end;
$$;

create or replace function public.leave_squad() returns void
language plpgsql security definer set search_path = '' as $$
declare s public.squads; next_captain uuid;
begin
  select q.* into s from public.squads q join public.squad_members m on m.squad_id = q.id where m.user_id = auth.uid();
  if not found then return; end if;
  delete from public.squad_members where squad_id = s.id and user_id = auth.uid();
  if s.captain_id = auth.uid() then
    select user_id into next_captain from public.squad_members where squad_id = s.id order by joined_at limit 1;
    if next_captain is null then delete from public.squads where id = s.id;
    else update public.squads set captain_id = next_captain where id = s.id; end if;
  end if;
end;
$$;

create or replace function public.remove_member(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user = auth.uid() then raise exception 'Use Leave squad to leave.'; end if;
  delete from public.squad_members m using public.squads s
    where m.squad_id = s.id and s.captain_id = auth.uid() and m.user_id = p_user;
  if not found then raise exception 'Only the captain can remove people.'; end if;
end;
$$;

-- What someone opening an invite link sees before they sign in.
create or replace function public.squad_preview(p_code text)
returns table (squad_name text, captain_name text, members int)
language sql stable security definer set search_path = '' as $$
  select s.name, p.name, (select count(*)::int from public.squad_members m where m.squad_id = s.id)
  from public.squads s join public.profiles p on p.id = s.captain_id
  where s.invite_code = lower(trim(p_code))
$$;

create or replace function public.handle_taken(p_handle text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where handle = lower(trim(p_handle)) and id <> auth.uid())
$$;

revoke execute on function public.create_squad(text), public.join_squad(text), public.leave_squad(), public.remove_member(uuid), public.handle_taken(text), public.my_squad_id() from public, anon;
grant execute on function public.create_squad(text), public.join_squad(text), public.leave_squad(), public.remove_member(uuid), public.handle_taken(text), public.my_squad_id() to authenticated;
revoke execute on function public.squad_preview(text) from public;
grant execute on function public.squad_preview(text) to anon, authenticated;
