-- =====================================================================================
-- banquiz, дополнение 007: предельная длина текстов и массовая загрузка вопросов
-- Запускать после 006_editor_stats.sql. Скрипт можно запускать повторно.
--
-- Пределы взяты по самым длинным текстам, что были в базе 12.12.2026:
--   текст вопроса                               — 134 символа (вопрос № 2);
--   вариант ответа (правильный и каждый неверный) — 35 символов (вопрос № 172).
-- Длиннее нельзя. Это проверяют триггеры таблиц, поэтому предел действует при любой записи,
-- в том числе после повторного запуска 005 (тот заново создаёт editor_save_question).
-- Поменять предел: исправьте число в banquiz.text_limits() и запустите скрипт снова, а за ним
-- 009_subtopics_editor.sql: загрузка из JSON здесь ещё без подтем.
--
-- Ошибки те же, что в 005: 42501 — нет права, 22023 — данные не прошли проверку.
-- =====================================================================================

begin;

-- -------------------------------------------------------------------------------------
-- Пределы длины: одно место, откуда их берут триггеры, редактор и схема для загрузки
-- -------------------------------------------------------------------------------------
create or replace function banquiz.text_limits()
returns table (question_text integer, answer integer)
language sql
immutable
parallel safe
set search_path = ''
as $$
  select 134, 35
$$;
comment on function banquiz.text_limits() is
  'Сколько символов самое большее: question_text — в тексте вопроса, answer — в каждом варианте ответа';

-- Всё, что уже есть в базе, должно помещаться в пределы. Иначе скрипт ничего не меняет
-- и называет вопросы, которые надо сократить.
do $$
declare
  v_lim record;
  v_bad text;
begin
  select * into v_lim from banquiz.text_limits();

  select string_agg(format('№ %s (%s)', q.id, char_length(q.text)), ', ' order by q.id) into v_bad
  from banquiz.questions q
  where char_length(q.text) > v_lim.question_text;
  if v_bad is not null then
    raise exception 'Текст этих вопросов длиннее % символов: %. Сократите их и запустите скрипт снова',
      v_lim.question_text, v_bad;
  end if;

  select string_agg(format('№ %s', c.question_id), ', ' order by c.question_id) into v_bad
  from banquiz.choice_questions c
  where greatest(char_length(c.correct_answer), char_length(c.wrong_answer_1),
                 char_length(c.wrong_answer_2), char_length(c.wrong_answer_3)) > v_lim.answer;
  if v_bad is not null then
    raise exception 'У этих вопросов есть варианты ответа длиннее % символов: %. Сократите их и запустите скрипт снова',
      v_lim.answer, v_bad;
  end if;
end;
$$;

-- -------------------------------------------------------------------------------------
-- Триггеры: текст для людей, его редактор показывает как есть
-- -------------------------------------------------------------------------------------
create or replace function banquiz.check_question_text_length()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_max integer := (select l.question_text from banquiz.text_limits() l);
begin
  if char_length(new.text) > v_max then
    raise exception 'Текст вопроса длиннее % символов: сейчас %. Сократите его', v_max, char_length(new.text)
      using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists questions_text_length on banquiz.questions;
create trigger questions_text_length
  before insert or update of text on banquiz.questions
  for each row execute function banquiz.check_question_text_length();

create or replace function banquiz.check_choice_answers_length()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_max integer := (select l.answer from banquiz.text_limits() l);
  r     record;
begin
  for r in
    select v.label, v.value
    from (values ('Правильный ответ', new.correct_answer),
                 ('Неверный ответ 1', new.wrong_answer_1),
                 ('Неверный ответ 2', new.wrong_answer_2),
                 ('Неверный ответ 3', new.wrong_answer_3)) as v (label, value)
  loop
    if char_length(r.value) > v_max then
      raise exception '% длиннее % символов: сейчас %. Сократите его', r.label, v_max, char_length(r.value)
        using errcode = '22023';
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists choice_questions_answers_length on banquiz.choice_questions;
create trigger choice_questions_answers_length
  before insert or update on banquiz.choice_questions
  for each row execute function banquiz.check_choice_answers_length();

-- -------------------------------------------------------------------------------------
-- Пределы для редактора: счётчики символов и JSON-схема для загрузки
-- -------------------------------------------------------------------------------------
create or replace function banquiz.editor_get_limits(device_id text)
returns table (question_text integer, answer integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform banquiz.require_privilege(editor_get_limits.device_id, 'manage_content');
  return query select l.question_text, l.answer from banquiz.text_limits() l;
end;
$$;

-- -------------------------------------------------------------------------------------
-- Массовая загрузка: создаёт все вопросы списка или ни одного.
-- questions — JSON-массив объектов с полями как у editor_save_question: kind,
-- question_text, difficulty_id, topic_ids, explanation, is_active, correct_answer,
-- wrong_answer_1..3, answer, min_value, max_value. Поле no — номер вопроса в файле: им
-- подписана ошибка (без него — место в списке). Каждый вопрос проверяется так же, как при
-- сохранении из карточки; если какой-то не прошёл, не сохраняется ни один.
-- -------------------------------------------------------------------------------------
create or replace function banquiz.editor_import_questions(device_id text, questions jsonb)
returns setof banquiz.editor_questions
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  c_max   constant integer := 500; -- столько же пропускает сервер (api.go, maxImportQuestions)
  v_count integer;
  v_item  jsonb;
  v_index integer := 0;
  v_label text;
begin
  perform banquiz.require_privilege(editor_import_questions.device_id, 'manage_content');

  if jsonb_typeof(editor_import_questions.questions) is distinct from 'array' then
    raise exception 'Нужен список вопросов' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(editor_import_questions.questions);
  if v_count = 0 then
    raise exception 'В списке нет вопросов' using errcode = '22023';
  end if;
  if v_count > c_max then
    raise exception 'За один раз можно загрузить не больше % вопросов, а в списке %', c_max, v_count
      using errcode = '22023';
  end if;

  for v_item in select x.value from jsonb_array_elements(editor_import_questions.questions) as x loop
    v_index := v_index + 1;
    v_label := coalesce(case when jsonb_typeof(v_item) = 'object' then nullif(btrim(v_item->>'no'), '') end,
                        v_index::text);
    begin
      if jsonb_typeof(v_item) is distinct from 'object' then
        raise exception 'Нужен объект с полями вопроса' using errcode = '22023';
      end if;

      return query
      select * from banquiz.editor_save_question(
        device_id      => editor_import_questions.device_id,
        kind           => v_item->>'kind',
        question_text  => v_item->>'question_text',
        difficulty_id  => (v_item->>'difficulty_id')::smallint,
        topic_ids      => case when jsonb_typeof(v_item->'topic_ids') = 'array'
                               then array(select x.value::bigint from jsonb_array_elements_text(v_item->'topic_ids') as x)
                               else '{}'::bigint[] end,
        explanation    => v_item->>'explanation',
        is_active      => (v_item->>'is_active')::boolean,
        correct_answer => v_item->>'correct_answer',
        wrong_answer_1 => v_item->>'wrong_answer_1',
        wrong_answer_2 => v_item->>'wrong_answer_2',
        wrong_answer_3 => v_item->>'wrong_answer_3',
        answer         => (v_item->>'answer')::numeric,
        min_value      => (v_item->>'min_value')::numeric,
        max_value      => (v_item->>'max_value')::numeric);
    exception when others then
      -- та же ошибка с тем же кодом, но с номером вопроса; откатывается вся загрузка
      raise exception using errcode = sqlstate, message = format('Вопрос № %s: %s', v_label, sqlerrm);
    end;
  end loop;
end;
$$;

-- -------------------------------------------------------------------------------------
-- Доступ: только сервер (service_role)
-- -------------------------------------------------------------------------------------
revoke all on function
  banquiz.text_limits(),
  banquiz.check_question_text_length(),
  banquiz.check_choice_answers_length()
from public, anon, authenticated;

revoke all on function
  banquiz.editor_get_limits(text),
  banquiz.editor_import_questions(text, jsonb)
from public, anon, authenticated;

-- text_limits() вызывают триггеры: при записи в таблицы напрямую нужен и этот доступ
grant execute on function
  banquiz.text_limits(),
  banquiz.editor_get_limits(text),
  banquiz.editor_import_questions(text, jsonb)
to service_role;

commit;
