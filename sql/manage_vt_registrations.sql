-- Apply after sql/schema.sql, sql/rpcs.sql, sql/athlete_checkout.sql,
-- sql/registration_reconciliation.sql, sql/manual_entry_management.sql, and sql/tiered_pairing_draw.sql.
-- Enables authorized tournament owners and platform admins to safely edit or delete registrations
-- while maintaining athletes, tournament_entries, tournament_entry_members, and audit logs.
begin;

create or replace function public.update_vt_registration(
  p_registration uuid,
  p_athlete_name text,
  p_partner_name text default null,
  p_club text default null,
  p_phone text default null,
  p_event_id uuid default null,
  p_pairing_tier text default null,
  p_admin_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old_event public.tournament_events%rowtype;
  v_target_event public.tournament_events%rowtype;
  v_tour public.tournaments%rowtype;
  v_reg public.tournament_registrations%rowtype;
  v_athlete public.athletes%rowtype;
  v_partner_row public.athletes%rowtype;
  v_target_event_id uuid;
  v_now timestamptz := now();
  v_is_doubles boolean;
  v_is_tiered boolean;
  v_needs_partner boolean;
  v_has_target_matches boolean;
  v_name text;
  v_partner text;
  v_club text;
  v_phone text;
  v_clean_note text;
  v_tier text;
  v_max_slots int;
  v_active_regs int;
  v_confirmed_entries int;
  v_new_athlete_id uuid;
  v_old_partner_id uuid;
  v_new_partner_id uuid;
  v_team_name text;
  v_notes text;
  v_pay_amount numeric(12, 2);
  v_pay_status text;
  v_entry_id uuid;
  v_pair_name text;
  v_pair_club text;
  v_c1 text;
  v_c2 text;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  -- Lock event first (matching review/add RPCs), enforcing server-side authorization.
  select e.*
  into v_old_event
  from public.tournament_events e
  join public.tournament_registrations r
    on r.event_id = e.id and r.tournament_id = e.tournament_id
  where r.id = p_registration
    and public.can_manage_tournament(r.tournament_id)
  for update of e;

  if not found then
    if exists (select 1 from public.tournament_registrations where id = p_registration) then
      raise exception 'FORBIDDEN';
    else
      raise exception 'NOT_FOUND';
    end if;
  end if;

  select *
  into strict v_reg
  from public.tournament_registrations
  where id = p_registration
  for update;

  select *
  into strict v_tour
  from public.tournaments
  where id = v_reg.tournament_id
  for share;

  if v_tour.status in ('completed', 'archived') then
    raise exception 'TOURNAMENT_LOCKED';
  end if;

  v_target_event_id := coalesce(p_event_id, v_reg.event_id);

  if v_target_event_id <> v_reg.event_id then
    select *
    into v_target_event
    from public.tournament_events
    where id = v_target_event_id
      and tournament_id = v_reg.tournament_id
    for update;

    if not found then
      raise exception 'NOT_FOUND';
    end if;

    if v_tour.status not in ('draft', 'registration_open', 'registration_closed') then
      raise exception 'TOURNAMENT_LOCKED';
    end if;

    if v_reg.paired_entry_id is not null then
      raise exception 'PAIRED_ENTRY_LOCKED';
    end if;

    if exists (
      select 1
      from public.tournament_matches
      where event_id in (v_reg.event_id, v_target_event.id)
    ) then
      raise exception 'DRAW_LOCKED';
    end if;
  else
    v_target_event := v_old_event;
  end if;

  v_is_doubles := v_target_event.event_type in ('md', 'wd', 'xd');
  v_is_tiered := public.is_tiered_pairing_event(v_target_event);
  v_needs_partner := v_is_doubles and not v_is_tiered;
  v_has_target_matches := exists (
    select 1 from public.tournament_matches where event_id = v_target_event.id
  );

  v_name := nullif(trim(coalesce(p_athlete_name, '')), '');
  if v_name is null then
    raise exception 'INVALID_PLAYER';
  end if;

  if v_needs_partner then
    v_partner := nullif(trim(coalesce(p_partner_name, '')), '');
    if v_partner is null then
      raise exception 'PARTNER_REQUIRED';
    end if;
    if lower(v_partner) = lower(v_name) then
      raise exception 'SAME_PARTNER';
    end if;
  else
    v_partner := null;
  end if;

  v_club := nullif(trim(coalesce(p_club, '')), '');
  v_phone := nullif(regexp_replace(trim(coalesce(p_phone, '')), '[\s.\-]+', '', 'g'), '');
  v_clean_note := nullif(trim(coalesce(p_admin_notes, '')), '');

  if v_is_tiered then
    v_tier := upper(nullif(trim(coalesce(p_pairing_tier, '')), ''));
    if v_tier is not null then
      if v_target_event.event_type = 'xd' then
        if v_tier not in ('M', 'F', 'MA', 'MB', 'MC', 'MD', 'FA', 'FB', 'FC', 'FD') then
          raise exception 'INVALID_PAIRING_TIER';
        end if;
      else
        if v_tier not in ('A', 'B', 'C', 'D') then
          raise exception 'INVALID_PAIRING_TIER';
        end if;
      end if;
    end if;
    if v_has_target_matches and v_tier is distinct from v_reg.pairing_tier then
      raise exception 'DRAW_LOCKED';
    end if;
  else
    v_tier := null;
  end if;

  select *
  into strict v_athlete
  from public.athletes
  where id = v_reg.athlete_id
  for update;

  if v_target_event.id <> v_reg.event_id then
    if v_athlete.user_id is not null and exists (
      select 1
      from public.tournament_registrations
      where event_id = v_target_event.id
        and id <> v_reg.id
        and athlete_id = v_athlete.id
        and status in ('pending', 'approved', 'waitlisted')
    ) then
      raise exception 'DUPLICATE_EVENT_ATHLETE';
    end if;

    if v_reg.status in ('approved', 'pending') then
      v_max_slots := case
        when v_is_tiered then v_target_event.max_entries * 2
        else v_target_event.max_entries
      end;

      select count(*)
      into v_active_regs
      from public.tournament_registrations
      where event_id = v_target_event.id
        and id <> v_reg.id
        and (
          status = 'approved'
          or (status = 'pending' and (waitlist_expires_at is null or waitlist_expires_at > v_now))
        );

      if not v_is_tiered then
        select count(*)
        into v_confirmed_entries
        from public.tournament_entries
        where event_id = v_target_event.id
          and status = 'confirmed';

        if greatest(v_active_regs, v_confirmed_entries) + 1 > v_target_event.max_entries then
          raise exception 'QUOTA_EXCEEDED';
        end if;
      else
        if v_active_regs + 1 > v_max_slots then
          raise exception 'QUOTA_EXCEEDED';
        end if;
      end if;
    end if;
  end if;

  -- Update primary athlete safely without mutating another registration's guest record.
  if v_athlete.user_id is null and exists (
    select 1
    from public.tournament_registrations
    where id <> v_reg.id
      and (athlete_id = v_athlete.id or partner_id = v_athlete.id)
  ) then
    insert into public.athletes (full_name, display_name, phone, club)
    values (v_name, v_name, v_phone, v_club)
    returning id into v_new_athlete_id;
  else
    update public.athletes
    set full_name = v_name,
        display_name = v_name,
        phone = v_phone,
        club = v_club,
        updated_at = v_now
    where id = v_athlete.id;
    v_new_athlete_id := v_athlete.id;
  end if;

  -- Update or assign partner athlete when event is fixed-pair doubles.
  v_old_partner_id := v_reg.partner_id;
  if v_needs_partner then
    if v_old_partner_id is not null then
      select *
      into v_partner_row
      from public.athletes
      where id = v_old_partner_id
      for update;

      if found and v_partner_row.user_id is null and not exists (
        select 1
        from public.tournament_registrations
        where id <> v_reg.id
          and (athlete_id = v_partner_row.id or partner_id = v_partner_row.id)
      ) then
        update public.athletes
        set full_name = v_partner,
            display_name = v_partner,
            club = v_club,
            updated_at = v_now
        where id = v_partner_row.id;
        v_new_partner_id := v_partner_row.id;
      elsif found and v_partner_row.user_id is not null and lower(trim(v_partner_row.full_name)) = lower(v_partner) then
        v_new_partner_id := v_partner_row.id;
      else
        insert into public.athletes (full_name, display_name, club)
        values (v_partner, v_partner, v_club)
        returning id into v_new_partner_id;
      end if;
    else
      if v_reg.status = 'approved' then
        insert into public.athletes (full_name, display_name, club)
        values (v_partner, v_partner, v_club)
        returning id into v_new_partner_id;
      else
        v_new_partner_id := null;
      end if;
    end if;

    if v_new_partner_id = v_new_athlete_id then
      insert into public.athletes (full_name, display_name, club)
      values (v_partner, v_partner, v_club)
      returning id into v_new_partner_id;
    end if;
  else
    v_new_partner_id := null;
  end if;

  v_team_name := case
    when v_partner is not null then v_name || ' / ' || v_partner
    else v_name
  end;

  v_notes := case
    when coalesce(v_reg.payment_ref, '') like 'MAN%' then
      case
        when v_phone is not null then 'BTC thêm thủ công · Contact ' || v_phone
        else 'BTC thêm thủ công'
      end
    else
      case
        when v_phone is not null then 'Contact ' || v_phone
        else null
      end
  end;

  if v_target_event.id <> v_reg.event_id and v_reg.status in ('pending', 'waitlisted') then
    v_pay_amount := v_target_event.registration_fee;
    v_pay_status := case
      when v_target_event.registration_fee = 0 then 'waived'
      when v_reg.payment_status = 'waived' then 'unpaid'
      else v_reg.payment_status
    end;
  else
    v_pay_amount := v_reg.payment_amount;
    v_pay_status := v_reg.payment_status;
  end if;

  update public.tournament_registrations
  set event_id = v_target_event.id,
      athlete_id = v_new_athlete_id,
      partner_id = v_new_partner_id,
      partner_name = v_partner,
      team_name = v_team_name,
      club = v_club,
      payment_amount = v_pay_amount,
      payment_status = v_pay_status,
      notes = v_notes,
      admin_notes = v_clean_note,
      pairing_tier = v_tier
  where id = v_reg.id;

  -- Synchronize official tournament_entries & members.
  if v_reg.paired_entry_id is not null then
    v_entry_id := v_reg.paired_entry_id;

    if v_new_athlete_id <> v_reg.athlete_id then
      update public.tournament_entry_members
      set athlete_id = v_new_athlete_id
      where entry_id = v_entry_id
        and athlete_id = v_reg.athlete_id;
    end if;

    select
      string_agg(trim(a.full_name), ' / ' order by tem.member_order),
      max(case when tem.member_order = 1 then nullif(trim(coalesce(pr.club, a.club, '')), '') end),
      max(case when tem.member_order = 2 then nullif(trim(coalesce(pr.club, a.club, '')), '') end)
    into v_pair_name, v_c1, v_c2
    from public.tournament_entry_members tem
    join public.athletes a on a.id = tem.athlete_id
    left join public.tournament_registrations pr
      on pr.paired_entry_id = tem.entry_id
     and pr.athlete_id = tem.athlete_id
    where tem.entry_id = v_entry_id;

    if v_c1 is not null and v_c2 is not null then
      if lower(v_c1) = lower(v_c2) then
        v_pair_club := v_c1;
      else
        v_pair_club := v_c1 || ' / ' || v_c2;
      end if;
    else
      v_pair_club := coalesce(v_c1, v_c2);
    end if;

    update public.tournament_entries
    set name = coalesce(nullif(v_pair_name, ''), name),
        club = v_pair_club
    where id = v_entry_id;
  else
    select id
    into v_entry_id
    from public.tournament_entries
    where registration_id = v_reg.id
    order by created_at asc
    limit 1
    for update;

    if v_is_tiered or v_reg.status <> 'approved' then
      if v_entry_id is not null then
        delete from public.tournament_entries where id = v_entry_id;
        v_entry_id := null;
      end if;
    else
      if v_entry_id is null then
        insert into public.tournament_entries (
          tournament_id,
          event_id,
          registration_id,
          name,
          club,
          status
        )
        values (
          v_reg.tournament_id,
          v_target_event.id,
          v_reg.id,
          v_team_name,
          v_club,
          'confirmed'
        )
        returning id into v_entry_id;
      else
        update public.tournament_entries
        set event_id = v_target_event.id,
            name = v_team_name,
            club = v_club
        where id = v_entry_id;
      end if;

      delete from public.tournament_entry_members where entry_id = v_entry_id;

      insert into public.tournament_entry_members (entry_id, athlete_id, member_order)
      values (v_entry_id, v_new_athlete_id, 1);

      if v_needs_partner
         and v_new_partner_id is not null
         and v_new_partner_id is distinct from v_new_athlete_id then
        insert into public.tournament_entry_members (entry_id, athlete_id, member_order)
        values (v_entry_id, v_new_partner_id, 2);
      end if;
    end if;
  end if;

  -- Remove detached guest partner record if no longer referenced anywhere.
  if v_old_partner_id is not null
     and v_old_partner_id is distinct from v_new_partner_id
     and v_old_partner_id is distinct from v_new_athlete_id then
    delete from public.athletes a
    where a.id = v_old_partner_id
      and a.user_id is null
      and not exists (
        select 1 from public.tournament_registrations r
        where r.athlete_id = a.id or r.partner_id = a.id
      )
      and not exists (
        select 1 from public.tournament_entry_members m
        where m.athlete_id = a.id
      )
      and not exists (
        select 1 from public.athlete_stats s
        where s.athlete_id = a.id
      )
      and not exists (
        select 1 from public.partner_invites p
        where p.accepted_by = a.id
      );
  end if;

  insert into public.activity_logs (user_id, tournament_id, action, details)
  values (
    auth.uid(),
    v_reg.tournament_id,
    'UPDATE_REGISTRATION',
    jsonb_build_object(
      'registration_id', v_reg.id,
      'old_event_id', v_reg.event_id,
      'event_id', v_target_event.id,
      'entry_id', v_entry_id,
      'team_name', v_team_name,
      'club', v_club,
      'pairing_tier', v_tier
    )
  );

  return jsonb_build_object(
    'success', true,
    'registration_id', v_reg.id,
    'entry_id', v_entry_id,
    'team_name', v_team_name
  );
end;
$$;

create or replace function public.delete_vt_registration(
  p_registration uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_event public.tournament_events%rowtype;
  v_tour public.tournaments%rowtype;
  v_reg public.tournament_registrations%rowtype;
  v_paired_entry_id uuid;
  v_direct_entry_id uuid;
  v_athlete_id uuid;
  v_partner_id uuid;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  select e.*
  into v_event
  from public.tournament_events e
  join public.tournament_registrations r
    on r.event_id = e.id and r.tournament_id = e.tournament_id
  where r.id = p_registration
    and public.can_manage_tournament(r.tournament_id)
  for update of e;

  if not found then
    if exists (select 1 from public.tournament_registrations where id = p_registration) then
      raise exception 'FORBIDDEN';
    else
      raise exception 'NOT_FOUND';
    end if;
  end if;

  select *
  into strict v_reg
  from public.tournament_registrations
  where id = p_registration
  for update;

  select *
  into strict v_tour
  from public.tournaments
  where id = v_reg.tournament_id
  for share;

  if v_tour.status in ('completed', 'archived') then
    raise exception 'TOURNAMENT_LOCKED';
  end if;

  v_paired_entry_id := v_reg.paired_entry_id;

  select id
  into v_direct_entry_id
  from public.tournament_entries
  where registration_id = v_reg.id
  limit 1
  for update;

  if (v_paired_entry_id is not null or v_direct_entry_id is not null)
     and exists (
       select 1
       from public.tournament_matches
       where event_id = v_reg.event_id
     ) then
    raise exception 'DRAW_LOCKED';
  end if;

  -- Unpair committed tiered entry cleanly so the partner returns to the pool without orphaned entries.
  if v_paired_entry_id is not null then
    update public.tournament_registrations
    set paired_entry_id = null
    where paired_entry_id = v_paired_entry_id;

    delete from public.tournament_entries
    where id = v_paired_entry_id;
  end if;

  delete from public.tournament_entries
  where registration_id = v_reg.id;

  v_athlete_id := v_reg.athlete_id;
  v_partner_id := v_reg.partner_id;

  delete from public.tournament_registrations
  where id = v_reg.id;

  delete from public.athletes a
  where a.id in (v_athlete_id, v_partner_id)
    and a.user_id is null
    and not exists (
      select 1 from public.tournament_registrations r
      where r.athlete_id = a.id or r.partner_id = a.id
    )
    and not exists (
      select 1 from public.tournament_entry_members m
      where m.athlete_id = a.id
    )
    and not exists (
      select 1 from public.athlete_stats s
      where s.athlete_id = a.id
    )
    and not exists (
      select 1 from public.partner_invites p
      where p.accepted_by = a.id
    );

  insert into public.activity_logs (user_id, tournament_id, action, details)
  values (
    auth.uid(),
    v_reg.tournament_id,
    'DELETE_REGISTRATION',
    jsonb_build_object(
      'registration_id', v_reg.id,
      'event_id', v_reg.event_id,
      'team_name', v_reg.team_name,
      'status', v_reg.status,
      'payment_status', v_reg.payment_status,
      'unpaired_entry_id', v_paired_entry_id
    )
  );

  return jsonb_build_object(
    'success', true,
    'deleted_id', v_reg.id,
    'unpaired_entry_id', v_paired_entry_id
  );
end;
$$;

revoke all on function public.update_vt_registration(uuid, text, text, text, text, uuid, text, text) from public, anon;
revoke all on function public.delete_vt_registration(uuid) from public, anon;
grant execute on function public.update_vt_registration(uuid, text, text, text, text, uuid, text, text) to authenticated;
grant execute on function public.delete_vt_registration(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
