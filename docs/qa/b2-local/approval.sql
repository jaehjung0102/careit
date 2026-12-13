-- Local reference for B1 review. Not a production migration.
begin;
create table public.b2_approvals (
  id uuid not null, version integer not null,
  input_revision bigint not null check (input_revision > 0),
  observation jsonb not null, approved_text text not null check (length(trim(approved_text)) between 1 and 10000),
  confirmed_by uuid not null references auth.users(id), confirmed_at timestamptz not null default now(),
  primary key (id,version),
  foreign key(id,version) references public.observation_revisions(observation_id,version)
);
alter table public.b2_approvals enable row level security;
revoke all on public.b2_approvals from public, anon, authenticated;
grant select on public.b2_approvals to authenticated;
create policy current_visible on public.b2_approvals for select to authenticated using (
  exists(select 1 from public.observations o where o.id=b2_approvals.id and o.version=b2_approvals.version
    and o.team_id is not null)
);
create function public.b2_read_approval(p_id uuid) returns jsonb language sql stable
security invoker set search_path='' as $$
  select to_jsonb(a) from public.b2_approvals a where a.id=p_id
$$;
create function public.b2_approve_observation(p_id uuid,p_input jsonb,p_text text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid uuid := auth.uid(); entry jsonb := p_input->'observation'; tid uuid;
  saved public.observations; previous public.b2_approvals;
begin
  if uid is null or (auth.jwt()->>'is_anonymous') is distinct from 'false' then
    raise sqlstate 'PT401' using message='UNAUTHENTICATED';
  end if;
  if p_id is null or entry->>'schema_version' is distinct from '3' or
    jsonb_typeof(entry->'fields') is distinct from 'object' or
    jsonb_typeof(entry->'source_text') is distinct from 'string' or
    (entry->>'observed_at')::timestamptz is null or
    length(entry->>'source_text')>2000 or nullif(trim(p_text),'') is null or
    entry->'fields' ?| array['team_id','resident_id','id'] then
    raise sqlstate 'PT422' using message='VALIDATION_ERROR';
  end if;
  select r.team_id into tid from public.residents r join public.team_memberships m on r.team_id=m.team_id
    where r.id=entry->>'resident_id' and m.user_id=uid for share of m;
  if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
  -- Serialise retries; never attach a new approval to a pre-existing or edited legacy row.
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 17));
  select * into saved from public.observations where id=p_id for update;
  if found then
    if saved.author_id<>uid or saved.team_id is distinct from tid then
      raise sqlstate 'PT404' using message='NOT_FOUND';
    end if;
    select * into previous from public.b2_approvals where id=p_id and version=saved.version;
    if found and previous.observation=entry and previous.approved_text=p_text and
       previous.input_revision=(p_input->>'input_revision')::bigint then return to_jsonb(previous); end if;
    raise sqlstate 'PT409' using message='IDEMPOTENCY_CONFLICT';
  end if;
  -- No upsert: a concurrent legacy insertion must abort this entire operation.
  saved := jsonb_populate_record(null::public.observations,entry->'fields');
  saved.id:=p_id; saved.author_id:=uid; saved.team_id:=tid; saved.resident_id:=entry->>'resident_id';
  insert into public.observations select (saved).* returning * into saved;
  insert into public.b2_approvals(id,version,input_revision,observation,approved_text,confirmed_by)
    values(p_id,saved.version,(p_input->>'input_revision')::bigint,entry,p_text,uid) returning * into previous;
  return to_jsonb(previous);
exception
  when unique_violation then raise sqlstate 'PT409' using message='IDEMPOTENCY_CONFLICT';
  when invalid_text_representation or not_null_violation or check_violation or invalid_datetime_format then
    raise sqlstate 'PT422' using message='VALIDATION_ERROR';
end $$;
revoke all on function public.b2_read_approval(uuid),public.b2_approve_observation(uuid,jsonb,text) from public,anon;
grant execute on function public.b2_read_approval(uuid),public.b2_approve_observation(uuid,jsonb,text) to authenticated;
commit;
