-- Buoy Runner public leaderboard for Supabase. Paste the whole file into SQL Editor and press Run.
-- Safe to run again: it replaces the functions and keeps existing scores.
--
-- Players never touch the tables. Row level security is on with no policies, so the public key
-- can only call the three functions at the bottom, and those check every score before saving it.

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

alter table public.br_tickets enable row level security;
alter table public.br_scores enable row level security;
revoke all on public.br_tickets, public.br_scores from anon, authenticated;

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

-- A run ends: check the numbers against the ticket and what is possible in the game, then keep
-- the device's best score on each board. Returns the rank on the all-time (or daily) board.
create or replace function public.br_submit(p_ticket uuid, p_name text, p_score integer, p_distance integer, p_coins integer, p_secs integer)
returns json language plpgsql security definer set search_path = public as $$
declare
  tk br_tickets%rowtype;
  elapsed double precision;
  boards text[];
  b text;
  main text;
  best integer;
  rnk bigint;
  cap bigint;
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
  if p_distance > p_secs * 62 + 50 then raise exception 'too far'; end if;         -- top speed with a boost is about 60 m/s
  if p_coins > p_distance + 150 * (1 + p_distance / 1700) + 60 then raise exception 'too rich'; end if;
  cap := p_distance::bigint * 10 + p_coins::bigint * 50 + p_secs::bigint * 210 + 5000 * (1 + p_distance / 1700) + 500;
  if p_score > cap then raise exception 'too high'; end if;

  if tk.board like 'daily:%' then
    main := 'd:' || substr(tk.board, 7);
    boards := array[main];
  else
    main := tk.board;
    boards := array[main, 'w:' || to_char(now(), 'IYYY-IW') || ':' || tk.board];
  end if;
  foreach b in array boards loop
    insert into br_scores (board, device, name, score, distance, coins, secs)
    values (b, tk.device, p_name, p_score, p_distance, p_coins, p_secs)
    on conflict (board, device) do update set
      name = excluded.name,
      distance = case when excluded.score > br_scores.score then excluded.distance else br_scores.distance end,
      coins = case when excluded.score > br_scores.score then excluded.coins else br_scores.coins end,
      secs = case when excluded.score > br_scores.score then excluded.secs else br_scores.secs end,
      created = case when excluded.score > br_scores.score then now() else br_scores.created end,
      score = greatest(br_scores.score, excluded.score);
  end loop;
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

revoke all on function public.br_start(text, text) from public;
revoke all on function public.br_submit(uuid, text, integer, integer, integer, integer) from public;
revoke all on function public.br_top(text, text, text, integer) from public;
grant execute on function public.br_start(text, text) to anon, authenticated;
grant execute on function public.br_submit(uuid, text, integer, integer, integer, integer) to anon, authenticated;
grant execute on function public.br_top(text, text, text, integer) to anon, authenticated;

-- To remove a player: Table Editor, br_scores, filter by name, delete the rows.
