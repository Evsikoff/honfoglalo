-- Проверка после 013. Все тестовые данные откатываются.
begin;
do $$
declare
  g uuid := gen_random_uuid();
  captain uuid;
  existing uuid;
  guest uuid;
  first_visit timestamptz;
begin
  select user_id into captain from banquiz.user_auto_login(g::text || '-captain');
  select user_id into existing from banquiz.user_auto_login(g::text || '-existing');
  insert into banquiz.team_games (id, team_name, team_key, team_size, created_by, state)
    values (g, 'Проверка', 'проверка', 4, captain, '{"members":[]}');

  perform banquiz.login_via_team_link(g::text || '-captain', g);
  select user_id into guest from banquiz.login_via_team_link(g::text || '-guest', g);
  select opened_at into strict first_visit from banquiz.team_invitations
    where game_id = g and inviter_id = captain and visitor_id = guest and was_new and joined_at is null;
  perform banquiz.login_via_team_link(g::text || '-guest', g);
  perform banquiz.login_via_team_link(g::text || '-existing', g);
  if (select count(*) from banquiz.team_invitations where game_id = g) <> 2
    or not exists (select from banquiz.team_invitations where game_id = g
      and visitor_id = existing and not was_new and inviter_id = captain) then
    raise exception 'Ошибка подсчёта приглашений';
  end if;

  update banquiz.team_games set state = jsonb_build_object('members',
    jsonb_build_array(jsonb_build_object('user_id', guest, 'joined_at', clock_timestamp())))
    where id = g;
  if not exists (select from banquiz.team_invitations where game_id = g and visitor_id = guest
      and was_new and opened_at = first_visit and joined_at is not null) then
    raise exception 'Повторное открытие или вступление затёрло первый переход';
  end if;
end;
$$;
rollback;
