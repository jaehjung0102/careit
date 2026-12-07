-- Privileged preparation on a disposable development DB only. No Auth accounts/passwords are created.
-- Required psql variables: demo_environment=disposable, demo_author_id, demo_peer_id.
select set_config('careit.demo_environment', :'demo_environment', false);
select set_config('careit.demo_author', :'demo_author_id', false);
select set_config('careit.demo_peer', :'demo_peer_id', false);
do $$
declare author uuid := current_setting('careit.demo_author')::uuid;
  peer uuid := current_setting('careit.demo_peer')::uuid;
  team uuid := '23000000-0000-4000-8000-000000000099';
  n integer; resident text; input jsonb; saved public.observations;
begin
  if current_setting('careit.demo_environment') <> 'disposable' then
    raise exception 'Use a disposable development database only';
  end if;
  if author = peer or (select count(*) from auth.users where id in (author,peer) and is_anonymous=false) <> 2 then
    raise exception 'Two distinct existing permanent Auth identities are required';
  end if;
  insert into public.teams(id,name) values (team,'가상 발표팀') on conflict (id) do nothing;
  if not exists(select 1 from public.teams where id=team and name='가상 발표팀') then
    raise exception 'Demo team ID collision; no existing data will be overwritten';
  end if;
  if exists(select 1 from public.residents where team_id=team and id not in
    ('23000000-0000-4000-8000-000000000101','23000000-0000-4000-8000-000000000102','23000000-0000-4000-8000-000000000103'))
    or exists(select 1 from public.observations where team_id=team and id not in
    ('23000000-0000-4000-8000-000000000001','23000000-0000-4000-8000-000000000002','23000000-0000-4000-8000-000000000003')) then
    raise exception 'Unrecognized data in demo namespace; use a fresh disposable DB';
  end if;
  insert into public.team_memberships(team_id,user_id,role) values (team,author,'caregiver'),(team,peer,'caregiver')
    on conflict (team_id,user_id) do nothing;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',author,'is_anonymous',false)::text,true);
  for n in 1..3 loop
    resident := '23000000-0000-4000-8000-'||lpad((n+100)::text,12,'0');
    insert into public.residents(id,team_id,name,room) values
      (resident,team,'가상 어르신 '||n,'가상 '||n||'호') on conflict(id) do nothing;
    if not exists(select 1 from public.residents where id=resident and team_id=team
      and name='가상 어르신 '||n and room='가상 '||n||'호') then
      raise exception 'Demo resident ID collision; no existing data will be overwritten';
    end if;
    input := jsonb_build_object('id','23000000-0000-4000-8000-'||lpad(n::text,12,'0'),
      'team_id',team,'resident_id',resident,'meal_period','점심',
      'meal',case n when 1 then '전량' when 2 then '드시지 않음' else '절반' end,
      'water',case n when 2 then '미확인' else '보통' end,
      'bowel','미확인','walking','부축 필요','urination','미확인','pain','없음','skin','이상 없음',
      'sleep','중간에 깸','mood','안정','cognition','평소와 같음','communication','원활',
      'hygiene','미실시','oral_care','스스로 함','medication','해당 없음','activity','미실시','emotional_support','대화·말벗');
    saved := public.create_observation(input);
    -- Initial example only: replay never resets edits or a later manual status change.
    if n=3 and saved.version=1 and exists(select 1 from public.observation_reflections
      where observation_id=saved.id and observation_version=1 and revision=0 and status='pending') then
      perform public.set_observation_reflection(saved.id,1,0,'reflected','23000000-0000-4000-8000-000000000900');
    end if;
  end loop;
end $$;
