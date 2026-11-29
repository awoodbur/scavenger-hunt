-- Optional fixed finale: when p_config.final_fixed is true, reverse and shuffled orders
-- rearrange every puzzle except the last, which stays last for every team. Custom orders are
-- taken as given (the host's editor pins the finale there).
create or replace function public.create_session(p_hunt_id uuid, p_config jsonb) returns uuid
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
  v_fixed boolean := coalesce((p_config ->> 'final_fixed')::boolean, false);
  v_free integer; -- puzzles that reverse/shuffle may move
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
    v_free := case when v_fixed then v_count - 1 else v_count end;
    if v_mode = 'forward' then
      v_order := array(select g from generate_series(0, v_count - 1) g order by g);
    elsif v_mode = 'reverse' then
      v_order := array(select g from generate_series(0, v_free - 1) g order by g desc)
                 || array(select g from generate_series(v_free, v_count - 1) g);
    elsif v_mode = 'random' then
      v_order := array(select g from generate_series(0, v_free - 1) g order by random())
                 || array(select g from generate_series(v_free, v_count - 1) g);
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
