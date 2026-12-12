begin;
set local plpgsql.check_asserts = on;
insert into auth.users(id,is_anonymous) values
 ('22000000-0000-4000-8000-000000000101',false),
 ('22000000-0000-4000-8000-000000000102',false),
 ('22000000-0000-4000-8000-000000000103',false),
 ('22000000-0000-4000-8000-000000000104',true);
insert into public.team_memberships(team_id,user_id,role) values
 ('00000000-0000-4000-8000-000000000017','22000000-0000-4000-8000-000000000101','caregiver'),
 ('00000000-0000-4000-8000-000000000017','22000000-0000-4000-8000-000000000102','caregiver'),
 ('00000000-0000-4000-8000-000000000017','22000000-0000-4000-8000-000000000104','caregiver');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"22000000-0000-4000-8000-000000000101","is_anonymous":false}',true);
do $$ declare n integer; begin
  for n in 1..35 loop
    perform public.create_observation(jsonb_build_object('id','22000000-0000-4000-8000-'||lpad(n::text,12,'0'),
      'team_id','00000000-0000-4000-8000-000000000017','resident_id','resident-1',
      'meal','전량','water','미확인','bowel','미확인','walking','부축 필요'));
  end loop;
  for n in 2..3 loop
    perform public.create_observation(jsonb_build_object('id','22000000-0000-4000-8000-'||lpad((n+40)::text,12,'0'),
      'team_id','00000000-0000-4000-8000-000000000017','resident_id','resident-'||n,
      'meal','전량','water','미확인','bowel','미확인','walking','부축 필요'));
  end loop;
  perform public.create_observation('{"id":"22000000-0000-4000-8000-000000000099","resident_id":"resident-1","meal":"절반","water":"미확인","bowel":"미확인","walking":"부축 필요"}');
end $$;
-- Fixture-only identical storage timestamps exercise the deterministic UUID tie-break.
reset role;
update public.observations set created_at=(select max(created_at)+interval '1 second' from public.observations where id::text like '22000000-%')
 where id in ('22000000-0000-4000-8000-000000000034','22000000-0000-4000-8000-000000000035');
set local role authenticated;
do $$ declare page jsonb; begin
  page:=public.list_latest_visible_observations();
  assert jsonb_array_length(page->'data')=1;
  assert page->'data'->0->>'current_observation_id'='22000000-0000-4000-8000-000000000099';
  page:=public.list_latest_visible_observations('00000000-0000-4000-8000-000000000017',null,1);
  assert jsonb_array_length(page->'data')=1 and page->>'next_cursor'='resident-1';
  assert page->'data'->0->>'current_observation_id'='22000000-0000-4000-8000-000000000035';
  assert page->'data'->0->>'observed_at' is null and page->'data'->0->>'comparison_ready'='false';
  assert page->'meta'->>'selection_basis'='latest_stored';
  page:=public.list_latest_visible_observations('00000000-0000-4000-8000-000000000017','resident-1',1);
  assert page->'data'->0->>'resident_id'='resident-2' and page->>'next_cursor'='resident-2';
  page:=public.list_latest_visible_observations('00000000-0000-4000-8000-000000000017','resident-2',1);
  assert page->'data'->0->>'resident_id'='resident-3' and page->>'next_cursor' is null;
  perform public.update_observation('22000000-0000-4000-8000-000000000035',gen_random_uuid(),1,'{"meal":"절반"}');
  page:=public.list_latest_visible_observations('00000000-0000-4000-8000-000000000017');
  assert jsonb_array_length(page->'data')=3;
  assert page->'data'->0->>'observation_version'='2', 'Must return latest logical version, not audit versions';
  begin perform public.list_latest_visible_observations(null,null,0); raise exception 'Invalid limit accepted';
  exception when sqlstate 'PT422' then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"22000000-0000-4000-8000-000000000102","is_anonymous":false}',true);
do $$ begin
  assert jsonb_array_length(public.list_latest_visible_observations()->'data')=0,'Peer private data leaked';
  assert jsonb_array_length(public.list_latest_visible_observations('00000000-0000-4000-8000-000000000017')->'data')=3;
end $$;
do $$ declare claims jsonb; begin
  foreach claims in array array[
    '{"sub":"22000000-0000-4000-8000-000000000103","is_anonymous":false}'::jsonb,
    '{"sub":"22000000-0000-4000-8000-000000000104","is_anonymous":true}'::jsonb,
    '{"sub":"22000000-0000-4000-8000-000000000104"}'::jsonb
  ] loop
    perform set_config('request.jwt.claims',claims::text,true);
    assert jsonb_array_length(public.list_latest_visible_observations('00000000-0000-4000-8000-000000000017')->'data')=0;
  end loop;
end $$;
reset role;
delete from public.team_memberships where user_id='22000000-0000-4000-8000-000000000101';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"22000000-0000-4000-8000-000000000101","is_anonymous":false}',true);
do $$ begin
  assert jsonb_array_length(public.list_latest_visible_observations('00000000-0000-4000-8000-000000000017')->'data')=0;
  assert jsonb_array_length(public.list_latest_visible_observations()->'data')=1;
end $$;
reset role;
rollback;
