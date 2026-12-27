-- После 010, 012 и 013. Повторный запуск не меняет уже выданные награды.
begin;

create table if not exists banquiz.user_awards (
  user_id uuid not null references banquiz.users(id) on delete cascade,
  code text not null check (code in ('contact','quorum','high-five','word-of-mouth',
    'first-round','five-rounds','clean-release','practice','five-courses','master')),
  awarded_at timestamptz not null default now(),
  from_history boolean not null default false,
  primary key (user_id, code)
);
alter table banquiz.user_awards enable row level security;
revoke all on banquiz.user_awards from public, anon, authenticated, service_role;
grant select on banquiz.user_awards to service_role;
create index if not exists team_games_creator_idx on banquiz.team_games(created_by);

-- Единые правила для первоначального расчёта, триггеров и экрана прогресса.
-- В старых партиях вступление в команду подтверждает приглашение даже до 013.
create or replace function banquiz.award_progress(p_user_id uuid)
returns table (code text, progress integer, target integer)
language sql stable set search_path = ''
as $$
  with games as (
    select id, rounds_won, status, state->'members' as members
    from banquiz.team_games where created_by = p_user_id
  ), joined_guests as (
    -- Ушедший участник остаётся в снимке и уже подтвердил вступление.
    select distinct g.id, m.user_id from games g
    cross join lateral jsonb_to_recordset(g.members) as m(user_id uuid)
    where m.user_id <> p_user_id
  ), guests as (
    select v.visitor_id from games g join banquiz.team_link_visits v on v.game_id = g.id
    union
    select user_id from joined_guests
  ), stats as (
    select (select count(*)::int from guests where visitor_id <> p_user_id) as invited,
      coalesce((select count(*)::int from joined_guests group by id order by count(*) desc limit 1), 0) as joined,
      coalesce(sum(rounds_won), 0)::int as won,
      coalesce(max(rounds_won) filter (where status = 'finished'), 0)::int as best,
      (select count(distinct c.course_code)::int
       from banquiz.course_completions c
       join banquiz.course_game_attempts a on a.completion_id = c.id
       where c.user_id = p_user_id and c.course_code ~ '^T([1-9]|10|11)$'
         and not a.practice and a.completed_at is not null) as courses
    from games
  )
  select r.code, least(r.n, r.target), r.target
  from stats s cross join lateral (values
    ('contact',       s.invited, 1),
    ('quorum',        s.joined,  3),
    ('high-five',     s.invited, 5),
    ('word-of-mouth', s.invited, 10),
    ('first-round',   s.won,     1),
    ('five-rounds',   s.won,     5),
    ('clean-release', s.best,    6),
    ('practice',      s.courses, 1),
    ('five-courses',  s.courses, 5),
    ('master',        s.courses, 11)
  ) as r(code,n,target);
$$;

create or replace function banquiz.grant_awards(p_user_id uuid, p_history boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_user_id is null then return; end if;
  -- Одновременные переходы по разным ссылкам одного тимлида могут вместе
  -- преодолеть порог. Пересчитываем после фиксации предыдущей транзакции.
  if not p_history then
    perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 14));
  end if;
  insert into banquiz.user_awards (user_id, code, from_history)
  select p_user_id, p.code, p_history from banquiz.award_progress(p_user_id) p
  where p.progress = p.target
  on conflict (user_id, code) do nothing;
end;
$$;

create or replace function banquiz.award_on_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  recipient uuid;
begin
  if tg_table_name = 'team_games' then
    if tg_op = 'UPDATE' then
      -- Большинство снимков меняют только фазу игры или ответы.
      if new.created_by is not distinct from old.created_by
        and new.members_count = old.members_count and new.rounds_won = old.rounds_won
        and new.status = old.status
        and jsonb_array_length(new.state->'members') is not distinct from jsonb_array_length(old.state->'members') then
        return null;
      end if;
    end if;
    recipient := new.created_by;
  elsif tg_table_name = 'team_link_visits' then
    select created_by into recipient from banquiz.team_games where id = new.game_id;
  else
    select user_id into recipient from banquiz.course_completions where id = new.completion_id;
  end if;
  perform banquiz.grant_awards(recipient, false);
  return null;
end;
$$;

drop trigger if exists team_game_awards on banquiz.team_games;
create trigger team_game_awards after insert or update on banquiz.team_games
  for each row execute function banquiz.award_on_change();
drop trigger if exists team_link_awards on banquiz.team_link_visits;
create trigger team_link_awards after insert on banquiz.team_link_visits
  for each row execute function banquiz.award_on_change();
drop trigger if exists course_win_awards on banquiz.course_game_attempts;
create trigger course_win_awards after insert or update of completed_at on banquiz.course_game_attempts
  for each row when (new.completed_at is not null and not new.practice)
  execute function banquiz.award_on_change();

-- Время выдачи хранится независимо от последующих изменений исходных записей.
create or replace function banquiz.my_awards(p_user_id uuid)
returns table (code text, progress integer, target integer, awarded_at timestamptz, from_history boolean)
language sql stable security definer set search_path = ''
as $$
  select p.code, case when a.code is null then p.progress else p.target end,
         p.target, a.awarded_at, coalesce(a.from_history, false)
  from banquiz.award_progress(p_user_id) p
  left join banquiz.user_awards a on a.user_id = p_user_id and a.code = p.code;
$$;
revoke all on function banquiz.award_progress(uuid), banquiz.grant_awards(uuid,boolean),
  banquiz.award_on_change(), banquiz.my_awards(uuid) from public, anon, authenticated, service_role;
grant execute on function banquiz.my_awards(uuid) to service_role;

-- Включает тимлидов и тех, кто учился самостоятельно, без своей команды.
do $$
declare
  recipient uuid;
begin
  for recipient in
    select created_by from banquiz.team_games where created_by is not null
    union select user_id from banquiz.course_completions
  loop
    perform banquiz.grant_awards(recipient, true);
  end loop;
end;
$$;
notify pgrst, 'reload schema';
commit;
