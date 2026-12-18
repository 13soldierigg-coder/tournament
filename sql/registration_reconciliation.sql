-- Apply after sql/schema.sql, sql/rpcs.sql, and sql/athlete_checkout.sql.
-- Enforces server-side authorization (tournament owner via organizers.id or JWT app_metadata.role = 'admin'),
-- private receipt access, and transactional payment reconciliation.
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vt-receipts', 'vt-receipts', false, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

-- Platform admin role lives in Supabase Auth app_metadata (never user_metadata).
create or replace function public.is_platform_admin()
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and coalesce(auth.jwt()->'app_metadata'->>'role', '') = 'admin';
$$;

-- Checks whether the signed-in user is platform admin or owns the tournament via organizers.id.
create or replace function public.can_manage_tournament(p_tournament_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and (
      public.is_platform_admin()
      or exists (
        select 1
        from public.tournaments t
        join public.organizers o on o.id = t.organizer_id
        where t.id = p_tournament_id
          and o.user_id = auth.uid()
      )
    );
$$;

-- SECURITY DEFINER avoids RLS recursion between athletes and tournament_registrations.
create or replace function public.can_view_registered_athlete(p_athlete_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and (
      public.is_platform_admin()
      or exists (
        select 1
        from public.tournament_registrations r
        join public.tournaments t on t.id = r.tournament_id
        join public.organizers o on o.id = t.organizer_id
        where (r.athlete_id = p_athlete_id or r.partner_id = p_athlete_id)
          and o.user_id = auth.uid()
      )
    );
$$;

revoke all on function public.is_platform_admin() from public;
revoke all on function public.can_manage_tournament(uuid) from public;
revoke all on function public.can_view_registered_athlete(uuid) from public;
grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.can_manage_tournament(uuid) to authenticated;
grant execute on function public.can_view_registered_athlete(uuid) to authenticated;

-- Registration writes must pass through the transactional RPCs.
drop policy if exists "Athletes can insert own registration" on public.tournament_registrations;
drop policy if exists "Organizers can manage registrations of their tournaments" on public.tournament_registrations;
revoke insert, update, delete, truncate on public.tournament_registrations, public.payment_proofs from public, anon, authenticated;
grant select on public.tournament_registrations, public.payment_proofs, public.athletes, public.organizers to authenticated;
revoke execute on function public.hold_registration_slot(uuid,uuid,uuid,uuid,text,text,text,numeric) from public, anon, authenticated;
create index if not exists vt_proofs_registration on public.payment_proofs(registration_id,created_at);
create index if not exists vt_proofs_path on public.payment_proofs(storage_path);
create index if not exists vt_entries_registration on public.tournament_entries(registration_id);

-- Allow tournament owners and platform admins to read tournament management data.
drop policy if exists "Tournament managers can read tournaments" on public.tournaments;
create policy "Tournament managers can read tournaments" on public.tournaments
  for select to authenticated
  using (public.can_manage_tournament(id));

drop policy if exists "Tournament managers can read events" on public.tournament_events;
create policy "Tournament managers can read events" on public.tournament_events
  for select to authenticated
  using (public.can_manage_tournament(tournament_id));

drop policy if exists "Tournament managers can read registrations" on public.tournament_registrations;
create policy "Tournament managers can read registrations" on public.tournament_registrations
  for select to authenticated
  using (public.can_manage_tournament(tournament_id));

drop policy if exists "Tournament managers can read entries" on public.tournament_entries;
create policy "Tournament managers can read entries" on public.tournament_entries
  for select to authenticated
  using (public.can_manage_tournament(tournament_id));

drop policy if exists "Tournament managers can read registered athletes" on public.athletes;
create policy "Tournament managers can read registered athletes" on public.athletes
  for select to authenticated
  using (public.can_view_registered_athlete(id));

-- Keep payment proofs and storage objects strictly private to the uploader, owning organizer, or admin.
drop policy if exists vt_receipt_read on public.payment_proofs;
create policy vt_receipt_read on public.payment_proofs
  for select to authenticated
  using (
    submitted_by = auth.uid()
    or exists (
      select 1
      from public.tournament_registrations r
      where r.id = payment_proofs.registration_id
        and public.can_manage_tournament(r.tournament_id)
    )
  );

drop policy if exists vt_receipt_download on storage.objects;
create policy vt_receipt_download on storage.objects
  for select to authenticated
  using (
    bucket_id = 'vt-receipts'
    and exists (
      select 1
      from public.payment_proofs p
      join public.tournament_registrations r on r.id = p.registration_id
      where p.storage_path = storage.objects.name
        and (p.submitted_by = auth.uid() or public.can_manage_tournament(r.tournament_id))
    )
  );

-- Transactional payment reconciliation RPC.
-- Locks registration and pending proof rows, verifies organizer/admin permission,
-- and transitions payment_status, status, tournament_entries, and tournament_entry_members atomically.
create or replace function public.review_vt_registration(
  p_registration uuid,
  p_paid boolean,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reg public.tournament_registrations%rowtype;
  v_tour public.tournaments%rowtype;
  v_event public.tournament_events%rowtype;
  v_athlete public.athletes%rowtype;
  v_partner_id uuid;
  v_entry_id uuid;
  v_now timestamptz := now();
  v_clean_note text := nullif(trim(p_note), '');
  v_reason text;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if p_paid is null then
    raise exception 'DECISION_REQUIRED';
  end if;

  -- Serialize with checkout and draw publication, always event before registration.
  select e.* into v_event from public.tournament_events e
    join public.tournament_registrations r on r.event_id=e.id and r.tournament_id=e.tournament_id
    where r.id=p_registration and public.can_manage_tournament(r.tournament_id)
    for update of e;
  if not found then raise exception 'FORBIDDEN'; end if;
  select * into strict v_reg from public.tournament_registrations where id=p_registration for update;
  select * into strict v_tour from public.tournaments where id=v_reg.tournament_id for share;

  if v_reg.status='approved' and v_reg.payment_status in ('paid','waived') then
    if not p_paid then raise exception 'ALREADY_APPROVED'; end if;
    select id into strict v_entry_id from public.tournament_entries where registration_id=v_reg.id;
    return jsonb_build_object('success',true,'registration_id',v_reg.id,'status','approved',
      'payment_status',v_reg.payment_status,'entry_id',v_entry_id,'reviewed_at',v_reg.reviewed_at,'admin_notes',v_reg.admin_notes);
  end if;
  if v_reg.status is null or v_reg.status not in ('pending','waitlisted') or v_reg.payment_status is distinct from
    (case when v_event.registration_fee=0 then 'waived' else 'unpaid' end)
    or v_reg.payment_amount is distinct from v_event.registration_fee
    or v_tour.status not in ('registration_open','registration_closed')
    or exists(select 1 from public.tournament_matches where event_id=v_event.id)
  then raise exception 'INVALID_REGISTRATION_STATE'; end if;

  if v_reg.payment_status='unpaid' then
    if v_reg.payment_ref is null then raise exception 'INVALID_REGISTRATION_STATE'; end if;
    perform 1 from public.payment_proofs where registration_id=v_reg.id and verified_at is null and rejected_at is null for update;
    if not found then raise exception 'NO_PENDING_RECEIPT'; end if;
  end if;
  if p_paid then
    if v_reg.status='waitlisted' and (select count(*) from public.tournament_registrations
         where event_id=v_event.id and (status='approved' or (status='pending' and (waitlist_expires_at is null or waitlist_expires_at>now())))) >= v_event.max_entries
      then raise exception 'QUOTA_EXCEEDED'; end if;
    if (select count(*) from public.tournament_entries where event_id=v_event.id and status='confirmed') >= v_event.max_entries
      then raise exception 'QUOTA_EXCEEDED'; end if;
    if v_reg.payment_status='unpaid' then
      update public.payment_proofs set verified_at=v_now, verified_by=auth.uid()
      where registration_id=v_reg.id and verified_at is null and rejected_at is null;
    end if;
    select * into v_athlete from public.athletes where id = v_reg.athlete_id;

    v_partner_id := v_reg.partner_id;
    if v_event.event_type in ('md', 'wd', 'xd') then
      if v_partner_id is null then
        select pi.accepted_by
        into v_partner_id
        from public.partner_invites pi
        where pi.registration_id = v_reg.id
          and pi.accepted_by is not null
          and pi.accepted_by is distinct from v_reg.athlete_id
        order by pi.accepted_at desc nulls last
        limit 1;
      end if;

      if v_partner_id is null and nullif(trim(v_reg.partner_name), '') is not null then
        insert into public.athletes (full_name, display_name, club)
        values (trim(v_reg.partner_name), trim(v_reg.partner_name), nullif(trim(v_reg.club), ''))
        returning id into v_partner_id;
      end if;
    end if;

    if v_event.event_type in ('md','wd','xd') and (v_partner_id is null or v_partner_id=v_reg.athlete_id)
      then raise exception 'PARTNER_REQUIRED'; end if;
    update public.tournament_registrations
    set payment_status = case when v_reg.payment_status='waived' then 'waived' else 'paid' end,
        status = 'approved',
        partner_id = coalesce(v_partner_id, partner_id),
        waitlist_expires_at = null,
        reviewed_at = v_now,
        reviewed_by = auth.uid(),
        admin_notes = v_clean_note
    where id = v_reg.id;

    select id
    into v_entry_id
    from public.tournament_entries
    where registration_id = v_reg.id
    order by created_at asc
    limit 1
    for update;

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
        v_reg.event_id,
        v_reg.id,
        coalesce(nullif(trim(v_reg.team_name), ''), v_athlete.full_name),
        nullif(trim(v_reg.club), ''),
        'confirmed'
      )
      returning id into v_entry_id;
    else
      update public.tournament_entries
      set status = 'confirmed'
      where id = v_entry_id;
    end if;

    insert into public.tournament_entry_members (entry_id, athlete_id, member_order)
    values (v_entry_id, v_reg.athlete_id, 1)
    on conflict do nothing;

    if v_event.event_type in ('md', 'wd', 'xd')
       and v_partner_id is not null
       and v_partner_id is distinct from v_reg.athlete_id then
      insert into public.tournament_entry_members (entry_id, athlete_id, member_order)
      values (v_entry_id, v_partner_id, 2)
      on conflict do nothing;
    end if;

    insert into public.activity_logs (user_id, tournament_id, action, details)
    values (
      auth.uid(),
      v_reg.tournament_id,
      case when v_reg.payment_status='waived' then 'APPROVE_FREE_REGISTRATION' else 'APPROVE_REGISTRATION_PAYMENT' end,
      jsonb_build_object(
        'registration_id', v_reg.id,
        'entry_id', v_entry_id,
        'event_id', v_reg.event_id,
        'payment_amount', v_reg.payment_amount,
        'payment_ref', v_reg.payment_ref,
        'admin_notes', v_clean_note
      )
    );

    return jsonb_build_object(
      'success', true,
      'registration_id', v_reg.id,
      'status', 'approved',
      'payment_status', case when v_reg.payment_status='waived' then 'waived' else 'paid' end,
      'entry_id', v_entry_id,
      'reviewed_at', v_now,
      'admin_notes', v_clean_note
    );
  else
    if coalesce(length(v_clean_note),0) < 4 then raise exception 'REASON_REQUIRED'; end if;
    v_reason := v_clean_note;
    update public.payment_proofs set rejected_at=v_now where registration_id=v_reg.id and verified_at is null and rejected_at is null;

    update public.tournament_registrations
    set status = 'rejected',

        waitlist_expires_at = null,
        reviewed_at = v_now,
        reviewed_by = auth.uid(),
        admin_notes = v_reason
    where id = v_reg.id;

    insert into public.activity_logs (user_id, tournament_id, action, details)
    values (
      auth.uid(),
      v_reg.tournament_id,
      'REJECT_REGISTRATION_PAYMENT',
      jsonb_build_object(
        'registration_id', v_reg.id,
        'event_id', v_reg.event_id,
        'payment_amount', v_reg.payment_amount,
        'payment_ref', v_reg.payment_ref,
        'reason', v_reason
      )
    );

    return jsonb_build_object(
      'success', true,
      'registration_id', v_reg.id,
      'status', 'rejected',
      'payment_status', v_reg.payment_status,
      'entry_id', null,
      'reviewed_at', v_now,
      'admin_notes', v_reason
    );
  end if;
end;
$$;

revoke all on function public.review_vt_registration(uuid, boolean, text) from public;
grant execute on function public.review_vt_registration(uuid, boolean, text) to authenticated;

commit;
