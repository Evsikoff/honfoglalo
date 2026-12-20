-- =====================================================================================
-- banquiz, дополнение 008: подтемы
-- Запускать после 007_limits_import.sql. Скрипт можно запускать повторно.
--
-- Уровня ровно два: тема → подтема. Подтема принадлежит одной теме. У вопроса подтемы
-- необязательны, и указать можно только подтемы тех тем, которые у вопроса уже выбраны.
-- Всё это держат внешние ключи, поэтому правила действуют при любой записи в таблицы.
--
-- Существующие таблицы и функции не меняются. Функции редактора из 005 и 007 работают как
-- раньше: сохранение вопроса не трогает подтемы тем, которые у него остались.
-- =====================================================================================

begin;

-- -------------------------------------------------------------------------------------
-- 11. Подтемы
-- -------------------------------------------------------------------------------------
create table if not exists banquiz.subtopics (
  id          bigint generated always as identity primary key,
  topic_id    bigint      not null references banquiz.topics (id) on delete cascade,
  name        text        not null check (btrim(name) <> ''),
  description text,
  created_at  timestamptz not null default now(),
  unique (id, topic_id)   -- на эту пару ссылается question_subtopics
);
-- Внутри темы названия уникальны без учёта регистра (как у самих тем); в разных темах
-- могут совпадать, например «Основы»
create unique index if not exists subtopics_topic_id_name_lower_key on banquiz.subtopics (topic_id, lower(name));
comment on table  banquiz.subtopics          is '11. Подтемы: второй уровень под темами';
comment on column banquiz.subtopics.topic_id is 'Тема, к которой относится подтема. Тема удаляется вместе со своими подтемами';

-- -------------------------------------------------------------------------------------
-- 12. Вопрос ↔ подтема (многие ко многим, необязательно)
-- topic_id здесь не лишний: он входит в оба внешних ключа. Первый требует, чтобы эта тема
-- была выбрана у вопроса, второй — чтобы подтема относилась именно к ней.
-- -------------------------------------------------------------------------------------
create table if not exists banquiz.question_subtopics (
  question_id bigint not null,
  topic_id    bigint not null,
  subtopic_id bigint not null,
  primary key (question_id, subtopic_id),
  -- тему сняли с вопроса — её подтемы снимаются вместе с ней
  foreign key (question_id, topic_id) references banquiz.question_topics (question_id, topic_id)
    on delete cascade,
  -- подтему перенесли в другую тему — topic_id меняется и здесь; если у какого-то из её
  -- вопросов новой темы нет, перенос не пройдёт
  foreign key (subtopic_id, topic_id) references banquiz.subtopics (id, topic_id)
    on delete cascade on update cascade
);
create index if not exists question_subtopics_subtopic_id_idx on banquiz.question_subtopics (subtopic_id, topic_id);
comment on table  banquiz.question_subtopics          is '12. Связь вопросов и подтем: только подтемы тех тем, что выбраны у вопроса. Нет строк — подтемы не указаны';
comment on column banquiz.question_subtopics.topic_id is 'Тема подтемы; она же должна быть у вопроса в question_topics';

-- -------------------------------------------------------------------------------------
-- Доступ: как и у остальных таблиц, только для сервера (service_role)
-- -------------------------------------------------------------------------------------
alter table banquiz.subtopics          enable row level security;
alter table banquiz.question_subtopics enable row level security;

revoke all on banquiz.subtopics, banquiz.question_subtopics from anon, authenticated;
grant  all on banquiz.subtopics, banquiz.question_subtopics to service_role;
grant  all on all sequences in schema banquiz to service_role;

commit;
