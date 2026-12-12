begin;

-- Status belongs to a stored observation version, never to a download action.
create table public.observation_reflections (
  observation_id uuid not null,
  observation_version integer not null,
  status text check (status in ('pending', 'reflected')),
  revision integer not null default 0 check (revision >= 0),
  updated_at timestamptz,
  updated_by uuid references auth.users(id),
  primary key (observation_id, observation_version),
  foreign key (observation_id, observation_version)
    references public.observation_revisions(observation_id, version)
);
create table public.observation_reflection_events (
  actor_id uuid not null references auth.users(id),
  request_id uuid not null,
  observation_id uuid not null,
  observation_version integer not null,
  expected_revision integer not null,
  status text not null check (status in ('pending', 'reflected')),
  revision integer not null,
  recorded_at timestamptz not null default clock_timestamp(),
  primary key (actor_id, request_id),
  foreign key (observation_id, observation_version)
    references public.observation_reflections(observation_id, observation_version)
);
alter table public.observation_reflections enable row level security;
alter table public.observation_reflection_events enable row level security;
revoke all on public.observation_reflections, public.observation_reflection_events from public, anon, authenticated;
grant select on public.observation_reflections, public.observation_reflection_events to authenticated;
create policy "Read reflection of visible observation" on public.observation_reflections
  for select to authenticated using (exists (
    select 1 from public.observations o where o.id = observation_id
  ));
create policy "Read reflection events of visible observation" on public.observation_reflection_events
  for select to authenticated using (exists (
    select 1 from public.observations o where o.id = observation_id
  ));

-- The program may already contain older records; their state cannot be inferred.
insert into public.observation_reflections(observation_id, observation_version)
  select observation_id, version from public.observation_revisions;
create function public.initialize_observation_reflection()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.observation_reflections(observation_id, observation_version, status)
    values (new.observation_id, new.version, case when new.action = 'baseline' then null else 'pending' end);
  return new;
end $$;
create trigger initialize_observation_reflection after insert on public.observation_revisions
  for each row execute function public.initialize_observation_reflection();
revoke all on function public.initialize_observation_reflection() from public, anon, authenticated;

create view public.observation_export_rows with (security_invoker = true) as
select o.id, o.author_id, o.team_id, o.resident_id, r.name as resident_name, r.room,
  o.version, o.created_at, o.updated_at,
  null::timestamptz as observed_at, null::text as approved_text,
  o.meal_period, o.meal, o.water,
  to_jsonb(o) - array['id','author_id','team_id','resident_id','version','created_at','updated_at','updated_by'] as fields,
  f.status as reflection_status, f.revision as reflection_revision,
  f.updated_at as reflection_updated_at, f.updated_by as reflection_updated_by,
  case when f.status = 'reflected' then f.updated_at end as reflected_at
from public.observations o
join public.observation_reflections f on f.observation_id = o.id and f.observation_version = o.version
left join public.residents r on r.id = o.resident_id and r.team_id = o.team_id;
revoke all on public.observation_export_rows from public, anon;
grant select on public.observation_export_rows to authenticated;

create function public.list_observation_export_data(p_after uuid default null, p_limit integer default 100, p_team_id uuid default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare rows jsonb; begin
  if auth.uid() is null then raise sqlstate 'PT401' using message = 'UNAUTHENTICATED'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 200 then raise sqlstate 'PT422' using message = 'VALIDATION_ERROR'; end if;
  select coalesce(jsonb_agg(to_jsonb(page) order by page.id), '[]') into rows from (
    select * from public.observation_export_rows
    where (p_after is null or id > p_after) and (p_team_id is null or team_id = p_team_id)
    order by id limit p_limit + 1
  ) page;
  return jsonb_build_object('data', rows - p_limit,
    'next_cursor', case when jsonb_array_length(rows) > p_limit then rows->(p_limit - 1)->>'id' end,
    'meta', jsonb_build_object('data_source','database','evaluated_at',statement_timestamp()));
end $$;

-- One SQL snapshot, all selected rows or an error; callers cannot export stale UI values.
create function public.prepare_observation_export(p_items jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare rows jsonb; expected integer; begin
  if auth.uid() is null then raise sqlstate 'PT401' using message = 'UNAUTHENTICATED'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise sqlstate 'PT422' using message = 'VALIDATION_ERROR'; end if;
  expected := jsonb_array_length(p_items);
  if expected < 1 or expected > 200 then raise sqlstate 'PT422' using message = 'VALIDATION_ERROR'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) x where jsonb_typeof(x) <> 'object') then
    raise sqlstate 'PT422' using message = 'VALIDATION_ERROR';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) x where x - array['id','version','reflection_revision'] <> '{}'::jsonb
    or jsonb_typeof(x->'version') is distinct from 'number'
    or jsonb_typeof(x->'reflection_revision') is distinct from 'number') then
    raise sqlstate 'PT422' using message = 'VALIDATION_ERROR';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_items) as x(id uuid, version integer, reflection_revision integer)
    where id is null or version is null or version < 1 or reflection_revision is null or reflection_revision < 0)
    or (select count(distinct id) from jsonb_to_recordset(p_items) as x(id uuid)) <> expected then
    raise sqlstate 'PT422' using message = 'VALIDATION_ERROR';
  end if;
  select coalesce(jsonb_agg(to_jsonb(v) || jsonb_build_object('_expected_version',x.version,
    '_expected_revision',x.reflection_revision) order by v.id), '[]') into rows
    from jsonb_to_recordset(p_items) as x(id uuid, version integer, reflection_revision integer)
    join public.observation_export_rows v on v.id = x.id;
  if jsonb_array_length(rows) <> expected then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
  if exists (select 1 from jsonb_array_elements(rows) x
    where x->'version' <> x->'_expected_version' or x->'reflection_revision' <> x->'_expected_revision') then
    raise sqlstate 'PT409' using message = 'EXPORT_CONFLICT';
  end if;
  select jsonb_agg(x - array['_expected_version','_expected_revision'] order by x->>'id') into rows
    from jsonb_array_elements(rows) x;
  return jsonb_build_object('data',rows,'meta',jsonb_build_object('data_source','database',
    'evaluated_at',statement_timestamp()));
exception when invalid_text_representation or numeric_value_out_of_range then
  raise sqlstate 'PT422' using message = 'VALIDATION_ERROR';
end $$;

create function public.set_observation_reflection(p_id uuid, p_version integer, p_expected_revision integer,
  p_status text, p_request_id uuid)
returns public.observation_reflections language plpgsql security definer set search_path = '' as $$
declare observation public.observations; state public.observation_reflections;
  previous public.observation_reflection_events;
begin
  if auth.uid() is null then raise sqlstate 'PT401' using message = 'UNAUTHENTICATED'; end if;
  if p_id is null or p_version is null or p_version < 1 or p_expected_revision is null or p_expected_revision < 0
    or p_status is null or p_status not in ('pending','reflected') or p_request_id is null then
    raise sqlstate 'PT422' using message = 'VALIDATION_ERROR';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text || ':' || p_request_id::text, 0));
  select * into observation from public.observations where id = p_id for update;
  if not found or not public.can_mutate_observation(observation, false) then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  if not public.can_mutate_observation(observation, true) then raise sqlstate 'PT403' using message = 'FORBIDDEN'; end if;
  if observation.version <> p_version then raise sqlstate 'PT409' using message = 'VERSION_CONFLICT'; end if;
  select * into strict state from public.observation_reflections
    where observation_id = p_id and observation_version = p_version;
  select * into previous from public.observation_reflection_events where actor_id = auth.uid() and request_id = p_request_id;
  if found then
    if previous.observation_id <> p_id or previous.observation_version <> p_version
      or previous.expected_revision <> p_expected_revision or previous.status <> p_status then
      raise sqlstate 'PT409' using message = 'IDEMPOTENCY_CONFLICT';
    end if;
    return state;
  end if;
  if state.revision <> p_expected_revision then raise sqlstate 'PT409' using message = 'REFLECTION_CONFLICT'; end if;
  update public.observation_reflections set status = p_status, revision = revision + 1,
    updated_at = clock_timestamp(), updated_by = auth.uid()
    where observation_id = p_id and observation_version = p_version returning * into state;
  insert into public.observation_reflection_events(actor_id,request_id,observation_id,observation_version,expected_revision,status,revision)
    values (auth.uid(),p_request_id,p_id,p_version,p_expected_revision,p_status,state.revision);
  return state;
end $$;
revoke all on function public.list_observation_export_data(uuid,integer,uuid),
  public.prepare_observation_export(jsonb), public.set_observation_reflection(uuid,integer,integer,text,uuid)
  from public, anon, authenticated;
grant execute on function public.list_observation_export_data(uuid,integer,uuid),
  public.prepare_observation_export(jsonb), public.set_observation_reflection(uuid,integer,integer,text,uuid)
  to authenticated;
comment on table public.observation_reflections is
  'Manual existing-program reflection by exact observation version. NULL: unknown legacy state; export/download never marks completion.';
notify pgrst, 'reload schema';
commit;
