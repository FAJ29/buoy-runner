-- Buoy Runner ghosts for Supabase: the recording of the run behind each place on the leaderboard, so
-- another player can race it. Run docs/leaderboard.sql first. Paste this whole file into SQL Editor and
-- press Run. Safe to run again: it replaces the functions and keeps the saved ghosts.
--
-- It changes nothing in docs/leaderboard.sql. A ghost counts only while br_scores holds the same board,
-- device and score, so the checks on scores guard ghosts too, and a removed score takes its ghost with it.
-- Players never touch the table and never see each other's device id.

create table if not exists public.br_ghosts (
  board text not null,
  device text not null,
  score integer not null,
  seed bigint not null,
  course text not null,         -- fingerprint of the course version (COURSE in src/config.js)
  data text not null,           -- the recording, src/ghosttrace.js
  created timestamptz not null default now(),
  primary key (board, device)
);
alter table public.br_ghosts enable row level security;
revoke all on public.br_ghosts from public, anon, authenticated;

-- Save the recording of the run that holds this device's place. True if it was kept, false if the score is
-- not on the board (a run that was held back for checking, or not the best one): that is not an error.
create or replace function public.br_ghost_save(p_device text, p_board text, p_score integer, p_seed bigint, p_course text, p_data text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if p_seed is null or p_seed < 1 or p_seed > 4294967295 then raise exception 'bad seed'; end if;
  if p_course is null or p_course !~ '^[0-9a-f]{6}$' then raise exception 'bad course'; end if;
  if p_data is null or length(p_data) not between 12 and 8004 or p_data !~ '^[A-Za-z0-9_-]+$' then raise exception 'bad ghost'; end if;
  if not exists (select 1 from br_scores where board = p_board and device = p_device and score = p_score) then return false; end if;
  insert into br_ghosts (board, device, score, seed, course, data) values (p_board, p_device, p_score, p_seed, p_course, p_data)
  on conflict (board, device) do update set score = excluded.score, seed = excluded.seed, course = excluded.course, data = excluded.data, created = now()
    where br_ghosts.score <> excluded.score or br_ghosts.course <> excluded.course;
  return true;
end $$;

-- The places among the top 100 that can be raced on this version of the course: [{ name, score }].
create or replace function public.br_ghost_list(p_board text, p_course text)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('name', s.name, 'score', s.score)), '[]'::json)
  from (select device, name, score from br_scores where board = p_board order by score desc, created limit 100) s
  join br_ghosts h on h.board = p_board and h.device = s.device and h.score = s.score and h.course = p_course;
$$;

-- One ghost: { seed, course, data }, or null.
create or replace function public.br_ghost_get(p_board text, p_name text, p_score integer)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object('seed', h.seed, 'course', h.course, 'data', h.data)
  from br_scores s join br_ghosts h on h.board = s.board and h.device = s.device and h.score = s.score
  where s.board = p_board and s.name = p_name and s.score = p_score
  order by s.created limit 1;
$$;

revoke all on function public.br_ghost_save(text, text, integer, bigint, text, text) from public, anon, authenticated;
revoke all on function public.br_ghost_list(text, text) from public, anon, authenticated;
revoke all on function public.br_ghost_get(text, text, integer) from public, anon, authenticated;
grant execute on function public.br_ghost_save(text, text, integer, bigint, text, text) to anon, authenticated;
grant execute on function public.br_ghost_list(text, text) to anon, authenticated;
grant execute on function public.br_ghost_get(text, text, integer) to anon, authenticated;

-- To take the feature out again: drop table public.br_ghosts; and drop the three functions.
