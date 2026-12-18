-- Atomic batch scheduling RPC for tournament courts and match times.
-- Run after supabase/migrations/20261216064237_vt_competition.sql.

begin;

create or replace function public.batch_schedule_vt_matches(
  p_tournament uuid,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tour public.tournaments;
  v_ids uuid[];
  v_max_courts int;
  v_found_count int;
  v_count int;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if not public.can_manage_tournament(p_tournament) then
    raise exception 'FORBIDDEN';
  end if;

  select *
  into v_tour
  from public.tournaments
  where id = p_tournament
  for update;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  if v_tour.status not in ('registration_open', 'registration_closed', 'in_progress') then
    raise exception 'LOCKED';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) < 1 then
    raise exception 'INVALID_SCHEDULE';
  end if;

  v_count := jsonb_array_length(p_items);
  v_ids := array(
    select distinct (x->>'id')::uuid
    from jsonb_array_elements(p_items) as x
  );

  if array_length(v_ids, 1) is distinct from v_count then
    raise exception 'INVALID_SCHEDULE';
  end if;

  v_max_courts := coalesce((v_tour.rules_config->>'courts_count')::int, 4);

  if exists (
    select 1
    from jsonb_to_recordset(p_items) as x(id uuid, court int, time timestamptz, minutes int)
    where x.id is null
       or x.time is null
       or x.minutes is null
       or x.court is null
       or x.minutes not between 5 and 240
       or x.court not between 1 and v_max_courts
       or (x.time at time zone 'Asia/Ho_Chi_Minh')::date not between v_tour.start_date and v_tour.end_date
  ) then
    raise exception 'INVALID_SCHEDULE';
  end if;

  perform 1
  from public.tournament_matches tm
  where tm.tournament_id = v_tour.id
    and tm.id = any(v_ids)
  for update;

  select count(*)
  into v_found_count
  from public.tournament_matches tm
  where tm.tournament_id = v_tour.id
    and tm.id = any(v_ids)
    and tm.status = 'ready'
    and tm.entry1_id is not null
    and tm.entry2_id is not null;

  if v_found_count <> v_count then
    raise exception 'INVALID_MATCH';
  end if;

  update public.tournament_matches tm
  set court_info = x.court::text,
      match_time = x.time,
      duration_minutes = x.minutes,
      version = tm.version + 1
  from jsonb_to_recordset(p_items) as x(id uuid, court int, time timestamptz, minutes int)
  where tm.id = x.id
    and tm.tournament_id = v_tour.id;

  if exists (
    select 1
    from public.tournament_matches m1
    join public.tournament_matches m2
      on m2.tournament_id = v_tour.id
     and m1.id < m2.id
    where m1.tournament_id = v_tour.id
      and (m1.id = any(v_ids) or m2.id = any(v_ids))
      and m1.status not in ('cancelled', 'completed')
      and m2.status not in ('cancelled', 'completed')
      and m1.match_time is not null
      and m2.match_time is not null
      and m1.match_time < m2.match_time + make_interval(mins => m2.duration_minutes)
      and m2.match_time < m1.match_time + make_interval(mins => m1.duration_minutes)
      and (
        m1.court_info = m2.court_info
        or exists (
          select 1
          from public.tournament_entry_members p
          join public.tournament_entry_members q using (athlete_id)
          where p.entry_id in (m1.entry1_id, m1.entry2_id)
            and q.entry_id in (m2.entry1_id, m2.entry2_id)
        )
      )
  ) then
    raise exception 'CONFLICT';
  end if;

  insert into public.activity_logs (user_id, tournament_id, action, details)
  values (
    auth.uid(),
    v_tour.id,
    'COMPETITION_BATCH_SCHEDULE',
    jsonb_build_object(
      'scheduled_count', v_count,
      'match_ids', to_jsonb(v_ids)
    )
  );

  return jsonb_build_object(
    'success', true,
    'scheduled_count', v_count
  );
end;
$$;

revoke all on function public.batch_schedule_vt_matches(uuid, jsonb) from public, anon;
grant execute on function public.batch_schedule_vt_matches(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';

commit;
