begin;
-- Latest stored logical record, not a claim about observed time or AI approval.
create function public.list_latest_visible_observations(p_team_id uuid default null,
  p_after_resident_id text default null, p_limit integer default 100)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare rows jsonb; begin
  if auth.uid() is null then raise sqlstate 'PT401' using message = 'UNAUTHENTICATED'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 200 then
    raise sqlstate 'PT422' using message = 'VALIDATION_ERROR';
  end if;
  select coalesce(jsonb_agg(to_jsonb(page) order by page.resident_id), '[]') into rows from (
    select distinct on (o.resident_id) o.resident_id, o.team_id, o.id as current_observation_id,
      o.version as observation_version, o.created_at, null::timestamptz as observed_at,
      false as comparison_ready
    from public.observations o
    where ((p_team_id is null and o.team_id is null) or o.team_id = p_team_id)
      and (p_after_resident_id is null or o.resident_id > p_after_resident_id)
    order by o.resident_id, o.created_at desc, o.id desc limit p_limit + 1
  ) page;
  return jsonb_build_object('data', rows - p_limit,
    'next_cursor', case when jsonb_array_length(rows) > p_limit then rows->(p_limit - 1)->>'resident_id' end,
    'meta', jsonb_build_object('data_source','database','evaluated_at',statement_timestamp(),
      'selection_basis','latest_stored','missing_comparison_context',
      jsonb_build_array('observed_at','approved_snapshot','water_measurement')));
end $$;
revoke all on function public.list_latest_visible_observations(uuid,text,integer) from public, anon, authenticated;
grant execute on function public.list_latest_visible_observations(uuid,text,integer) to authenticated;
notify pgrst, 'reload schema';
commit;
