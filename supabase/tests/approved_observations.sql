-- Disposable DB with all migrations applied. No production data is changed.
begin;
insert into auth.users(id, is_anonymous) values
  ('29000000-0000-4000-8000-000000000001', false),
  ('29000000-0000-4000-8000-000000000002', false),
  ('29000000-0000-4000-8000-000000000003', false),
  ('29000000-0000-4000-8000-000000000004', true);
insert into public.teams(id, name) values
  ('29000000-0000-4000-8000-000000000010', '가상 승인팀'),
  ('29000000-0000-4000-8000-000000000011', '다른 가상팀');
insert into public.team_memberships(team_id, user_id, role) values
  ('29000000-0000-4000-8000-000000000010', '29000000-0000-4000-8000-000000000001', 'caregiver'),
  ('29000000-0000-4000-8000-000000000010', '29000000-0000-4000-8000-000000000002', 'admin'),
  ('29000000-0000-4000-8000-000000000011', '29000000-0000-4000-8000-000000000003', 'caregiver'),
  ('29000000-0000-4000-8000-000000000010', '29000000-0000-4000-8000-000000000004', 'caregiver');
insert into public.residents(id, team_id, name, room) values
  ('resident-1', '29000000-0000-4000-8000-000000000010', '가상 어르신 A', '101호');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"29000000-0000-4000-8000-000000000001","is_anonymous":false}', true);
do $$
declare
  observed timestamptz := date_trunc('second', clock_timestamp() - interval '1 hour');
  input jsonb;
  wording text;
  returned jsonb;
  record_id uuid := '29000000-0000-4000-8000-000000000020';
  measured jsonb;
  measured_text text;
  day_label text;
  next_label text;
begin
  input := jsonb_build_object('input_revision', 1, 'observation', jsonb_build_object(
    'schema_version', 3, 'resident_id', 'resident-1', 'observed_at', to_char(observed at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'source_text', '', 'walking_observation', null, 'water_measurement', null,
    'fields', jsonb_build_object(
      'meal_period','아침','meal','전량','water','충분','bowel','보통 변','urination','정상',
      'walking','스스로 이동','pain','없음','skin','이상 없음','sleep','숙면','mood','안정',
      'cognition','평소와 같음','communication','원활','hygiene','스스로 함','oral_care','스스로 함',
      'medication','복용 완료','activity','보통','emotional_support','대화·말벗')));
  wording := '관찰 시각: ' || to_char(observed at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS') || ' KST.' || E'\n' ||
    array_to_string(array[
      '식사 시간대: 아침.','식사량: 전량 (100%).','수분 상태: 충분.','배변: 보통 변.','배뇨: 정상.',
      '이동 도움: 스스로 이동.','통증: 없음.','피부: 이상 없음.','수면: 숙면.','기분: 안정.',
      '인지: 평소와 같음.','의사소통: 원활.','개인위생: 스스로 함.','구강관리: 스스로 함.',
      '복약: 복용 완료.','활동 참여: 보통.','정서 지원: 대화·말벗.',
      '보행 관찰: 미관찰.','수분 정량 정보: 미관찰.'], E'\n');

  returned := public.b2_approve_observation(record_id, input, wording);
  assert returned->>'id' = record_id::text and returned->>'version' = '1';
  assert returned->>'confirmed_by' = auth.uid()::text;
  assert (public.b2_approve_observation(record_id, input, wording))->>'id' = record_id::text;
  assert (public.b2_read_approval(record_id))->>'approved_text' = wording;
  assert (select observed_at = observed and approved_text = wording
    from public.observation_export_rows where id = record_id);
  assert (select status = 'pending' from public.observation_reflections
    where observation_id = record_id and observation_version = 1);
  begin
    insert into public.b2_approvals(id, version,
      input_revision, observation, approved_text, confirmed_by)
      values (record_id, 2, 1, input->'observation', wording, auth.uid());
    raise exception 'Direct approval insert was allowed';
  exception when insufficient_privilege then null; end;
  begin
    perform public.b2_approve_observation(record_id, input, wording || E'\n거짓 내용');
    raise exception 'Unvalidated text was accepted';
  exception when sqlstate 'PT422' then null; end;
  begin
    perform public.b2_approve_observation(record_id, jsonb_set(input,'{input_revision}','2'), wording);
    raise exception 'Different replay was accepted';
  exception when sqlstate 'PT409' then null; end;
  assert (select count(*) = 1 from public.observation_revisions where observation_id = record_id);

  measured := jsonb_set(input, '{observation,water_measurement}', jsonb_build_object(
    'basis','event','ml',250,'observed_at',input->'observation'->>'observed_at'));
  measured := jsonb_set(measured, '{observation,source_text}', to_jsonb(E'가상 관찰 원문\n두 번째 줄'::text));
  measured_text := replace(wording, '수분 정량 정보: 미관찰.',
    '단일 수분 섭취량: 250mL (관찰 ' ||
    to_char(observed at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS') || ' KST).') ||
    E'\n추가 관찰 원문:\n가상 관찰 원문\n두 번째 줄';
  assert (public.b2_approve_observation('29000000-0000-4000-8000-000000000022', measured, measured_text))->>'version' = '1';

  day_label := to_char((clock_timestamp() at time zone 'Asia/Seoul')::date - 1, 'YYYY-MM-DD');
  next_label := to_char((clock_timestamp() at time zone 'Asia/Seoul')::date, 'YYYY-MM-DD');
  measured := jsonb_set(input, '{observation,water_measurement}', jsonb_build_object(
    'basis','daily_total','ml',800,'period_start_at',day_label || 'T00:00:00+09:00',
    'period_end_at',next_label || 'T00:00:00+09:00','coverage_complete',true));
  measured_text := replace(wording, '수분 정량 정보: 미관찰.',
    '하루 총 수분 섭취량: 800mL (' || day_label || ' 00:00:00 KST ~ ' ||
    next_label || ' 00:00:00 KST; 집계 완료).');
  assert (public.b2_approve_observation('29000000-0000-4000-8000-000000000023', measured, measured_text))->>'version' = '1';
  measured := jsonb_set(measured, '{observation,water_measurement,basis}', '"cumulative_cutoff"');
  measured := jsonb_set(measured, '{observation,water_measurement,period_end_at}',
    to_jsonb((day_label || 'T18:00:00+09:00')::text));
  measured_text := replace(wording, '수분 정량 정보: 미관찰.',
    '18시까지 누적 수분 섭취량: 800mL (' || day_label || ' 00:00:00 KST ~ ' ||
    day_label || ' 18:00:00 KST; 집계 완료).');
  assert (public.b2_approve_observation('29000000-0000-4000-8000-000000000025', measured, measured_text))->>'version' = '1';
  begin
    perform public.b2_approve_observation('29000000-0000-4000-8000-000000000024',
      jsonb_set(measured,'{observation,water_measurement,ml}','9007199254740992'),
      measured_text);
    raise exception 'Unsafe water measurement accepted';
  exception when sqlstate 'PT422' then null; end;

  perform set_config('request.jwt.claims',
    '{"sub":"29000000-0000-4000-8000-000000000003","is_anonymous":false}', true);
  assert public.b2_read_approval(record_id) is null;
  assert (select count(*) = 0 from public.b2_approvals where id = record_id);
  begin
    perform public.b2_approve_observation(gen_random_uuid(), input, wording);
    raise exception 'Other team approved resident';
  exception when sqlstate 'PT404' then null; end;

  perform set_config('request.jwt.claims',
    '{"sub":"29000000-0000-4000-8000-000000000002","is_anonymous":false}', true);
  assert (public.b2_read_approval(record_id))->>'approved_text' = wording;
  perform public.update_observation(record_id, '29000000-0000-4000-8000-000000000021', 1, '{"meal":"절반"}');
  assert public.b2_read_approval(record_id) is null;
  assert (select observed_at is null and approved_text is null
    from public.observation_export_rows where id = record_id);
  perform set_config('request.jwt.claims',
    '{"sub":"29000000-0000-4000-8000-000000000001","is_anonymous":false}', true);
  begin
    perform public.b2_approve_observation(record_id, input, wording);
    raise exception 'Edited record was approved with stale input';
  exception when sqlstate 'PT409' then null; end;

  perform set_config('request.jwt.claims',
    '{"sub":"29000000-0000-4000-8000-000000000003","is_anonymous":false}', true);
  assert public.b2_read_approval(record_id) is null;
  assert (select count(*) = 0 from public.b2_approvals where id = record_id);

  perform set_config('request.jwt.claims',
    '{"sub":"29000000-0000-4000-8000-000000000004","is_anonymous":true}', true);
  begin
    perform public.b2_approve_observation(gen_random_uuid(), input, wording);
    raise exception 'Anonymous user approved a record';
  exception when sqlstate 'PT401' then null; end;
end $$;
rollback;
