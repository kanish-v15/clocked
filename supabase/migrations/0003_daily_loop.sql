-- Steps 4 to 9: logging, posts, squads in play, Sarge, streaks and settings.
-- Run this once in Supabase → SQL Editor, after 0002_app_core.sql.

-- ---------- Profile additions ----------
alter table public.profiles
  add column if not exists tz text not null default 'Asia/Kolkata',
  add column if not exists streak int not null default 0,
  add column if not exists best int not null default 0,
  add column if not exists clocked_days int not null default 0,
  add column if not exists rank_days int not null default 0,
  add column if not exists rank smallint not null default 0,
  add column if not exists miss_run smallint not null default 0,
  add column if not exists comebacks int not null default 0,
  add column if not exists comeback_week int,
  add column if not exists at_risk jsonb,
  add column if not exists broken jsonb,
  add column if not exists last_rolled date,
  add column if not exists start_kg numeric,
  add column if not exists respect int not null default 0,
  add column if not exists share jsonb not null default '{"streak":true,"workouts":true,"sleep":true,"focus":false,"kilos":false,"meals":false}',
  add column if not exists morning_at smallint not null default 420 check (morning_at between 300 and 660),
  add column if not exists callout_at smallint not null default 1230 check (callout_at between 1080 and 1290),
  add column if not exists quiet_from smallint not null default 1380,
  add column if not exists quiet_to smallint not null default 390,
  add column if not exists pause_from date,
  add column if not exists pause_until date,
  add column if not exists pause_month int,
  add column if not exists back_from_pause date,
  add column if not exists gentle_day date,
  add column if not exists duels_won int not null default 0,
  add column if not exists early_count int not null default 0;

alter table public.squads
  add column if not exists health int not null default 100 check (health between 0 and 100),
  add column if not exists titles jsonb,
  add column if not exists owed jsonb not null default '[]';

-- ---------- One row per habit per day ----------
-- "day" is the person's own day, which ends at 4 am in their time zone.
create table if not exists public.habit_days (
  habit_id uuid not null references public.habits(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  value numeric not null default 0 check (value >= 0),
  done boolean not null default false,
  done_at timestamptz,
  note text check (char_length(note) <= 20),
  wake smallint,
  meals jsonb not null default '[]',
  min_goal numeric,
  edited boolean not null default false,
  posted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (habit_id, day)
);
create index if not exists habit_days_user_day on public.habit_days (user_id, day);

-- The verdict on each finished day, written at 4 am.
create table if not exists public.day_results (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  all_done boolean not null,
  pct smallint not null,
  comeback boolean not null default false,
  paused boolean not null default false,
  primary key (user_id, day)
);

-- ---------- Posts ----------
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  squad_id uuid references public.squads(id) on delete cascade,
  habit_id uuid references public.habits(id) on delete set null,
  day date,
  kind text not null check (kind in ('card', 'photo', 'debrief')),
  card jsonb,
  caption text check (char_length(caption) <= 220),
  photo_path text,
  debrief_id uuid,
  respect_count int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists posts_squad_time on public.posts (squad_id, created_at desc);
create index if not exists posts_user_time on public.posts (user_id, created_at desc);

create table if not exists public.respects (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  coach_of uuid references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 300),
  created_at timestamptz not null default now()
);

-- ---------- Squads in play ----------
create table if not exists public.challenges (
  id uuid primary key default gen_random_uuid(),
  squad_id uuid not null references public.squads(id) on delete cascade,
  type text not null check (type in ('reps', 'streak', 'kilos', 'custom')),
  habit_name text,
  unit text,
  title text not null,
  target numeric not null check (target > 0),
  length smallint not null check (length in (7, 30, 90)),
  start_day date not null,
  proof text not null default 'trust' check (proof in ('trust', 'photo')),
  stakes text not null default 'coffee' check (stakes in ('none', 'coffee', 'dare')),
  heat text not null default 'spicy' check (heat in ('mild', 'spicy', 'savage')),
  debrief_at smallint not null default 1320 check (debrief_at in (1260, 1320, 1380)),
  status text not null default 'on' check (status in ('on', 'ended')),
  ended jsonb,
  log jsonb not null default '{}',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists one_live_challenge on public.challenges (squad_id) where status = 'on';

create table if not exists public.duels (
  id uuid primary key default gen_random_uuid(),
  squad_id uuid not null references public.squads(id) on delete cascade,
  from_user uuid not null references public.profiles(id) on delete cascade,
  to_user uuid not null references public.profiles(id) on delete cascade,
  habit_name text not null,
  unit text not null,
  day date not null,
  status text not null default 'pending' check (status in ('pending', 'on', 'declined', 'done')),
  result jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.bounties (
  id uuid primary key default gen_random_uuid(),
  squad_id uuid not null references public.squads(id) on delete cascade,
  day date not null,
  habit_name text not null,
  unit text not null,
  n numeric not null,
  by_min smallint not null default 480,
  winner uuid references public.profiles(id) on delete set null,
  won_at timestamptz,
  unique (squad_id, day)
);

create table if not exists public.debriefs (
  id uuid primary key default gen_random_uuid(),
  squad_id uuid not null references public.squads(id) on delete cascade,
  day date not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  unique (squad_id, day)
);

-- ---------- Conversations ----------
-- thread is "sarge:<person>", "squad:<squad>" or "dm:<a>:<b>" with the two ids sorted.
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  thread text not null,
  sender uuid references public.profiles(id) on delete cascade,
  sender_kind text not null check (sender_kind in ('person', 'sarge', 'coach')),
  body text not null default '' check (char_length(body) <= 1200),
  card jsonb,
  created_at timestamptz not null default now()
);
create index if not exists messages_thread_time on public.messages (thread, created_at);

create table if not exists public.thread_reads (
  user_id uuid not null references public.profiles(id) on delete cascade,
  thread text not null,
  read_at timestamptz not null default now(),
  primary key (user_id, thread)
);

create table if not exists public.sarge_memory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) <= 120),
  created_at timestamptz not null default now()
);

create table if not exists public.nudges (
  from_user uuid not null references public.profiles(id) on delete cascade,
  to_user uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  by_sarge boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (from_user, to_user, day)
);

create table if not exists public.activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor uuid references public.profiles(id) on delete cascade,
  kind text not null,
  body text not null,
  post_id uuid references public.posts(id) on delete cascade,
  ref uuid,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists activity_user_time on public.activity (user_id, created_at desc);

-- Which timed messages went out, so the 15-minute timer never sends one twice.
create table if not exists public.sent_log (
  key text primary key,
  created_at timestamptz not null default now()
);

-- ---------- Helpers ----------
create or replace function public.in_my_squad(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.squad_members where user_id = p_user and squad_id = public.my_squad_id())
$$;

create or replace function public.thread_visible(p_thread text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when p_thread = 'sarge:' || auth.uid() then true
    when p_thread = 'squad:' || public.my_squad_id() then true
    when p_thread like 'dm:%' then position(auth.uid()::text in p_thread) > 0
      and public.in_my_squad(case when split_part(p_thread, ':', 2) = auth.uid()::text then split_part(p_thread, ':', 3) else split_part(p_thread, ':', 2) end::uuid)
    else false end
$$;

-- ---------- Who can see what ----------
alter table public.habit_days enable row level security;
alter table public.day_results enable row level security;
alter table public.posts enable row level security;
alter table public.respects enable row level security;
alter table public.comments enable row level security;
alter table public.challenges enable row level security;
alter table public.duels enable row level security;
alter table public.bounties enable row level security;
alter table public.debriefs enable row level security;
alter table public.messages enable row level security;
alter table public.thread_reads enable row level security;
alter table public.sarge_memory enable row level security;
alter table public.nudges enable row level security;
alter table public.activity enable row level security;
alter table public.sent_log enable row level security;

-- Logs and results are private. Squadmates only ever see the ring percentage, through squad_rings() below.
drop policy if exists "own habit days" on public.habit_days;
create policy "own habit days" on public.habit_days for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "own day results" on public.day_results;
create policy "own day results" on public.day_results for select to authenticated using (user_id = auth.uid());

drop policy if exists "see own and squad posts" on public.posts;
create policy "see own and squad posts" on public.posts for select to authenticated using (user_id = auth.uid() or squad_id = public.my_squad_id());
drop policy if exists "post as yourself" on public.posts;
create policy "post as yourself" on public.posts for insert to authenticated with check (user_id = auth.uid() and kind in ('card', 'photo') and (squad_id is null or squad_id = public.my_squad_id()));
drop policy if exists "delete own posts" on public.posts;
create policy "delete own posts" on public.posts for delete to authenticated using (user_id = auth.uid());

drop policy if exists "see respects on visible posts" on public.respects;
create policy "see respects on visible posts" on public.respects for select to authenticated using (exists (select 1 from public.posts p where p.id = post_id and (p.user_id = auth.uid() or p.squad_id = public.my_squad_id())));
drop policy if exists "respect as yourself" on public.respects;
create policy "respect as yourself" on public.respects for insert to authenticated with check (user_id = auth.uid() and exists (select 1 from public.posts p where p.id = post_id and (p.user_id = auth.uid() or p.squad_id = public.my_squad_id())));
drop policy if exists "take back own respect" on public.respects;
create policy "take back own respect" on public.respects for delete to authenticated using (user_id = auth.uid());

drop policy if exists "see comments on visible posts" on public.comments;
create policy "see comments on visible posts" on public.comments for select to authenticated using (exists (select 1 from public.posts p where p.id = post_id and (p.user_id = auth.uid() or p.squad_id = public.my_squad_id())));
drop policy if exists "comment as yourself" on public.comments;
create policy "comment as yourself" on public.comments for insert to authenticated with check (user_id = auth.uid() and coach_of is null and exists (select 1 from public.posts p where p.id = post_id and (p.user_id = auth.uid() or p.squad_id = public.my_squad_id())));

drop policy if exists "squad reads challenges" on public.challenges;
create policy "squad reads challenges" on public.challenges for select to authenticated using (squad_id = public.my_squad_id());
drop policy if exists "squad reads duels" on public.duels;
create policy "squad reads duels" on public.duels for select to authenticated using (squad_id = public.my_squad_id());
drop policy if exists "squad reads bounties" on public.bounties;
create policy "squad reads bounties" on public.bounties for select to authenticated using (squad_id = public.my_squad_id());
drop policy if exists "squad reads debriefs" on public.debriefs;
create policy "squad reads debriefs" on public.debriefs for select to authenticated using (squad_id = public.my_squad_id());

drop policy if exists "read visible threads" on public.messages;
create policy "read visible threads" on public.messages for select to authenticated using (public.thread_visible(thread));
drop policy if exists "write as yourself" on public.messages;
create policy "write as yourself" on public.messages for insert to authenticated with check (sender = auth.uid() and sender_kind = 'person' and card is null and public.thread_visible(thread));

drop policy if exists "own read marks" on public.thread_reads;
create policy "own read marks" on public.thread_reads for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "own memory" on public.sarge_memory;
create policy "own memory" on public.sarge_memory for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "see nudges you're in" on public.nudges;
create policy "see nudges you're in" on public.nudges for select to authenticated using (from_user = auth.uid() or to_user = auth.uid());
drop policy if exists "own activity" on public.activity;
create policy "own activity" on public.activity for select to authenticated using (user_id = auth.uid());
drop policy if exists "mark own activity read" on public.activity;
create policy "mark own activity read" on public.activity for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
-- sent_log has no policies: only the server's timer uses it.

-- ---------- Squad views that share only what's allowed ----------

-- Each squadmate's ring for their own today: done habits out of scheduled habits. No values, never weight.
create or replace function public.squad_rings()
returns table (user_id uuid, name text, handle text, color text, pct int, paused boolean, streak int, rank smallint)
language sql stable security definer set search_path = '' as $$
  with me as (select public.my_squad_id() as sid),
  people as (
    select p.*, ((now() at time zone p.tz) - interval '4 hours')::date as today
    from public.profiles p join public.squad_members m on m.user_id = p.id
    where m.squad_id = (select sid from me)
  )
  select pe.id, pe.name, pe.handle, pe.color,
    coalesce((
      select round(100.0 * count(*) filter (where hd.done) / nullif(count(*), 0))::int
      from public.habits h
      left join public.habit_days hd on hd.habit_id = h.id and hd.day = pe.today
      where h.user_id = pe.id and h.kind <> 'weigh'
        and (extract(isodow from pe.today)::int - 1) = any(h.days)
    ), 0),
    (pe.pause_from is not null and pe.today between pe.pause_from and pe.pause_until),
    case when (pe.share ->> 'streak')::boolean then pe.streak else null end,
    pe.rank
  from people pe
$$;

-- Each squadmate's number today on the squad's live challenge habit, for the Board.
-- It only answers for that one habit, and only for counted habits, so weight, sleep and meals never come back.
create or replace function public.squad_counts(p_habit text, p_unit text)
returns table (user_id uuid, value numeric)
language sql stable security definer set search_path = '' as $$
  select p.id, coalesce((
    select hd.value from public.habits h join public.habit_days hd on hd.habit_id = h.id
    where h.user_id = p.id and lower(h.name) = lower(p_habit) and h.unit = p_unit
      and h.kind in ('count', 'once')
      and hd.day = ((now() at time zone p.tz) - interval '4 hours')::date
    limit 1), 0)
  from public.profiles p join public.squad_members m on m.user_id = p.id
  where m.squad_id = public.my_squad_id()
    and exists (
      select 1 from public.challenges c
      where c.squad_id = public.my_squad_id() and c.status = 'on'
        and lower(c.habit_name) = lower(p_habit) and c.unit = p_unit
    )
$$;

revoke execute on function public.in_my_squad(uuid), public.thread_visible(text), public.squad_rings(), public.squad_counts(text, text) from public, anon;
grant execute on function public.in_my_squad(uuid), public.thread_visible(text), public.squad_rings(), public.squad_counts(text, text) to authenticated;

-- ---------- Photo proof storage ----------
-- Private. Files live under <person id>/..., and are deleted after 7 days by the timer.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('proof', 'proof', false, 1048576, array['image/jpeg', 'image/webp', 'image/png'])
on conflict (id) do nothing;

drop policy if exists "upload own proof" on storage.objects;
create policy "upload own proof" on storage.objects for insert to authenticated
  with check (bucket_id = 'proof' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "delete own proof" on storage.objects;
create policy "delete own proof" on storage.objects for delete to authenticated
  using (bucket_id = 'proof' and (storage.foldername(name))[1] = auth.uid()::text);

-- App notifications share the push log with the step 1 test.
alter table public.push_log drop constraint if exists push_log_kind_check;
alter table public.push_log add constraint push_log_kind_check check (kind in ('nightly', 'now', 'app'));

-- ---------- Saved posts ----------
create table if not exists public.saves (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.saves enable row level security;
drop policy if exists "own saves" on public.saves;
create policy "own saves" on public.saves for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- What each Claude call cost, so the $5 balance can be watched ----------
-- Only the server writes here. Check the total with: select round(sum(cost_usd), 4) from public.ai_calls;
create table if not exists public.ai_calls (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cost_usd numeric(10, 6) not null default 0,
  ok boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.ai_calls enable row level security;
