-- Выполнять на тестовой базе после 014. Все изменения откатываются.
begin;
do $$
declare
  g uuid := gen_random_uuid();
  other_game uuid := gen_random_uuid();
  captain uuid;
  guest uuid;
  members jsonb;
  cid uuid;
  first_issue timestamptz;
  i integer;
begin
  select user_id into captain from banquiz.user_auto_login(g::text || '-lead');
  members := jsonb_build_array(jsonb_build_object('user_id', captain));
  insert into banquiz.team_games (id, team_name, team_key, team_size, created_by, state)
    values (g,'А','а',4,captain,jsonb_build_object('members',members)),
           (other_game,'Б','б',4,captain,jsonb_build_object('members',members));

  perform banquiz.login_via_team_link(g::text || '-lead', g);
  if exists (select from banquiz.user_awards where user_id = captain) then
    raise exception 'Нельзя пригласить себя';
  end if;
  for i in 1..10 loop
    select user_id into guest from banquiz.login_via_team_link(g::text || i, g);
    perform banquiz.login_via_team_link(g::text || i, other_game);
    if i <= 3 then members := members || jsonb_build_object('user_id', guest); end if;
    if i = 4 and exists (select from banquiz.user_awards where user_id = captain and code = 'high-five') then
      raise exception 'Повторное приглашение засчитано дважды';
    end if;
  end loop;
  if (select count(*) from banquiz.user_awards where user_id = captain) <> 3 then
    raise exception 'Открытие ссылки не даёт кворума';
  end if;
  update banquiz.team_games set state = jsonb_build_object('members',members),
    members_count = 4, rounds_won = 3 where id = g;
  update banquiz.team_games set rounds_won = 2 where id = other_game;
  if (select count(*) from banquiz.user_awards where user_id = captain) <> 6 then
    raise exception 'Кворум и пять побед за две партии';
  end if;
  select awarded_at into strict first_issue from banquiz.user_awards where user_id = captain and code = 'quorum';
  update banquiz.team_games set rounds_won = 6, status = 'finished', round = 6 where id = other_game;
  update banquiz.team_games set members_count = 1, state = '{}' where id = g;
  if not exists (select from banquiz.user_awards where user_id = captain and code = 'quorum' and awarded_at = first_issue) then
    raise exception 'Награда потеряна после изменения состава';
  end if;
  if exists (select from banquiz.user_awards where user_id = guest) then
    raise exception 'Гость получил награды тимлида';
  end if;

  for i in 1..11 loop
    cid := gen_random_uuid();
    insert into banquiz.course_completions(id,user_id,course_code,source)
    values (cid,captain,'T'||i,'theory');
    insert into banquiz.course_game_attempts(id,completion_id,practice,completed_at)
    values (gen_random_uuid(),cid,true,now()),(gen_random_uuid(),cid,false,null);
    if (select progress from banquiz.my_awards(captain) where code='master') <> i-1 then
      raise exception 'Повтор или тренировка попали в зачёт';
    end if;
    update banquiz.course_game_attempts set completed_at=now() where completion_id=cid and not practice;
    insert into banquiz.course_game_attempts(id,completion_id,completed_at) values (gen_random_uuid(),cid,now());
  end loop;
  perform banquiz.grant_awards(captain,true);
  if (select count(*) from banquiz.user_awards where user_id=captain and not from_history) <> 10 then
    raise exception 'Ожидалось ровно 10 постоянных наград';
  end if;
end;
$$;
rollback;
