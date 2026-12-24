-- Apply after sql/tiered_pairing_draw.sql and sql/manage_vt_registrations.sql.
-- Exposes confirmed entries AND approved unpaired tiered-event athletes for public tournament pages
-- without leaking any athlete PII (phone, email, payment_ref, notes, admin_notes, or internal pairing_tier).
begin;

create or replace function public.list_public_vt_entries(p_tournament uuid)
returns table (
  id uuid,
  event_id uuid,
  name text,
  club text,
  entry_kind text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with visible_tournament as (
    select t.id
    from public.tournaments t
    where t.id = p_tournament
      and (
        (
          t.is_public = true
          and t.status in ('registration_open', 'registration_closed', 'in_progress', 'completed')
        )
        or public.can_manage_tournament(t.id)
      )
  )
  select
    te.id,
    te.event_id,
    te.name,
    te.club,
    'team'::text as entry_kind
  from public.tournament_entries te
  join visible_tournament vt on vt.id = te.tournament_id
  where te.status = 'confirmed'

  union all

  select
    r.id,
    r.event_id,
    coalesce(nullif(trim(a.full_name), ''), nullif(trim(r.team_name), ''), 'VĐV') as name,
    coalesce(nullif(trim(r.club), ''), nullif(trim(a.club), '')) as club,
    'individual'::text as entry_kind
  from public.tournament_registrations r
  join visible_tournament vt on vt.id = r.tournament_id
  join public.tournament_events e
    on e.id = r.event_id
   and e.tournament_id = r.tournament_id
  left join public.athletes a on a.id = r.athlete_id
  where r.status = 'approved'
    and r.paired_entry_id is null
    and public.is_tiered_pairing_event(e)
    and not exists (
      select 1
      from public.tournament_entries te
      where te.registration_id = r.id
        and te.status = 'confirmed'
    )
  order by entry_kind desc, name asc;
$$;

revoke all on function public.list_public_vt_entries(uuid) from public;
grant execute on function public.list_public_vt_entries(uuid) to anon, authenticated;

notify pgrst, 'reload schema';

commit;
