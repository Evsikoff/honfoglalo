-- =====================================================================================
-- banquiz, дополнение 005: функции редактора вопросов и тем
-- Запускать после 004_drop_default_privileges.sql. Скрипт можно запускать повторно.
--
-- Каждая функция первым параметром получает device_id и сама проверяет, что у его
-- пользователя есть привилегия manage_content («Добавлять вопросы и темы»). Так сервер
-- не может по ошибке пустить в редактор того, у кого нет права, а подставить чужой
-- user_id невозможно: его в параметрах нет.
--
-- Ошибки (код SQLSTATE → что значит):
--   42501  нет права
--   22023  данные не прошли проверку (текст ошибки — для пользователя)
--   P0002  вопрос или тема не найдены
--   23505  тема с таким названием уже есть (регистр букв и лишние пробелы не важны)
--   23503  на вопрос уже отвечали в партиях — удалить нельзя, можно выключить
-- =====================================================================================

begin;

-- -------------------------------------------------------------------------------------
-- Названия тем уникальны без учёта регистра: «Охрана труда» и «охрана труда» — одна тема
-- -------------------------------------------------------------------------------------
do $$
declare
  v_dups text;
begin
  select string_agg(names, '; ') into v_dups
  from (select string_agg(name, ', ' order by id) as names
        from banquiz.topics group by lower(name) having count(*) > 1) d;
  if v_dups is not null then
    raise exception 'Есть темы, которые отличаются только регистром букв: %. Переименуйте или объедините их и запустите скрипт снова', v_dups;
  end if;
end;
$$;
create unique index if not exists topics_name_lower_key on banquiz.topics (lower(name));

-- -------------------------------------------------------------------------------------
-- Проверка права: находит пользователя по устройству и убеждается, что привилегия у него
-- есть. Возвращает user_id. Внутренняя: из API напрямую не вызывается.
-- -------------------------------------------------------------------------------------
create or replace function banquiz.require_privilege(device_id text, privilege_code text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_user_id uuid;
begin
  select u.id into v_user_id
  from banquiz.users u
  join banquiz.user_privileges up on up.user_id = u.id
  join banquiz.privileges p on p.id = up.privilege_id
  where u.device_id = require_privilege.device_id
    and p.code = require_privilege.privilege_code;

  if v_user_id is null then
    raise exception 'Нет права «%»', require_privilege.privilege_code using errcode = '42501';
  end if;
  return v_user_id;
end;
$$;

-- -------------------------------------------------------------------------------------
-- Вопрос целиком, как его видит редактор: общая часть, детали по типу, темы и сколько
-- раз на него отвечали (если > 0, удалить нельзя, только выключить)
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
       (select count(*) from banquiz.game_answers ga where ga.question_id = q.id) as answers_count
from banquiz.questions q
left join banquiz.choice_questions c on c.question_id = q.id
left join banquiz.number_questions n on n.question_id = q.id;
comment on view banquiz.editor_questions is 'Вопросы для редактора: всё о вопросе одной строкой';

-- -------------------------------------------------------------------------------------
-- Списки
-- -------------------------------------------------------------------------------------
create or replace function banquiz.editor_list_difficulties(device_id text)
returns table (id smallint, name text, sort_order smallint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform banquiz.require_privilege(editor_list_difficulties.device_id, 'manage_content');
  return query
  select d.id, d.name, d.sort_order from banquiz.difficulties d order by d.sort_order;
end;
$$;

create or replace function banquiz.editor_list_topics(device_id text)
returns table (id bigint, name text, description text, question_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform banquiz.require_privilege(editor_list_topics.device_id, 'manage_content');
  return query
  select t.id, t.name, t.description,
         (select count(*) from banquiz.question_topics qt where qt.topic_id = t.id)
  from banquiz.topics t
  order by t.name;
end;
$$;

create or replace function banquiz.editor_list_questions(device_id text)
returns setof banquiz.editor_questions
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform banquiz.require_privilege(editor_list_questions.device_id, 'manage_content');
  return query select * from banquiz.editor_questions eq order by eq.id desc;
end;
$$;

-- -------------------------------------------------------------------------------------
-- Тема: создать (topic_id не передан) или изменить
-- -------------------------------------------------------------------------------------
create or replace function banquiz.editor_save_topic(
  device_id         text,
  topic_name        text,
  topic_description text   default null,
  topic_id          bigint default null
)
returns table (id bigint, name text, description text, question_count bigint)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- пробелы по краям убираем, несколько пробелов подряд схлопываем в один
  v_name text   := nullif(btrim(regexp_replace(coalesce(editor_save_topic.topic_name, ''), '\s+', ' ', 'g')), '');
  v_desc text   := nullif(btrim(editor_save_topic.topic_description), '');
  v_id   bigint := editor_save_topic.topic_id;
begin
  perform banquiz.require_privilege(editor_save_topic.device_id, 'manage_content');

  if v_name is null then
    raise exception 'Введите название темы' using errcode = '22023';
  end if;

  begin
    if v_id is null then
      insert into banquiz.topics as t (name, description) values (v_name, v_desc)
      returning t.id into v_id;
    else
      update banquiz.topics t set name = v_name, description = v_desc where t.id = v_id;
      if not found then
        raise exception 'Тема не найдена' using errcode = 'P0002';
      end if;
    end if;
  exception when unique_violation then
    -- показываем название так, как оно записано у уже существующей темы
    raise exception 'Тема «%» уже есть',
      coalesce((select t.name from banquiz.topics t
                where lower(t.name) = lower(v_name) and t.id is distinct from v_id), v_name)
      using errcode = '23505';
  end;

  return query
  select t.id, t.name, t.description,
         (select count(*) from banquiz.question_topics qt where qt.topic_id = t.id)
  from banquiz.topics t
  where t.id = v_id;
end;
$$;

-- Тема удаляется вместе со связями с вопросами; сами вопросы остаются
create or replace function banquiz.editor_delete_topic(device_id text, topic_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform banquiz.require_privilege(editor_delete_topic.device_id, 'manage_content');
  delete from banquiz.topics t where t.id = editor_delete_topic.topic_id;
  if not found then
    raise exception 'Тема не найдена' using errcode = 'P0002';
  end if;
  return editor_delete_topic.topic_id;
end;
$$;

-- -------------------------------------------------------------------------------------
-- Вопрос: создать (question_id не передан) или изменить.
-- Для kind = 'choice' нужны correct_answer и wrong_answer_1..3,
-- для kind = 'number' — answer (min_value и max_value по желанию).
-- topic_ids — полный набор тем вопроса: лишние связи удаляются, недостающие добавляются.
-- Тип существующего вопроса менять нельзя.
-- -------------------------------------------------------------------------------------
create or replace function banquiz.editor_save_question(
  device_id      text,
  kind           text,
  question_text  text,
  difficulty_id  smallint,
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
  v_kind     text     := editor_save_question.kind;
  v_text     text     := nullif(btrim(editor_save_question.question_text), '');
  v_diff     smallint := editor_save_question.difficulty_id;
  v_topics   bigint[] := coalesce(editor_save_question.topic_ids, '{}');
  v_expl     text     := nullif(btrim(editor_save_question.explanation), '');
  v_active   boolean  := coalesce(editor_save_question.is_active, true);
  v_correct  text     := nullif(btrim(editor_save_question.correct_answer), '');
  v_wrong1   text     := nullif(btrim(editor_save_question.wrong_answer_1), '');
  v_wrong2   text     := nullif(btrim(editor_save_question.wrong_answer_2), '');
  v_wrong3   text     := nullif(btrim(editor_save_question.wrong_answer_3), '');
  v_answer   numeric  := editor_save_question.answer;
  v_min      numeric  := editor_save_question.min_value;
  v_max      numeric  := editor_save_question.max_value;
  v_id       bigint   := editor_save_question.question_id;
  v_old_kind text;
begin
  perform banquiz.require_privilege(editor_save_question.device_id, 'manage_content');

  -- проверки
  if v_kind is null or v_kind not in ('choice', 'number') then
    raise exception 'Неизвестный тип вопроса' using errcode = '22023';
  end if;
  if v_text is null then
    raise exception 'Введите текст вопроса' using errcode = '22023';
  end if;
  if v_diff is null or not exists (select 1 from banquiz.difficulties d where d.id = v_diff) then
    raise exception 'Выберите сложность' using errcode = '22023';
  end if;

  v_topics := array(select distinct t from unnest(v_topics) t where t is not null order by t);
  if exists (select 1 from unnest(v_topics) t
             where not exists (select 1 from banquiz.topics tp where tp.id = t)) then
    raise exception 'Одна из выбранных тем уже удалена, обновите страницу' using errcode = '22023';
  end if;

  if v_kind = 'choice' then
    if v_correct is null then
      raise exception 'Введите правильный ответ' using errcode = '22023';
    end if;
    if v_wrong1 is null or v_wrong2 is null or v_wrong3 is null then
      raise exception 'Введите все три неверных ответа' using errcode = '22023';
    end if;
    if (select count(distinct lower(x)) from unnest(array[v_correct, v_wrong1, v_wrong2, v_wrong3]) x) < 4 then
      raise exception 'Варианты ответа не должны повторяться' using errcode = '22023';
    end if;
  else
    if v_answer is null then
      raise exception 'Введите правильный ответ-число' using errcode = '22023';
    end if;
    if v_min is not null and v_min > v_answer then
      raise exception 'Минимум больше правильного ответа' using errcode = '22023';
    end if;
    if v_max is not null and v_max < v_answer then
      raise exception 'Максимум меньше правильного ответа' using errcode = '22023';
    end if;
  end if;

  if v_id is null then
    -- новый вопрос
    insert into banquiz.questions as q (kind, text, difficulty_id, explanation, is_active)
    values (v_kind, v_text, v_diff, v_expl, v_active)
    returning q.id into v_id;

    if v_kind = 'choice' then
      insert into banquiz.choice_questions (question_id, correct_answer, wrong_answer_1, wrong_answer_2, wrong_answer_3)
      values (v_id, v_correct, v_wrong1, v_wrong2, v_wrong3);
    else
      insert into banquiz.number_questions (question_id, answer, min_value, max_value)
      values (v_id, v_answer, v_min, v_max);
    end if;
  else
    -- существующий вопрос
    select q.kind into v_old_kind from banquiz.questions q where q.id = v_id for update;
    if not found then
      raise exception 'Вопрос не найден' using errcode = 'P0002';
    end if;
    if v_old_kind <> v_kind then
      raise exception 'Тип вопроса менять нельзя' using errcode = '22023';
    end if;

    update banquiz.questions q
    set text = v_text, difficulty_id = v_diff, explanation = v_expl, is_active = v_active
    where q.id = v_id;

    if v_kind = 'choice' then
      update banquiz.choice_questions c
      set correct_answer = v_correct, wrong_answer_1 = v_wrong1, wrong_answer_2 = v_wrong2, wrong_answer_3 = v_wrong3
      where c.question_id = v_id;
    else
      update banquiz.number_questions n
      set answer = v_answer, min_value = v_min, max_value = v_max
      where n.question_id = v_id;
    end if;
  end if;

  -- темы: ровно те, что переданы
  delete from banquiz.question_topics qt where qt.question_id = v_id and qt.topic_id <> all (v_topics);
  insert into banquiz.question_topics (question_id, topic_id)
  select v_id, t from unnest(v_topics) t
  on conflict do nothing;

  return query select * from banquiz.editor_questions eq where eq.id = v_id;
end;
$$;

-- Удалить вопрос можно, только если на него ещё не отвечали в партиях
create or replace function banquiz.editor_delete_question(device_id text, question_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_id   bigint := editor_delete_question.question_id;
  v_used bigint;
begin
  perform banquiz.require_privilege(editor_delete_question.device_id, 'manage_content');

  if not exists (select 1 from banquiz.questions q where q.id = v_id) then
    raise exception 'Вопрос не найден' using errcode = 'P0002';
  end if;

  select count(*) into v_used from banquiz.game_answers ga where ga.question_id = v_id;
  if v_used > 0 then
    raise exception 'На этот вопрос уже отвечали в партиях, удалить его нельзя. Выключите его — и он перестанет попадаться в игре'
      using errcode = '23503';
  end if;

  delete from banquiz.questions q where q.id = v_id;
  return v_id;
end;
$$;

-- -------------------------------------------------------------------------------------
-- Доступ: только сервер (service_role)
-- -------------------------------------------------------------------------------------
revoke all on banquiz.editor_questions from anon, authenticated;
grant select on banquiz.editor_questions to service_role;

revoke all on function banquiz.require_privilege(text, text) from public, anon, authenticated;

revoke all on function
  banquiz.editor_list_difficulties(text),
  banquiz.editor_list_topics(text),
  banquiz.editor_list_questions(text),
  banquiz.editor_save_topic(text, text, text, bigint),
  banquiz.editor_delete_topic(text, bigint),
  banquiz.editor_save_question(text, text, text, smallint, bigint[], text, boolean, text, text, text, text, numeric, numeric, numeric, bigint),
  banquiz.editor_delete_question(text, bigint)
from public, anon, authenticated;

grant execute on function
  banquiz.editor_list_difficulties(text),
  banquiz.editor_list_topics(text),
  banquiz.editor_list_questions(text),
  banquiz.editor_save_topic(text, text, text, bigint),
  banquiz.editor_delete_topic(text, bigint),
  banquiz.editor_save_question(text, text, text, smallint, bigint[], text, boolean, text, text, text, text, numeric, numeric, numeric, bigint),
  banquiz.editor_delete_question(text, bigint)
to service_role;

commit;
