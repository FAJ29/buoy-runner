-- Buoy Runner public leaderboard for Supabase. Paste the whole file into SQL Editor and press Run.
-- Safe to run again: it replaces the functions and keeps existing scores.
--
-- Players never touch the tables. Row level security is on with no policies, so the public key
-- can only call br_start, br_submit and br_top, and br_submit checks every score before saving it:
--   impossible in the game  -> refused
--   possible but suspicious -> put aside in br_held, off the board, until the owner decides
--   anything else           -> on the board
-- The game runs on the player's phone, so a careful cheat can still post a believable score.
-- See "For the owner" at the end of this file for how to approve and remove scores.

create table if not exists public.br_tickets (
  id uuid primary key default gen_random_uuid(),
  device text not null,
  board text not null,
  issued timestamptz not null default now()
);
create index if not exists br_tickets_device on public.br_tickets (device, issued);

create table if not exists public.br_scores (
  id bigint generated always as identity primary key,
  board text not null,          -- 'easy', 'w:2026-50:easy', 'd:2026-12-13'
  device text not null,
  name text not null,
  score integer not null,
  distance integer not null,
  coins integer not null,
  secs integer not null,
  created timestamptz not null default now(),
  unique (board, device)
);
create index if not exists br_scores_top on public.br_scores (board, score desc);

-- Scores that are not on the board: 'waiting' for a check, or 'removed' by the owner.
create table if not exists public.br_held (
  id bigint generated always as identity primary key,
  status text not null default 'waiting' check (status in ('waiting', 'removed')),
  why text not null,
  boards text[] not null,
  device text not null,
  name text not null,
  score integer not null,
  distance integer not null,
  coins integer not null,
  secs integer not null,
  created timestamptz not null default now()
);
create unique index if not exists br_held_waiting on public.br_held (device, (boards[1])) where status = 'waiting';   -- one a player and board: the best

-- When a score is put aside. One row. If a new version of the game pays more coins or points, or runs
-- faster, raise these here; running this file again does not reset them.
-- Real runs up to v66: 0.98 to 1.10 times the plain running distance, 0.29 to 0.40 coins and 9.8 to 12.6 points a metre.
create table if not exists public.br_limits (
  one boolean primary key default true check (one),
  dist_factor real not null default 1.3,      -- times the distance the speed curve gives in the same time...
  dist_extra integer not null default 200,    -- ...plus this many metres
  coins_per_m real not null default 0.6,
  coins_extra integer not null default 250,
  score_per_m real not null default 17,
  score_extra integer not null default 2000,
  over_top real not null default 1.5          -- times the best score on the board
);
insert into public.br_limits default values on conflict do nothing;

alter table public.br_tickets enable row level security;
alter table public.br_scores enable row level security;
alter table public.br_held enable row level security;
alter table public.br_limits enable row level security;
revoke all on public.br_tickets, public.br_scores, public.br_held, public.br_limits from anon, authenticated;

-- A run starts: hand out a ticket. p_board is 'endless' (since v38; 'easy', 'medium', 'hard' are the archived boards) or 'daily:YYYY-MM-DD'.
create or replace function public.br_start(p_device text, p_board text)
returns uuid language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if p_device is null or p_device !~ '^[A-Za-z0-9-]{16,40}$' then raise exception 'bad device'; end if;
  if p_board is null or p_board !~ '^(easy|medium|hard|endless|daily:\d{4}-\d{2}-\d{2})$' then raise exception 'bad board'; end if;
  if p_board like 'daily:%' and abs(substr(p_board, 7)::date - current_date) > 1 then raise exception 'bad day'; end if;
  delete from br_tickets where issued < now() - interval '6 hours';
  if (select count(*) from br_tickets where device = p_device and issued > now() - interval '1 hour') >= 120 then raise exception 'slow down'; end if;
  if (select count(*) from br_tickets where issued > now() - interval '1 minute') >= 600 then raise exception 'busy'; end if;
  insert into br_tickets (device, board) values (p_device, p_board) returning id into t;
  return t;
end $$;

-- Metres run in p_secs seconds without any boost. Same curve as speedAt() and DIFFICULTY.medium in src/config.js.
create or replace function public.br_base_distance(p_secs integer)
returns double precision language plpgsql immutable set search_path = public as $$
declare
  d double precision := 0;
  v double precision;
begin
  for i in 1..least(p_secs, 21600) loop
    v := 11 + 20 * (1 - exp(-d / 2000)) + 0.0014 * d;
    d := d + 11 + 20 * (1 - exp(-(d + v / 2) / 2000)) + 0.0014 * (d + v / 2);
  end loop;
  return d;
end $$;

-- Puts a run on its boards; each board keeps the device's best.
create or replace function public.br_save(p_boards text[], p_device text, p_name text, p_score integer, p_distance integer, p_coins integer, p_secs integer, p_created timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare b text;
begin
  foreach b in array p_boards loop
    insert into br_scores (board, device, name, score, distance, coins, secs, created)
    values (b, p_device, p_name, p_score, p_distance, p_coins, p_secs, p_created)
    on conflict (board, device) do update set
      name = excluded.name,
      distance = case when excluded.score > br_scores.score then excluded.distance else br_scores.distance end,
      coins = case when excluded.score > br_scores.score then excluded.coins else br_scores.coins end,
      secs = case when excluded.score > br_scores.score then excluded.secs else br_scores.secs end,
      created = case when excluded.score > br_scores.score then excluded.created else br_scores.created end,
      score = greatest(br_scores.score, excluded.score);
  end loop;
end $$;

-- A run ends: check the numbers against the ticket and what is possible in the game, then keep
-- the device's best score on each board. Returns the rank on the all-time (or daily) board, and
-- held = true if the run was put aside for a check.
create or replace function public.br_submit(p_ticket uuid, p_name text, p_score integer, p_distance integer, p_coins integer, p_secs integer)
returns json language plpgsql security definer set search_path = public as $$
declare
  tk br_tickets%rowtype;
  elapsed double precision;
  brds text[];
  main text;
  best integer;
  rnk bigint;
  cap bigint;
  base double precision;
  top integer;
  lim br_limits%rowtype;
  reason text;
begin
  delete from br_tickets where id = p_ticket returning * into tk;      -- a ticket works once
  if not found then raise exception 'no ticket'; end if;
  p_name := btrim(p_name);
  if p_name is null or p_name !~ '^[A-Za-z0-9 _-]{3,12}$' then raise exception 'bad name'; end if;
  if lower(replace(replace(replace(p_name, ' ', ''), '_', ''), '-', '')) ~ '(fuck|shit|cunt|nigg|fagg|bitch|dick|cock|pussy|rape|nazi|hitler|porn|penis|vagina|whore|slut|admin)' then raise exception 'bad name'; end if;
  if p_score is null or p_distance is null or p_coins is null or p_secs is null
     or p_score < 1 or p_distance < 1 or p_coins < 0 or p_secs < 3 then raise exception 'bad run'; end if;
  elapsed := extract(epoch from now() - tk.issued);
  if p_secs > elapsed + 5 then raise exception 'too fast'; end if;                 -- the run cannot be longer than the time since its ticket
  base := br_base_distance(p_secs + 1);                                            -- p_secs is rounded down
  if p_distance > base * 1.8 + 100 then raise exception 'too far'; end if;         -- a speed boost that never ends gives about 1.8
  if p_coins > p_distance + 150 * (1 + p_distance / 1700) + 60 then raise exception 'too rich'; end if;
  cap := p_distance::bigint * 10 + p_coins::bigint * 50 + p_secs::bigint * 210 + 5000 * (1 + p_distance / 1700) + 500;
  if p_score > cap then raise exception 'too high'; end if;

  if tk.board like 'daily:%' then
    main := 'd:' || substr(tk.board, 7);
    brds := array[main];
  else
    main := tk.board;
    brds := array[main, 'w:' || to_char(now(), 'IYYY-IW') || ':' || tk.board];
  end if;

  select * into lim from br_limits;
  select max(score) into top from br_scores where board = main;
  reason := concat_ws(', ',
    case when p_distance > base * lim.dist_factor + lim.dist_extra then 'far for the time' end,
    case when p_coins > p_distance * lim.coins_per_m + lim.coins_extra then 'many coins' end,
    case when p_score > p_distance * lim.score_per_m + lim.score_extra then 'many points for the distance' end,
    case when p_score > top * lim.over_top + lim.score_extra then 'far above the best score' end);
  if reason <> '' then
    insert into br_held (why, boards, device, name, score, distance, coins, secs)
    values (reason, brds, tk.device, p_name, p_score, p_distance, p_coins, p_secs)
    on conflict (device, (boards[1])) where status = 'waiting' do update set
      why = excluded.why, boards = excluded.boards, name = excluded.name, score = excluded.score, distance = excluded.distance,
      coins = excluded.coins, secs = excluded.secs, created = excluded.created
      where excluded.score > br_held.score;
    select score into best from br_scores where board = main and device = tk.device;
    select count(*) + 1 into rnk from br_scores where board = main and score > coalesce(best, 0);
    return json_build_object('rank', rnk, 'best', coalesce(best, p_score), 'held', true);
  end if;

  perform br_save(brds, tk.device, p_name, p_score, p_distance, p_coins, p_secs, now());
  update br_scores set name = p_name where device = tk.device and name <> p_name;   -- a new nickname shows everywhere
  select score into best from br_scores where board = main and device = tk.device;
  select count(*) + 1 into rnk from br_scores where board = main and score > best;
  return json_build_object('rank', rnk, 'best', best);
end $$;

-- Read a board. p_kind: 'all' | 'week' | 'daily'. p_key: the difficulty, or the date for daily.
create or replace function public.br_top(p_kind text, p_key text, p_device text default null, p_limit integer default 50)
returns json language plpgsql stable security definer set search_path = public as $$
declare
  b text;
  rows json;
  me json;
begin
  if p_kind = 'all' and p_key ~ '^(easy|medium|hard|endless)$' then b := p_key;
  elsif p_kind = 'week' and p_key ~ '^(easy|medium|hard|endless)$' then b := 'w:' || to_char(now(), 'IYYY-IW') || ':' || p_key;
  elsif p_kind = 'daily' and p_key ~ '^\d{4}-\d{2}-\d{2}$' then b := 'd:' || p_key;
  else raise exception 'bad board';
  end if;
  select coalesce(json_agg(r), '[]'::json) into rows from (
    select row_number() over (order by score desc, created) as rank, name, score, distance, (device = p_device) as me
    from br_scores where board = b order by score desc, created limit least(greatest(coalesce(p_limit, 50), 1), 100)
  ) r;
  if p_device is not null then
    select json_build_object('rank', (select count(*) + 1 from br_scores x where x.board = b and x.score > s.score), 'score', s.score, 'name', s.name)
    into me from br_scores s where s.board = b and s.device = p_device;
  end if;
  return json_build_object('rows', rows, 'me', me);
end $$;

-- For the owner: puts a held score on the board. Give the id from br_held.
create or replace function public.br_approve(p_id bigint)
returns text language plpgsql security definer set search_path = public as $$
declare h br_held%rowtype;
begin
  delete from br_held where id = p_id returning * into h;
  if not found then raise exception 'no held score %', p_id; end if;
  perform br_save(h.boards, h.device, h.name, h.score, h.distance, h.coins, h.secs, h.created);
  return h.name || ' ' || h.score || ' is on the board';
end $$;

-- For the owner: takes a player's score off the board. Give the id from br_scores. Nothing is lost:
-- the row moves to br_held, and br_approve puts it back.
create or replace function public.br_remove(p_id bigint, p_why text default 'removed by the owner')
returns text language plpgsql security definer set search_path = public as $$
declare s br_scores%rowtype;
begin
  delete from br_scores where id = p_id returning * into s;
  if not found then raise exception 'no score %', p_id; end if;
  insert into br_held (status, why, boards, device, name, score, distance, coins, secs, created)
  values ('removed', p_why, array[s.board], s.device, s.name, s.score, s.distance, s.coins, s.secs, s.created);
  return s.name || ' ' || s.score || ' is off the board';
end $$;

-- Supabase lets the public key call every new function unless that is taken away, so name every role.
revoke all on function public.br_base_distance(integer) from public, anon, authenticated;
revoke all on function public.br_save(text[], text, text, integer, integer, integer, integer, timestamptz) from public, anon, authenticated;
revoke all on function public.br_approve(bigint) from public, anon, authenticated;
revoke all on function public.br_remove(bigint, text) from public, anon, authenticated;
revoke all on function public.br_start(text, text) from public;
revoke all on function public.br_submit(uuid, text, integer, integer, integer, integer) from public;
revoke all on function public.br_top(text, text, text, integer) from public;
grant execute on function public.br_start(text, text) to anon, authenticated;
grant execute on function public.br_submit(uuid, text, integer, integer, integer, integer) to anon, authenticated;
grant execute on function public.br_top(text, text, text, integer) to anon, authenticated;

-- For the owner, in SQL Editor:
--   select * from br_held where status = 'waiting';               -- scores waiting for a check
--   select br_approve(12);                                        -- put held score 12 on the board
--   select id, board, name, score from br_scores order by score desc;
--   select br_remove(34);                                         -- take score 34 off the board
