-- Disposable DB after migrations and seed.sql; no fixture persists.
begin;
set local plpgsql.check_asserts = on;
insert into auth.users(id,is_anonymous) values
 ('21000000-0000-4000-8000-000000000101',false),
 ('21000000-0000-4000-8000-000000000102',false),
 ('21000000-0000-4000-8000-000000000103',false),
 ('21000000-0000-4000-8000-000000000104',false),
 ('21000000-0000-4000-8000-000000000105',true),
 ('21000000-0000-4000-8000-000000000106',false);
insert into public.teams(id,name) values ('21000000-0000-4000-8000-000000000099','다른 가상팀');
insert into public.team_memberships(team_id,user_id,role) values
 ('00000000-0000-4000-8000-000000000017','21000000-0000-4000-8000-000000000101','caregiver'),
 ('00000000-0000-4000-8000-000000000017','21000000-0000-4000-8000-000000000102','admin'),
 ('00000000-0000-4000-8000-000000000017','21000000-0000-4000-8000-000000000103','caregiver'),
 ('21000000-0000-4000-8000-000000000099','21000000-0000-4000-8000-000000000104','admin'),
 ('00000000-0000-4000-8000-000000000017','21000000-0000-4000-8000-000000000105','caregiver');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"21000000-0000-4000-8000-000000000101","is_anonymous":false}',true);
select public.create_observation('{"id":"21000000-0000-4000-8000-000000000001","team_id":"00000000-0000-4000-8000-000000000017","resident_id":"resident-1","meal":"절반","water":"미확인","bowel":"미확인","walking":"부축 필요"}');
select public.create_observation('{"id":"21000000-0000-4000-8000-000000000002","resident_id":"resident-1","meal":"드시지 않음","water":"미확인","bowel":"미확인","walking":"부축 필요"}');
select public.create_observation('{"id":"21000000-0000-4000-8000-000000000003","resident_id":"resident-2","meal":"전량","water":"미확인","bowel":"미확인","walking":"부축 필요"}');

do $$ declare result jsonb; state public.observation_reflections; begin
  result := public.list_observation_export_data(null,1,null);
  assert jsonb_array_length(result->'data') = 1;
  assert result->>'next_cursor' is not null;
  result := public.list_observation_export_data((result->>'next_cursor')::uuid,1,null);
  assert result->'data'->0->>'id' = '21000000-0000-4000-8000-000000000002';
  result := public.list_observation_export_data((result->>'next_cursor')::uuid,1,null);
  assert result->'data'->0->>'id' = '21000000-0000-4000-8000-000000000003';
  assert result->>'next_cursor' is null;
  result := public.prepare_observation_export('[{"id":"21000000-0000-4000-8000-000000000001","version":1,"reflection_revision":0}]');
  assert result->'meta'->>'data_source' = 'database';
  assert result->'data'->0->>'meal' = '절반';
  assert result->'data'->0->'fields'->>'walking' = '부축 필요';
  assert result->'data'->0->>'observed_at' is null and result->'data'->0->>'approved_text' is null;
  assert result->'data'->0->>'resident_name' = '김영희';
  assert result->'data'->0->>'reflection_status' = 'pending', 'Download must not mark reflection';
  assert not exists (select 1 from public.observation_reflection_events), 'Export wrote status history';
  result := public.prepare_observation_export('[{"id":"21000000-0000-4000-8000-000000000002","version":1,"reflection_revision":0}]');
  assert result->'data'->0->>'resident_name' is null, 'Private row bypassed resident directory RLS';
  state := public.set_observation_reflection('21000000-0000-4000-8000-000000000001',1,0,'reflected','21000000-0000-4000-8000-000000000201');
  assert state.status = 'reflected' and state.revision = 1 and state.updated_by = auth.uid() and state.updated_at is not null;
  state := public.set_observation_reflection('21000000-0000-4000-8000-000000000001',1,0,'reflected','21000000-0000-4000-8000-000000000201');
  assert state.revision = 1;
  assert (select count(*) = 1 from public.observation_reflection_events);
  begin
    perform public.prepare_observation_export('[{"id":"21000000-0000-4000-8000-000000000001","version":1,"reflection_revision":0}]');
    raise exception 'Stale status exported';
  exception when sqlstate 'PT409' then assert sqlerrm = 'EXPORT_CONFLICT'; end;
  result := public.prepare_observation_export('[{"id":"21000000-0000-4000-8000-000000000001","version":1,"reflection_revision":1}]');
  assert result->'data'->0->>'reflection_status' = 'reflected';
  assert result->'data'->0->>'reflected_at' = result->'data'->0->>'reflection_updated_at';
  begin
    perform public.set_observation_reflection('21000000-0000-4000-8000-000000000001',1,0,'pending','21000000-0000-4000-8000-000000000201');
    raise exception 'Changed retry accepted';
  exception when sqlstate 'PT409' then assert sqlerrm = 'IDEMPOTENCY_CONFLICT'; end;
  begin
    perform public.set_observation_reflection('21000000-0000-4000-8000-000000000001',1,0,'pending','21000000-0000-4000-8000-000000000202');
    raise exception 'Concurrent stale state overwritten';
  exception when sqlstate 'PT409' then assert sqlerrm = 'REFLECTION_CONFLICT'; end;
  perform public.update_observation('21000000-0000-4000-8000-000000000001','21000000-0000-4000-8000-000000000203',1,'{"meal":"3/4"}');
  result := public.prepare_observation_export('[{"id":"21000000-0000-4000-8000-000000000001","version":2,"reflection_revision":0}]');
  assert result->'data'->0->>'meal' = '3/4' and result->'data'->0->>'reflection_status' = 'pending';
  assert result->'data'->0->>'reflected_at' is null, 'Old completion leaked onto edited record';
  assert (select status = 'reflected' from public.observation_reflections where observation_id = '21000000-0000-4000-8000-000000000001' and observation_version = 1);
  begin
    perform public.prepare_observation_export('[{"id":"21000000-0000-4000-8000-000000000001","version":1,"reflection_revision":1}]');
    raise exception 'Stale observation exported';
  exception when sqlstate 'PT409' then null; end;
  begin
    perform public.set_observation_reflection('21000000-0000-4000-8000-000000000001',1,1,'pending','21000000-0000-4000-8000-000000000204');
    raise exception 'Old observation marked';
  exception when sqlstate 'PT409' then assert sqlerrm = 'VERSION_CONFLICT'; end;
  begin
    update public.observation_reflections set status = 'reflected';
    raise exception 'Direct status update allowed';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.observation_reflection_events;
    raise exception 'Audit deletion allowed';
  exception when insufficient_privilege then null; end;
end $$;

-- Invalid inputs, duplicates and missing IDs fail the entire selection.
do $$ declare input jsonb; begin
  foreach input in array array['[]'::jsonb,'{}'::jsonb,'[1]'::jsonb,'[null]'::jsonb,
    '[{"id":"bad","version":1,"reflection_revision":0}]'::jsonb,
    '[{"id":"21000000-0000-4000-8000-000000000001","version":null,"reflection_revision":0}]'::jsonb,
    '[{"id":"21000000-0000-4000-8000-000000000001","version":2,"reflection_revision":0,"extra":true}]'::jsonb,
    '[{"id":"21000000-0000-4000-8000-000000000001","version":2,"reflection_revision":0},{"id":"21000000-0000-4000-8000-000000000001","version":2,"reflection_revision":0}]'::jsonb] loop
    begin perform public.prepare_observation_export(input); raise exception 'Invalid selection accepted';
    exception when sqlstate 'PT422' then null; end;
  end loop;
  begin
    perform public.prepare_observation_export((select jsonb_agg(jsonb_build_object('id',gen_random_uuid(),'version',1,'reflection_revision',0)) from generate_series(1,201)));
    raise exception 'Oversized selection accepted';
  exception when sqlstate 'PT422' then null; end;
  begin
    perform public.prepare_observation_export('[{"id":"21000000-0000-4000-8000-000000000001","version":2,"reflection_revision":0},{"id":"21000000-0000-4000-8000-000000000999","version":1,"reflection_revision":0}]');
    raise exception 'Partial export succeeded';
  exception when sqlstate 'PT404' then null; end;
  begin perform public.list_observation_export_data(null,0,null); raise exception 'Invalid limit accepted';
  exception when sqlstate 'PT422' then null; end;
end $$;

-- Peer can export shared rows but cannot mark another author's work.
select set_config('request.jwt.claims','{"sub":"21000000-0000-4000-8000-000000000103","is_anonymous":false}',true);
do $$ begin
  assert jsonb_array_length(public.list_observation_export_data()->'data') = 1;
  begin
    perform public.set_observation_reflection('21000000-0000-4000-8000-000000000001',2,0,'reflected','21000000-0000-4000-8000-000000000205');
    raise exception 'Peer marked another author';
  exception when sqlstate 'PT403' then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"21000000-0000-4000-8000-000000000102","is_anonymous":false}',true);
select public.set_observation_reflection('21000000-0000-4000-8000-000000000001',2,0,'reflected','21000000-0000-4000-8000-000000000206');
-- Other team, anonymous/missing claim, and unassigned identities cannot read/export/mutate the shared record.
do $$ declare claims jsonb; begin
  foreach claims in array array[
    '{"sub":"21000000-0000-4000-8000-000000000104","is_anonymous":false}'::jsonb,
    '{"sub":"21000000-0000-4000-8000-000000000105","is_anonymous":true}'::jsonb,
    '{"sub":"21000000-0000-4000-8000-000000000105"}'::jsonb,
    '{"sub":"21000000-0000-4000-8000-000000000106","is_anonymous":false}'::jsonb
  ] loop
    perform set_config('request.jwt.claims',claims::text,true);
    assert jsonb_array_length(public.list_observation_export_data()->'data') = 0;
    assert not exists (select 1 from public.observation_reflection_events);
    begin
      perform public.prepare_observation_export('[{"id":"21000000-0000-4000-8000-000000000001","version":2,"reflection_revision":1}]');
      raise exception 'Forbidden export succeeded';
    exception when sqlstate 'PT404' then null; end;
    begin
      perform public.set_observation_reflection('21000000-0000-4000-8000-000000000001',2,1,'pending','21000000-0000-4000-8000-000000000207');
      raise exception 'Forbidden mutation succeeded';
    exception when sqlstate 'PT404' then null; end;
  end loop;
end $$;
reset role;
delete from public.team_memberships where user_id = '21000000-0000-4000-8000-000000000101';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"21000000-0000-4000-8000-000000000101","is_anonymous":false}',true);
do $$ begin
  assert not exists (select 1 from public.observation_export_rows where team_id is not null);
  assert (select count(*) = 2 from public.observation_export_rows), 'Private exports should survive team revocation';
end $$;
reset role;
set local role anon;
do $$ begin
  begin perform public.list_observation_export_data(); raise exception 'Anonymous DB role exported';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
