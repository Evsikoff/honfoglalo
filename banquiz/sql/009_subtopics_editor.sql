-- =====================================================================================
-- banquiz, дополнение 009: подтемы в редакторе
-- Запускать после 008_subtopics.sql. Скрипт можно запускать повторно.
--
-- Добавляет функции для подтем (список, сохранить, удалить) и учит подтемам вопросы:
-- представление editor_questions, editor_save_question и editor_import_questions.
--
-- Повторный запуск прежних скриптов после этого:
--   005 — Postgres откажет («cannot drop columns from view») и ничего не изменит;
--   007 — вернёт загрузку из JSON без подтем, поэтому после него снова запустите 009.
--
-- Ошибки те же, что в 005: 42501 — нет права, 22023 — данные не прошли проверку,
-- P0002 — тема или подтема не найдена, 23505 — такая подтема в теме уже есть.
-- =====================================================================================

begin;

-- -------------------------------------------------------------------------------------
-- Вопрос для редактора: то же, что в 005, плюс subtopic_ids (новый столбец — последний:
-- иначе create or replace view не даст его добавить)
-- -------------------------------------------------------------------------------------
create or replace view banquiz.editor_questions with (security_invoker = true) as
select q.id,
       q.kind,
       q.text,
       q.difficulty_id,
       q.explanation,
       q.is_active,
       q.created_at,
       c.correct_answer,
       c.wrong_answer_1,
       c.wrong_answer_2,
       c.wrong_answer_3,
       n.answer,
       n.min_value,
       n.max_value,
       array(select qt.topic_id from banquiz.question_topics qt
             where qt.question_id = q.id order by qt.topic_id)              as topic_ids,
       (select count(*) from banquiz.game_answers ga where ga.question_id = q.id) as answers_count,
       array(select qs.subtopic_id from banquiz.question_subtopics qs
             where qs.question_id = q.id order by qs.subtopic_id)           as subtopic_ids
from banquiz.questions q
left join banquiz.choice_questions c on c.question_id = q.id
left join banquiz.number_questions n on n.question_id = q.id;

-- -------------------------------------------------------------------------------------
-- Список подтем всех тем
-- -------------------------------------------------------------------------------------
create or replace function banquiz.editor_list_subtopics(device_id text)
returns table (id bigint, topic_id bigint, name text, description text, question_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform banquiz.require_privilege(editor_list_subtopics.device_id, 'manage_content');
  return query
  select s.id, s.topic_id, s.name, s.description,
         (select count(*) from banquiz.question_subtopics qs where qs.subtopic_id = s.id)
  from banquiz.subtopics s
  order by s.topic_id, s.name;
end;
$$;

-- -------------------------------------------------------------------------------------
-- Подтема: создать (subtopic_id не передан, parent_topic_id обязателен) или изменить
-- название и описание. Тема у существующей подтемы не меняется: parent_topic_id тогда не
-- нужен и не учитывается.
-- -------------------------------------------------------------------------------------
create or replace function banquiz.editor_save_subtopic(
  device_id            text,
  subtopic_name        text,
  parent_topic_id      bigint default null,
  subtopic_description text   default null,
  subtopic_id          bigint default null
)
returns table (id bigint, topic_id bigint, name text, description text, question_count bigint)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- пробелы по краям убираем, несколько пробелов подряд схлопываем в один
  v_name  text   := nullif(btrim(regexp_replace(coalesce(editor_save_subtopic.subtopic_name, ''), '\s+', ' ', 'g')), '');
  v_desc  text   := nullif(btrim(editor_save_subtopic.subtopic_description), '');
  v_topic bigint := editor_save_subtopic.parent_topic_id;
  v_id    bigint := editor_save_subtopic.subtopic_id;
begin
  perform banquiz.require_privilege(editor_save_subtopic.device_id, 'manage_content');

  if v_name is null then
    raise exception 'Введите название подтемы' using errcode = '22023';
  end if;

  if v_id is null then
    if not exists (select 1 from banquiz.topics t where t.id = v_topic) then
      raise exception 'Тема не найдена, обновите страницу' using errcode = 'P0002';
    end if;
  else
    select s.topic_id into v_topic from banquiz.subtopics s where s.id = v_id;
    if not found then
      raise exception 'Подтема не найдена' using errcode = 'P0002';
    end if;
  end if;

  begin
    if v_id is null then
      insert into banquiz.subtopics as s (topic_id, name, description) values (v_topic, v_name, v_desc)
      returning s.id into v_id;
    else
      update banquiz.subtopics s set name = v_name, description = v_desc where s.id = v_id;
    end if;
  exception when unique_violation then
    -- показываем название так, как оно записано у уже существующей подтемы
    raise exception 'Подтема «%» в этой теме уже есть',
      coalesce((select s.name from banquiz.subtopics s
                where s.topic_id = v_topic and lower(s.name) = lower(v_name) and s.id is distinct from v_id), v_name)
      using errcode = '23505';
  end;

  return query
  select s.id, s.topic_id, s.name, s.description,
         (select count(*) from banquiz.question_subtopics qs where qs.subtopic_id = s.id)
  from banquiz.subtopics s
  where s.id = v_id;
end;
$$;

-- Подтема удаляется вместе со связями с вопросами; вопросы и их темы остаются
create or replace function banquiz.editor_delete_subtopic(device_id text, subtopic_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform banquiz.require_privilege(editor_delete_subtopic.device_id, 'manage_content');
  delete from banquiz.subtopics s where s.id = editor_delete_subtopic.subtopic_id;
  if not found then
    raise exception 'Подтема не найдена' using errcode = 'P0002';
  end if;
  return editor_delete_subtopic.subtopic_id;
end;
$$;

-- -------------------------------------------------------------------------------------
-- Сохранить вопрос вместе с подтемами. Это вторая функция с тем же именем: параметр
-- subtopic_ids обязателен, по нему её и отличают от функции из 005. Вопрос и темы проверяет
-- и сохраняет функция из 005, здесь — только подтемы. Всё в одной транзакции: если подтемы
-- не прошли проверку, не сохранится и вопрос.
--
-- subtopic_ids — полный набор подтем вопроса, каждая — из тем topic_ids.
-- null — подтемы не менять (у снятых тем они всё равно снимутся).
-- -------------------------------------------------------------------------------------
create or replace function banquiz.editor_save_question(
  device_id      text,
  kind           text,
  question_text  text,
  difficulty_id  smallint,
  subtopic_ids   bigint[],
  topic_ids      bigint[] default '{}',
  explanation    text     default null,
  is_active      boolean  default true,
  correct_answer text     default null,
  wrong_answer_1 text     default null,
  wrong_answer_2 text     default null,
  wrong_answer_3 text     default null,
  answer         numeric  default null,
  min_value      numeric  default null,
  max_value      numeric  default null,
  question_id    bigint   default null
)
returns setof banquiz.editor_questions
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_subtopics bigint[];
  v_id        bigint;
  v_bad       text;
begin
  -- право проверяет тоже она
  select eq.id into strict v_id
  from banquiz.editor_save_question(
    device_id      => editor_save_question.device_id,
    kind           => editor_save_question.kind,
    question_text  => editor_save_question.question_text,
    difficulty_id  => editor_save_question.difficulty_id,
    topic_ids      => editor_save_question.topic_ids,
    explanation    => editor_save_question.explanation,
    is_active      => editor_save_question.is_active,
    correct_answer => editor_save_question.correct_answer,
    wrong_answer_1 => editor_save_question.wrong_answer_1,
    wrong_answer_2 => editor_save_question.wrong_answer_2,
    wrong_answer_3 => editor_save_question.wrong_answer_3,
    answer         => editor_save_question.answer,
    min_value      => editor_save_question.min_value,
    max_value      => editor_save_question.max_value,
    question_id    => editor_save_question.question_id) eq;

  if editor_save_question.subtopic_ids is not null then
    v_subtopics := array(select distinct x from unnest(editor_save_question.subtopic_ids) x where x is not null);

    if exists (select 1 from unnest(v_subtopics) x
               where not exists (select 1 from banquiz.subtopics s where s.id = x)) then
      raise exception 'Одна из выбранных подтем уже удалена, обновите страницу' using errcode = '22023';
    end if;

    select string_agg(format('«%s»', s.name), ', ' order by s.name) into v_bad
    from banquiz.subtopics s
    where s.id = any (v_subtopics)
      and not exists (select 1 from banquiz.question_topics qt
                      where qt.question_id = v_id and qt.topic_id = s.topic_id);
    if v_bad is not null then
      raise exception 'Подтемы можно указать только у выбранных тем. Лишние: %', v_bad using errcode = '22023';
    end if;

    -- подтемы: ровно те, что переданы
    delete from banquiz.question_subtopics qs where qs.question_id = v_id and qs.subtopic_id <> all (v_subtopics);
    insert into banquiz.question_subtopics (question_id, topic_id, subtopic_id)
    select v_id, s.topic_id, s.id from banquiz.subtopics s where s.id = any (v_subtopics)
    on conflict do nothing;
  end if;

  return query select * from banquiz.editor_questions eq where eq.id = v_id;
end;
$$;

-- -------------------------------------------------------------------------------------
-- Массовая загрузка: та же функция, что в 007, плюс поле subtopic_ids у вопроса
-- (необязательное)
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
        subtopic_ids   => case when jsonb_typeof(v_item->'subtopic_ids') = 'array'
                               then array(select x.value::bigint from jsonb_array_elements_text(v_item->'subtopic_ids') as x)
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
-- Доступ: только сервер (service_role). У editor_questions и editor_import_questions
-- права остались прежними
-- -------------------------------------------------------------------------------------
revoke all on function
  banquiz.editor_list_subtopics(text),
  banquiz.editor_save_subtopic(text, text, bigint, text, bigint),
  banquiz.editor_delete_subtopic(text, bigint),
  banquiz.editor_save_question(text, text, text, smallint, bigint[], bigint[], text, boolean, text, text, text, text, numeric, numeric, numeric, bigint)
from public, anon, authenticated;

grant execute on function
  banquiz.editor_list_subtopics(text),
  banquiz.editor_save_subtopic(text, text, bigint, text, bigint),
  banquiz.editor_delete_subtopic(text, bigint),
  banquiz.editor_save_question(text, text, text, smallint, bigint[], bigint[], text, boolean, text, text, text, text, numeric, numeric, numeric, bigint)
to service_role;

commit;
