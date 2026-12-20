-- BanQuiz, дополнение 011. Требуется 008_subtopics.sql. Можно выполнять повторно.
-- Скрипт заполняет только справочник. Назначения предложены отдельно в examples/.

begin;

create table if not exists banquiz.specialties (
  id   smallint generated always as identity primary key,
  code text not null unique check (code ~ '^[a-z][a-z0-9_]*$'),
  name text not null unique check (btrim(name) <> '')
);
comment on table banquiz.specialties is 'Специальности участников IT-команды';

insert into banquiz.specialties (code, name) values
  ('system_analyst',        'Системный аналитик'),
  ('tester',                'Тестировщик'),
  ('backend_developer',     'Backend разработчик'),
  ('frontend_developer',    'Frontend разработчик'),
  ('scrum_master',          'Скрам мастер'),
  ('banking_product_owner', 'Владелец продукта со знаниями в банковской сфере')
on conflict (code) do nothing;

create table if not exists banquiz.subtopic_specialties (
  subtopic_id  bigint   not null references banquiz.subtopics (id) on delete cascade,
  specialty_id smallint not null references banquiz.specialties (id) on delete cascade,
  primary key (subtopic_id, specialty_id)
);
create index if not exists subtopic_specialties_specialty_id_idx
  on banquiz.subtopic_specialties (specialty_id, subtopic_id);
comment on table banquiz.subtopic_specialties is
  'Специальности, к которым относится подтема. Нет строк — специальности не указаны';

alter table banquiz.specialties enable row level security;
alter table banquiz.subtopic_specialties enable row level security;
revoke all on banquiz.specialties, banquiz.subtopic_specialties from anon, authenticated;
grant all on banquiz.specialties, banquiz.subtopic_specialties to service_role;
grant usage, select on sequence banquiz.specialties_id_seq to service_role;

commit;
