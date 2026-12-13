begin;

-- A confirmed V3 input belongs to exactly one stored observation revision.
-- Older observations are not retroactively described as approved.
create table public.b2_approvals (
  id uuid not null,
  version integer not null,
  input_revision bigint not null check (input_revision > 0),
  observation jsonb not null,
  approved_text text not null check (length(trim(approved_text)) between 1 and 10000),
  confirmed_by uuid not null references auth.users(id),
  confirmed_at timestamptz not null default clock_timestamp(),
  primary key (id, version),
  foreign key (id, version)
    references public.observation_revisions(observation_id, version)
);
alter table public.b2_approvals enable row level security;
revoke all on public.b2_approvals from public, anon, authenticated;
grant select on public.b2_approvals to authenticated;
create policy "Read current approval of visible team observation" on public.b2_approvals
  for select to authenticated using (exists (
    select 1 from public.observations o
    where o.id = b2_approvals.id and o.version = b2_approvals.version and o.team_id is not null
  ));

-- Match the finite wording accepted by the draft API. Direct RPC callers must
-- not be able to attach an unrelated claim to a team observation.
create function public.valid_observation_approval(p_input jsonb, p_text text)
returns boolean language plpgsql stable set search_path = '' as $$
declare
  o jsonb := p_input->'observation';
  f jsonb := o->'fields';
  w jsonb := o->'water_measurement';
  keys text[] := array['meal_period','meal','water','bowel','urination','walking','pain','skin','sleep',
    'mood','cognition','communication','hygiene','oral_care','medication','activity','emotional_support'];
  labels text[] := array['식사 시간대','식사량','수분 상태','배변','배뇨','이동 도움','통증','피부','수면',
    '기분','인지','의사소통','개인위생','구강관리','복약','활동 참여','정서 지원'];
  lines text[] := string_to_array(p_text, E'\n');
  observed timestamptz;
  event_at timestamptz;
  period_start timestamptz;
  period_end timestamptz;
  value_text text;
  water_text text;
  amount text;
  source text;
  i integer;
  iso_pattern text := '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?(Z|[+-][0-9]{2}:[0-9]{2})$';
begin
  if jsonb_typeof(p_input) is distinct from 'object' or p_input - array['input_revision','observation'] <> '{}'::jsonb
    or not p_input ? 'input_revision' or not p_input ? 'observation'
    or jsonb_typeof(p_input->'input_revision') is distinct from 'number'
    or (p_input->>'input_revision') !~ '^[1-9][0-9]*$'
    or jsonb_typeof(o) is distinct from 'object'
    or o - array['schema_version','resident_id','observed_at','fields','water_measurement',
      'walking_observation','source_text'] <> '{}'::jsonb
    or not (o ?& array['schema_version','resident_id','observed_at','fields','water_measurement',
      'walking_observation','source_text'])
    or o->>'schema_version' is distinct from '3'
    or jsonb_typeof(o->'resident_id') is distinct from 'string'
    or jsonb_typeof(o->'source_text') is distinct from 'string'
    or jsonb_typeof(f) is distinct from 'object' or f - keys <> '{}'::jsonb
    or array_length(lines, 1) < 20 then return false;
  end if;
  foreach value_text in array keys loop
    if not f ? value_text or jsonb_typeof(f->value_text) not in ('string','null') then return false; end if;
  end loop;
  source := o->>'source_text';
  if length(source) > 2000 or o->>'observed_at' !~ iso_pattern then return false; end if;
  observed := (o->>'observed_at')::timestamptz;
  if observed > clock_timestamp() + interval '5 minutes' then return false; end if;
  if lines[1] is distinct from '관찰 시각: ' || to_char(observed at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS') || ' KST.' then
    return false;
  end if;
  for i in 1..17 loop
    value_text := coalesce(f->>keys[i], '미관찰');
    if keys[i] = 'meal' then
      value_text := value_text || case value_text when '전량' then ' (100%)' when '3/4' then ' (75%)'
        when '절반' then ' (50%)' when '1/4' then ' (25%)' when '드시지 않음' then ' (0%)' else '' end;
    end if;
    if lines[i + 1] is distinct from labels[i] || ': ' || value_text || '.'
      and lines[i + 1] is distinct from labels[i] || ' 항목: ' || value_text || '.' then return false; end if;
  end loop;
  if jsonb_typeof(o->'walking_observation') not in ('string','null')
    or (o->>'walking_observation' is not null and o->>'walking_observation' not in
      ('평소와 같음','휘청거림','휘청거림 없음')) then return false; end if;
  value_text := coalesce(o->>'walking_observation','미관찰');
  if lines[19] is distinct from '보행 관찰: ' || value_text || '.'
    and lines[19] is distinct from '보행 관찰 항목: ' || value_text || '.' then return false; end if;

  water_text := '수분 정량 정보: 미관찰.';
  if jsonb_typeof(w) is distinct from 'null' then
    if jsonb_typeof(w) is distinct from 'object' or not w ? 'basis' or w->>'basis' not in
      ('event','daily_total','cumulative_cutoff') or not w ? 'ml' then return false; end if;
    if jsonb_typeof(w->'ml') not in ('null','number') or
      (jsonb_typeof(w->'ml') = 'number' and ((w->>'ml') !~ '^(0|[1-9][0-9]*)$'
        or (w->>'ml')::numeric > 9007199254740991)) then return false; end if;
    amount := case when w->>'ml' is null then '미확인' else w->>'ml' || 'mL' end;
    if w->>'basis' = 'event' then
      if w - array['basis','ml','observed_at'] <> '{}'::jsonb or w->>'observed_at' !~ iso_pattern then return false; end if;
      event_at := (w->>'observed_at')::timestamptz;
      if event_at > clock_timestamp() + interval '5 minutes' then return false; end if;
      water_text := '단일 수분 섭취량: ' || amount || ' (관찰 ' ||
        to_char(event_at at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS') || ' KST).';
    else
      if w - array['basis','ml','period_start_at','period_end_at','coverage_complete'] <> '{}'::jsonb
        or jsonb_typeof(w->'coverage_complete') is distinct from 'boolean'
        or w->>'period_start_at' !~ iso_pattern or w->>'period_end_at' !~ iso_pattern then return false; end if;
      period_start := (w->>'period_start_at')::timestamptz;
      period_end := (w->>'period_end_at')::timestamptz;
      if period_end > clock_timestamp() or (period_start at time zone 'Asia/Seoul')::time <> time '00:00:00'
        or period_end - period_start <> (case w->>'basis' when 'daily_total' then interval '24 hours'
          else interval '18 hours' end) then return false; end if;
      water_text := (case w->>'basis' when 'daily_total' then '하루 총 수분 섭취량: '
        else '18시까지 누적 수분 섭취량: ' end) || amount || ' (' ||
        to_char(period_start at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS') || ' KST ~ ' ||
        to_char(period_end at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS') || ' KST; 집계 ' ||
        (case when w->>'coverage_complete' = 'true' then '완료' else '미완료/누락 있음' end) || ').';
    end if;
  end if;
  if lines[20] is distinct from water_text then return false; end if;
  return p_text = array_to_string(lines[1:20], E'\n') ||
    (case when source = '' then '' else E'\n추가 관찰 원문:\n' || source end);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
  return false;
end $$;

create function public.b2_approve_observation(p_id uuid, p_input jsonb, p_text text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  entry jsonb := p_input->'observation';
  tid uuid;
  candidate public.observations;
  saved public.observations;
  previous public.b2_approvals;
begin
  if uid is null or (auth.jwt()->>'is_anonymous') is distinct from 'false' then
    raise sqlstate 'PT401' using message = 'UNAUTHENTICATED';
  end if;
  if p_id is null or not public.valid_observation_approval(p_input, p_text) then
    raise sqlstate 'PT422' using message = 'VALIDATION_ERROR';
  end if;
  select r.team_id into tid from public.residents r
    join public.team_memberships m on m.team_id = r.team_id and m.user_id = uid
    where r.id = entry->>'resident_id';
  if tid is null then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;

  perform pg_advisory_xact_lock(hashtextextended(uid::text || ':' || p_id::text, 0));
  select * into saved from public.observations where id = p_id for update;
  if found then
    if saved.author_id is distinct from uid or saved.team_id is distinct from tid then
      raise sqlstate 'PT404' using message = 'NOT_FOUND';
    end if;
    select * into previous from public.b2_approvals
      where id = p_id and version = saved.version;
    if found and previous.observation = entry and previous.approved_text = p_text
      and previous.input_revision = (p_input->>'input_revision')::bigint then
      return to_jsonb(previous) || jsonb_build_object('id', p_id, 'version', saved.version);
    end if;
    raise sqlstate 'PT409' using message = 'IDEMPOTENCY_CONFLICT';
  end if;

  candidate := jsonb_populate_record(null::public.observations, entry->'fields');
  candidate.id := p_id;
  candidate.author_id := uid;
  candidate.team_id := tid;
  candidate.resident_id := entry->>'resident_id';
  insert into public.observations select (candidate).* returning * into saved;
  insert into public.b2_approvals
    (id, version, input_revision, observation, approved_text, confirmed_by)
    values (p_id, saved.version, (p_input->>'input_revision')::bigint, entry, p_text, uid)
    returning * into previous;
  return to_jsonb(previous) || jsonb_build_object('id', p_id, 'version', saved.version);
exception
  when unique_violation then raise sqlstate 'PT409' using message = 'IDEMPOTENCY_CONFLICT';
  when check_violation or not_null_violation or foreign_key_violation or invalid_text_representation
    or invalid_datetime_format
    or numeric_value_out_of_range then raise sqlstate 'PT422' using message = 'VALIDATION_ERROR';
end $$;

create function public.b2_read_approval(p_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select to_jsonb(a)
  from public.b2_approvals a
  join public.observations o on o.id = a.id and o.version = a.version
  where a.id = p_id and o.team_id is not null;
$$;

revoke all on function public.valid_observation_approval(jsonb,text),
  public.b2_approve_observation(uuid,jsonb,text), public.b2_read_approval(uuid)
  from public, anon, authenticated;
grant execute on function public.b2_approve_observation(uuid,jsonb,text),
  public.b2_read_approval(uuid) to authenticated;

-- Export the actual observation time and approved wording only for a current
-- visible approval. Existing rows continue to return NULL for these fields.
create or replace view public.observation_export_rows with (security_invoker = true) as
select o.id, o.author_id, o.team_id, o.resident_id, r.name as resident_name, r.room,
  o.version, o.created_at, o.updated_at,
  (a.observation->>'observed_at')::timestamptz as observed_at,
  a.approved_text,
  o.meal_period, o.meal, o.water,
  to_jsonb(o) - array['id','author_id','team_id','resident_id','version','created_at','updated_at','updated_by'] as fields,
  f.status as reflection_status, f.revision as reflection_revision,
  f.updated_at as reflection_updated_at, f.updated_by as reflection_updated_by,
  case when f.status = 'reflected' then f.updated_at end as reflected_at
from public.observations o
join public.observation_reflections f on f.observation_id = o.id and f.observation_version = o.version
left join public.residents r on r.id = o.resident_id and r.team_id = o.team_id
left join public.b2_approvals a on a.id = o.id and a.version = o.version;

comment on table public.b2_approvals is
  'Confirmed V3 input and its validated wording for one observation revision. No approval is inferred for prior or edited rows.';
notify pgrst, 'reload schema';
commit;
