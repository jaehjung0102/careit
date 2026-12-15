-- Disposable database only. Run after the migrations. No fixtures survive rollback.
begin;

insert into auth.users(id, is_anonymous)
select ('15000000-0000-4000-8000-00000000000' || n)::uuid, n = 6
from generate_series(1, 6) n;

insert into public.teams(id,name) values
 ('15000000-0000-4000-8000-000000000010','QA'),
 ('15000000-0000-4000-8000-000000000020','Other QA');

insert into public.team_memberships(team_id,user_id,role)
select case when n = 5 then '15000000-0000-4000-8000-000000000020'::uuid
       else '15000000-0000-4000-8000-000000000010'::uuid end,
       ('15000000-0000-4000-8000-00000000000' || n)::uuid,
       case when n in (4,5) then 'admin' else 'caregiver' end
from generate_series(1,6) n;

insert into public.residents(id,team_id,name,room)
values ('qa-handover-A','15000000-0000-4000-8000-000000000010','QA A','QA'),
       ('qa-handover-B','15000000-0000-4000-8000-000000000010','QA B','QA'),
       ('qa-handover-other','15000000-0000-4000-8000-000000000020','Other','QA');

insert into public.observations(id,author_id,team_id,resident_id,meal,water,bowel,walking) values
 ('15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000001',
  '15000000-0000-4000-8000-000000000010','qa-handover-A','전량','충분','보통 변','스스로 이동'),
 ('15000000-0000-4000-8000-000000000032','15000000-0000-4000-8000-000000000001',
  '15000000-0000-4000-8000-000000000010','qa-handover-B','전량','충분','보통 변','스스로 이동'),
 ('15000000-0000-4000-8000-000000000033','15000000-0000-4000-8000-000000000005',
  '15000000-0000-4000-8000-000000000020','qa-handover-other','전량','충분','보통 변','스스로 이동');

set local role authenticated;
do $test$
declare
 id constant uuid := '15000000-0000-4000-8000-000000000041';
 other_id constant uuid := '15000000-0000-4000-8000-000000000042';
 item constant uuid := '15000000-0000-4000-8000-000000000051';
 sender constant uuid := '15000000-0000-4000-8000-000000000001';
 assignee constant uuid := '15000000-0000-4000-8000-000000000002';
 peer constant uuid := '15000000-0000-4000-8000-000000000003';
 admin constant uuid := '15000000-0000-4000-8000-000000000004';
 outsider constant uuid := '15000000-0000-4000-8000-000000000005';
 anonymous constant uuid := '15000000-0000-4000-8000-000000000006';
 due constant timestamptz := date_trunc('milliseconds', now() + interval '1 day');
 input jsonb := jsonb_build_object('id',id,'resident_id','qa-handover-A','assignee_id',assignee,
  'title','QA handover','confirmed_facts','QA observation','due_at',to_char(due at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'observation_ids',jsonb_build_array('15000000-0000-4000-8000-000000000031'),
  'follow_up_items',jsonb_build_array(jsonb_build_object('id',item,'category','meal','label','Recheck meal')));
 ack jsonb := jsonb_build_object('action','acknowledge','expected_version',1,'request_id',gen_random_uuid());
 start_work jsonb := jsonb_build_object('action','start','expected_version',2,'request_id',gen_random_uuid());
 finish jsonb := jsonb_build_object('action','complete','expected_version',3,'request_id',gen_random_uuid(),
   'checked_item_ids',jsonb_build_array(item),'completion_note','Checked','follow_up_observation_ids','[]'::jsonb);
 result jsonb;
 page jsonb;
 actor uuid;
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sender,'is_anonymous',false)::text,true);
 begin
   perform public.b2_write_handover(id,'create',input || jsonb_build_object('sender_id',assignee));
   raise exception 'Caller could override sender';
 exception when sqlstate 'PT422' then null; end;
 begin
   perform public.b2_write_handover(id,'create',input || jsonb_build_object(
     'observation_ids',jsonb_build_array('15000000-0000-4000-8000-000000000032')));
   raise exception 'Another resident observation was accepted';
 exception when sqlstate 'PT404' then null; end;
 begin
   perform public.b2_write_handover(id,'create',input || jsonb_build_object('assignee_id',outsider));
   raise exception 'Cross-team assignee was accepted';
 exception when sqlstate 'PT404' then null; end;

 result := public.b2_write_handover(id,'create',input);
 assert result->>'created' = 'true';
 assert result#>>'{handover,sender_id}' = sender::text;
 assert result#>>'{handover,version}' = '1';
 assert public.b2_write_handover(id,'create',input)->>'created' = 'false';
 begin
   perform public.b2_write_handover(id,'create',input || '{"title":"different"}');
   raise exception 'Changed retry was accepted';
 exception when sqlstate 'PT409' then assert sqlerrm = 'IDEMPOTENCY_CONFLICT'; end;

 perform public.b2_write_handover(other_id,'create',input || jsonb_build_object('id',other_id));
 page := public.b2_list_handovers('{"limit":1,"resident_id":"qa-handover-A","status":"sent"}',due);
 assert jsonb_array_length(page) = 2, 'Expected limit + 1 lookahead';
 assert jsonb_array_length(public.b2_list_handovers(jsonb_build_object('after',
   jsonb_build_object('id',page#>>'{0,id}','created_at',page#>>'{0,created_at}')),due)) = 1;
 assert public.b2_list_handovers('{"overdue":true}',due) = '[]'::jsonb;
 assert jsonb_array_length(public.b2_list_handovers('{"overdue":true}',due + interval '1 millisecond')) = 2;

 foreach actor in array array[peer,outsider,anonymous] loop
   perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'is_anonymous',actor=anonymous)::text,true);
   assert public.b2_read_handover(id) is null;
   assert public.b2_list_handovers('{}',due) = '[]'::jsonb;
   begin
     perform public.b2_write_handover(id,'acknowledge',ack);
     raise exception 'Invisible handover was writable';
   exception when sqlstate 'PT404' or sqlstate 'PT401' then
     assert sqlstate = case when actor=anonymous then 'PT401' else 'PT404' end;
   end;
 end loop;

 perform set_config('request.jwt.claims',jsonb_build_object('sub',admin,'is_anonymous',false)::text,true);
 assert jsonb_array_length(public.b2_read_handover(id)->'events') = 1;
 begin
   perform public.b2_write_handover(id,'acknowledge',ack);
   raise exception 'Admin impersonated assignee';
 exception when sqlstate 'PT403' then null; end;
 result := public.b2_write_handover(other_id,'reassign',jsonb_build_object('action','reassign','expected_version',1,
   'request_id',gen_random_uuid(),'assignee_id',peer,'reason','Shift change'));
 assert result#>>'{handover,assignee_id}' = peer::text;
 result := public.b2_write_handover(other_id,'cancel',jsonb_build_object('action','cancel','expected_version',2,
   'request_id',gen_random_uuid(),'reason','No further action'));
 assert result#>>'{handover,status}' = 'cancelled';

 perform set_config('request.jwt.claims',jsonb_build_object('sub',assignee,'is_anonymous',false)::text,true);
 assert public.b2_read_handover(other_id) is null;
 begin
   perform public.b2_write_handover(id,'start',start_work || '{"expected_version":1}');
   raise exception 'Started before acknowledgement';
 exception when sqlstate 'PT409' then assert sqlerrm = 'INVALID_TRANSITION'; end;
 result := public.b2_write_handover(id,'acknowledge',ack);
 assert public.b2_write_handover(id,'acknowledge',ack)->'event' = result->'event';
 begin
   perform public.b2_write_handover(id,'start',start_work || '{"expected_version":1}');
   raise exception 'Stale version was accepted';
 exception when sqlstate 'PT409' then assert sqlerrm = 'VERSION_CONFLICT'; end;
 perform public.b2_write_handover(id,'start',start_work);
 begin
   perform public.b2_write_handover(id,'complete',finish || jsonb_build_object(
     'follow_up_observation_ids',jsonb_build_array('15000000-0000-4000-8000-000000000033')));
   raise exception 'Cross-team follow-up observation was accepted';
 exception when sqlstate 'PT404' then null; end;
 assert jsonb_array_length(public.b2_read_handover(id)->'events') = 3;
 result := public.b2_write_handover(id,'complete',finish);
 assert result#>>'{handover,status}' = 'completed';
 assert result#>>'{handover,follow_up_items,0,checked}' = 'true';
 result := public.b2_read_handover(id);
 assert jsonb_array_length(result->'events') = 4;
 assert result#>>'{events,3,version_after}' = '4';
 assert public.b2_list_handovers('{"overdue":true}',due + interval '1 millisecond') = '[]'::jsonb;
 assert not has_table_privilege(current_user,'public.b2_handovers','UPDATE');
 assert not has_column_privilege(current_user,'public.b2_events','payload','SELECT');
 assert not has_function_privilege('anon','public.b2_write_handover(uuid,text,jsonb)','EXECUTE');
end
$test$;

reset role;
delete from public.team_memberships where user_id = '15000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ begin
 assert public.b2_read_handover('15000000-0000-4000-8000-000000000041') is null;
 assert public.b2_list_handovers('{}',now()) = '[]'::jsonb;
end $$;
rollback;
