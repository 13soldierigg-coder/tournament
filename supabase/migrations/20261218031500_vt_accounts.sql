begin;
-- Apply after registration_reconciliation and the competition migrations.
-- No permission is granted based on a name, a user-editable claim or email alone.
create schema if not exists vt_private;
revoke all on schema vt_private from public, anon, authenticated;
grant usage on schema vt_private to authenticated;

create table if not exists vt_private.organizer_requests (
 id uuid primary key default gen_random_uuid(),
 applicant uuid not null references auth.users(id) on delete cascade,
 club text not null check(char_length(club) between 1 and 120),
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 requested_at timestamptz not null default now(),
 reviewed_at timestamptz, reviewer uuid references auth.users(id) on delete set null,
 reason text
);
create index if not exists vt_requests_owner on vt_private.organizer_requests(applicant,requested_at desc);
create unique index if not exists vt_one_pending on vt_private.organizer_requests(applicant) where status='pending';
create table if not exists vt_private.admin_binding (
 singleton boolean primary key default true check(singleton),
 account_id uuid not null references auth.users(id) on delete restrict,
 factor_id uuid not null,
 bound_at timestamptz not null default now()
);
alter table vt_private.admin_binding enable row level security;
alter table vt_private.organizer_requests enable row level security;
revoke all on vt_private.admin_binding,vt_private.organizer_requests from public,anon,authenticated;

-- Fail closed on session revocation, MFA removal or a different second factor.
create or replace function vt_private.strong_session() returns uuid
language sql stable security definer set search_path='' as $$
 select f.id from auth.sessions s join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
 where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id'
 and auth.jwt()->>'aal'='aal2' and s.aal::text='aal2'
 and f.status='verified' and f.factor_type='totp'
$$;
create or replace function vt_private.admin_ok() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from vt_private.admin_binding b join auth.users u on u.id=b.account_id
 where b.account_id=auth.uid() and b.factor_id=vt_private.strong_session()
 and lower(u.email)='admin@vtone.app' and u.email_confirmed_at is not null
 and u.raw_app_meta_data->>'role'='admin')
$$;
create or replace function public.is_platform_admin() returns boolean
language sql stable security invoker set search_path='' as $$ select vt_private.admin_ok() $$;

-- First activation requires a fresh email OTP and TOTP in the same signed session.
-- Changing or recovering a bound factor requires a trusted database operator.
create or replace function vt_private.activate_admin() returns void
language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); f uuid:=vt_private.strong_session();
begin
 if a is null or f is null or not exists(
   select 1 from jsonb_array_elements(auth.jwt()->'amr') m where m->>'method'='otp'
   and to_timestamp((m->>'timestamp')::bigint) between now()-interval '10 minutes' and now()+interval '1 minute'
 ) then raise exception 'NEED_EMAIL_OTP_AND_TOTP'; end if;
 perform 1 from auth.users where id=a and email_confirmed_at is not null and nullif(phone,'') is null and lower(email)='admin@vtone.app' for update;
 if not found or exists(select 1 from vt_private.admin_binding)
 or exists(select 1 from auth.users where raw_app_meta_data->>'role'='admin')
 then raise exception 'ADMIN_NOT_AVAILABLE'; end if;
 insert into vt_private.admin_binding(account_id,factor_id) values(a,f);
 update auth.users set raw_app_meta_data=coalesce(raw_app_meta_data,'{}')||'{"role":"admin"}'::jsonb where id=a;
end $$;

-- The registration form may request access. Only an administrator can approve.
create or replace function vt_private.on_request() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if lower(new.email)<>'admin@vtone.app' and new.raw_user_meta_data->>'request_organizer'='true'
 and nullif(trim(new.raw_user_meta_data->>'club_name'),'') is not null
 and coalesce(new.raw_app_meta_data->>'role','athlete')='athlete' then
   insert into vt_private.organizer_requests(applicant,club)
   values(new.id,left(trim(new.raw_user_meta_data->>'club_name'),120)) on conflict do nothing;
 end if;
 return new;
end $$;
drop trigger if exists vt_register_request on auth.users;
create trigger vt_register_request after insert on auth.users for each row execute function vt_private.on_request();

create or replace function vt_private.request_organizer(p_club text) returns void
language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid();
begin
 if a is null or nullif(trim(p_club),'') is null or length(trim(p_club))>120 then raise exception 'INVALID_REQUEST'; end if;
 perform 1 from auth.users where id=a and lower(email)<>'admin@vtone.app' and email_confirmed_at is not null and coalesce(raw_app_meta_data->>'role','athlete')='athlete' for update;
 if not found or exists(select 1 from public.organizers where user_id=a) then raise exception 'NOT_ELIGIBLE'; end if;
 insert into vt_private.organizer_requests(applicant,club) values(a,trim(p_club)) on conflict do nothing;
end $$;

create or replace function vt_private.review_organizer(p_request uuid,p_approve boolean,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare r vt_private.organizer_requests; u auth.users;
begin
 if not vt_private.admin_ok() or p_approve is null then raise exception 'FORBIDDEN'; end if;
 select * into r from vt_private.organizer_requests where id=p_request and status='pending' for update;
 if not found or r.applicant=auth.uid() then raise exception 'STALE_REQUEST'; end if;
 select * into u from auth.users where id=r.applicant and lower(email)<>'admin@vtone.app' and email_confirmed_at is not null
   and coalesce(raw_app_meta_data->>'role','athlete')='athlete' for update;
 if not found then raise exception 'NOT_ELIGIBLE'; end if;
 if p_approve then
   insert into public.organizers(user_id,name,description,contact_email,contact_phone,verified)
    values(u.id,r.club,r.club,u.email,left(u.raw_user_meta_data->>'phone',24),true);
   update auth.users set raw_app_meta_data=coalesce(raw_app_meta_data,'{}')||'{"role":"organizer"}'::jsonb where id=u.id;
 elsif nullif(trim(p_reason),'') is null then raise exception 'REASON_REQUIRED'; end if;
 update vt_private.organizer_requests set status=case when p_approve then 'approved' else 'rejected' end,
 reviewer=auth.uid(),reviewed_at=now(),reason=case when not p_approve then left(trim(p_reason),400) end where id=r.id;
end $$;

create or replace function vt_private.account_data() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare a uuid:=auth.uid(); admin boolean:=vt_private.admin_ok();
begin
 if a is null then raise exception 'FORBIDDEN'; end if;
 return jsonb_build_object('admin',admin,
 'eligible',exists(select 1 from auth.users where id=a and lower(email)='admin@vtone.app') and not exists(select 1 from vt_private.admin_binding),
 'request',(select jsonb_build_object('club',club,'status',status,'reason',reason) from vt_private.organizer_requests where applicant=a order by requested_at desc limit 1),
 'queue',case when admin then coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'email',u.email,'club',r.club,'name',u.raw_user_meta_data->>'full_name','created',r.requested_at) order by r.requested_at)
   from vt_private.organizer_requests r join auth.users u on u.id=r.applicant
   where r.status='pending' and u.email_confirmed_at is not null and coalesce(u.raw_app_meta_data->>'role','athlete')='athlete'),'[]') else '[]'::jsonb end,
 'history',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'event',e.name,'team',r.team_name,'status',r.status,'payment',r.payment_status,
 'title',t.name,'slug',case when t.is_public and t.status not in ('draft','archived') then t.slug end,'day',t.start_date)
 order by t.start_date desc,r.registered_at desc) from public.tournament_registrations r
 join public.tournaments t on t.id=r.tournament_id join public.tournament_events e on e.id=r.event_id
 where exists(select 1 from public.athletes p where p.user_id=a and p.id in (r.athlete_id,r.partner_id))),'[]'));
end $$;

-- Keep the sports profile synchronized, without copying any user-controlled role.
create or replace function vt_private.sync_profile() returns trigger
language plpgsql security definer set search_path='' as $$
declare m jsonb:=new.raw_user_meta_data;
begin
 update public.athletes set full_name=coalesce(nullif(trim(left(m->>'full_name',90)),''),full_name),
 display_name=coalesce(nullif(trim(left(m->>'full_name',90)),''),display_name),email=new.email,
 phone=case when m?'phone' then left(m->>'phone',24) else phone end,
 club=case when m?'club_name' then left(m->>'club_name',120) else club end,
 updated_at=now() where user_id=new.id;
 update public.organizers set contact_email=new.email,contact_phone=case when m?'phone' then left(m->>'phone',24) else contact_phone end
 where user_id=new.id;
 return new;
end $$;
drop trigger if exists vt_profile_update on auth.users;
create trigger vt_profile_update after update of raw_user_meta_data,email on auth.users for each row
 when (old.raw_user_meta_data is distinct from new.raw_user_meta_data or old.email is distinct from new.email)
 execute function vt_private.sync_profile();

create or replace function public.vt_account() returns jsonb language sql stable security invoker set search_path='' as $$ select vt_private.account_data() $$;
create or replace function public.vt_activate_admin() returns void language sql security invoker set search_path='' as $$ select vt_private.activate_admin() $$;
create or replace function public.vt_request_organizer(p_club text) returns void language sql security invoker set search_path='' as $$ select vt_private.request_organizer(p_club) $$;
create or replace function public.vt_review_organizer(p_request uuid,p_approve boolean,p_reason text) returns void language sql security invoker set search_path='' as $$ select vt_private.review_organizer(p_request,p_approve,p_reason) $$;

revoke execute on all functions in schema vt_private from public,anon,authenticated;
grant execute on function vt_private.admin_ok(), vt_private.activate_admin(),vt_private.account_data(),vt_private.request_organizer(text),vt_private.review_organizer(uuid,boolean,text) to authenticated;
revoke all on function public.is_platform_admin(), public.vt_account(),public.vt_activate_admin(),public.vt_request_organizer(text),public.vt_review_organizer(uuid,boolean,text) from public,anon;
grant execute on function public.is_platform_admin(), public.vt_account(),public.vt_activate_admin(),public.vt_request_organizer(text),public.vt_review_organizer(uuid,boolean,text) to authenticated;
notify pgrst,'reload schema';

commit;
