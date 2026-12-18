-- Apply after schema.sql and rpcs.sql in Supabase. No automatic payment approval.
begin;
alter table public.payment_proofs add column if not exists rejected_at timestamptz;
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('vt-receipts','vt-receipts',false,5242880,array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set
  public=false,
  file_size_limit=5242880,
  allowed_mime_types=array['image/png','image/jpeg','image/webp'];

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
       or (e.event_type in ('md','wd','xd') and nullif(trim(p_partner),'') is null) then raise exception 'INVALID_PLAYER'; end if;
    if e.event_type in ('ms','ws') then p_partner:=null; else p_partner:=nullif(trim(p_partner),''); end if;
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

-- One private object per upload. Only the owning athlete can submit a receipt.
drop policy if exists vt_receipt_upload on storage.objects;
create policy vt_receipt_upload on storage.objects for insert to authenticated with check (
  bucket_id='vt-receipts' and (storage.foldername(name))[1]=auth.uid()::text
  and exists(select 1 from public.tournament_registrations r join public.athletes a on a.id=r.athlete_id
    where r.id::text=(storage.foldername(name))[2] and a.user_id=auth.uid()
    and r.payment_status='unpaid' and ((r.status='pending' and r.waitlist_expires_at>now()) or r.status='rejected'))
);
drop policy if exists vt_receipt_read on public.payment_proofs;
create policy vt_receipt_read on public.payment_proofs for select to authenticated using (
  submitted_by=auth.uid() or exists (select 1 from public.tournament_registrations r
    join public.tournaments t on t.id=r.tournament_id join public.organizers o on o.id=t.organizer_id
    where r.id=registration_id and o.user_id=auth.uid())
);
drop policy if exists vt_receipt_download on storage.objects;
create policy vt_receipt_download on storage.objects for select to authenticated using (
  bucket_id='vt-receipts' and exists(select 1 from public.payment_proofs p where p.storage_path=name)
);
create or replace function public.submit_vt_receipt(p_registration uuid,p_path text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare r tournament_registrations%rowtype;
  e tournament_events%rowtype;
begin
  select ev.* into e from tournament_events ev join tournament_registrations reg on reg.event_id=ev.id
    join athletes a on reg.athlete_id=a.id and a.user_id=auth.uid() where reg.id=p_registration for update of ev;
  select * into r from tournament_registrations where id=p_registration
    and athlete_id in (select id from athletes where user_id=auth.uid()) for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if exists(select 1 from payment_proofs where registration_id=r.id and storage_path=p_path and rejected_at is null)
    then return true; end if;
  if r.status='rejected' then
    perform 1 from tournaments where id=r.tournament_id for share;
    if not exists(select 1 from tournaments where id=r.tournament_id and status in ('registration_open','registration_closed'))
      or exists(select 1 from tournament_matches where event_id=r.event_id)
      or exists(select 1 from tournament_registrations where event_id=r.event_id and athlete_id=r.athlete_id and status in ('pending','approved','waitlisted'))
      or (select count(*) from tournament_registrations where event_id=r.event_id and
          (status='approved' or (status='pending' and (waitlist_expires_at is null or waitlist_expires_at>now())))) >= e.max_entries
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
revoke all on function public.athlete_checkout(uuid,text,text,text,text,numeric),public.submit_vt_receipt(uuid,text) from public;
grant execute on function public.athlete_checkout(uuid,text,text,text,text,numeric),public.submit_vt_receipt(uuid,text) to authenticated;
commit;
