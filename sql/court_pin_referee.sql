-- End-to-end Court PIN Referee Assignment, Board Loading & Point Scoring/Undo RPCs
-- Run after sql/schema.sql, rpcs.sql, athlete_checkout.sql, registration_reconciliation.sql, 20261216064237_vt_competition.sql.

begin;

create extension if not exists "pgcrypto";

create table if not exists public.court_pins (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid references public.tournaments(id) on delete cascade,
  court_number int not null check (court_number > 0),
  pin_hash text not null,
  assigned_referee_name text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (tournament_id, court_number)
);

create index if not exists idx_court_pins_tournament on public.court_pins(tournament_id, court_number);

alter table public.court_pins enable row level security;
revoke all on public.court_pins from public, anon, authenticated;

-- Remove direct table policies so pin_hash can never be selected or tampered with outside SECURITY DEFINER RPCs.
drop policy if exists "Organizers manage court pins" on public.court_pins;
drop policy if exists "Public can verify pins through RPC" on public.court_pins;

-- 1. List court PIN status and email referee assignment per court for tournament managers
create or replace function public.list_tournament_court_pins(p_tournament uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_courts int;
  v_rows jsonb;
begin
  if not public.can_manage_tournament(p_tournament) then
    raise exception 'FORBIDDEN';
  end if;

  select greatest(1, coalesce((t.rules_config->>'courts_count')::int, 4))
    into v_courts
  from public.tournaments t
  where t.id = p_tournament;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'courtNumber', s.court_num,
        'hasPin', (cp.id is not null),
        'refereeName', cp.assigned_referee_name,
        'updatedAt', cp.updated_at,
        'assignedEmail', u.email
      )
      order by s.court_num
    ),
    '[]'::jsonb
  )
    into v_rows
  from generate_series(1, v_courts) as s(court_num)
  left join public.court_pins cp
    on cp.tournament_id = p_tournament
   and cp.court_number = s.court_num
  left join public.vt_referees vr
    on vr.tournament_id = p_tournament
   and vr.court = s.court_num
  left join auth.users u
    on u.id = vr.user_id;

  return v_rows;
end $$;

-- 2. Create, update, or remove a Court PIN (bcrypt-hashed via extensions.crypt)
create or replace function public.set_tournament_court_pin(
  p_tournament uuid,
  p_court_number int,
  p_pin text,
  p_referee_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tournaments;
  v_courts int;
  v_pin text;
  v_name text;
begin
  if not public.can_manage_tournament(p_tournament) then
    raise exception 'FORBIDDEN';
  end if;

  select * into strict t
  from public.tournaments
  where id = p_tournament
  for update;

  if t.status = 'completed' then
    raise exception 'LOCKED';
  end if;

  v_courts := greatest(1, coalesce((t.rules_config->>'courts_count')::int, 4));
  if p_court_number is null or p_court_number not between 1 and v_courts then
    raise exception 'INVALID_SCHEDULE';
  end if;

  v_pin := nullif(trim(coalesce(p_pin, '')), '');
  v_name := nullif(trim(coalesce(p_referee_name, '')), '');

  if v_pin is null then
    delete from public.court_pins
    where tournament_id = t.id
      and court_number = p_court_number;

    insert into public.activity_logs (user_id, tournament_id, action, details)
    values (
      auth.uid(),
      t.id,
      'COURT_PIN_REMOVED',
      jsonb_build_object('court', p_court_number)
    );

    return jsonb_build_object(
      'success', true,
      'hasPin', false,
      'courtNumber', p_court_number
    );
  end if;

  if v_pin !~ '^[0-9]{4,6}$' then
    raise exception 'INVALID_PIN_FORMAT';
  end if;

  insert into public.court_pins (
    tournament_id,
    court_number,
    pin_hash,
    assigned_referee_name,
    updated_at
  )
  values (
    t.id,
    p_court_number,
    extensions.crypt(v_pin, extensions.gen_salt('bf')),
    v_name,
    now()
  )
  on conflict (tournament_id, court_number) do update
    set pin_hash = excluded.pin_hash,
        assigned_referee_name = excluded.assigned_referee_name,
        updated_at = now();

  insert into public.activity_logs (user_id, tournament_id, action, details)
  values (
    auth.uid(),
    t.id,
    'COURT_PIN_SET',
    jsonb_build_object('court', p_court_number, 'refereeName', v_name)
  );

  return jsonb_build_object(
    'success', true,
    'hasPin', true,
    'courtNumber', p_court_number,
    'refereeName', v_name
  );
end $$;

-- 3. Verify a Court PIN before entering the court scoring console
create or replace function public.verify_court_pin(
  p_court_number integer,
  p_pin text,
  p_tournament_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pin text := trim(coalesce(p_pin, ''));
  v_has_any_pin boolean := false;
  v_rec record;
begin
  if v_pin = '' or p_court_number is null or p_court_number < 1 then
    return jsonb_build_object(
      'success', false,
      'code', 'INVALID_PIN',
      'message', 'Vui lòng nhập mã PIN sân hợp lệ.'
    );
  end if;

  select exists (
    select 1
    from public.court_pins cp
    join public.tournaments t on t.id = cp.tournament_id
    where cp.court_number = p_court_number
      and (
        (p_tournament_id is not null and cp.tournament_id = p_tournament_id)
        or (
          p_tournament_id is null
          and t.status in ('in_progress', 'registration_closed', 'registration_open')
        )
      )
  ) into v_has_any_pin;

  if not v_has_any_pin then
    return jsonb_build_object(
      'success', false,
      'code', 'PIN_NOT_FOUND',
      'message', 'Sân ' || p_court_number || ' chưa được Ban Tổ Chức tạo mã PIN.'
    );
  end if;

  select
    cp.tournament_id,
    cp.court_number,
    cp.assigned_referee_name,
    t.slug,
    t.name,
    t.rules_config
    into v_rec
  from public.court_pins cp
  join public.tournaments t on t.id = cp.tournament_id
  where cp.court_number = p_court_number
    and (
      (p_tournament_id is not null and cp.tournament_id = p_tournament_id)
      or (
        p_tournament_id is null
        and t.status in ('in_progress', 'registration_closed', 'registration_open')
      )
    )
    and cp.pin_hash = extensions.crypt(v_pin, cp.pin_hash)
  order by
    (t.status = 'in_progress') desc,
    (t.status = 'registration_closed') desc,
    cp.updated_at desc
  limit 1;

  if not found then
    return jsonb_build_object(
      'success', false,
      'code', 'INVALID_PIN',
      'message', 'Mã PIN sân không chính xác.'
    );
  end if;

  return jsonb_build_object(
    'success', true,
    'tournamentId', v_rec.tournament_id,
    'tournamentSlug', v_rec.slug,
    'tournamentName', v_rec.name,
    'courtNumber', v_rec.court_number,
    'courtsCount', greatest(1, coalesce((v_rec.rules_config->>'courts_count')::int, 4)),
    'refereeName', coalesce(nullif(v_rec.assigned_referee_name, ''), 'Trọng Tài Sân ' || v_rec.court_number),
    'role', 'referee'
  );
end $$;

-- 4. Load full live tournament board for a specific court authenticated by Manager, Email Referee, or Court PIN
create or replace function public.court_pin_get_board(
  p_slug text,
  p_court_number int,
  p_pin text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tournaments;
  v_courts int;
  v_is_manager boolean;
  v_is_email_ref boolean;
  v_is_pin_ref boolean;
  v_pin text := nullif(trim(coalesce(p_pin, '')), '');
  v_ref_name text;
  v_events jsonb;
  v_teams jsonb;
  v_matches jsonb;
begin
  select * into t
  from public.tournaments
  where slug = p_slug;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  v_courts := greatest(1, coalesce((t.rules_config->>'courts_count')::int, 4));
  if p_court_number is null or p_court_number not between 1 and v_courts then
    raise exception 'INVALID_SCHEDULE';
  end if;

  v_is_manager := public.can_manage_tournament(t.id);
  v_is_email_ref := auth.uid() is not null and exists (
    select 1
    from public.vt_referees r
    where r.tournament_id = t.id
      and r.court = p_court_number
      and r.user_id = auth.uid()
  );
  v_is_pin_ref := v_pin is not null and exists (
    select 1
    from public.court_pins cp
    where cp.tournament_id = t.id
      and cp.court_number = p_court_number
      and cp.pin_hash = extensions.crypt(v_pin, cp.pin_hash)
  );

  if not (v_is_manager or v_is_email_ref or v_is_pin_ref) then
    raise exception 'PIN_REQUIRED';
  end if;

  select nullif(trim(cp.assigned_referee_name), '')
    into v_ref_name
  from public.court_pins cp
  where cp.tournament_id = t.id
    and cp.court_number = p_court_number;

  if v_ref_name is null then
    v_ref_name := case
      when v_is_manager then 'Ban Tổ Chức'
      else 'Trọng Tài Sân ' || p_court_number
    end;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', ev.id,
        'name', ev.name,
        'eventType', ev.event_type,
        'format', ev.format,
        'stageConfigs', ev.stage_configs
      )
      order by ev.created_at, ev.id
    ),
    '[]'::jsonb
  )
    into v_events
  from public.tournament_events ev
  where ev.tournament_id = t.id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', te.id,
        'event', te.event_id,
        'name', te.name,
        'club', te.club,
        'seed', nullif(te.seed_number, 0),
        'medal', te.medal,
        'members', coalesce(
          (
            select jsonb_agg(em.athlete_id order by em.member_order)
            from public.tournament_entry_members em
            where em.entry_id = te.id
          ),
          '[]'::jsonb
        ),
        'memberNames', coalesce(
          (
            select jsonb_agg(
              coalesce(nullif(trim(a.display_name), ''), a.full_name)
              order by em.member_order
            )
            from public.tournament_entry_members em
            join public.athletes a on a.id = em.athlete_id
            where em.entry_id = te.id
          ),
          '[]'::jsonb
        )
      )
      order by te.name
    ),
    '[]'::jsonb
  )
    into v_teams
  from public.tournament_entries te
  where te.tournament_id = t.id
    and te.status = 'confirmed';

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', tm.id,
        'event', tm.event_id,
        'stage', tm.stage,
        'round', coalesce(tm.round, 1),
        'position', coalesce(tm.bracket_position, 0),
        'number', coalesce(tm.match_number, 1),
        'label', coalesce(tm.round_name, ''),
        'a', tm.entry1_id,
        'b', tm.entry2_id,
        'left', tm.placeholder_entry1,
        'right', tm.placeholder_entry2,
        'winner', tm.winner_id,
        'games', coalesce(tm.game_scores, '[]'::jsonb),
        'pa', coalesce(tm.points_a, 0),
        'pb', coalesce(tm.points_b, 0),
        'version', tm.version,
        'status', tm.status,
        'bye', (coalesce(tm.result_type, 'normal') = 'bye'),
        'time', tm.match_time,
        'court', nullif(regexp_replace(coalesce(tm.court_info, ''), '[^0-9]', '', 'g'), '')::int,
        'minutes', tm.duration_minutes
      )
      order by tm.match_number, tm.id
    ),
    '[]'::jsonb
  )
    into v_matches
  from public.tournament_matches tm
  where tm.tournament_id = t.id
    and tm.status <> 'cancelled';

  return jsonb_build_object(
    'tournament', jsonb_build_object(
      'id', t.id,
      'slug', t.slug,
      'name', t.name,
      'status', t.status,
      'startDate', t.start_date,
      'endDate', t.end_date,
      'courtsCount', v_courts,
      'published', (t.status = 'completed')
    ),
    'authMode', case
      when v_is_manager then 'manager'
      when v_is_email_ref then 'email_referee'
      else 'pin_referee'
    end,
    'refereeName', v_ref_name,
    'events', v_events,
    'teams', v_teams,
    'matches', v_matches
  );
end $$;

-- 5. Transactional scoring, start, point undo (-1), and game/match undo (Manager / Email Ref / Court PIN)
create or replace function public.vt_court_score(
  p_match uuid,
  p_version int,
  p_action text,
  p_side text default null,
  p_court_number int default null,
  p_pin text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
  e public.tournament_events;
  t public.tournaments;
  m public.tournament_matches;
  later public.tournament_matches;
  v_is_manager boolean;
  v_is_email_ref boolean;
  v_is_pin_ref boolean;
  v_pin text := nullif(trim(coalesce(p_pin, '')), '');
  cfg jsonb;
  target int;
  cap int;
  needed int;
  ga int;
  gb int;
  sa int;
  sb int;
  w uuid;
  finished boolean;
  v_len int;
  v_last jsonb;
  v_games jsonb;
  v_score_text text;
begin
  select tm.event_id into v_event_id
  from public.tournament_matches tm
  where tm.id = p_match;

  if not found then
    raise exception 'INVALID_MATCH';
  end if;

  select * into strict e
  from public.tournament_events
  where id = v_event_id
  for update;

  select * into strict t
  from public.tournaments
  where id = e.tournament_id
  for update;

  select * into strict m
  from public.tournament_matches
  where id = p_match
    and event_id = e.id
  for update;

  if t.status not in ('registration_open', 'registration_closed', 'in_progress') then
    raise exception 'LOCKED';
  end if;

  if m.version is distinct from p_version then
    raise exception 'VERSION_CONFLICT';
  end if;

  if m.entry1_id is null or m.entry2_id is null or coalesce(m.result_type, 'normal') = 'bye' then
    raise exception 'INVALID_MATCH';
  end if;

  v_is_manager := public.can_manage_tournament(t.id);
  v_is_email_ref := auth.uid() is not null and m.court_info is not null and exists (
    select 1
    from public.vt_referees r
    where r.tournament_id = t.id
      and r.court::text = m.court_info
      and r.user_id = auth.uid()
  );
  v_is_pin_ref := p_court_number is not null
    and v_pin is not null
    and m.court_info = p_court_number::text
    and exists (
      select 1
      from public.court_pins cp
      where cp.tournament_id = t.id
        and cp.court_number = p_court_number
        and cp.pin_hash = extensions.crypt(v_pin, cp.pin_hash)
    );

  if not (v_is_manager or v_is_email_ref or v_is_pin_ref) then
    raise exception 'FORBIDDEN';
  end if;

  if p_action = 'start' then
    if m.status <> 'ready' or m.court_info is null or m.match_time is null then
      raise exception 'INVALID_MATCH';
    end if;

    if exists (
      select 1
      from public.tournament_matches other
      where other.tournament_id = t.id
        and other.status = 'in_progress'
        and (
          other.court_info = m.court_info
          or exists (
            select 1
            from public.tournament_entry_members p
            join public.tournament_entry_members q using (athlete_id)
            where p.entry_id in (m.entry1_id, m.entry2_id)
              and q.entry_id in (other.entry1_id, other.entry2_id)
          )
        )
    ) then
      raise exception 'CONFLICT';
    end if;

    update public.tournament_matches
    set status = 'in_progress',
        version = version + 1,
        updated_at = now()
    where id = m.id;

    update public.tournaments
    set status = 'in_progress'
    where id = t.id
      and status <> 'in_progress';

  elsif p_action = 'point' then
    if m.status <> 'in_progress' or coalesce(p_side, '') not in ('a', 'b') then
      raise exception 'INVALID_ACTION';
    end if;

    cfg := e.stage_configs->(m.stage || '_scoring');
    target := coalesce((cfg->>'pointsPerGame')::int, 21);
    cap := coalesce((cfg->>'maxCapPoints')::int, case when target = 15 then 21 else target + 9 end);
    needed := coalesce((cfg->>'gamesPerMatch')::int, 3) / 2 + 1;

    ga := coalesce(m.points_a, 0) + (p_side = 'a')::int;
    gb := coalesce(m.points_b, 0) + (p_side = 'b')::int;
    sa := coalesce(m.sets_a, 0);
    sb := coalesce(m.sets_b, 0);
    v_games := coalesce(m.game_scores, '[]'::jsonb);

    if greatest(ga, gb) >= target
      and (
        coalesce((cfg->>'isSuddenDeath')::boolean, false)
        or abs(ga - gb) >= 2
        or greatest(ga, gb) >= cap
      )
    then
      v_games := v_games || jsonb_build_object('scoreA', ga, 'scoreB', gb);
      if ga > gb then
        sa := sa + 1;
      else
        sb := sb + 1;
      end if;
      ga := 0;
      gb := 0;
    end if;

    finished := greatest(sa, sb) >= needed;
    if finished then
      w := case when sa > sb then m.entry1_id else m.entry2_id end;
      select string_agg((j->>'scoreA') || '-' || (j->>'scoreB'), ', ')
        into v_score_text
      from jsonb_array_elements(v_games) j;
    end if;

    update public.tournament_matches
    set points_a = ga,
        points_b = gb,
        sets_a = sa,
        sets_b = sb,
        game_scores = v_games,
        status = case when finished then 'completed' else 'in_progress' end,
        winner_id = w,
        score = case when finished then v_score_text else null end,
        updated_at = now(),
        version = version + 1
    where id = m.id;

    if finished and m.stage = 'knockout' then
      update public.tournament_matches
      set entry1_id = case when m.bracket_position % 2 = 0 then w else entry1_id end,
          entry2_id = case when m.bracket_position % 2 = 1 then w else entry2_id end,
          status = case
            when (case when m.bracket_position % 2 = 0 then entry2_id else entry1_id end) is null
            then 'pending'
            else 'ready'
          end,
          version = version + 1
      where event_id = e.id
        and stage = 'knockout'
        and round = m.round + 1
        and bracket_position = m.bracket_position / 2
        and status in ('pending', 'ready');
    end if;

  elsif p_action = 'unpoint' then
    if m.status <> 'in_progress' or coalesce(p_side, '') not in ('a', 'b') then
      raise exception 'INVALID_UNDO';
    end if;

    if p_side = 'a' then
      if coalesce(m.points_a, 0) <= 0 then
        raise exception 'INVALID_UNDO';
      end if;
      update public.tournament_matches
      set points_a = m.points_a - 1,
          version = version + 1,
          updated_at = now()
      where id = m.id;
    else
      if coalesce(m.points_b, 0) <= 0 then
        raise exception 'INVALID_UNDO';
      end if;
      update public.tournament_matches
      set points_b = m.points_b - 1,
          version = version + 1,
          updated_at = now()
      where id = m.id;
    end if;

  elsif p_action = 'undo_game' then
    v_games := coalesce(m.game_scores, '[]'::jsonb);
    v_len := jsonb_array_length(v_games);

    if m.status = 'in_progress'
      and coalesce(m.points_a, 0) = 0
      and coalesce(m.points_b, 0) = 0
      and v_len = 0
    then
      update public.tournament_matches
      set status = 'ready',
          version = version + 1,
          updated_at = now()
      where id = m.id;

    elsif m.status in ('in_progress', 'completed')
      and coalesce(m.points_a, 0) = 0
      and coalesce(m.points_b, 0) = 0
      and v_len > 0
    then
      if m.status = 'completed' then
        if m.stage = 'group' and exists (
          select 1
          from public.tournament_matches km
          where km.event_id = e.id
            and km.stage = 'knockout'
        ) then
          raise exception 'NEXT_STAGE_LOCKED';
        end if;

        if m.stage = 'knockout' then
          select * into later
          from public.tournament_matches km
          where km.event_id = e.id
            and km.stage = 'knockout'
            and km.round = m.round + 1
            and km.bracket_position = m.bracket_position / 2
          for update;

          if found then
            if later.status not in ('pending', 'ready') then
              raise exception 'NEXT_MATCH_STARTED';
            end if;
          end if;
        end if;

        if exists (
          select 1
          from public.tournament_matches other
          where other.tournament_id = t.id
            and other.status = 'in_progress'
            and (
              other.court_info = m.court_info
              or exists (
                select 1
                from public.tournament_entry_members p
                join public.tournament_entry_members q using (athlete_id)
                where p.entry_id in (m.entry1_id, m.entry2_id)
                  and q.entry_id in (other.entry1_id, other.entry2_id)
              )
            )
        ) then
          raise exception 'CONFLICT';
        end if;

        if m.stage = 'knockout' and later.id is not null then
          update public.tournament_matches
          set entry1_id = case when m.bracket_position % 2 = 0 then null else entry1_id end,
              entry2_id = case when m.bracket_position % 2 = 1 then null else entry2_id end,
              status = 'pending',
              version = version + 1
          where id = later.id;
        end if;
      end if;

      v_last := v_games -> (v_len - 1);
      ga := coalesce((v_last->>'scoreA')::int, 0);
      gb := coalesce((v_last->>'scoreB')::int, 0);
      sa := coalesce(m.sets_a, 0);
      sb := coalesce(m.sets_b, 0);

      if ga > gb then
        sa := greatest(0, sa - 1);
        ga := greatest(0, ga - 1);
      else
        sb := greatest(0, sb - 1);
        gb := greatest(0, gb - 1);
      end if;

      update public.tournament_matches
      set points_a = ga,
          points_b = gb,
          sets_a = sa,
          sets_b = sb,
          game_scores = (v_games - (v_len - 1)),
          status = 'in_progress',
          winner_id = null,
          score = null,
          version = version + 1,
          updated_at = now()
      where id = m.id;
    else
      raise exception 'INVALID_UNDO';
    end if;

  else
    raise exception 'INVALID_ACTION';
  end if;

  insert into public.activity_logs (user_id, tournament_id, action, details)
  values (
    auth.uid(),
    t.id,
    'COURT_SCORE_' || upper(p_action),
    jsonb_build_object(
      'event', e.id,
      'match', m.id,
      'side', p_side,
      'court', coalesce(p_court_number::text, m.court_info),
      'viaPin', (not v_is_manager and v_is_pin_ref)
    )
  );

  return jsonb_build_object('success', true, 'matchId', m.id);
end $$;

-- 6. Direct match score entry, editing, and clearing from Schedule & Scores
create or replace function public.vt_set_match_score(
  p_match uuid,
  p_version int,
  p_games jsonb,
  p_court_number int default null,
  p_pin text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
  e public.tournament_events;
  t public.tournaments;
  m public.tournament_matches;
  later public.tournament_matches;
  v_is_manager boolean;
  v_is_email_ref boolean;
  v_is_pin_ref boolean;
  v_pin text := nullif(trim(coalesce(p_pin, '')), '');
  cfg jsonb;
  max_games int;
  needed int;
  target int;
  cap int;
  is_sd boolean;
  sa int := 0;
  sb int := 0;
  ga int;
  gb int;
  hi int;
  lo int;
  diff int;
  item jsonb;
  v_clean_games jsonb := '[]'::jsonb;
  w uuid;
  v_score_text text;
begin
  select tm.event_id into v_event_id
  from public.tournament_matches tm
  where tm.id = p_match;

  if not found then
    raise exception 'INVALID_MATCH';
  end if;

  select * into strict e
  from public.tournament_events
  where id = v_event_id
  for update;

  select * into strict t
  from public.tournaments
  where id = e.tournament_id
  for update;

  select * into strict m
  from public.tournament_matches
  where id = p_match
    and event_id = e.id
  for update;

  if t.status not in ('registration_open', 'registration_closed', 'in_progress') then
    raise exception 'LOCKED';
  end if;

  if m.version is distinct from p_version then
    raise exception 'VERSION_CONFLICT';
  end if;

  if m.entry1_id is null or m.entry2_id is null or coalesce(m.result_type, 'normal') = 'bye' then
    raise exception 'INVALID_MATCH';
  end if;

  v_is_manager := public.can_manage_tournament(t.id);
  v_is_email_ref := auth.uid() is not null and m.court_info is not null and exists (
    select 1
    from public.vt_referees r
    where r.tournament_id = t.id
      and r.court::text = m.court_info
      and r.user_id = auth.uid()
  );
  v_is_pin_ref := p_court_number is not null
    and v_pin is not null
    and m.court_info = p_court_number::text
    and exists (
      select 1
      from public.court_pins cp
      where cp.tournament_id = t.id
        and cp.court_number = p_court_number
        and cp.pin_hash = extensions.crypt(v_pin, cp.pin_hash)
    );

  if not (v_is_manager or v_is_email_ref or v_is_pin_ref) then
    raise exception 'FORBIDDEN';
  end if;

  if p_games is null or jsonb_typeof(p_games) <> 'array' then
    raise exception 'INVALID_SCORE';
  end if;

  if jsonb_array_length(p_games) = 0 then
    if m.stage = 'group' and exists (
      select 1
      from public.tournament_matches km
      where km.event_id = e.id
        and km.stage = 'knockout'
    ) then
      raise exception 'NEXT_STAGE_LOCKED';
    end if;

    if m.stage = 'knockout' then
      select * into later
      from public.tournament_matches km
      where km.event_id = e.id
        and km.stage = 'knockout'
        and km.round = m.round + 1
        and km.bracket_position = m.bracket_position / 2
      for update;

      if found then
        if later.status not in ('pending', 'ready') then
          raise exception 'NEXT_MATCH_STARTED';
        end if;

        update public.tournament_matches
        set entry1_id = case when m.bracket_position % 2 = 0 then null else entry1_id end,
            entry2_id = case when m.bracket_position % 2 = 1 then null else entry2_id end,
            status = 'pending',
            version = version + 1
        where id = later.id;
      end if;
    end if;

    update public.tournament_matches
    set points_a = 0,
        points_b = 0,
        sets_a = 0,
        sets_b = 0,
        game_scores = '[]'::jsonb,
        status = 'ready',
        winner_id = null,
        score = null,
        version = version + 1,
        updated_at = now()
    where id = m.id;

    insert into public.activity_logs (user_id, tournament_id, action, details)
    values (
      auth.uid(),
      t.id,
      'COURT_SCORE_CLEAR',
      jsonb_build_object(
        'event', e.id,
        'match', m.id,
        'court', coalesce(p_court_number::text, m.court_info),
        'viaPin', (not v_is_manager and v_is_pin_ref)
      )
    );

    return jsonb_build_object('success', true, 'matchId', m.id, 'status', 'ready');
  end if;

  cfg := e.stage_configs->(m.stage || '_scoring');
  max_games := greatest(1, coalesce((cfg->>'gamesPerMatch')::int, 3));
  needed := max_games / 2 + 1;
  target := greatest(1, coalesce((cfg->>'pointsPerGame')::int, 21));
  is_sd := coalesce((cfg->>'isSuddenDeath')::boolean, false);
  cap := coalesce(
    (cfg->>'maxCapPoints')::int,
    case when target = 21 then 30 when target = 15 then 21 else target + 9 end
  );

  if jsonb_array_length(p_games) < needed or jsonb_array_length(p_games) > max_games then
    raise exception 'INVALID_SCORE';
  end if;

  for item in select value from jsonb_array_elements(p_games) loop
    if greatest(sa, sb) >= needed then
      raise exception 'INVALID_SCORE';
    end if;
    if coalesce(item->>'scoreA', '') !~ '^[0-9]{1,3}$'
      or coalesce(item->>'scoreB', '') !~ '^[0-9]{1,3}$'
    then
      raise exception 'INVALID_SCORE';
    end if;

    ga := (item->>'scoreA')::int;
    gb := (item->>'scoreB')::int;
    if ga < 0 or gb < 0 or ga = gb then
      raise exception 'INVALID_SCORE';
    end if;

    hi := greatest(ga, gb);
    lo := least(ga, gb);
    diff := hi - lo;

    if hi < target then
      raise exception 'INVALID_SCORE';
    end if;

    if is_sd or cap <= target then
      if not (hi = target and diff >= 1) then
        raise exception 'INVALID_SCORE';
      end if;
    else
      if not (
        (hi = target and diff >= 2)
        or (hi > target and hi < cap and diff = 2)
        or (hi = cap and diff in (1, 2))
      ) then
        raise exception 'INVALID_SCORE';
      end if;
    end if;

    if ga > gb then
      sa := sa + 1;
    else
      sb := sb + 1;
    end if;

    v_clean_games := v_clean_games || jsonb_build_object('scoreA', ga, 'scoreB', gb);
  end loop;

  if greatest(sa, sb) <> needed then
    raise exception 'INVALID_SCORE';
  end if;

  w := case when sa > sb then m.entry1_id else m.entry2_id end;

  if m.status = 'completed' and m.winner_id is distinct from w then
    if m.stage = 'group' and exists (
      select 1
      from public.tournament_matches km
      where km.event_id = e.id
        and km.stage = 'knockout'
    ) then
      raise exception 'NEXT_STAGE_LOCKED';
    end if;
  end if;

  if m.stage = 'knockout' then
    select * into later
    from public.tournament_matches km
    where km.event_id = e.id
      and km.stage = 'knockout'
      and km.round = m.round + 1
      and km.bracket_position = m.bracket_position / 2
    for update;

    if found then
      if m.winner_id is distinct from w and later.status not in ('pending', 'ready') then
        raise exception 'NEXT_MATCH_STARTED';
      end if;

      if later.status in ('pending', 'ready') then
        update public.tournament_matches
        set entry1_id = case when m.bracket_position % 2 = 0 then w else entry1_id end,
            entry2_id = case when m.bracket_position % 2 = 1 then w else entry2_id end,
            status = case
              when (case when m.bracket_position % 2 = 0 then entry2_id else entry1_id end) is null
              then 'pending'
              else 'ready'
            end,
            version = version + 1
        where id = later.id;
      end if;
    end if;
  end if;

  select string_agg((j->>'scoreA') || '-' || (j->>'scoreB'), ', ')
    into v_score_text
  from jsonb_array_elements(v_clean_games) j;

  update public.tournament_matches
  set points_a = 0,
      points_b = 0,
      sets_a = sa,
      sets_b = sb,
      game_scores = v_clean_games,
      status = 'completed',
      winner_id = w,
      score = v_score_text,
      version = version + 1,
      updated_at = now()
  where id = m.id;

  update public.tournaments
  set status = 'in_progress'
  where id = t.id
    and status in ('registration_open', 'registration_closed');

  insert into public.activity_logs (user_id, tournament_id, action, details)
  values (
    auth.uid(),
    t.id,
    'COURT_SCORE_SET',
    jsonb_build_object(
      'event', e.id,
      'match', m.id,
      'score', v_score_text,
      'winner', w,
      'court', coalesce(p_court_number::text, m.court_info),
      'viaPin', (not v_is_manager and v_is_pin_ref)
    )
  );

  return jsonb_build_object(
    'success', true,
    'matchId', m.id,
    'status', 'completed',
    'winnerId', w
  );
end $$;

revoke all on function
  public.list_tournament_court_pins(uuid),
  public.set_tournament_court_pin(uuid, int, text, text)
from public, anon;

grant execute on function
  public.list_tournament_court_pins(uuid),
  public.set_tournament_court_pin(uuid, int, text, text)
to authenticated;

revoke all on function
  public.verify_court_pin(int, text, uuid),
  public.court_pin_get_board(text, int, text),
  public.vt_court_score(uuid, int, text, text, int, text),
  public.vt_set_match_score(uuid, int, jsonb, int, text)
from public;

grant execute on function
  public.verify_court_pin(int, text, uuid),
  public.court_pin_get_board(text, int, text),
  public.vt_court_score(uuid, int, text, text, int, text),
  public.vt_set_match_score(uuid, int, jsonb, int, text)
to anon, authenticated;

notify pgrst, 'reload schema';

commit;
