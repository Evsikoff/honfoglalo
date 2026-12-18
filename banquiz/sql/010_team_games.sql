-- =====================================================================================
-- banquiz, дополнение 010: партии командной игры «Снежный ком»
-- Запускать после 009_subtopics_editor.sql. Скрипт можно запускать повторно.
--
-- Партию ведёт сервер игры: держит её в памяти и после каждой перемены сохраняет сюда
-- снимок целиком (state). Отсюда сервер поднимает партию после перезапуска, строит таблицу
-- рекордов и узнаёт, какие вопросы команде уже задавали в прошлых партиях.
-- Без этой таблицы игра тоже работает, но только в памяти сервера: перезапуск её обрывает.
-- =====================================================================================

begin;

create table if not exists banquiz.team_games (
  id            uuid        primary key,
  team_name     text        not null check (btrim(team_name) <> ''),
  team_key      text        not null,
  team_size     smallint    not null check (team_size >= 4),
  created_by    uuid        references banquiz.users (id) on delete set null,
  status        text        not null default 'playing' check (status in ('playing', 'finished')),
  round         smallint    not null default 1 check (round between 1 and 6),
  distance      numeric     not null default 0 check (distance >= 0),
  members_count smallint    not null default 1 check (members_count >= 0),
  rounds_won    smallint    not null default 0 check (rounds_won between 0 and 6),
  question_ids  bigint[]    not null default '{}',
  state         jsonb       not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  finished_at   timestamptz,
  check (finished_at is null or finished_at >= created_at)
);
create index if not exists team_games_team_key_idx on banquiz.team_games (team_key, created_at desc);
create index if not exists team_games_distance_idx on banquiz.team_games (distance desc);

comment on table  banquiz.team_games               is 'Партии командной игры «Снежный ком»: снимок состояния и итог';
comment on column banquiz.team_games.id            is 'ID партии. Он же секрет ссылки на игру: кто знает ID, может войти в команду';
comment on column banquiz.team_games.team_key      is 'Название команды без регистра, «ё» и лишних пробелов: по нему ищутся прошлые партии команды';
comment on column banquiz.team_games.team_size     is 'Сколько человек в команде заявил капитан (не меньше четырёх)';
comment on column banquiz.team_games.distance      is 'Сколько метров прокатился ком';
comment on column banquiz.team_games.members_count is 'Сколько человек в команде сейчас';
comment on column banquiz.team_games.rounds_won    is 'Сколько раундов из шести пройдено';
comment on column banquiz.team_games.question_ids  is 'Все вопросы партии: следующей партии этой команды сервер подбирает другие';
comment on column banquiz.team_games.state         is 'Снимок партии целиком (вопросы, ответы, участники); пишет и читает только сервер игры';

-- Доступ: как и у остальных таблиц, только для сервера (service_role)
alter table banquiz.team_games enable row level security;
revoke all on banquiz.team_games from anon, authenticated;
grant  all on banquiz.team_games to service_role;

commit;
