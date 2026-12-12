begin;
set local plpgsql.check_asserts = on;
insert into auth.users(id,is_anonymous) values
 ('23000000-0000-4000-8000-000000000501',false),
 ('23000000-0000-4000-8000-000000000502',false),
 ('23000000-0000-4000-8000-000000000503',false);
select set_config('request.jwt.claims','{"sub":"23000000-0000-4000-8000-000000000503","is_anonymous":false}',true);
select public.create_observation('{"id":"23000000-0000-4000-8000-000000000777","resident_id":"resident-1","meal":"전량","water":"미확인","bowel":"미확인","walking":"부축 필요"}');
create temp table demo_before as select * from public.observations where id='23000000-0000-4000-8000-000000000777';
\set demo_environment disposable
\set demo_author_id 23000000-0000-4000-8000-000000000501
\set demo_peer_id 23000000-0000-4000-8000-000000000502
\ir ../demo/seed.sql
\ir ../demo/seed.sql
do $$ begin
  assert (select count(*)=3 from public.observations where team_id='23000000-0000-4000-8000-000000000099');
  assert (select count(*)=3 from public.observation_revisions where observation_id in
    ('23000000-0000-4000-8000-000000000001','23000000-0000-4000-8000-000000000002','23000000-0000-4000-8000-000000000003'));
  assert (select count(*)=1 from public.observation_reflection_events);
  assert (select to_jsonb(o)=to_jsonb(b) from public.observations o join demo_before b using(id));
  perform set_config('request.jwt.claims','{"sub":"23000000-0000-4000-8000-000000000501","is_anonymous":false}',true);
  perform public.update_observation('23000000-0000-4000-8000-000000000001','23000000-0000-4000-8000-000000000901',1,'{"meal":"3/4"}');
  perform public.set_observation_reflection('23000000-0000-4000-8000-000000000003',1,1,'pending','23000000-0000-4000-8000-000000000902');
end $$;
\ir ../demo/seed.sql
do $$ begin
  assert (select meal='3/4' and version=2 from public.observations where id='23000000-0000-4000-8000-000000000001');
  assert (select status='pending' and revision=2 from public.observation_reflections where observation_id='23000000-0000-4000-8000-000000000003');
  assert (select to_jsonb(o)=to_jsonb(b) from public.observations o join demo_before b using(id));
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"23000000-0000-4000-8000-000000000502","is_anonymous":false}',true);
do $$ begin
  assert (select count(*)=3 from public.observation_export_rows);
  begin
    perform public.update_observation('23000000-0000-4000-8000-000000000001',gen_random_uuid(),2,'{"meal":"전량"}');
    raise exception 'Peer edited author';
  exception when sqlstate 'PT403' then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"23000000-0000-4000-8000-000000000503","is_anonymous":false}',true);
do $$ begin
  assert not exists(select 1 from public.observation_export_rows where team_id='23000000-0000-4000-8000-000000000099');
end $$;
reset role;
rollback;
