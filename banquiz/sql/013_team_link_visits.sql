-- После 004 и 010. Один факт открытия на пару (партия, пользователь).
begin;

create table if not exists banquiz.team_link_visits (
  game_id uuid not null references banquiz.team_games(id) on delete cascade,
  visitor_id uuid not null references banquiz.users(id) on delete cascade,
  opened_at timestamptz not null default clock_timestamp(),
  was_new boolean not null,
  primary key (game_id, visitor_id)
);
create index if not exists team_link_visits_visitor_idx
  on banquiz.team_link_visits (visitor_id, opened_at);
alter table banquiz.team_link_visits enable row level security;
revoke all on banquiz.team_link_visits from public, anon, authenticated, service_role;
grant select on banquiz.team_link_visits to service_role;

-- Регистрация и фиксация перехода происходят в одной транзакции.
-- Обычный вход, фоновый опрос и возврат из лобби эту функцию не вызывают.
create or replace function banquiz.login_via_team_link(p_device_id text, p_game_id uuid)
returns table (user_id uuid, user_privileges jsonb, balance bigint)
language plpgsql security definer set search_path = ''
as $$
declare
  creator uuid;
  existed boolean;
begin
  select g.created_by into creator from banquiz.team_games g
    where g.id = p_game_id for key share;
  if not found then
    raise exception 'Партия ещё не сохранена или не найдена' using errcode = 'P0002';
  end if;

  select exists (select 1 from banquiz.users u where u.device_id = p_device_id) into existed;
  select l.user_id, l.user_privileges, l.balance into user_id, user_privileges, balance
    from banquiz.user_auto_login(p_device_id) l;
  if creator <> user_id and user_privileges @> '[{"code":"play"}]'::jsonb then
    -- created_at по умолчанию now() в транзакции регистрации. Если параллельный
    -- вход с того же устройства успел создать запись первым, его время другое.
    insert into banquiz.team_link_visits (game_id, visitor_id, was_new)
      select p_game_id, u.id, not existed and u.created_at = transaction_timestamp()
      from banquiz.users u where u.id = user_id
      on conflict (game_id, visitor_id) do nothing;
  end if;
  return next;
end;
$$;
revoke all on function banquiz.login_via_team_link(text,uuid) from public, anon, authenticated;
grant execute on function banquiz.login_via_team_link(text,uuid) to service_role;

-- Автор ссылки всегда создатель партии. Время вступления берём из сохранённого
-- состава, в том числе для участников, которые впоследствии покинули команду.
create or replace view banquiz.team_invitations with (security_invoker = true) as
select v.game_id, g.team_name, g.created_by as inviter_id, v.visitor_id,
       v.was_new, v.opened_at, m.joined_at
from banquiz.team_link_visits v
join banquiz.team_games g on g.id = v.game_id
left join lateral jsonb_to_recordset(g.state->'members')
  as m(user_id uuid, joined_at timestamptz) on m.user_id = v.visitor_id;
revoke all on banquiz.team_invitations from public, anon, authenticated;
grant select on banquiz.team_invitations to service_role;
notify pgrst, 'reload schema';
commit;
