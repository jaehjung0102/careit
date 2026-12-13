-- Local B1 reference only. Includes all currently approved rows in both windows.
begin;
create function public.b2_comparison_snapshot(p_team uuid,p_id uuid,p_at timestamptz)
returns jsonb language sql stable security invoker set search_path='' as $$
with visible as (
  select o.id,o.resident_id,
    jsonb_build_object('id',o.id,'resident_id',o.resident_id,'fields',coalesce(a.observation->'fields','{}'::jsonb),
      'observed_at',a.observation->'observed_at','walking_observation',a.observation->'walking_observation',
      'water_measurement',a.observation->'water_measurement') as record,
    (a.observation->>'observed_at')::timestamptz at time zone 'Asia/Seoul' as observed,
    (a.observation#>>'{water_measurement,period_start_at}')::timestamptz at time zone 'Asia/Seoul' as water_day
  from public.observations o left join public.b2_approvals a
    on a.id=o.id and a.version=o.version and a.confirmed_at<=p_at
  where o.team_id=p_team and o.created_at<=p_at and o.resident_id=(
    select resident_id from public.observations where id=p_id and team_id=p_team)
)
select jsonb_build_object('current',c.record,'complete',true,'history',coalesce((
  select jsonb_agg(h.record order by h.id) from visible h where h.id<>c.id and (
    h.observed::date between c.observed::date-7 and c.observed::date-1 or
    h.water_day::date between c.water_day::date-7 and c.water_day::date-1)
),'[]'::jsonb)) from visible c where c.id=p_id
$$;
revoke all on function public.b2_comparison_snapshot(uuid,uuid,timestamptz) from public,anon;
grant execute on function public.b2_comparison_snapshot(uuid,uuid,timestamptz) to authenticated;
commit;
