-- Scavenger hunt platform: schema, RLS, and RPCs.
-- Templates (hunts, puzzles) are host-owned and edited directly under RLS.
-- Sessions are immutable snapshots; all gameplay goes through SECURITY DEFINER RPCs.

create schema if not exists private;
revoke all on schema private from public;

-- ---------------------------------------------------------------- templates
create table public.hunts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  settings jsonb not null default '{}'::jsonb,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index hunts_owner_idx on public.hunts (owner_id);

create table public.puzzles (
  id uuid primary key default gen_random_uuid(),
  hunt_id uuid not null references public.hunts (id) on delete cascade,
  position integer not null default 0,
  title text not null default '' check (char_length(title) <= 200),
  content text not null default '' check (char_length(content) <= 20000),
  image_url text check (image_url is null or char_length(image_url) <= 1000),
  answers text[] not null default '{}',
  hint text check (hint is null or char_length(hint) <= 2000),
  setup_notes text not null default '' check (char_length(setup_notes) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index puzzles_hunt_idx on public.puzzles (hunt_id, position);

create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger hunts_touch before update on public.hunts
  for each row execute function private.touch_updated_at();
create trigger puzzles_touch before update on public.puzzles
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------- sessions (snapshots)
create type public.session_status as enum ('lobby', 'active', 'finished', 'cancelled');

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  hunt_id uuid references public.hunts (id) on delete set null,
  owner_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  join_code text not null unique,
  status public.session_status not null default 'lobby',
  is_preview boolean not null default false,
  hints_enabled boolean not null default true,
  hint_penalty_seconds integer not null default 0 check (hint_penalty_seconds between 0 and 3600),
  wrong_penalty_seconds integer not null default 0 check (wrong_penalty_seconds between 0 and 3600),
  puzzle_count integer not null check (puzzle_count > 0),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  ended_at timestamptz
);
create index sessions_owner_idx on public.sessions (owner_id, created_at desc);
create index sessions_hunt_idx on public.sessions (hunt_id);

create table public.session_puzzles (
  session_id uuid not null references public.sessions (id) on delete cascade,
  idx integer not null,
  title text not null,
  content text not null,
  image_url text,
  hint text,
  setup_notes text not null,
  answers text[] not null, -- normalized
  primary key (session_id, idx)
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  slot integer not null,
  name text not null,
  color text not null,
  puzzle_order integer[] not null,
  token_hash text unique,
  claimed_at timestamptz,
  current_step integer not null default 0, -- number of puzzles solved
  hints_used integer not null default 0,
  wrong_attempts integer not null default 0,
  finished_at timestamptz,
  last_progress_at timestamptz,
  unique (session_id, slot)
);

create table public.team_steps (
  team_id uuid not null references public.teams (id) on delete cascade,
  step integer not null,
  puzzle_idx integer not null,
  hint_revealed_at timestamptz,
  solved_at timestamptz,
  solved_by text check (solved_by in ('answer', 'host')),
  primary key (team_id, step)
);

create table public.attempts (
  id bigint generated always as identity primary key,
  team_id uuid not null references public.teams (id) on delete cascade,
  step integer not null,
  answer text not null,
  correct boolean not null,
  created_at timestamptz not null default now()
);
create index attempts_team_time_idx on public.attempts (team_id, created_at desc);

-- ---------------------------------------------------------------- RLS
alter table public.hunts enable row level security;
alter table public.puzzles enable row level security;
alter table public.sessions enable row level security;
alter table public.session_puzzles enable row level security;
alter table public.teams enable row level security;
alter table public.team_steps enable row level security;
alter table public.attempts enable row level security;

create policy hunts_owner on public.hunts for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy puzzles_owner on public.puzzles for all to authenticated
  using (exists (select 1 from public.hunts h where h.id = hunt_id and h.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.hunts h where h.id = hunt_id and h.owner_id = (select auth.uid())));

create policy sessions_owner_read on public.sessions for select to authenticated
  using (owner_id = (select auth.uid()));
create policy sessions_owner_delete on public.sessions for delete to authenticated
  using (owner_id = (select auth.uid()) and status in ('finished', 'cancelled'));

create policy session_puzzles_owner on public.session_puzzles for select to authenticated
  using (exists (select 1 from public.sessions s where s.id = session_id and s.owner_id = (select auth.uid())));
create policy teams_owner on public.teams for select to authenticated
  using (exists (select 1 from public.sessions s where s.id = session_id and s.owner_id = (select auth.uid())));
create policy team_steps_owner on public.team_steps for select to authenticated
  using (exists (select 1 from public.teams t join public.sessions s on s.id = t.session_id
                 where t.id = team_id and s.owner_id = (select auth.uid())));
create policy attempts_owner on public.attempts for select to authenticated
  using (exists (select 1 from public.teams t join public.sessions s on s.id = t.session_id
                 where t.id = team_id and s.owner_id = (select auth.uid())));

-- Table privileges: anon gets nothing; hosts write templates, read sessions.
revoke all on all tables in schema public from anon, authenticated;
grant select, insert, update, delete on public.hunts, public.puzzles to authenticated;
grant select, delete on public.sessions to authenticated;
grant select on public.session_puzzles, public.team_steps, public.attempts to authenticated;
grant select (id, session_id, slot, name, color, puzzle_order, claimed_at, current_step,
              hints_used, wrong_attempts, finished_at, last_progress_at)
  on public.teams to authenticated;

-- ---------------------------------------------------------------- helpers
create function public.normalize_answer(t text) returns text
language sql immutable set search_path = '' as $$
  select lower(btrim(regexp_replace(coalesce(t, ''), '\s+', ' ', 'g')))
$$;

create function private.random_token() returns text
language sql volatile set search_path = '' as $$
  select encode(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()), 'hex')
$$;

create function private.hash_token(t text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(coalesce(t, ''), 'UTF8')), 'hex')
$$;

create function private.random_join_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  b bytea := uuid_send(gen_random_uuid());
  code text := '';
begin
  for i in 0..5 loop
    code := code || substr(alphabet, (get_byte(b, i) % length(alphabet)) + 1, 1);
  end loop;
  return code;
end $$;

-- Fire-and-forget "something changed" ping. Carries no game data; clients refetch via RPC.
create function private.notify_session(p_session uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform realtime.send(jsonb_build_object('session_id', p_session), 'changed',
                        'session:' || p_session::text, false);
exception when others then
  null; -- realtime unavailable must never break gameplay
end $$;

create function private.standings(p_session uuid) returns jsonb
language sql stable set search_path = '' as $$
  with s as (select * from public.sessions where id = p_session),
  t as (
    select tm.id, tm.name, tm.color, tm.slot, tm.current_step, tm.finished_at, tm.hints_used,
           tm.wrong_attempts, tm.last_progress_at, tm.claimed_at,
           tm.hints_used::bigint * s.hint_penalty_seconds + tm.wrong_attempts::bigint * s.wrong_penalty_seconds as penalty,
           case when tm.finished_at is not null and s.started_at is not null
                then extract(epoch from tm.finished_at - s.started_at) end as raw_seconds
    from public.teams tm cross join s
    where tm.session_id = p_session and tm.claimed_at is not null -- empty slots never rank
  ),
  ranked as (
    select t.*, row_number() over (
      order by (finished_at is null), raw_seconds + penalty, current_step desc,
               last_progress_at nulls last, slot) as rnk
    from t
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'team_id', id, 'name', name, 'color', color, 'rank', rnk,
      'solved', current_step, 'finished', finished_at is not null,
      'raw_seconds', round(raw_seconds), 'penalty_seconds', penalty,
      'total_seconds', round(raw_seconds + penalty),
      'hints_used', hints_used, 'wrong_attempts', wrong_attempts) order by rnk), '[]'::jsonb)
  from ranked
$$;

create function private.maybe_finish_session(p_session uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.teams
                 where session_id = p_session and claimed_at is not null and finished_at is null)
     and exists (select 1 from public.teams where session_id = p_session and finished_at is not null) then
    update public.sessions set status = 'finished', ended_at = now()
    where id = p_session and status = 'active';
  end if;
end $$;

-- Advance a locked team by one step. Caller must hold the row lock and have validated state.
create function private.advance_team(p_team public.teams, p_puzzle_count integer, p_by text) returns void
language plpgsql set search_path = '' as $$
declare
  v_finished boolean := p_team.current_step + 1 >= p_puzzle_count;
begin
  insert into public.team_steps (team_id, step, puzzle_idx, solved_at, solved_by)
  values (p_team.id, p_team.current_step, p_team.puzzle_order[p_team.current_step + 1], now(), p_by)
  on conflict (team_id, step) do update set solved_at = excluded.solved_at, solved_by = excluded.solved_by;

  update public.teams
     set current_step = current_step + 1,
         last_progress_at = now(),
         finished_at = case when v_finished then now() else null end
   where id = p_team.id;

  if v_finished then
    perform private.maybe_finish_session(p_team.session_id);
  end if;
end $$;

-- ---------------------------------------------------------------- host RPCs
create function public.create_session(p_hunt_id uuid, p_config jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_hunt public.hunts;
  v_count integer;
  v_session uuid;
  v_preview boolean := coalesce((p_config ->> 'is_preview')::boolean, false);
  v_teams jsonb := coalesce(p_config -> 'teams', '[]'::jsonb);
  v_team jsonb;
  v_mode text;
  v_order integer[];
  v_slot integer := 0;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;

  select * into v_hunt from public.hunts where id = p_hunt_id and owner_id = v_uid;
  if not found then raise exception 'hunt_not_found' using errcode = 'P0002'; end if;

  select count(*) into v_count from public.puzzles where hunt_id = p_hunt_id;
  if v_count = 0 then raise exception 'hunt_has_no_puzzles' using errcode = '22023'; end if;
  if exists (select 1 from public.puzzles p where p.hunt_id = p_hunt_id
             and not exists (select 1 from unnest(p.answers) a where public.normalize_answer(a) <> '')) then
    raise exception 'puzzle_missing_answer' using errcode = '22023';
  end if;

  if jsonb_typeof(v_teams) <> 'array' or jsonb_array_length(v_teams) not between 1 and 20 then
    raise exception 'invalid_team_count' using errcode = '22023';
  end if;
  if v_preview then v_teams := jsonb_build_array(v_teams -> 0); end if;

  for i in 1..20 loop
    begin
      insert into public.sessions (hunt_id, owner_id, title, join_code, status, is_preview, hints_enabled,
                                   hint_penalty_seconds, wrong_penalty_seconds, puzzle_count, started_at)
      values (p_hunt_id, v_uid, v_hunt.title, private.random_join_code(),
              case when v_preview then 'active' else 'lobby' end::public.session_status,
              v_preview,
              coalesce((p_config ->> 'hints_enabled')::boolean, true),
              least(3600, greatest(0, coalesce((p_config ->> 'hint_penalty_seconds')::integer, 0))),
              least(3600, greatest(0, coalesce((p_config ->> 'wrong_penalty_seconds')::integer, 0))),
              v_count,
              case when v_preview then now() end)
      returning id into v_session;
      exit;
    exception when unique_violation then
      null; -- join code collision: try another
    end;
  end loop;
  if v_session is null then raise exception 'join_code_exhausted'; end if;

  -- Snapshot in one statement, then validate the snapshot itself so concurrent template edits
  -- can never produce a missing or unsolvable stop.
  insert into public.session_puzzles (session_id, idx, title, content, image_url, hint, setup_notes, answers)
  select v_session, (row_number() over (order by p.position, p.created_at, p.id))::integer - 1,
         p.title, p.content, p.image_url, nullif(btrim(coalesce(p.hint, '')), ''), p.setup_notes,
         array(select distinct public.normalize_answer(a) from unnest(p.answers) a
               where public.normalize_answer(a) <> '')
  from public.puzzles p where p.hunt_id = p_hunt_id;

  select count(*) into v_count from public.session_puzzles where session_id = v_session;
  if v_count = 0 then raise exception 'hunt_has_no_puzzles' using errcode = '22023'; end if;
  if exists (select 1 from public.session_puzzles where session_id = v_session and cardinality(answers) = 0) then
    raise exception 'puzzle_missing_answer' using errcode = '22023';
  end if;
  if exists (select 1 from public.session_puzzles sp, unnest(sp.answers) a
             where sp.session_id = v_session and char_length(a) > 200) then
    raise exception 'answer_too_long' using errcode = '22023';
  end if;
  update public.sessions set puzzle_count = v_count where id = v_session;

  for v_team in select * from jsonb_array_elements(v_teams) loop
    if coalesce(char_length(btrim(v_team ->> 'name')), 0) not between 1 and 40 then
      raise exception 'invalid_team_name' using errcode = '22023';
    end if;
    if coalesce(v_team ->> 'color', '') !~ '^#[0-9a-fA-F]{6}$' then
      raise exception 'invalid_team_color' using errcode = '22023';
    end if;
    v_mode := coalesce(v_team ->> 'order_mode', 'forward');
    if v_mode = 'forward' then
      v_order := array(select g from generate_series(0, v_count - 1) g order by g);
    elsif v_mode = 'reverse' then
      v_order := array(select g from generate_series(0, v_count - 1) g order by g desc);
    elsif v_mode = 'random' then
      v_order := array(select g from generate_series(0, v_count - 1) g order by random());
    elsif v_mode = 'custom' then
      select array_agg(x::integer order by ord) into v_order
        from jsonb_array_elements_text(coalesce(v_team -> 'custom_order', '[]'::jsonb)) with ordinality as e(x, ord);
      if v_order is null or cardinality(v_order) <> v_count
         or (select array_agg(x order by x) from unnest(v_order) x)
            <> array(select g from generate_series(0, v_count - 1) g order by g) then
        raise exception 'invalid_custom_order' using errcode = '22023';
      end if;
    else
      raise exception 'invalid_order_mode' using errcode = '22023';
    end if;

    insert into public.teams (session_id, slot, name, color, puzzle_order)
    values (v_session, v_slot, btrim(v_team ->> 'name'), lower(v_team ->> 'color'), v_order);
    v_slot := v_slot + 1;
  end loop;

  return v_session;
end $$;

create function private.owned_session(p_session uuid) returns public.sessions
language plpgsql set search_path = '' as $$
declare v public.sessions;
begin
  select * into v from public.sessions where id = p_session and owner_id = auth.uid() for update;
  if not found then raise exception 'session_not_found' using errcode = 'P0002'; end if;
  return v;
end $$;

create function public.start_session(p_session uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.sessions := private.owned_session(p_session);
begin
  if v.status <> 'lobby' then raise exception 'session_not_in_lobby' using errcode = '22023'; end if;
  update public.sessions set status = 'active', started_at = now() where id = p_session;
  perform private.notify_session(p_session);
end $$;

create function public.cancel_session(p_session uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.sessions := private.owned_session(p_session);
begin
  if v.status not in ('lobby', 'active') then raise exception 'session_not_running' using errcode = '22023'; end if;
  update public.sessions set status = 'cancelled', ended_at = now() where id = p_session;
  perform private.notify_session(p_session);
end $$;

create function public.end_session(p_session uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.sessions := private.owned_session(p_session);
begin
  if v.status <> 'active' then raise exception 'session_not_active' using errcode = '22023'; end if;
  update public.sessions set status = 'finished', ended_at = now() where id = p_session;
  perform private.notify_session(p_session);
end $$;

create function public.host_advance_team(p_team uuid, p_expected_step integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_team public.teams;
  v_session public.sessions;
begin
  select t.* into v_team from public.teams t join public.sessions s on s.id = t.session_id
   where t.id = p_team and s.owner_id = auth.uid() for update of t;
  if not found then raise exception 'team_not_found' using errcode = 'P0002'; end if;
  select * into v_session from public.sessions where id = v_team.session_id for update;
  if v_session.status <> 'active' then return jsonb_build_object('result', 'not_active'); end if;
  if v_team.claimed_at is null then return jsonb_build_object('result', 'not_joined'); end if;
  if v_team.finished_at is not null then return jsonb_build_object('result', 'finished'); end if;
  if p_expected_step is distinct from v_team.current_step then return jsonb_build_object('result', 'stale'); end if;
  perform private.advance_team(v_team, v_session.puzzle_count, 'host');
  perform private.notify_session(v_session.id);
  return jsonb_build_object('result', 'advanced');
end $$;

-- Issue a fresh device credential for a team (invalidates any previous device).
create function public.host_issue_team_token(p_team uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_token text := private.random_token();
  v_team public.teams;
begin
  -- Lock order everywhere: team row, then session row.
  select t.* into v_team from public.teams t join public.sessions s on s.id = t.session_id
   where t.id = p_team and s.owner_id = auth.uid() for update of t;
  if not found then raise exception 'team_not_found' using errcode = 'P0002'; end if;
  perform 1 from public.sessions where id = v_team.session_id and status in ('lobby', 'active') for update;
  if not found then raise exception 'session_not_running' using errcode = '22023'; end if;
  update public.teams set token_hash = private.hash_token(v_token), claimed_at = coalesce(claimed_at, now())
   where id = p_team;
  perform private.notify_session(v_team.session_id);
  return v_token;
end $$;

create function public.get_host_session(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v public.sessions;
begin
  select * into v from public.sessions where id = p_session and owner_id = auth.uid();
  if not found then raise exception 'session_not_found' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'session', to_jsonb(v) || jsonb_build_object('server_now', now()),
    'puzzles', (select coalesce(jsonb_agg(to_jsonb(sp) - 'session_id' order by sp.idx), '[]'::jsonb)
                  from public.session_puzzles sp where sp.session_id = p_session),
    'teams', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', t.id, 'slot', t.slot, 'name', t.name, 'color', t.color,
                  'puzzle_order', t.puzzle_order, 'claimed', t.token_hash is not null,
                  'current_step', t.current_step, 'hints_used', t.hints_used,
                  'wrong_attempts', t.wrong_attempts, 'finished_at', t.finished_at,
                  'last_progress_at', t.last_progress_at,
                  'penalty_seconds', t.hints_used::bigint * v.hint_penalty_seconds + t.wrong_attempts::bigint * v.wrong_penalty_seconds
                ) order by t.slot), '[]'::jsonb)
              from public.teams t where t.session_id = p_session),
    'attempts', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) from (
                   select a.team_id, a.step, a.answer, a.correct, a.created_at
                   from public.attempts a join public.teams t on t.id = a.team_id
                   where t.session_id = p_session order by a.created_at desc limit 40) x),
    'standings', private.standings(p_session));
end $$;

-- ---------------------------------------------------------------- player RPCs (anonymous)
create function public.lookup_session(p_join_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v public.sessions;
begin
  select * into v from public.sessions
   where join_code = upper(btrim(coalesce(p_join_code, ''))) and not is_preview
     and status in ('lobby', 'active');
  if not found then return null; end if;
  return jsonb_build_object(
    'title', v.title, 'status', v.status, 'puzzle_count', v.puzzle_count,
    'teams', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', t.id, 'name', t.name, 'color', t.color, 'claimed', t.token_hash is not null)
                order by t.slot), '[]'::jsonb)
              from public.teams t where t.session_id = v.id));
end $$;

create function public.claim_team(p_join_code text, p_team uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_token text := private.random_token();
  v_team public.teams;
begin
  select * into v_team from public.teams where id = p_team for update;
  if not found or v_team.token_hash is not null then
    raise exception 'team_unavailable' using errcode = '22023';
  end if;
  perform 1 from public.sessions s
   where s.id = v_team.session_id and s.join_code = upper(btrim(coalesce(p_join_code, '')))
     and not s.is_preview and s.status in ('lobby', 'active')
   for update;
  if not found then raise exception 'team_unavailable' using errcode = '22023'; end if;
  update public.teams set token_hash = private.hash_token(v_token), claimed_at = now() where id = p_team;
  perform private.notify_session(v_team.session_id);
  return v_token;
end $$;

create function private.team_by_token(p_token text, p_lock boolean) returns public.teams
language plpgsql set search_path = '' as $$
declare v public.teams;
begin
  if p_token is null or char_length(p_token) <> 64 then
    raise exception 'invalid_token' using errcode = '28000';
  end if;
  if p_lock then
    select * into v from public.teams where token_hash = private.hash_token(p_token) for update;
  else
    select * into v from public.teams where token_hash = private.hash_token(p_token);
  end if;
  if not found then raise exception 'invalid_token' using errcode = '28000'; end if;
  return v;
end $$;

create function private.player_state(p_team_id uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  t public.teams;
  s public.sessions;
  sp public.session_puzzles;
  st public.team_steps;
  v_puzzle jsonb := null;
  v_end timestamptz;
begin
  select * into t from public.teams where id = p_team_id;
  select * into s from public.sessions where id = t.session_id;

  if s.status = 'active' and t.finished_at is null then
    select * into sp from public.session_puzzles
     where session_id = s.id and idx = t.puzzle_order[t.current_step + 1];
    select * into st from public.team_steps where team_id = t.id and step = t.current_step;
    v_puzzle := jsonb_build_object(
      'step', t.current_step, 'title', sp.title, 'content', sp.content, 'image_url', sp.image_url,
      'has_hint', s.hints_enabled and sp.hint is not null,
      'hint', case when st.hint_revealed_at is not null then sp.hint end);
  end if;

  v_end := coalesce(t.finished_at, s.ended_at, now());
  return jsonb_build_object(
    'server_now', now(),
    'session', jsonb_build_object(
      'id', s.id, 'title', s.title, 'status', s.status, 'is_preview', s.is_preview,
      'started_at', s.started_at, 'ended_at', s.ended_at, 'puzzle_count', s.puzzle_count,
      'hints_enabled', s.hints_enabled, 'hint_penalty_seconds', s.hint_penalty_seconds,
      'wrong_penalty_seconds', s.wrong_penalty_seconds),
    'team', jsonb_build_object(
      'id', t.id, 'name', t.name, 'color', t.color, 'solved', t.current_step,
      'finished_at', t.finished_at, 'hints_used', t.hints_used, 'wrong_attempts', t.wrong_attempts,
      'penalty_seconds', t.hints_used::bigint * s.hint_penalty_seconds + t.wrong_attempts::bigint * s.wrong_penalty_seconds,
      'elapsed_seconds', case when s.started_at is null then 0
                              else greatest(0, round(extract(epoch from v_end - s.started_at))) end),
    'puzzle', v_puzzle,
    'teams', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', o.id, 'name', o.name, 'color', o.color, 'solved', o.current_step,
                'finished', o.finished_at is not null, 'is_me', o.id = t.id) order by o.slot), '[]'::jsonb)
              from public.teams o where o.session_id = s.id),
    'standings', case when s.status = 'finished' or t.finished_at is not null
                      then private.standings(s.id) else '[]'::jsonb end);
end $$;

create function public.get_player_state(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return private.player_state((private.team_by_token(p_token, false)).id);
end $$;

create function public.submit_answer(p_token text, p_step integer, p_answer text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_team public.teams := private.team_by_token(p_token, true); -- row lock serializes submissions
  v_session public.sessions;
  v_recent integer;
  v_oldest timestamptz;
  v_correct boolean;
  v_result text;
  c_window constant interval := interval '30 seconds';
  c_max constant integer := 6;
  v_norm text := public.normalize_answer(left(coalesce(p_answer, ''), 500));
begin
  -- Lock order everywhere: team row (above), then session row. This serializes progress with
  -- end/cancel and makes the "all teams finished" check see every other team's committed finish.
  select * into v_session from public.sessions where id = v_team.session_id for update;
  if v_session.status <> 'active' then
    v_result := 'not_active';
  elsif v_team.finished_at is not null then
    v_result := 'finished';
  elsif p_step is distinct from v_team.current_step then
    v_result := 'stale';
  else
    select count(*), min(created_at) into v_recent, v_oldest from public.attempts
     where team_id = v_team.id and created_at > now() - c_window;
    if v_recent >= c_max then
      return jsonb_build_object('result', 'rate_limited',
        'retry_after', greatest(1, ceil(extract(epoch from v_oldest + c_window - now()))),
        'state', private.player_state(v_team.id));
    end if;

    -- A retried identical wrong guess (e.g. response lost on a flaky network) is not charged twice.
    if exists (select 1 from public.attempts where team_id = v_team.id and step = v_team.current_step
               and not correct and public.normalize_answer(answer) = v_norm
               and created_at > now() - interval '15 seconds') then
      return jsonb_build_object('result', 'incorrect', 'state', private.player_state(v_team.id));
    end if;

    select v_norm = any (sp.answers) into v_correct
      from public.session_puzzles sp
     where sp.session_id = v_session.id and sp.idx = v_team.puzzle_order[v_team.current_step + 1];
    v_correct := coalesce(v_correct, false);

    insert into public.attempts (team_id, step, answer, correct)
    values (v_team.id, v_team.current_step, left(coalesce(p_answer, ''), 200), v_correct);

    if v_correct then
      perform private.advance_team(v_team, v_session.puzzle_count, 'answer');
      v_result := 'correct';
    else
      update public.teams set wrong_attempts = wrong_attempts + 1 where id = v_team.id;
      v_result := 'incorrect';
    end if;
    perform private.notify_session(v_session.id);
  end if;

  return jsonb_build_object('result', v_result, 'state', private.player_state(v_team.id));
end $$;

create function public.reveal_hint(p_token text, p_step integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_team public.teams := private.team_by_token(p_token, true);
  v_session public.sessions;
  v_hint text;
  v_inserted integer;
begin
  select * into v_session from public.sessions where id = v_team.session_id for update;
  if v_session.status <> 'active' or v_team.finished_at is not null or not v_session.hints_enabled
     or p_step is distinct from v_team.current_step then
    return jsonb_build_object('result', 'unavailable', 'state', private.player_state(v_team.id));
  end if;
  select hint into v_hint from public.session_puzzles
   where session_id = v_session.id and idx = v_team.puzzle_order[v_team.current_step + 1];
  if v_hint is null then
    return jsonb_build_object('result', 'unavailable', 'state', private.player_state(v_team.id));
  end if;

  insert into public.team_steps (team_id, step, puzzle_idx, hint_revealed_at)
  values (v_team.id, v_team.current_step, v_team.puzzle_order[v_team.current_step + 1], now())
  on conflict (team_id, step) do update set hint_revealed_at = now()
    where public.team_steps.hint_revealed_at is null;
  get diagnostics v_inserted = row_count;
  if v_inserted > 0 then
    update public.teams set hints_used = hints_used + 1 where id = v_team.id;
    perform private.notify_session(v_session.id);
  end if;
  return jsonb_build_object('result', 'revealed', 'state', private.player_state(v_team.id));
end $$;

-- ---------------------------------------------------------------- function privileges
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;

grant execute on function public.normalize_answer(text) to anon, authenticated;
grant execute on function public.lookup_session(text) to anon, authenticated;
grant execute on function public.claim_team(text, uuid) to anon, authenticated;
grant execute on function public.get_player_state(text) to anon, authenticated;
grant execute on function public.submit_answer(text, integer, text) to anon, authenticated;
grant execute on function public.reveal_hint(text, integer) to anon, authenticated;

grant execute on function public.create_session(uuid, jsonb) to authenticated;
grant execute on function public.start_session(uuid) to authenticated;
grant execute on function public.cancel_session(uuid) to authenticated;
grant execute on function public.end_session(uuid) to authenticated;
grant execute on function public.host_advance_team(uuid, integer) to authenticated;
grant execute on function public.host_issue_team_token(uuid) to authenticated;
grant execute on function public.get_host_session(uuid) to authenticated;

-- Future objects in public should not be auto-exposed to anon.
alter default privileges in schema public revoke execute on functions from public, anon;
alter default privileges in schema public revoke all on tables from anon;
