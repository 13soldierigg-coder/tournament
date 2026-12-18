-- Apply after sql/schema.sql, sql/rpcs.sql, sql/athlete_checkout.sql, sql/registration_reconciliation.sql,
-- supabase/migrations/20261216064237_vt_competition.sql, and sql/manual_entry_management.sql.
-- Enables tiered skill pairing ("Chia trình – Bốc thăm ghép cặp") for doubles events (md, wd, xd).
begin;

-- 1. Schema extensions for individual tiered registrations and committed pair links
alter table public.tournament_registrations
  add column if not exists pairing_tier text,
  add column if not exists paired_entry_id uuid references public.tournament_entries(id) on delete set null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'chk_registrations_pairing_tier'
      and conrelid = 'public.tournament_registrations'::regclass
  ) then
    alter table public.tournament_registrations
      add constraint chk_registrations_pairing_tier
      check (
        pairing_tier is null
        or pairing_tier in (
          'A', 'B', 'C', 'D',
          'MA', 'MB', 'MC', 'MD',
          'FA', 'FB', 'FC', 'FD',
          'M', 'F'
        )
      );
  end if;
end;
$$;

create index if not exists idx_registrations_paired_entry
  on public.tournament_registrations(paired_entry_id);

-- 2. Immutable helper: detects whether an event uses individual tiered pairing
create or replace function public.is_tiered_pairing_event(p_event public.tournament_events)
returns boolean
language sql
immutable
as $$
  select p_event.event_type in ('md', 'wd', 'xd')
    and coalesce(p_event.stage_configs->>'pairing_mode', 'fixed_pair') = 'draw_tiered';
$$;

-- 3. Update hold_registration_slot: individual tiered doubles allow 2 * max_entries athletes
create or replace function public.hold_registration_slot(
  p_tournament_id uuid,
  p_event_id uuid,
  p_athlete_id uuid,
  p_partner_id uuid default null,
  p_partner_name text default null,
  p_team_name text default '',
  p_club text default null,
  p_payment_amount numeric default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tournament record;
  v_event public.tournament_events%rowtype;
  v_current_count int;
  v_max_slots int;
  v_existing_reg uuid;
  v_new_reg_id uuid;
  v_expires_at timestamptz;
  v_resolved_team_name text;
  v_actor_athlete_id uuid;
begin
  if auth.uid() is null then
    return jsonb_build_object('success', false, 'code', 'UNAUTHENTICATED');
  end if;

  select id into v_actor_athlete_id from athletes where user_id = auth.uid();
  if v_actor_athlete_id is null or p_athlete_id is distinct from v_actor_athlete_id then
    return jsonb_build_object('success', false, 'code', 'UNAUTHORIZED');
  end if;

  select id, status, is_public, registration_deadline
  into v_tournament
  from tournaments
  where id = p_tournament_id;

  if not found then
    return jsonb_build_object(
      'success', false,
      'code', 'TOURNAMENT_NOT_FOUND',
      'message', 'Không tìm thấy giải đấu'
    );
  end if;

  if v_tournament.status != 'registration_open' then
    return jsonb_build_object(
      'success', false,
      'code', 'REGISTRATION_CLOSED',
      'message', 'Giải đấu hiện không mở tiếp nhận đăng ký'
    );
  end if;

  if v_tournament.registration_deadline is not null and now() > v_tournament.registration_deadline then
    return jsonb_build_object(
      'success', false,
      'code', 'DEADLINE_PASSED',
      'message', 'Đã hết thời hạn đăng ký thi đấu'
    );
  end if;

  select *
  into v_event
  from tournament_events
  where id = p_event_id and tournament_id = p_tournament_id
  for update;

  if not found then
    return jsonb_build_object(
      'success', false,
      'code', 'EVENT_NOT_FOUND',
      'message', 'Nội dung thi đấu không hợp lệ'
    );
  end if;

  v_max_slots := case
    when public.is_tiered_pairing_event(v_event) then v_event.max_entries * 2
    else v_event.max_entries
  end;

  select id into v_existing_reg
  from tournament_registrations
  where tournament_id = p_tournament_id
    and event_id = p_event_id
    and (athlete_id = p_athlete_id or partner_id = p_athlete_id)
    and status in ('pending', 'approved', 'waitlisted');

  if found then
    return jsonb_build_object(
      'success', false,
      'code', 'ALREADY_REGISTERED',
      'message', 'Vận động viên đã có hồ sơ đăng ký trong nội dung này'
    );
  end if;

  select count(*)
  into v_current_count
  from tournament_registrations
  where tournament_id = p_tournament_id
    and event_id = p_event_id
    and (
      status = 'approved'
      or (status = 'pending' and (waitlist_expires_at is null or waitlist_expires_at > now()))
    );

  if v_current_count >= v_max_slots then
    return jsonb_build_object(
      'success', false,
      'code', 'QUOTA_EXCEEDED',
      'message', 'Nội dung này đã đủ số lượng đăng ký (Quota đầy)',
      'current_count', v_current_count,
      'max_entries', v_max_slots
    );
  end if;

  v_expires_at := now() + interval '15 minutes';

  if p_team_name is null or length(trim(p_team_name)) = 0 then
    v_resolved_team_name := 'Team ' || coalesce(p_club, 'Badminton');
  else
    v_resolved_team_name := trim(p_team_name);
  end if;

  insert into tournament_registrations (
    tournament_id,
    event_id,
    athlete_id,
    partner_id,
    partner_name,
    team_name,
    club,
    status,
    payment_status,
    payment_amount,
    waitlist_expires_at,
    registered_at
  ) values (
    p_tournament_id,
    p_event_id,
    p_athlete_id,
    p_partner_id,
    p_partner_name,
    v_resolved_team_name,
    p_club,
    'pending',
    'unpaid',
    v_event.registration_fee,
    v_expires_at,
    now()
  )
  returning id into v_new_reg_id;

  insert into activity_logs (user_id, tournament_id, action, details)
  values (
    auth.uid(),
    p_tournament_id,
    'HOLD_REGISTRATION_SLOT',
    jsonb_build_object(
      'registration_id', v_new_reg_id,
      'event_id', p_event_id,
      'athlete_id', p_athlete_id,
      'expires_at', v_expires_at,
      'current_count', v_current_count + 1,
      'max_entries', v_max_slots
    )
  );

  return jsonb_build_object(
    'success', true,
    'registration_id', v_new_reg_id,
    'expires_at', v_expires_at,
    'remaining_slots', v_max_slots - (v_current_count + 1),
    'message', 'Đã giữ chỗ thành công trong 15 phút'
  );
end;
$$;

revoke execute on function public.hold_registration_slot(uuid, uuid, uuid, uuid, text, text, text, numeric) from public, anon, authenticated;

-- 4. Update athlete_checkout & submit_vt_receipt: individual checkout for tiered doubles
create or replace function public.athlete_checkout(
  p_event uuid, p_name text, p_phone text, p_club text, p_partner text, p_fee numeric
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  e tournament_events%rowtype;
  t tournaments%rowtype;
  r tournament_registrations%rowtype;
  a uuid;
  result jsonb;
  bank jsonb;
  v_is_tiered boolean;
begin
  select id into a from athletes where user_id=auth.uid();
  if auth.uid() is null then raise exception 'PROFILE_REQUIRED'; end if;
  if a is null then
    if nullif(trim(p_name),'') is null then raise exception 'INVALID_PLAYER'; end if;
    insert into public.athletes(user_id,full_name,display_name)
      values(auth.uid(),trim(p_name),trim(p_name))
      on conflict(user_id) do update set user_id=excluded.user_id returning id into a;
  end if;
  select * into e from tournament_events where id=p_event for update;
  select * into t from tournaments where id=e.tournament_id and is_public and sport_type='badminton' for share;
  if not found or e.registration_fee is distinct from p_fee then raise exception 'EVENT_CHANGED'; end if;
  v_is_tiered := public.is_tiered_pairing_event(e);
  bank := t.rules_config->'bank_account';
  select * into r from tournament_registrations where event_id=e.id and athlete_id=a
    and status in ('pending','approved','waitlisted','rejected') order by (status='rejected'), registered_at desc limit 1 for update;
  if found and r.status='pending' and r.waitlist_expires_at<=now()
     and not exists(select 1 from payment_proofs where registration_id=r.id) then
     update tournament_registrations set status='withdrawn' where id=r.id;
     r.id:=null;
  end if;
  if r.id is not null then
    if r.status='rejected' then
      return jsonb_build_object('id',r.id,'state','rejected','reason',r.admin_notes,'ref',r.payment_ref,'team',r.team_name,'fee',r.payment_amount);
    end if;
    if r.payment_status in ('paid','waived') or exists(select 1 from payment_proofs where registration_id=r.id) then
      return jsonb_build_object('id',r.id,'state',case when r.payment_status='paid' then 'paid' when r.status='approved' then 'approved' else 'submitted' end,'ref',r.payment_ref,'team',r.team_name,'fee',r.payment_amount);
    end if;
    if r.status<>'pending' or r.payment_amount<>p_fee or r.payment_ref is null then raise exception 'EXISTING_REGISTRATION'; end if;
    if r.waitlist_expires_at<=now() then raise exception 'EXPIRED_CONTACT_ORGANIZER'; end if;
  else
    if t.status<>'registration_open' or t.registration_deadline<now() or exists(select 1 from tournament_matches where tournament_id=t.id)
      then raise exception 'REGISTRATION_CLOSED'; end if;
    if nullif(trim(p_name),'') is null or p_phone is null or p_phone !~ '^(0|[+]84)[0-9]{9}$'
       or (e.event_type in ('md','wd','xd') and not v_is_tiered and nullif(trim(p_partner),'') is null) then raise exception 'INVALID_PLAYER'; end if;
    if e.event_type in ('ms','ws') or v_is_tiered then p_partner:=null; else p_partner:=nullif(trim(p_partner),''); end if;
    p_club:=nullif(trim(p_club),'');
    if p_fee>0 and (coalesce(bank->>'accountNumber','') in ('','0988889999') or nullif(trim(bank->>'accountHolder'),'') is null) then raise exception 'MISSING_BANK'; end if;
    update public.athletes
      set phone=coalesce(nullif(phone,''),p_phone),
          club=coalesce(nullif(club,''),p_club),
          updated_at=now()
      where id=a;
    result:=public.hold_registration_slot(t.id,e.id,a,null,p_partner,concat_ws(' / ',trim(p_name),p_partner),p_club,e.registration_fee);
    if not coalesce((result->>'success')::boolean,false) then return result; end if;
    update tournament_registrations set payment_ref='VT'||upper(left(replace(id::text,'-',''),16)),
      notes='Contact '||p_phone, payment_status=case when p_fee=0 then 'waived' else 'unpaid' end,
      waitlist_expires_at=case when p_fee=0 then null else waitlist_expires_at end
      where id=(result->>'registration_id')::uuid returning * into r;
  end if;
  return jsonb_build_object('id',r.id,'state',case when p_fee=0 then 'submitted' else 'pending' end,
    'ref',r.payment_ref,'expires',r.waitlist_expires_at,'team',r.team_name,'fee',r.payment_amount,'bank',bank);
end;
$$;

create or replace function public.submit_vt_receipt(p_registration uuid, p_path text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare
  r tournament_registrations%rowtype;
  e tournament_events%rowtype;
  v_max_slots int;
begin
  select ev.* into e from tournament_events ev join tournament_registrations reg on reg.event_id=ev.id
    join athletes a on reg.athlete_id=a.id and a.user_id=auth.uid() where reg.id=p_registration for update of ev;
  select * into r from tournament_registrations where id=p_registration
    and athlete_id in (select id from athletes where user_id=auth.uid()) for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  v_max_slots := case
    when public.is_tiered_pairing_event(e) then e.max_entries * 2
    else e.max_entries
  end;
  if exists(select 1 from payment_proofs where registration_id=r.id and storage_path=p_path and rejected_at is null)
    then return true; end if;
  if r.status='rejected' then
    perform 1 from tournaments where id=r.tournament_id for share;
    if not exists(select 1 from tournaments where id=r.tournament_id and status in ('registration_open','registration_closed'))
      or exists(select 1 from tournament_matches where event_id=r.event_id)
      or exists(select 1 from tournament_registrations where event_id=r.event_id and athlete_id=r.athlete_id and status in ('pending','approved','waitlisted'))
      or (select count(*) from tournament_registrations where event_id=r.event_id and
          (status='approved' or (status='pending' and (waitlist_expires_at is null or waitlist_expires_at>now())))) >= v_max_slots
      then raise exception 'QUOTA_OR_DRAW_LOCKED'; end if;
    update payment_proofs set rejected_at=coalesce(rejected_at,r.reviewed_at,now()) where registration_id=r.id;
  elsif r.status is distinct from 'pending' or r.waitlist_expires_at is null or r.waitlist_expires_at<=now()
    then raise exception 'INVALID_RECEIPT';
  end if;
  if r.payment_status is distinct from 'unpaid' or r.payment_amount is distinct from e.registration_fee
    or p_path not like auth.uid()::text||'/'||r.id::text||'/%'
    or not exists(select 1 from storage.objects where bucket_id='vt-receipts' and name=p_path)
    then raise exception 'INVALID_RECEIPT'; end if;
  insert into payment_proofs(registration_id,storage_path,submitted_by) values(r.id,p_path,auth.uid());
  update tournament_registrations set waitlist_expires_at=null,status='pending',admin_notes=null,reviewed_at=null,reviewed_by=null where id=r.id;
  return true;
end;
$$;

revoke all on function public.athlete_checkout(uuid, text, text, text, text, numeric), public.submit_vt_receipt(uuid, text) from public;
grant execute on function public.athlete_checkout(uuid, text, text, text, text, numeric), public.submit_vt_receipt(uuid, text) to authenticated;

-- 5. Update review_vt_registration: allow individual approval without immediate tournament_entry when tiered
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
  v_is_tiered boolean;
  v_is_individual_tiered boolean;
  v_max_slots int;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if p_paid is null then
    raise exception 'DECISION_REQUIRED';
  end if;

  select e.* into v_event from public.tournament_events e
    join public.tournament_registrations r on r.event_id=e.id and r.tournament_id=e.tournament_id
    where r.id=p_registration and public.can_manage_tournament(r.tournament_id)
    for update of e;
  if not found then raise exception 'FORBIDDEN'; end if;
  select * into strict v_reg from public.tournament_registrations where id=p_registration for update;
  select * into strict v_tour from public.tournaments where id=v_reg.tournament_id for share;

  v_is_tiered := public.is_tiered_pairing_event(v_event);
  v_is_individual_tiered := v_is_tiered
    and v_reg.partner_id is null
    and nullif(trim(v_reg.partner_name), '') is null;
  v_max_slots := case when v_is_tiered then v_event.max_entries * 2 else v_event.max_entries end;

  if v_reg.status='approved' and v_reg.payment_status in ('paid','waived') then
    if not p_paid then raise exception 'ALREADY_APPROVED'; end if;
    select coalesce(
      v_reg.paired_entry_id,
      (select id from public.tournament_entries where registration_id=v_reg.id limit 1)
    ) into v_entry_id;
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
         where event_id=v_event.id and (status='approved' or (status='pending' and (waitlist_expires_at is null or waitlist_expires_at>now())))) >= v_max_slots
      then raise exception 'QUOTA_EXCEEDED'; end if;

    if not v_is_individual_tiered then
      if (select count(*) from public.tournament_entries where event_id=v_event.id and status='confirmed') >= v_event.max_entries
        then raise exception 'QUOTA_EXCEEDED'; end if;
    else
      if (select count(*) from public.tournament_registrations where event_id=v_event.id and status='approved') >= v_max_slots
        then raise exception 'QUOTA_EXCEEDED'; end if;
    end if;

    if v_reg.payment_status='unpaid' then
      update public.payment_proofs set verified_at=v_now, verified_by=auth.uid()
      where registration_id=v_reg.id and verified_at is null and rejected_at is null;
    end if;

    select * into v_athlete from public.athletes where id = v_reg.athlete_id;

    v_partner_id := v_reg.partner_id;
    if v_event.event_type in ('md', 'wd', 'xd') and not v_is_individual_tiered then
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

      if v_partner_id is null or v_partner_id = v_reg.athlete_id then
        raise exception 'PARTNER_REQUIRED';
      end if;
    end if;

    update public.tournament_registrations
    set payment_status = case when v_reg.payment_status='waived' then 'waived' else 'paid' end,
        status = 'approved',
        partner_id = coalesce(v_partner_id, partner_id),
        waitlist_expires_at = null,
        reviewed_at = v_now,
        reviewed_by = auth.uid(),
        admin_notes = v_clean_note
    where id = v_reg.id;

    if v_is_individual_tiered then
      v_entry_id := v_reg.paired_entry_id;
    else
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
        'admin_notes', v_clean_note,
        'tiered_individual', v_is_individual_tiered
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

-- 6. Update add_manual_vt_entries & confirm_manual_vt_registration for tiered pairing
create or replace function public.add_manual_vt_entries(
  p_event uuid,
  p_entries jsonb,
  p_settlement text default 'paid',
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_event public.tournament_events%rowtype;
  v_tour public.tournaments%rowtype;
  v_item jsonb;
  v_now timestamptz := now();
  v_clean_note text := nullif(trim(p_note), '');
  v_settlement text := coalesce(nullif(trim(p_settlement), ''), 'paid');
  v_batch_size int;
  v_active_regs int;
  v_confirmed_entries int;
  v_is_tiered boolean;
  v_max_regs int;
  v_status text;
  v_pay_status text;
  v_pay_amount numeric(12, 2);
  v_name text;
  v_partner text;
  v_club text;
  v_phone text;
  v_tier text;
  v_notes text;
  v_team_name text;
  v_athlete_id uuid;
  v_partner_id uuid;
  v_reg_id uuid;
  v_entry_id uuid;
  v_ref text;
  v_reg_ids uuid[] := '{}'::uuid[];
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if v_settlement not in ('paid', 'waived', 'pending') then
    raise exception 'INVALID_SETTLEMENT';
  end if;

  if p_entries is null
     or jsonb_typeof(p_entries) <> 'array'
     or jsonb_array_length(p_entries) < 1
     or jsonb_array_length(p_entries) > 128 then
    raise exception 'INVALID_ENTRIES';
  end if;

  select e.*
  into v_event
  from public.tournament_events e
  where e.id = p_event
    and public.can_manage_tournament(e.tournament_id)
  for update;

  if not found then
    raise exception 'FORBIDDEN';
  end if;

  select *
  into strict v_tour
  from public.tournaments
  where id = v_event.tournament_id
  for share;

  if v_tour.status not in ('draft', 'registration_open', 'registration_closed') then
    raise exception 'TOURNAMENT_LOCKED';
  end if;

  if exists (select 1 from public.tournament_matches where event_id = v_event.id) then
    raise exception 'DRAW_LOCKED';
  end if;

  v_batch_size := jsonb_array_length(p_entries);
  v_is_tiered := public.is_tiered_pairing_event(v_event);
  v_max_regs := case when v_is_tiered then v_event.max_entries * 2 else v_event.max_entries end;

  select count(*)
  into v_active_regs
  from public.tournament_registrations
  where event_id = v_event.id
    and (
      status = 'approved'
      or (status = 'pending' and (waitlist_expires_at is null or waitlist_expires_at > v_now))
    );

  select count(*)
  into v_confirmed_entries
  from public.tournament_entries
  where event_id = v_event.id
    and status = 'confirmed';

  if v_is_tiered then
    if v_active_regs + v_batch_size > v_max_regs then
      raise exception 'QUOTA_EXCEEDED';
    end if;
  else
    if greatest(v_active_regs, v_confirmed_entries) + v_batch_size > v_event.max_entries then
      raise exception 'QUOTA_EXCEEDED';
    end if;
  end if;

  if v_settlement = 'paid' then
    v_status := 'approved';
    v_pay_status := case when v_event.registration_fee = 0 then 'waived' else 'paid' end;
    v_pay_amount := v_event.registration_fee;
  elsif v_settlement = 'waived' then
    v_status := 'approved';
    v_pay_status := 'waived';
    v_pay_amount := 0;
  else
    v_status := 'pending';
    v_pay_status := case when v_event.registration_fee = 0 then 'waived' else 'unpaid' end;
    v_pay_amount := v_event.registration_fee;
  end if;

  for v_item in select value from jsonb_array_elements(p_entries) loop
    v_name := nullif(trim(coalesce(v_item->>'athlete_name', '')), '');
    v_partner := nullif(trim(coalesce(v_item->>'partner_name', '')), '');
    v_club := nullif(trim(coalesce(v_item->>'club', '')), '');
    v_phone := nullif(regexp_replace(trim(coalesce(v_item->>'phone', '')), '[\s.\-]+', '', 'g'), '');
    v_tier := upper(nullif(trim(coalesce(v_item->>'pairing_tier', '')), ''));

    if v_tier is not null and v_tier not in (
      'A', 'B', 'C', 'D',
      'MA', 'MB', 'MC', 'MD',
      'FA', 'FB', 'FC', 'FD',
      'M', 'F'
    ) then
      raise exception 'INVALID_PAIRING_TIER';
    end if;

    if v_name is null then
      raise exception 'INVALID_PLAYER';
    end if;

    if v_event.event_type in ('md', 'wd', 'xd') and not v_is_tiered then
      if v_partner is null then
        raise exception 'PARTNER_REQUIRED';
      end if;
    else
      v_partner := null;
    end if;

    insert into public.athletes (full_name, display_name, phone, club)
    values (v_name, v_name, v_phone, v_club)
    returning id into v_athlete_id;

    if v_partner is not null then
      insert into public.athletes (full_name, display_name, club)
      values (v_partner, v_partner, v_club)
      returning id into v_partner_id;
    else
      v_partner_id := null;
    end if;

    v_team_name := case
      when v_partner is not null then v_name || ' / ' || v_partner
      else v_name
    end;

    v_reg_id := gen_random_uuid();
    v_ref := 'MAN' || upper(left(replace(v_reg_id::text, '-', ''), 13));
    v_notes := case
      when v_phone is not null then 'BTC thêm thủ công · Contact ' || v_phone
      else 'BTC thêm thủ công'
    end;

    insert into public.tournament_registrations (
      id,
      tournament_id,
      event_id,
      athlete_id,
      partner_id,
      partner_name,
      team_name,
      club,
      pairing_tier,
      status,
      payment_status,
      payment_amount,
      payment_ref,
      waitlist_expires_at,
      notes,
      admin_notes,
      registered_at,
      reviewed_at,
      reviewed_by
    )
    values (
      v_reg_id,
      v_event.tournament_id,
      v_event.id,
      v_athlete_id,
      v_partner_id,
      v_partner,
      v_team_name,
      v_club,
      case when v_is_tiered then v_tier else null end,
      v_status,
      v_pay_status,
      v_pay_amount,
      v_ref,
      null,
      v_notes,
      v_clean_note,
      v_now,
      case when v_status = 'approved' then v_now else null end,
      case when v_status = 'approved' then auth.uid() else null end
    );

    if v_status = 'approved' and not v_is_tiered then
      insert into public.tournament_entries (
        tournament_id,
        event_id,
        registration_id,
        name,
        club,
        status
      )
      values (
        v_event.tournament_id,
        v_event.id,
        v_reg_id,
        v_team_name,
        v_club,
        'confirmed'
      )
      returning id into v_entry_id;

      insert into public.tournament_entry_members (entry_id, athlete_id, member_order)
      values (v_entry_id, v_athlete_id, 1);

      if v_partner_id is not null then
        insert into public.tournament_entry_members (entry_id, athlete_id, member_order)
        values (v_entry_id, v_partner_id, 2);
      end if;
    end if;

    v_reg_ids := array_append(v_reg_ids, v_reg_id);
  end loop;

  insert into public.activity_logs (user_id, tournament_id, action, details)
  values (
    auth.uid(),
    v_event.tournament_id,
    'ADD_MANUAL_ENTRIES',
    jsonb_build_object(
      'event_id', v_event.id,
      'inserted_count', coalesce(array_length(v_reg_ids, 1), 0),
      'settlement', v_settlement,
      'status', v_status,
      'payment_status', v_pay_status,
      'note', v_clean_note,
      'tiered_individual', v_is_tiered
    )
  );

  return jsonb_build_object(
    'success', true,
    'inserted_count', coalesce(array_length(v_reg_ids, 1), 0),
    'status', v_status,
    'payment_status', v_pay_status,
    'registration_ids', to_jsonb(coalesce(v_reg_ids, '{}'::uuid[]))
  );
end;
$$;

create or replace function public.confirm_manual_vt_registration(
  p_registration uuid,
  p_approve boolean,
  p_waive boolean default false,
  p_note text default null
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
  v_athlete public.athletes%rowtype;
  v_partner_id uuid;
  v_entry_id uuid;
  v_now timestamptz := now();
  v_clean_note text := nullif(trim(p_note), '');
  v_pay_status text;
  v_pay_amount numeric(12, 2);
  v_reason text;
  v_is_tiered boolean;
  v_is_individual_tiered boolean;
  v_max_slots int;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if p_approve is null then
    raise exception 'DECISION_REQUIRED';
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
    raise exception 'FORBIDDEN';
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

  if coalesce(v_reg.payment_ref, '') not like 'MAN%' then
    raise exception 'INVALID_REGISTRATION_STATE';
  end if;

  v_is_tiered := public.is_tiered_pairing_event(v_event);
  v_is_individual_tiered := v_is_tiered
    and v_reg.partner_id is null
    and nullif(trim(v_reg.partner_name), '') is null;
  v_max_slots := case when v_is_tiered then v_event.max_entries * 2 else v_event.max_entries end;

  if v_reg.status = 'approved' and v_reg.payment_status in ('paid', 'waived') then
    if not p_approve then
      raise exception 'ALREADY_APPROVED';
    end if;
    select coalesce(
      v_reg.paired_entry_id,
      (select id from public.tournament_entries where registration_id = v_reg.id limit 1)
    ) into v_entry_id;
    return jsonb_build_object(
      'success', true,
      'registration_id', v_reg.id,
      'status', 'approved',
      'payment_status', v_reg.payment_status,
      'entry_id', v_entry_id,
      'reviewed_at', v_reg.reviewed_at,
      'admin_notes', v_reg.admin_notes
    );
  end if;

  if v_tour.status not in ('draft', 'registration_open', 'registration_closed') then
    raise exception 'TOURNAMENT_LOCKED';
  end if;

  if exists (select 1 from public.tournament_matches where event_id = v_event.id) then
    raise exception 'DRAW_LOCKED';
  end if;

  if v_reg.status is null or v_reg.status not in ('pending', 'waitlisted') then
    raise exception 'INVALID_REGISTRATION_STATE';
  end if;

  if p_approve then
    if v_reg.status = 'waitlisted' and (
      select count(*)
      from public.tournament_registrations
      where event_id = v_event.id
        and (
          status = 'approved'
          or (status = 'pending' and (waitlist_expires_at is null or waitlist_expires_at > v_now))
        )
    ) >= v_max_slots then
      raise exception 'QUOTA_EXCEEDED';
    end if;

    if not v_is_individual_tiered then
      if (
        select count(*)
        from public.tournament_entries
        where event_id = v_event.id and status = 'confirmed'
      ) >= v_event.max_entries then
        raise exception 'QUOTA_EXCEEDED';
      end if;
    else
      if (
        select count(*)
        from public.tournament_registrations
        where event_id = v_event.id and status = 'approved'
      ) >= v_max_slots then
        raise exception 'QUOTA_EXCEEDED';
      end if;
    end if;

    select * into v_athlete from public.athletes where id = v_reg.athlete_id;

    v_partner_id := v_reg.partner_id;
    if v_event.event_type in ('md', 'wd', 'xd') and not v_is_individual_tiered then
      if v_partner_id is null and nullif(trim(v_reg.partner_name), '') is not null then
        insert into public.athletes (full_name, display_name, club)
        values (trim(v_reg.partner_name), trim(v_reg.partner_name), nullif(trim(v_reg.club), ''))
        returning id into v_partner_id;
      end if;

      if v_partner_id is null or v_partner_id = v_reg.athlete_id then
        raise exception 'PARTNER_REQUIRED';
      end if;
    end if;

    v_pay_status := case
      when coalesce(p_waive, false) or v_event.registration_fee = 0 then 'waived'
      else 'paid'
    end;
    v_pay_amount := case
      when coalesce(p_waive, false) then 0
      else v_event.registration_fee
    end;

    update public.tournament_registrations
    set status = 'approved',
        payment_status = v_pay_status,
        payment_amount = v_pay_amount,
        partner_id = coalesce(v_partner_id, partner_id),
        waitlist_expires_at = null,
        reviewed_at = v_now,
        reviewed_by = auth.uid(),
        admin_notes = coalesce(v_clean_note, admin_notes)
    where id = v_reg.id;

    if v_is_individual_tiered then
      v_entry_id := v_reg.paired_entry_id;
    else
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
    end if;

    insert into public.activity_logs (user_id, tournament_id, action, details)
    values (
      auth.uid(),
      v_reg.tournament_id,
      'CONFIRM_MANUAL_REGISTRATION',
      jsonb_build_object(
        'registration_id', v_reg.id,
        'entry_id', v_entry_id,
        'event_id', v_reg.event_id,
        'payment_status', v_pay_status,
        'payment_amount', v_pay_amount,
        'payment_ref', v_reg.payment_ref,
        'admin_notes', v_clean_note,
        'tiered_individual', v_is_individual_tiered
      )
    );

    return jsonb_build_object(
      'success', true,
      'registration_id', v_reg.id,
      'status', 'approved',
      'payment_status', v_pay_status,
      'entry_id', v_entry_id,
      'reviewed_at', v_now,
      'admin_notes', coalesce(v_clean_note, v_reg.admin_notes)
    );
  else
    v_reason := coalesce(v_clean_note, 'BTC hủy hồ sơ nhập thủ công');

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
      'CANCEL_MANUAL_REGISTRATION',
      jsonb_build_object(
        'registration_id', v_reg.id,
        'event_id', v_reg.event_id,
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

revoke all on function public.add_manual_vt_entries(uuid, jsonb, text, text) from public, anon;
revoke all on function public.confirm_manual_vt_registration(uuid, boolean, boolean, text) from public, anon;
grant execute on function public.add_manual_vt_entries(uuid, jsonb, text, text) to authenticated;
grant execute on function public.confirm_manual_vt_registration(uuid, boolean, boolean, text) to authenticated;

-- 7. Configure pairing mode & preset on an event (fixed_pair vs draw_tiered)
create or replace function public.configure_event_pairing(
  p_event uuid,
  p_pairing_mode text,
  p_pairing_preset text default '4_tier',
  p_avoid_same_club boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_event public.tournament_events%rowtype;
  v_prev_mode text;
  v_preset text;
  v_next_configs jsonb;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  select *
  into v_event
  from public.tournament_events
  where id = p_event
    and public.can_manage_tournament(tournament_id)
  for update;

  if not found then
    raise exception 'FORBIDDEN';
  end if;

  if v_event.event_type not in ('md', 'wd', 'xd') then
    raise exception 'DOUBLES_ONLY';
  end if;

  if p_pairing_mode not in ('fixed_pair', 'draw_tiered')
     or p_pairing_preset not in (
       '2_tier', '3_tier', '4_tier', '1_pool',
       'xd_2_tier', 'xd_3_tier', 'xd_4_tier', 'xd_gender'
     ) then
    raise exception 'INVALID_PAIRING_CONFIG';
  end if;

  v_preset := case
    when v_event.event_type = 'xd' then
      case p_pairing_preset
        when '4_tier' then 'xd_4_tier'
        when '3_tier' then 'xd_3_tier'
        when '2_tier' then 'xd_2_tier'
        when '1_pool' then 'xd_gender'
        else p_pairing_preset
      end
    else
      case p_pairing_preset
        when 'xd_4_tier' then '4_tier'
        when 'xd_3_tier' then '3_tier'
        when 'xd_2_tier' then '2_tier'
        when 'xd_gender' then '1_pool'
        else p_pairing_preset
      end
  end;

  if exists (select 1 from public.tournament_matches where event_id = v_event.id) then
    raise exception 'DRAW_LOCKED';
  end if;

  v_prev_mode := coalesce(v_event.stage_configs->>'pairing_mode', 'fixed_pair');

  if v_prev_mode = 'fixed_pair'
     and p_pairing_mode = 'draw_tiered'
     and exists (
       select 1
       from public.tournament_entries
       where event_id = v_event.id and status = 'confirmed'
     ) then
    raise exception 'HAS_FIXED_ENTRIES';
  end if;

  if p_pairing_mode = 'fixed_pair'
     and exists (
       select 1
       from public.tournament_registrations
       where event_id = v_event.id
         and partner_id is null
         and nullif(trim(partner_name), '') is null
         and status in ('pending', 'approved', 'waitlisted')
     ) then
    raise exception 'HAS_INDIVIDUAL_REGISTRATIONS';
  end if;

  v_next_configs := coalesce(v_event.stage_configs, '{}'::jsonb) || jsonb_build_object(
    'pairing_mode', p_pairing_mode,
    'pairing_preset', v_preset,
    'avoid_same_club', coalesce(p_avoid_same_club, false)
  );

  update public.tournament_events
  set stage_configs = v_next_configs
  where id = v_event.id;

  insert into public.activity_logs (user_id, tournament_id, action, details)
  values (
    auth.uid(),
    v_event.tournament_id,
    'CONFIGURE_EVENT_PAIRING',
    jsonb_build_object(
      'event_id', v_event.id,
      'pairing_mode', p_pairing_mode,
      'pairing_preset', v_preset,
      'avoid_same_club', coalesce(p_avoid_same_club, false)
    )
  );

  return jsonb_build_object(
    'success', true,
    'stage_configs', v_next_configs
  );
end;
$$;

-- 8. Update tier assignments on individual registrations
create or replace function public.update_registration_tiers(
  p_event uuid,
  p_assignments jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_event public.tournament_events%rowtype;
  v_item jsonb;
  v_reg_id uuid;
  v_tier text;
  v_updated int := 0;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  select *
  into v_event
  from public.tournament_events
  where id = p_event
    and public.can_manage_tournament(tournament_id)
  for share;

  if not found then
    raise exception 'FORBIDDEN';
  end if;

  if p_assignments is null or jsonb_typeof(p_assignments) <> 'array' then
    raise exception 'INVALID_ENTRIES';
  end if;

  for v_item in select value from jsonb_array_elements(p_assignments) loop
    v_reg_id := (v_item->>'registration_id')::uuid;
    v_tier := upper(nullif(trim(coalesce(v_item->>'pairing_tier', '')), ''));

    if v_tier is not null and v_tier not in (
      'A', 'B', 'C', 'D',
      'MA', 'MB', 'MC', 'MD',
      'FA', 'FB', 'FC', 'FD',
      'M', 'F'
    ) then
      raise exception 'INVALID_PAIRING_TIER';
    end if;

    update public.tournament_registrations
    set pairing_tier = v_tier
    where id = v_reg_id
      and event_id = v_event.id;

    if found then
      v_updated := v_updated + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'success', true,
    'updated_count', v_updated
  );
end;
$$;

-- 9. Commit drawn tiered pairs atomically into tournament_entries & tournament_entry_members
create or replace function public.commit_tiered_pairs(
  p_event uuid,
  p_pairs jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_event public.tournament_events%rowtype;
  v_tour public.tournaments%rowtype;
  v_pair jsonb;
  v_pair_count int;
  v_reg1 public.tournament_registrations%rowtype;
  v_reg2 public.tournament_registrations%rowtype;
  v_ath1 public.athletes%rowtype;
  v_ath2 public.athletes%rowtype;
  v_r1_id uuid;
  v_r2_id uuid;
  v_seen_regs uuid[] := '{}'::uuid[];
  v_seen_aths uuid[] := '{}'::uuid[];
  v_pair_name text;
  v_pair_club text;
  v_c1 text;
  v_c2 text;
  v_entry_id uuid;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  select *
  into v_event
  from public.tournament_events
  where id = p_event
    and public.can_manage_tournament(tournament_id)
  for update;

  if not found then
    raise exception 'FORBIDDEN';
  end if;

  select *
  into strict v_tour
  from public.tournaments
  where id = v_event.tournament_id
  for share;

  if not public.is_tiered_pairing_event(v_event) then
    raise exception 'NOT_TIERED_EVENT';
  end if;

  if v_tour.status not in ('draft', 'registration_open', 'registration_closed') then
    raise exception 'TOURNAMENT_LOCKED';
  end if;

  if exists (select 1 from public.tournament_matches where event_id = v_event.id) then
    raise exception 'DRAW_LOCKED';
  end if;

  if p_pairs is null
     or jsonb_typeof(p_pairs) <> 'array'
     or jsonb_array_length(p_pairs) < 1 then
    raise exception 'INVALID_ENTRIES';
  end if;

  v_pair_count := jsonb_array_length(p_pairs);
  if v_pair_count > v_event.max_entries then
    raise exception 'QUOTA_EXCEEDED';
  end if;

  update public.tournament_registrations
  set paired_entry_id = null
  where event_id = v_event.id;

  delete from public.tournament_entries
  where event_id = v_event.id;

  for v_pair in select value from jsonb_array_elements(p_pairs) loop
    v_r1_id := (v_pair->>'reg1_id')::uuid;
    v_r2_id := (v_pair->>'reg2_id')::uuid;

    if v_r1_id is null or v_r2_id is null or v_r1_id = v_r2_id then
      raise exception 'DUPLICATE_PAIR_PLAYER';
    end if;

    if v_r1_id = any(v_seen_regs) or v_r2_id = any(v_seen_regs) then
      raise exception 'DUPLICATE_PAIR_PLAYER';
    end if;
    v_seen_regs := array_append(array_append(v_seen_regs, v_r1_id), v_r2_id);

    select *
    into v_reg1
    from public.tournament_registrations
    where id = v_r1_id
      and event_id = v_event.id
      and status = 'approved'
    for update;

    if not found then
      raise exception 'INVALID_REGISTRATION_STATE';
    end if;

    select *
    into v_reg2
    from public.tournament_registrations
    where id = v_r2_id
      and event_id = v_event.id
      and status = 'approved'
    for update;

    if not found then
      raise exception 'INVALID_REGISTRATION_STATE';
    end if;

    if v_reg1.athlete_id = v_reg2.athlete_id
       or v_reg1.athlete_id = any(v_seen_aths)
       or v_reg2.athlete_id = any(v_seen_aths) then
      raise exception 'DUPLICATE_PAIR_PLAYER';
    end if;
    v_seen_aths := array_append(array_append(v_seen_aths, v_reg1.athlete_id), v_reg2.athlete_id);

    select * into strict v_ath1 from public.athletes where id = v_reg1.athlete_id;
    select * into strict v_ath2 from public.athletes where id = v_reg2.athlete_id;

    v_pair_name := trim(v_ath1.full_name) || ' / ' || trim(v_ath2.full_name);
    v_c1 := nullif(trim(coalesce(v_reg1.club, v_ath1.club, '')), '');
    v_c2 := nullif(trim(coalesce(v_reg2.club, v_ath2.club, '')), '');

    if v_c1 is not null and v_c2 is not null then
      if lower(v_c1) = lower(v_c2) then
        v_pair_club := v_c1;
      else
        v_pair_club := v_c1 || ' / ' || v_c2;
      end if;
    else
      v_pair_club := coalesce(v_c1, v_c2);
    end if;

    insert into public.tournament_entries (
      tournament_id,
      event_id,
      registration_id,
      name,
      club,
      status
    )
    values (
      v_event.tournament_id,
      v_event.id,
      v_reg1.id,
      v_pair_name,
      v_pair_club,
      'confirmed'
    )
    returning id into v_entry_id;

    insert into public.tournament_entry_members (entry_id, athlete_id, member_order)
    values
      (v_entry_id, v_reg1.athlete_id, 1),
      (v_entry_id, v_reg2.athlete_id, 2);

    update public.tournament_registrations
    set paired_entry_id = v_entry_id
    where id in (v_reg1.id, v_reg2.id);
  end loop;

  insert into public.activity_logs (user_id, tournament_id, action, details)
  values (
    auth.uid(),
    v_event.tournament_id,
    'COMMIT_TIERED_PAIRS',
    jsonb_build_object(
      'event_id', v_event.id,
      'pairs_created', v_pair_count
    )
  );

  return jsonb_build_object(
    'success', true,
    'pairs_created', v_pair_count
  );
end;
$$;

-- 10. Reset committed pairs so BTC can re-assign tiers or re-draw before matches exist
create or replace function public.reset_tiered_pairs(p_event uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_event public.tournament_events%rowtype;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  select *
  into v_event
  from public.tournament_events
  where id = p_event
    and public.can_manage_tournament(tournament_id)
  for update;

  if not found then
    raise exception 'FORBIDDEN';
  end if;

  if not public.is_tiered_pairing_event(v_event) then
    raise exception 'NOT_TIERED_EVENT';
  end if;

  if exists (select 1 from public.tournament_matches where event_id = v_event.id) then
    raise exception 'DRAW_LOCKED';
  end if;

  update public.tournament_registrations
  set paired_entry_id = null
  where event_id = v_event.id;

  delete from public.tournament_entries
  where event_id = v_event.id;

  insert into public.activity_logs (user_id, tournament_id, action, details)
  values (
    auth.uid(),
    v_event.tournament_id,
    'RESET_TIERED_PAIRS',
    jsonb_build_object('event_id', v_event.id)
  );

  return jsonb_build_object('success', true);
end;
$$;

revoke all on function public.configure_event_pairing(uuid, text, text, boolean) from public, anon;
revoke all on function public.update_registration_tiers(uuid, jsonb) from public, anon;
revoke all on function public.commit_tiered_pairs(uuid, jsonb) from public, anon;
revoke all on function public.reset_tiered_pairs(uuid) from public, anon;
grant execute on function public.configure_event_pairing(uuid, text, text, boolean) to authenticated;
grant execute on function public.update_registration_tiers(uuid, jsonb) to authenticated;
grant execute on function public.commit_tiered_pairs(uuid, jsonb) to authenticated;
grant execute on function public.reset_tiered_pairs(uuid) to authenticated;

-- 11. Ensure existing Mixed Doubles ('xd') events in draw_tiered mode always use gender-aware presets
update public.tournament_events
set stage_configs = coalesce(stage_configs, '{}'::jsonb) || jsonb_build_object(
  'pairing_preset',
  case coalesce(stage_configs->>'pairing_preset', '4_tier')
    when '4_tier' then 'xd_4_tier'
    when '3_tier' then 'xd_3_tier'
    when '2_tier' then 'xd_2_tier'
    when '1_pool' then 'xd_gender'
    else stage_configs->>'pairing_preset'
  end
)
where event_type = 'xd'
  and coalesce(stage_configs->>'pairing_mode', 'fixed_pair') = 'draw_tiered'
  and coalesce(stage_configs->>'pairing_preset', '4_tier') in ('4_tier', '3_tier', '2_tier', '1_pool');

notify pgrst, 'reload schema';

commit;
