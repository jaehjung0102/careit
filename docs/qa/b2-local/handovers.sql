-- Disposable PostgreSQL reference for B1 review. Never applied by the app.
begin;
create table public.b2_handovers (
 id uuid primary key, team_id uuid not null references public.teams(id),
 state jsonb not null, created_at timestamptz not null
);
create table public.b2_events (
 handover_id uuid references public.b2_handovers(id), actor_id uuid not null,
 request_id uuid not null, payload jsonb not null, event jsonb not null,
 primary key(handover_id,actor_id,request_id)
);
alter table public.b2_handovers enable row level security;
alter table public.b2_events enable row level security;
revoke all on public.b2_handovers,public.b2_events from public,anon,authenticated;
grant select on public.b2_handovers,public.b2_events to authenticated;
create policy participant on public.b2_handovers for select to authenticated using (
 exists(select 1 from public.team_memberships m where m.team_id=b2_handovers.team_id
   and m.user_id=auth.uid() and (m.role='admin' or m.user_id::text in (state->>'sender_id',state->>'assignee_id')))
);
create policy visible on public.b2_events for select to authenticated using (
 exists(select 1 from public.b2_handovers h where h.id=handover_id)
);
-- Keep private request payloads inaccessible from a direct table query.
revoke select on public.b2_events from authenticated;
grant select(handover_id,event) on public.b2_events to authenticated;

create function public.b2_read_handover(p_id uuid) returns jsonb language sql stable
security invoker set search_path='' as $$
 select jsonb_build_object('handover',h.state,'events',
  (select jsonb_agg(e.event order by (e.event->>'version_after')::int) from public.b2_events e where e.handover_id=h.id))
 from public.b2_handovers h where h.id=p_id
$$;
create function public.b2_list_handovers(p_query jsonb,p_at timestamptz) returns jsonb language sql stable
security invoker set search_path='' as $$
 select coalesce(jsonb_agg(s.state order by s.created_at desc,s.id desc),'[]'::jsonb) from (
   select * from public.b2_handovers h
   where (p_query->>'resident_id' is null or state->>'resident_id'=p_query->>'resident_id')
   and (p_query->>'assignee_id' is null or state->>'assignee_id'=p_query->>'assignee_id')
   and (p_query->>'status' is null or state->>'status'=p_query->>'status')
   and (p_query->>'overdue' is null or (p_query->>'overdue')::boolean =
     (state->>'status' not in ('completed','cancelled') and (state->>'due_at')::timestamptz<p_at))
   and (p_query#>>'{after,id}' is null or (h.created_at,h.id) <
     ((p_query#>>'{after,created_at}')::timestamptz,(p_query#>>'{after,id}')::uuid))
   order by h.created_at desc,h.id desc limit least(100,greatest(1,(p_query->>'limit')::int))+1
 ) s
$$;
create function public.b2_operations_snapshot(p_team uuid,p_at timestamptz) returns jsonb language sql stable
security invoker set search_path='' as $$
 select jsonb_build_object('observations',coalesce((select jsonb_agg(jsonb_build_object(
  'id',id,'created_at',created_at,'reflection_status',reflection_status))
  from public.observation_export_rows where team_id=p_team and created_at<=p_at),'[]'::jsonb),
  'handovers',coalesce((select jsonb_agg(jsonb_build_object('id',id,'status',state->>'status','due_at',state->>'due_at'))
  from public.b2_handovers where team_id=p_team and created_at<=p_at),'[]'::jsonb))
 where exists(select 1 from public.team_memberships m where m.team_id=p_team and m.user_id=auth.uid())
$$;

create function public.b2_write_handover(p_id uuid,p_action text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=auth.uid(); tid uuid; role_name text; rid text; target uuid; key_id uuid;
 old_state jsonb; s jsonb; e jsonb; prev public.b2_events; linked jsonb; items jsonb;
 at_time timestamptz; ver int; before_status text; manager boolean;
begin
 if uid is null or (auth.jwt()->>'is_anonymous') is distinct from 'false' then
    raise sqlstate 'PT401' using message='UNAUTHENTICATED'; end if;
 if p_action is null or p_action not in ('create','acknowledge','start','complete','reassign','cancel')
   or (p_action<>'create' and p_action is distinct from p_input->>'action')
   or p_id is null or jsonb_typeof(p_input) is distinct from 'object' then
   raise sqlstate 'PT422' using message='VALIDATION_ERROR'; end if;
 key_id:=case when p_action='create' then p_id else (p_input->>'request_id')::uuid end;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,58));
 select h.state,h.team_id into old_state,tid from public.b2_handovers h where h.id=p_id for update;
 if old_state is null then
   if p_action<>'create' then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
   rid:=p_input->>'resident_id';
   select team_id into tid from public.residents where id=rid;
 else rid:=old_state->>'resident_id'; end if;
 select m.role into role_name from public.team_memberships m where m.team_id=tid and m.user_id=uid for share;
 if not found or (old_state is not null and role_name<>'admin'
   and uid::text not in (old_state->>'sender_id',old_state->>'assignee_id')) then
   raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
 select * into prev from public.b2_events where handover_id=p_id and actor_id=uid and request_id=key_id;
 if found then
   if prev.payload<>p_input or prev.event->>'action'<>p_action then
     raise sqlstate 'PT409' using message='IDEMPOTENCY_CONFLICT'; end if;
   return jsonb_build_object('handover',old_state,'event',prev.event,'created',false);
 end if;
 at_time:=date_trunc('milliseconds',clock_timestamp());
 ver:=coalesce((old_state->>'version')::int,0);
 before_status:=old_state->>'status';
 if p_action='create' then
   if old_state is not null then raise sqlstate 'PT409' using message='IDEMPOTENCY_CONFLICT'; end if;
   if p_input->>'id' is distinct from p_id::text or (p_input->>'due_at')::timestamptz is null
    or (p_input->>'due_at')::timestamptz<=at_time or coalesce(jsonb_array_length(p_input->'observation_ids'),0) not between 1 and 20
    or coalesce(jsonb_array_length(p_input->'follow_up_items'),0) not between 1 and 10
    or coalesce(length(trim(p_input->>'title')),0) not between 1 and 100
    or coalesce(length(trim(p_input->>'confirmed_facts')),0) not between 1 and 2000 then
     raise sqlstate 'PT422' using message='VALIDATION_ERROR'; end if;
   select jsonb_agg(i||'{"checked":false}'::jsonb) into items from jsonb_array_elements(p_input->'follow_up_items') i;
   s:=jsonb_build_object('id',p_id,'resident_id',rid,'sender_id',uid,'created_at',at_time,'status','sent',
     'due_at',p_input->>'due_at','title',p_input->>'title','confirmed_facts',p_input->>'confirmed_facts',
     'observation_ids',p_input->'observation_ids','follow_up_items',items,'acknowledged_at',null,
     'started_at',null,'completed_at',null,'completed_by',null,'completion_note',null,
     'follow_up_observation_ids','[]'::jsonb,'cancelled_at',null,'cancelled_by',null,'cancellation_reason',null);
 else
   manager:=role_name='admin' or old_state->>'sender_id'=uid::text;
   if (p_action in ('cancel','reassign') and not manager) or
     (p_action not in ('cancel','reassign') and old_state->>'assignee_id'<>uid::text) then
     raise sqlstate 'PT403' using message='FORBIDDEN'; end if;
   if (p_input->>'expected_version')::int is distinct from ver then raise sqlstate 'PT409' using message='VERSION_CONFLICT'; end if;
   if before_status in ('completed','cancelled') or (p_action='acknowledge' and before_status<>'sent')
     or (p_action='start' and before_status<>'acknowledged') or (p_action='complete' and before_status<>'in_progress') then
     raise sqlstate 'PT409' using message='INVALID_TRANSITION'; end if;
   if p_action in ('cancel','reassign') and coalesce(length(trim(p_input->>'reason')),0) not between 1 and 500
     then raise sqlstate 'PT422' using message='VALIDATION_ERROR'; end if;
   s:=old_state;
   case p_action
    when 'acknowledge' then s:=s||jsonb_build_object('status','acknowledged','acknowledged_at',at_time);
    when 'start' then s:=s||jsonb_build_object('status','in_progress','started_at',at_time);
    when 'complete' then
     if jsonb_typeof(p_input->'checked_item_ids') is distinct from 'array'
       or jsonb_array_length(p_input->'checked_item_ids')<>jsonb_array_length(s->'follow_up_items')
       or exists(select 1 from jsonb_array_elements(s->'follow_up_items') i where not (p_input->'checked_item_ids' ? (i->>'id')))
       or coalesce(length(trim(p_input->>'completion_note')),0) not between 1 and 2000
       or jsonb_typeof(p_input->'follow_up_observation_ids') is distinct from 'array' then
       raise sqlstate 'PT422' using message='VALIDATION_ERROR'; end if;
     select jsonb_agg(i||'{"checked":true}'::jsonb) into items from jsonb_array_elements(s->'follow_up_items') i;
     s:=s||jsonb_build_object('status','completed','completed_by',uid,'completed_at',at_time,
       'completion_note',p_input->>'completion_note','follow_up_observation_ids',p_input->'follow_up_observation_ids','follow_up_items',items);
    when 'cancel' then s:=s||jsonb_build_object('status','cancelled','cancelled_by',uid,'cancelled_at',at_time,'cancellation_reason',p_input->>'reason');
    when 'reassign' then
     if p_input->>'assignee_id'=old_state->>'assignee_id' then raise sqlstate 'PT422' using message='VALIDATION_ERROR'; end if;
     s:=s||jsonb_build_object('status','sent','acknowledged_at',null,'started_at',null);
   end case;
 end if;
 if p_action in ('create','reassign') then
   target:=(p_input->>'assignee_id')::uuid;
   perform 1 from public.team_memberships where user_id=target and team_id=tid for share;
   if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
   s:=s||jsonb_build_object('assignee_id',target);
 end if;
 linked:=(s->'observation_ids')||(s->'follow_up_observation_ids');
 if exists(select 1 from jsonb_array_elements_text(linked) x where not exists(
    select 1 from public.observations o where o.id=x::uuid and o.team_id=tid and o.resident_id=rid))
 then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
 s:=s||jsonb_build_object('version',ver+1);
 e:=jsonb_build_object('id',gen_random_uuid(),'handover_id',p_id,'action',p_action,'actor_id',uid,'created_at',at_time,
   'request_id',key_id,'from_status',before_status,'to_status',s->>'status','from_assignee_id',old_state->>'assignee_id',
   'to_assignee_id',s->>'assignee_id','reason',p_input->>'reason','version_before',ver,'version_after',ver+1);
 if p_action='create' then insert into public.b2_handovers values(p_id,tid,s,at_time);
 else update public.b2_handovers set state=s where id=p_id; end if;
 insert into public.b2_events values(p_id,uid,key_id,p_input,e);
 return jsonb_build_object('handover',s,'event',e,'created',p_action='create');
exception when invalid_text_representation or not_null_violation or check_violation or invalid_datetime_format then
 raise sqlstate 'PT422' using message='VALIDATION_ERROR';
end $$;
revoke all on function public.b2_read_handover(uuid),public.b2_list_handovers(jsonb,timestamptz),
 public.b2_operations_snapshot(uuid,timestamptz),public.b2_write_handover(uuid,text,jsonb) from public,anon;
grant execute on function public.b2_read_handover(uuid),public.b2_list_handovers(jsonb,timestamptz),
 public.b2_operations_snapshot(uuid,timestamptz),public.b2_write_handover(uuid,text,jsonb) to authenticated;
commit;
