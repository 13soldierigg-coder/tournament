-- Run after sql/schema.sql, rpcs.sql, athlete_checkout.sql, registration_reconciliation.sql.
begin;
create table if not exists public.vt_referees(tournament_id uuid references public.tournaments on delete cascade,court int check(court>0),user_id uuid not null references auth.users on delete cascade,primary key(tournament_id,court));
alter table public.vt_referees enable row level security;
revoke all on public.vt_referees from public,anon,authenticated;
grant select on public.vt_referees to authenticated;
drop policy if exists vt_assignment_read on public.vt_referees;
create policy vt_assignment_read on public.vt_referees for select to authenticated using (user_id=(select auth.uid()) or public.can_manage_tournament(tournament_id));
alter table public.tournament_matches add column if not exists duration_minutes int not null default 30;
alter table public.tournament_entries add column if not exists medal int check (medal between 1 and 3);
create index if not exists vt_event_matches on public.tournament_matches(event_id,stage,round);
create index if not exists vt_schedule on public.tournament_matches(tournament_id,court_info,match_time);
create index if not exists vt_active_entries on public.tournament_entries(event_id,status);
grant select on public.tournaments,public.tournament_events,public.tournament_entries,
  public.tournament_matches,public.tournament_entry_members to anon, authenticated;
drop policy if exists vt_manager_matches on public.tournament_matches;
create policy vt_manager_matches on public.tournament_matches for select to authenticated
 using (public.can_manage_tournament(tournament_id));
drop policy if exists vt_manager_members on public.tournament_entry_members;
create policy vt_manager_members on public.tournament_entry_members for select to authenticated
 using (exists(select 1 from public.tournament_entries e where e.id=entry_id and public.can_manage_tournament(e.tournament_id)));
-- Only server transactions can promote a registration or change a published draw.
revoke insert, update, delete, truncate on public.tournament_entries, public.tournament_entry_members,
 public.tournament_matches, public.tournament_groups, public.tournament_group_members from public, anon, authenticated;
revoke execute on function public.finalize_match_result(uuid,uuid,text,uuid),
 public.record_match_point(uuid,text,int,uuid) from public, anon, authenticated;

-- One lock per tournament for schedule/score mutations. Always lock event before tournament.
create or replace function public.vt_compete(p_event uuid,p_action text,p_data jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
 referee uuid; manager boolean;
 e public.tournament_events;
 t public.tournaments;
 m public.tournament_matches;
 item jsonb;
 a uuid; b uuid; w uuid; gid uuid; label text; stage_name text;
 n int; size int; v_round int; pos int; mins int; court int; starts timestamptz;
 cfg jsonb; target int; cap int; needed int; ga int; gb int; sa int; sb int; finished boolean;
begin
 select * into e from public.tournament_events where id=p_event and (public.can_manage_tournament(tournament_id) or (p_action in ('point','start') and exists(select 1 from public.vt_referees r where r.tournament_id=tournament_events.tournament_id and r.user_id=auth.uid()))) for update;
 if not found then raise exception 'FORBIDDEN'; end if;
 select * into strict t from public.tournaments where id=e.tournament_id for update;
 manager:=public.can_manage_tournament(t.id);
 if t.status not in ('registration_open','registration_closed','in_progress')
 then raise exception 'LOCKED'; end if;
 if not manager and coalesce(p_action,'') not in ('start','point') then raise exception 'FORBIDDEN'; end if;
 if p_action='referee' then
   court:=(p_data->>'court')::int;
   if court is null or court not between 1 and coalesce((t.rules_config->>'courts_count')::int,4) then raise exception 'INVALID_SCHEDULE'; end if;
   if nullif(trim(p_data->>'email'),'') is null then
     delete from public.vt_referees where tournament_id=t.id and vt_referees.court=(p_data->>'court')::int;
   else
     select id into referee from auth.users where lower(email)=lower(trim(p_data->>'email')) and email_confirmed_at is not null;
     if not found then raise exception 'REFEREE_NOT_FOUND'; end if;
     insert into public.vt_referees values(t.id,court,referee)
     on conflict on constraint vt_referees_pkey do update set user_id=excluded.user_id;
   end if;
 elsif p_action in ('draw','advance') then
   if p_action='draw' then
     if exists(select 1 from public.tournament_matches where event_id=e.id)
       then raise exception 'DRAW_EXISTS'; end if;
     if exists(select 1 from public.tournament_registrations where tournament_id=t.id and
       (status='waitlisted' or (status='pending' and (waitlist_expires_at is null or waitlist_expires_at>now()))))
       then raise exception 'PENDING_REGISTRATIONS'; end if;
     if exists(select event_id from public.tournament_entries where tournament_id=t.id and status='confirmed'
        group by event_id having count(*)=1) then raise exception 'INSUFFICIENT_ENTRIES'; end if;
     select count(*) into n from public.tournament_entries where event_id=e.id and status='confirmed';
     if n<2 or n is distinct from jsonb_array_length(p_data->'entries') or
       n<>(select count(distinct x.id) from jsonb_to_recordset(p_data->'entries') x(id uuid)
         join public.tournament_entries te on te.id=x.id and te.status='confirmed' and te.event_id=e.id)
       then raise exception 'ROSTER_CHANGED'; end if;
     update public.tournament_entries te set is_seeded=(coalesce(x.seed,0)>0),seed_number=coalesce(x.seed,0)
       from jsonb_to_recordset(p_data->'entries') x(id uuid,seed int) where te.id=x.id and te.event_id=e.id;
     stage_name:=case when e.format='knockout' then 'knockout' else 'group' end;
   else
     if e.format<>'group_knockout' or not exists(select 1 from public.tournament_matches where event_id=e.id)
       or exists(select 1 from public.tournament_matches where event_id=e.id and (stage<>'group' or status<>'completed'))
       then raise exception 'GROUPS_INCOMPLETE'; end if;
     stage_name:='knockout';
   end if;
   if coalesce(jsonb_array_length(p_data->'matches'),0)=0 then raise exception 'EMPTY_DRAW'; end if;
   for item in select value from jsonb_array_elements(p_data->'matches') loop
     a:=(item->>'a')::uuid; b:=(item->>'b')::uuid; v_round:=(item->>'round')::int; pos:=(item->>'position')::int;
     if v_round<1 or pos<0 or a=b or (v_round=1 and a is null and b is null)
        or (a is not null and not exists(select 1 from public.tournament_entries where id=a and event_id=e.id and status='confirmed'))
        or (b is not null and not exists(select 1 from public.tournament_entries where id=b and event_id=e.id and status='confirmed'))
        then raise exception 'INVALID_PAIR'; end if;
     gid:=null; w:=null;
     if stage_name='group' then
       label:=item->>'group';
       if a is null or b is null or nullif(label,'') is null then raise exception 'INVALID_GROUP'; end if;
       insert into public.tournament_groups(tournament_id,event_id,group_name) values(t.id,e.id,label)
          on conflict(tournament_id,event_id,group_name) do update set group_name=excluded.group_name returning id into gid;
       insert into public.tournament_group_members(group_id,entry_id) values(gid,a),(gid,b) on conflict do nothing;
     elsif v_round=1 and (a is null or b is null) then w:=coalesce(a,b);
     end if;
     insert into public.tournament_matches(tournament_id,event_id,group_id,entry1_id,entry2_id,winner_id,stage,round,
       round_name,bracket_round,bracket_position,match_number,status,result_type,placeholder_entry1,placeholder_entry2)
       values(t.id,e.id,gid,a,b,w,stage_name,v_round,item->>'label',case when stage_name='knockout' then v_round end,
       pos,(item->>'number')::int,case when w is not null then 'completed' when a is not null and b is not null then 'ready' else 'pending' end,
       case when w is null then 'normal' else 'bye' end,item->>'left',item->>'right');
   end loop;
   if p_action='draw' then
     select count(distinct u.id) into size from public.tournament_matches tm
       cross join lateral unnest(array[tm.entry1_id,tm.entry2_id]) u(id)
       where tm.event_id=e.id and (tm.round=1 or tm.stage='group');
     if size<>n then raise exception 'ROSTER_CHANGED'; end if;
   end if;
   update public.tournaments set status='registration_closed' where id=t.id and status='registration_open';
 elsif p_action='publish' then
   if exists(select 1 from public.tournament_matches where tournament_id=t.id and status<>'completed')
    or exists(select 1 from public.tournament_events ev where ev.tournament_id=t.id and
      exists(select 1 from public.tournament_entries where event_id=ev.id and status='confirmed')
      and not exists(select 1 from public.tournament_matches where event_id=ev.id and stage=case when ev.format='group' then 'group' else 'knockout' end))
    or not exists(select 1 from public.tournament_matches where tournament_id=t.id)
    then raise exception 'UNFINISHED'; end if;
   update public.tournament_entries te set medal=x.place from jsonb_to_recordset(p_data->'medals') x(id uuid,place int)
     where te.id=x.id and te.tournament_id=t.id and te.status='confirmed';
   if exists(select event_id from public.tournament_entries where tournament_id=t.id and status='confirmed' group by event_id
      having count(*) filter(where medal=1)<>1 or count(*) filter(where medal=2)<>1)
     or exists(select 1 from public.tournament_matches f join public.tournament_entries te on te.id=f.winner_id
       where f.tournament_id=t.id and f.stage='knockout' and te.medal is distinct from 1 and
       not exists(select 1 from public.tournament_matches later where later.event_id=f.event_id and later.stage='knockout' and later.round>f.round))
     then raise exception 'INVALID_MEDALS'; end if;
   update public.tournaments set status='completed' where id=t.id;
 else
   select * into m from public.tournament_matches where id=(p_data->>'id')::uuid and event_id=e.id for update;
   if not found or m.version is distinct from (p_data->>'version')::int then raise exception 'VERSION_CONFLICT'; end if;
   if not manager and not exists(select 1 from public.vt_referees r where r.tournament_id=t.id and r.court::text=m.court_info and r.user_id=auth.uid()) then raise exception 'FORBIDDEN'; end if;
   if m.status not in ('ready','in_progress') or m.entry1_id is null or m.entry2_id is null then raise exception 'INVALID_MATCH'; end if;
   if p_action='schedule' and m.status='ready' then
     mins:=(p_data->>'minutes')::int; court:=(p_data->>'court')::int; starts:=(p_data->>'time')::timestamptz;
     if starts is null or mins is null or court is null or mins not between 5 and 240
        or court not between 1 and coalesce((t.rules_config->>'courts_count')::int,4)
        or (starts at time zone 'Asia/Ho_Chi_Minh')::date not between t.start_date and t.end_date
        then raise exception 'INVALID_SCHEDULE'; end if;
     if exists(select 1 from public.tournament_matches other where other.tournament_id=t.id and other.id<>m.id
       and other.status not in ('cancelled','completed') and other.match_time is not null
       and starts<other.match_time+make_interval(mins=>other.duration_minutes)
       and other.match_time<starts+make_interval(mins=>mins)
       and (other.court_info=court::text or exists(select 1 from public.tournament_entry_members p
         join public.tournament_entry_members q using(athlete_id) where p.entry_id in (m.entry1_id,m.entry2_id) and q.entry_id in (other.entry1_id,other.entry2_id))))
       then raise exception 'CONFLICT'; end if;
     update public.tournament_matches set court_info=court::text,match_time=starts,duration_minutes=mins,version=version+1 where id=m.id;
   elsif p_action='start' and m.status='ready' and m.match_time is not null then
     if exists(select 1 from public.tournament_matches other where other.tournament_id=t.id and other.status='in_progress'
       and (other.court_info=m.court_info or exists(select 1 from public.tournament_entry_members p
         join public.tournament_entry_members q using(athlete_id) where p.entry_id in (m.entry1_id,m.entry2_id) and q.entry_id in (other.entry1_id,other.entry2_id))))
       then raise exception 'CONFLICT'; end if;
     update public.tournament_matches set status='in_progress',version=version+1 where id=m.id;
     update public.tournaments set status='in_progress' where id=t.id and status<>'in_progress';
   elsif p_action='point' and m.status='in_progress' then
     if coalesce(p_data->>'side','') not in ('a','b') then raise exception 'INVALID_TEAM'; end if;
     cfg:=e.stage_configs->(m.stage||'_scoring');
     target:=coalesce((cfg->>'pointsPerGame')::int,21);
     cap:=coalesce((cfg->>'maxCapPoints')::int,case when target=15 then 21 else target+9 end);
     needed:=coalesce((cfg->>'gamesPerMatch')::int,3)/2+1;
     ga:=m.points_a+((p_data->>'side')='a')::int;
     gb:=m.points_b+((p_data->>'side')='b')::int;
     sa:=m.sets_a; sb:=m.sets_b;
     if greatest(ga,gb)>=target and (coalesce((cfg->>'isSuddenDeath')::boolean,false) or abs(ga-gb)>=2 or greatest(ga,gb)>=cap) then
       m.game_scores:=m.game_scores||jsonb_build_object('scoreA',ga,'scoreB',gb);
       if ga>gb then sa:=sa+1; else sb:=sb+1; end if;
       ga:=0; gb:=0;
     end if;
     finished:=greatest(sa,sb)>=needed;
     if finished then w:=case when sa>sb then m.entry1_id else m.entry2_id end; end if;
     update public.tournament_matches set points_a=ga,points_b=gb,sets_a=sa,sets_b=sb,game_scores=m.game_scores,
       status=case when finished then 'completed' else 'in_progress' end,winner_id=w,
       score=case when finished then (select string_agg((j->>'scoreA')||'-'||(j->>'scoreB'),', ') from jsonb_array_elements(m.game_scores) j) end,
       updated_at=now(),version=version+1 where id=m.id;
     if finished and m.stage='knockout' then
       update public.tournament_matches set
         entry1_id=case when m.bracket_position%2=0 then w else entry1_id end,
         entry2_id=case when m.bracket_position%2=1 then w else entry2_id end,
         status=case when (case when m.bracket_position%2=0 then entry2_id else entry1_id end) is null then 'pending' else 'ready' end,
         version=version+1
         where event_id=e.id and stage='knockout' and round=m.round+1 and bracket_position=m.bracket_position/2 and status='pending';
     end if;
   else raise exception 'INVALID_ACTION';
   end if;
 end if;
 insert into public.activity_logs(user_id,tournament_id,action,details)
 values(auth.uid(),t.id,'COMPETITION_'||upper(p_action),jsonb_build_object('event',e.id,'match',p_data->>'id','side',p_data->>'side'));
end $$;
revoke all on function public.vt_compete(uuid,text,jsonb) from public,anon;
grant execute on function public.vt_compete(uuid,text,jsonb) to authenticated;
grant execute on function public.can_manage_tournament(uuid) to authenticated;


-- Only expose public competition statistics. Never return profile contact data.
create or replace function public.vt_athlete_rankings()
returns table(name text, club text, tournaments bigint, played bigint, won bigint, gold bigint, silver bigint, bronze bigint)
language sql stable security definer set search_path='' as $$
 with per_entry as (
   select e.id,e.tournament_id,e.medal,e.club,count(m.id) played,count(m.id) filter(where m.winner_id=e.id) won
   from public.tournament_entries e join public.tournaments t on t.id=e.tournament_id
   join public.tournament_matches m on m.event_id=e.event_id and e.id in (m.entry1_id,m.entry2_id)
   where t.is_public and t.status='completed' and m.status='completed' and m.result_type<>'bye'
   group by e.id
 )
 select coalesce(nullif(a.display_name,''),a.full_name),coalesce(a.club,max(p.club),''),count(distinct p.tournament_id),
   sum(p.played)::bigint,sum(p.won)::bigint,count(*) filter(where p.medal=1),count(*) filter(where p.medal=2),count(*) filter(where p.medal=3)
 from per_entry p join public.tournament_entry_members em on em.entry_id=p.id join public.athletes a on a.id=em.athlete_id
 group by a.id order by 6 desc,7 desc,8 desc,5 desc,1,a.id
$$;
create or replace function public.calculate_club_rankings(p_tournament_id uuid default null)
returns table(rank int,club_name text,tournaments_count bigint,gold_medals bigint,silver_medals bigint,bronze_medals bigint,total_points bigint)
language sql stable set search_path='' as $$
 with c as (
   select e.club,count(distinct e.tournament_id) events,count(*) filter(where e.medal=1) gold,
     count(*) filter(where e.medal=2) silver,count(*) filter(where e.medal=3) bronze,
     sum(case e.medal when 1 then 10 when 2 then 6 when 3 then 3 else 0 end) points
   from public.tournament_entries e join public.tournaments t on t.id=e.tournament_id
   where t.is_public and t.status='completed' and e.status='confirmed' and nullif(trim(e.club),'') is not null
     and (p_tournament_id is null or t.id=p_tournament_id)
   group by e.club
 )
 select row_number() over(order by points desc,gold desc,silver desc,club)::int,club,events,gold,silver,bronze,points from c order by 1
$$;
revoke all on function public.vt_athlete_rankings(),public.calculate_club_rankings(uuid) from public;
grant execute on function public.vt_athlete_rankings(),public.calculate_club_rankings(uuid) to anon, authenticated;
notify pgrst,'reload schema';
commit;
