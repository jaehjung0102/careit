begin;

-- One invoker/RLS-scoped read supplies the current approved revision and every
-- visible approved record in either seven-day comparison window. Legacy rows
-- retain only their identity; their unapproved values are never projected.
create or replace function public.b2_comparison_snapshot(p_team uuid, p_id uuid, p_at timestamptz)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with visible as (
    select o.id, o.resident_id,
      jsonb_build_object(
        'id', o.id,
        'resident_id', o.resident_id,
        'fields', coalesce(a.observation->'fields', '{}'::jsonb),
        'observed_at', a.observation->'observed_at',
        'walking_observation', a.observation->'walking_observation',
        'water_measurement', a.observation->'water_measurement'
      ) as record,
      (a.observation->>'observed_at')::timestamptz at time zone 'Asia/Seoul' as observed,
      (a.observation#>>'{water_measurement,period_start_at}')::timestamptz at time zone 'Asia/Seoul' as water_day
    from public.observations o
    left join public.b2_approvals a
      on a.id = o.id and a.version = o.version and a.confirmed_at <= p_at
    where o.team_id = p_team and o.created_at <= p_at
      and o.resident_id = (
        select target.resident_id from public.observations target
        where target.id = p_id and target.team_id = p_team
      )
  )
  select jsonb_build_object(
    'current', current_row.record,
    'complete', true,
    'history', coalesce((
      select jsonb_agg(history_row.record order by history_row.id)
      from visible history_row
      where history_row.id <> current_row.id and (
        history_row.observed::date between current_row.observed::date - 7 and current_row.observed::date - 1
        or history_row.water_day::date between current_row.water_day::date - 7 and current_row.water_day::date - 1
      )
    ), '[]'::jsonb)
  )
  from visible current_row where current_row.id = p_id;
$$;

revoke all on function public.b2_comparison_snapshot(uuid, uuid, timestamptz) from public, anon;
grant execute on function public.b2_comparison_snapshot(uuid, uuid, timestamptz) to authenticated;
notify pgrst, 'reload schema';

commit;
