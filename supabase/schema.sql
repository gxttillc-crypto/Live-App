-- Live-App database. Paste this whole file into Supabase > SQL Editor and run it once.
-- It is safe to run again: everything is "create if not exists" or "create or replace".

-- ---------- tables ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 24),
  birthdate date not null,
  bio text not null default '' check (char_length(bio) <= 300),
  gender text not null default '' check (char_length(gender) <= 20),
  looking_for text not null default '' check (char_length(looking_for) <= 40),
  city text not null default '' check (char_length(city) <= 40),
  photo_url text not null default '' check (char_length(photo_url) <= 400),
  open_to_dates boolean not null default true,
  is_admin boolean not null default false,
  banned boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.wallets (
  user_id uuid primary key references public.profiles on delete cascade,
  diamonds bigint not null default 0 check (diamonds >= 0),   -- what they can spend
  earned bigint not null default 0 check (earned >= 0)        -- streamer's 80% share, for cash-out later
);

create table if not exists public.gifts (
  key text primary key,
  name text not null,
  cost int not null check (cost > 0)
);
insert into public.gifts (key, name, cost) values
  ('rose', 'Rose', 10),
  ('beat', 'Heartbeat', 25),
  ('kiss', 'Kiss', 50),
  ('star', 'Shooting star', 100),
  ('heart', 'Pulse Heart', 100),
  ('gem', 'Diamond drop', 250),
  ('mini', 'Mini dragon', 2500),
  ('leopard', 'Black leopard', 5000),
  ('hatch', 'Dragon hatch', 10000),
  ('ice', 'Ice dragon', 15000),
  ('snow', 'Snow dragon', 200000)
on conflict (key) do update set name = excluded.name, cost = excluded.cost;

create table if not exists public.streams (
  room text primary key,
  host_id uuid not null references public.profiles on delete cascade,
  title text not null default '',
  started_at timestamptz not null default now()
);

create table if not exists public.gift_events (
  id bigint generated always as identity primary key,
  from_id uuid not null references public.profiles on delete cascade,
  to_id uuid not null references public.profiles on delete cascade,
  room text not null,
  gift_key text not null references public.gifts,
  cost int not null,
  streamer_share int not null,
  created_at timestamptz not null default now()
);
create index if not exists gift_events_to_time on public.gift_events (to_id, created_at);
create index if not exists gift_events_from_time on public.gift_events (from_id, created_at);

create table if not exists public.likes (
  from_id uuid not null references public.profiles on delete cascade,
  to_id uuid not null references public.profiles on delete cascade,
  liked boolean not null,
  created_at timestamptz not null default now(),
  primary key (from_id, to_id),
  check (from_id <> to_id)
);
create index if not exists likes_to on public.likes (to_id) where liked;

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  a uuid not null references public.profiles on delete cascade,
  b uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  unique (a, b),
  check (a < b)
);

create table if not exists public.messages (
  id bigint generated always as identity primary key,
  match_id uuid not null references public.matches on delete cascade,
  sender uuid not null references public.profiles on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists messages_match_time on public.messages (match_id, created_at);

create table if not exists public.blocks (
  blocker uuid not null references public.profiles on delete cascade,
  blocked uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked)
);

create table if not exists public.follows (
  follower uuid not null references public.profiles on delete cascade,
  followed uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower, followed)
);

create table if not exists public.reports (
  id bigint generated always as identity primary key,
  reporter uuid not null references public.profiles on delete cascade,
  target_id uuid references public.profiles on delete cascade,
  room text not null default '',
  reason text not null check (char_length(reason) between 1 and 500),
  status text not null default 'open',
  created_at timestamptz not null default now()
);

-- ---------- who can see and change what ----------
alter table public.profiles enable row level security;
alter table public.wallets enable row level security;
alter table public.gifts enable row level security;
alter table public.streams enable row level security;
alter table public.gift_events enable row level security;
alter table public.likes enable row level security;
alter table public.matches enable row level security;
alter table public.messages enable row level security;
alter table public.blocks enable row level security;
alter table public.follows enable row level security;
alter table public.reports enable row level security;

-- Profiles: signed-in people can read the public columns (never the birthdate), and edit only their own basics.
revoke all on public.profiles from anon, authenticated;
grant select (id, display_name, bio, gender, looking_for, city, photo_url, open_to_dates, created_at) on public.profiles to authenticated;
grant update (display_name, bio, gender, looking_for, city, photo_url, open_to_dates) on public.profiles to authenticated;
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated using (not banned or id = auth.uid());
drop policy if exists profiles_edit_own on public.profiles;
create policy profiles_edit_own on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Wallets: read your own. Only the server changes balances.
revoke all on public.wallets from anon, authenticated;
grant select on public.wallets to authenticated;
drop policy if exists wallets_own on public.wallets;
create policy wallets_own on public.wallets for select to authenticated using (user_id = auth.uid());

revoke all on public.gifts from anon, authenticated;
grant select on public.gifts to anon, authenticated;
drop policy if exists gifts_read on public.gifts;
create policy gifts_read on public.gifts for select using (true);

-- Streams and gift history: server only (leaderboards come from a function below).
revoke all on public.streams, public.gift_events from anon, authenticated;

revoke all on public.likes from anon, authenticated;
grant select on public.likes to authenticated;
drop policy if exists likes_own on public.likes;
create policy likes_own on public.likes for select to authenticated using (from_id = auth.uid());

revoke all on public.matches from anon, authenticated;
grant select on public.matches to authenticated;
drop policy if exists matches_mine on public.matches;
create policy matches_mine on public.matches for select to authenticated using (auth.uid() in (a, b));

revoke all on public.messages from anon, authenticated;
grant select, insert on public.messages to authenticated;
drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages for select to authenticated
  using (exists (select 1 from public.matches m where m.id = match_id and auth.uid() in (m.a, m.b)));
drop policy if exists messages_send on public.messages;
create policy messages_send on public.messages for insert to authenticated
  with check (sender = auth.uid() and exists (select 1 from public.matches m where m.id = match_id and auth.uid() in (m.a, m.b)));

revoke all on public.blocks, public.follows, public.reports from anon, authenticated;
grant select, insert, delete on public.blocks, public.follows to authenticated;
grant insert on public.reports to authenticated;
drop policy if exists blocks_own on public.blocks;
create policy blocks_own on public.blocks for all to authenticated using (blocker = auth.uid()) with check (blocker = auth.uid());
drop policy if exists follows_own on public.follows;
create policy follows_own on public.follows for all to authenticated using (follower = auth.uid()) with check (follower = auth.uid());
drop policy if exists reports_send on public.reports;
create policy reports_send on public.reports for insert to authenticated with check (reporter = auth.uid());

-- ---------- sign-up: make the profile and wallet, and refuse anyone under 18 ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  bd date;
  nm text;
begin
  begin
    bd := (new.raw_user_meta_data->>'birthdate')::date;
  exception when others then
    raise exception 'A valid birthday is required';
  end;
  if bd is null then raise exception 'A valid birthday is required'; end if;
  if bd > (current_date - interval '18 years') then raise exception 'You must be 18 or older to join'; end if;
  nm := btrim(coalesce(new.raw_user_meta_data->>'display_name', ''));
  if char_length(nm) < 2 then nm := 'Member'; end if;
  insert into public.profiles (id, display_name, birthdate) values (new.id, left(nm, 24), bd);
  -- TEST MODE: every new account starts with 1,000,000 free diamonds. Set this to 0 before real launch.
  insert into public.wallets (user_id, diamonds) values (new.id, 1000000);
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- functions the app calls ----------
create or replace function public.my_profile() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('id', p.id, 'display_name', p.display_name, 'bio', p.bio, 'gender', p.gender,
    'looking_for', p.looking_for, 'city', p.city, 'photo_url', p.photo_url, 'open_to_dates', p.open_to_dates,
    'is_admin', p.is_admin, 'banned', p.banned, 'age', extract(year from age(p.birthdate))::int,
    'diamonds', w.diamonds, 'earned', w.earned)
  from profiles p left join wallets w on w.user_id = p.id where p.id = auth.uid();
$$;

-- People to swipe on: not me, not banned, not blocked either way, not already swiped.
create or replace function public.deck(n int default 20)
returns table (id uuid, display_name text, age int, bio text, city text, gender text, looking_for text, photo_url text)
language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, extract(year from age(p.birthdate))::int, p.bio, p.city, p.gender, p.looking_for, p.photo_url
  from profiles p
  where p.id <> auth.uid() and not p.banned and p.open_to_dates
    and not exists (select 1 from likes l where l.from_id = auth.uid() and l.to_id = p.id)
    and not exists (select 1 from blocks b where (b.blocker = auth.uid() and b.blocked = p.id) or (b.blocker = p.id and b.blocked = auth.uid()))
  order by (exists (select 1 from likes l2 where l2.from_id = p.id and l2.to_id = auth.uid() and l2.liked)) desc, random()
  limit least(greatest(n, 1), 50);
$$;

-- Like or pass. Returns true when it is a match.
create or replace function public.swipe(target uuid, is_like boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or target is null or me = target then raise exception 'Not allowed'; end if;
  if not exists (select 1 from profiles where id = target and not banned) then raise exception 'Profile not found'; end if;
  insert into likes (from_id, to_id, liked) values (me, target, is_like)
    on conflict (from_id, to_id) do update set liked = excluded.liked, created_at = now();
  if is_like and exists (select 1 from likes where from_id = target and to_id = me and liked) then
    insert into matches (a, b) values (least(me, target), greatest(me, target)) on conflict do nothing;
    return true;
  end if;
  return false;
end $$;

-- Take back the last swipe (only if it did not become a match).
create or replace function public.undo_swipe() returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t uuid;
begin
  select to_id into t from likes where from_id = me order by created_at desc limit 1;
  if t is null then return null; end if;
  if exists (select 1 from matches where a = least(me, t) and b = greatest(me, t)) then return null; end if;
  delete from likes where from_id = me and to_id = t;
  return t;
end $$;

create or replace function public.my_matches()
returns table (match_id uuid, other_id uuid, display_name text, photo_url text, last_body text, last_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.id, p.id, p.display_name, p.photo_url,
    (select body from messages x where x.match_id = m.id order by x.created_at desc limit 1),
    coalesce((select created_at from messages x where x.match_id = m.id order by x.created_at desc limit 1), m.created_at)
  from matches m join profiles p on p.id = case when m.a = auth.uid() then m.b else m.a end
  where auth.uid() in (m.a, m.b) and not p.banned
    and not exists (select 1 from blocks b where (b.blocker = auth.uid() and b.blocked = p.id) or (b.blocker = p.id and b.blocked = auth.uid()))
  order by 6 desc;
$$;

-- People who liked me and I have not answered yet.
create or replace function public.likes_me()
returns table (id uuid, display_name text, age int, photo_url text, city text)
language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, extract(year from age(p.birthdate))::int, p.photo_url, p.city
  from likes l join profiles p on p.id = l.from_id
  where l.to_id = auth.uid() and l.liked and not p.banned
    and not exists (select 1 from likes mine where mine.from_id = auth.uid() and mine.to_id = p.id)
    and not exists (select 1 from blocks b where (b.blocker = auth.uid() and b.blocked = p.id) or (b.blocker = p.id and b.blocked = auth.uid()))
  order by l.created_at desc limit 100;
$$;

-- Leaderboards. period: 'day' | 'week' | 'all'. kind: 'earned' (streamers) | 'gifted' (gifters).
-- Day and week reset at midnight / Monday in US Central time.
create or replace function public.leaderboard(p_period text, p_kind text)
returns table (user_id uuid, display_name text, photo_url text, total bigint)
language sql stable security definer set search_path = public as $$
  with since as (
    select case p_period
      when 'day' then date_trunc('day', now() at time zone 'America/Chicago') at time zone 'America/Chicago'
      when 'week' then date_trunc('week', now() at time zone 'America/Chicago') at time zone 'America/Chicago'
      else '-infinity'::timestamptz end as t
  )
  select p.id, p.display_name, p.photo_url, sum(g.cost)::bigint
  from gift_events g, since s, profiles p
  where g.created_at >= s.t and p.id = case when p_kind = 'gifted' then g.from_id else g.to_id end and not p.banned
  group by p.id, p.display_name, p.photo_url
  order by 4 desc limit 50;
$$;

-- Record book: the all-time bests.
create or replace function public.records() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'biggest_gift', (select json_build_object('name', p.display_name, 'to', t.display_name, 'gift', gi.name, 'total', g.cost)
       from gift_events g join profiles p on p.id = g.from_id join profiles t on t.id = g.to_id join gifts gi on gi.key = g.gift_key
       order by g.cost desc, g.created_at limit 1),
    'best_day', (select json_build_object('name', p.display_name, 'total', x.total, 'day', x.d)
       from (select to_id, (created_at at time zone 'America/Chicago')::date d, sum(cost) total from gift_events group by 1, 2 order by 3 desc limit 1) x
       join profiles p on p.id = x.to_id),
    'top_earner', (select json_build_object('name', p.display_name, 'total', x.total)
       from (select to_id, sum(cost) total from gift_events group by 1 order by 2 desc limit 1) x join profiles p on p.id = x.to_id),
    'top_gifter', (select json_build_object('name', p.display_name, 'total', x.total)
       from (select from_id, sum(cost) total from gift_events group by 1 order by 2 desc limit 1) x join profiles p on p.id = x.from_id),
    'most_gifts', (select json_build_object('name', p.display_name, 'total', x.n)
       from (select to_id, count(*) n from gift_events group by 1 order by 2 desc limit 1) x join profiles p on p.id = x.to_id)
  );
$$;

-- Sending a gift: takes the diamonds, credits the streamer 80%, and records it. Server only.
create or replace function public.send_gift(p_from uuid, p_room text, p_gift text) returns json
language plpgsql security definer set search_path = public as $$
declare
  g gifts%rowtype;
  host uuid;
  left_over bigint;
  share int;
begin
  select * into g from gifts where key = p_gift;
  if not found then raise exception 'Unknown gift'; end if;
  select host_id into host from streams where room = p_room;
  if host is null then raise exception 'Stream not found'; end if;
  if host = p_from then raise exception 'You cannot gift yourself'; end if;
  if exists (select 1 from profiles where id = p_from and banned) then raise exception 'Account suspended'; end if;
  update wallets set diamonds = diamonds - g.cost where user_id = p_from and diamonds >= g.cost returning diamonds into left_over;
  if not found then raise exception 'Not enough diamonds'; end if;
  share := (g.cost * 80) / 100;
  update wallets set earned = earned + share where user_id = host;
  insert into gift_events (from_id, to_id, room, gift_key, cost, streamer_share) values (p_from, host, p_room, g.key, g.cost, share);
  return json_build_object('balance', left_over, 'cost', g.cost, 'gift', g.key, 'name', g.name,
    'from', (select display_name from profiles where id = p_from));
end $$;

revoke all on function public.send_gift(uuid, text, text) from public, anon, authenticated;
grant execute on function public.send_gift(uuid, text, text) to service_role;
revoke all on function public.my_profile(), public.deck(int), public.swipe(uuid, boolean), public.undo_swipe(),
  public.my_matches(), public.likes_me(), public.leaderboard(text, text), public.records() from public, anon;
grant execute on function public.my_profile(), public.deck(int), public.swipe(uuid, boolean), public.undo_swipe(),
  public.my_matches(), public.likes_me(), public.leaderboard(text, text), public.records() to authenticated;

-- ---------- live chat updates between matches ----------
do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- ---------- profile photos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists avatars_upload_own on storage.objects;
create policy avatars_upload_own on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists avatars_update_own on storage.objects;
create policy avatars_update_own on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
