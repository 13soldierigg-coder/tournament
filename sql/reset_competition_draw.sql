-- Apply after supabase/migrations/20261216064237_vt_competition.sql and sql/tiered_pairing_draw.sql.
-- Allows tournament managers/admins to safely reset unpublished test draws, match schedules, and live test scores
-- (and optionally unlock committed tiered pairs back to individual approved athletes) before final publication.
begin;

create or replace function public.reset_vt_competition_draw(
  p_tournament uuid,
  p_event uuid default null,
  p_unpair_tiered boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tour public.tournaments%rowtype;
  v_ev public.tournament_events%rowtype;
  v_deleted_matches int := 0;
  v_unpaired_events int := 0;
  v_next_status text;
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

  if v_tour.status in ('completed', 'archived') then
    raise exception 'LOCKED';
  end if;

  if p_event is not null then
    perform 1
    from public.tournament_events
    where id = p_event
      and tournament_id = p_tournament;
    if not found then
      raise exception 'EVENT_NOT_FOUND';
    end if;
  end if;

  delete from public.tournament_group_members
  where group_id in (
    select id
    from public.tournament_groups
    where tournament_id = p_tournament
      and (p_event is null or event_id = p_event)
  );

  delete from public.tournament_groups
  where tournament_id = p_tournament
    and (p_event is null or event_id = p_event);

  delete from public.tournament_matches
  where tournament_id = p_tournament
    and (p_event is null or event_id = p_event);
  get diagnostics v_deleted_matches = row_count;

  update public.tournament_entries
  set is_seeded = false,
      seed_number = 0,
      medal = null
  where tournament_id = p_tournament
    and (p_event is null or event_id = p_event);

  if coalesce(p_unpair_tiered, false) then
    for v_ev in
      select *
      from public.tournament_events
      where tournament_id = p_tournament
        and (p_event is null or id = p_event)
      for update
    loop
      if public.is_tiered_pairing_event(v_ev) then
        update public.tournament_registrations
        set paired_entry_id = null
        where event_id = v_ev.id;

        delete from public.tournament_entry_members
        where entry_id in (
          select id from public.tournament_entries where event_id = v_ev.id
        );

        delete from public.tournament_entries
        where event_id = v_ev.id;

        v_unpaired_events := v_unpaired_events + 1;
      end if;
    end loop;
  end if;

  if not exists (select 1 from public.tournament_matches where tournament_id = p_tournament) then
    v_next_status := 'registration_open';
  elsif exists (
    select 1
    from public.tournament_matches
    where tournament_id = p_tournament
      and status = 'in_progress'
  ) then
    v_next_status := 'in_progress';
  else
    v_next_status := 'registration_closed';
  end if;

  update public.tournaments
  set status = v_next_status,
      updated_at = now()
  where id = p_tournament;

  insert into public.activity_logs (user_id, tournament_id, action, details)
  values (
    auth.uid(),
    p_tournament,
    'RESET_COMPETITION_DRAW',
    jsonb_build_object(
      'event_id', p_event,
      'unpair_tiered', coalesce(p_unpair_tiered, false),
      'deleted_matches', v_deleted_matches,
      'unpaired_events', v_unpaired_events,
      'tournament_status', v_next_status
    )
  );

  return jsonb_build_object(
    'success', true,
    'deleted_matches', v_deleted_matches,
    'unpaired_events', v_unpaired_events,
    'tournament_status', v_next_status
  );
end;
$$;

revoke all on function public.reset_vt_competition_draw(uuid, uuid, boolean) from public, anon;
grant execute on function public.reset_vt_competition_draw(uuid, uuid, boolean) to authenticated;

notify pgrst, 'reload schema';

commit;
