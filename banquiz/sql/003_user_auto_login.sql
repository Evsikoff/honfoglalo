-- =====================================================================================
-- banquiz, дополнение 003: функция user_auto_login
-- Запускать после 001_schema.sql и 002_privileges_config.sql.
-- Скрипт можно запускать повторно.
--
-- Вызов:  select * from banquiz.user_auto_login('id-устройства');
-- Ответ:  одна строка — user_id, user_privileges ([{"id": 1, "code": "play"}, ...]), balance
-- =====================================================================================

begin;

-- Настройка: давать ли новым пользователям право добавлять вопросы и темы.
-- Включается значением TRUE (регистр и пробелы по краям не важны).
insert into banquiz.config (key, value, description) values
  ('privileges.newusers.questionseditor', 'FALSE',
   'TRUE — новые пользователи сразу получают привилегию «Добавлять вопросы и темы»')
on conflict (key) do nothing;

create or replace function banquiz.user_auto_login(device_id text)
returns table (user_id uuid, user_privileges jsonb, balance bigint)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_device_id text := user_auto_login.device_id;
  v_user_id   uuid;
  v_editor    boolean;
begin
  if v_device_id is null or btrim(v_device_id) = '' then
    raise exception 'user_auto_login: не передан device_id' using errcode = '22023';
  end if;

  -- 1. Ищем пользователя по устройству
  select u.id into v_user_id
  from banquiz.users u
  where u.device_id = v_device_id;

  -- 3. Не нашёлся — создаём
  if v_user_id is null then
    insert into banquiz.users (device_id) values (v_device_id)
    on conflict (device_id) do nothing
    returning id into v_user_id;

    if v_user_id is null then
      -- Пока мы искали, этот же пользователь вошёл с того же устройства параллельно
      -- и запись уже создана: берём её, привилегии ей выдал тот вызов.
      select u.id into v_user_id
      from banquiz.users u
      where u.device_id = v_device_id;
    else
      -- 3.2–3.4. Привилегии нового пользователя: «Играть» всегда,
      -- «Добавлять вопросы и темы» — если в конфигурации TRUE
      select upper(btrim(c.value)) = 'TRUE' into v_editor
      from banquiz.config c
      where c.key = 'privileges.newusers.questionseditor';

      insert into banquiz.user_privileges (user_id, privilege_id)
      select v_user_id, p.id
      from banquiz.privileges p
      where p.code = 'play'
         or (p.code = 'manage_content' and coalesce(v_editor, false))
      on conflict do nothing;   -- «Играть» мог уже выдать триггер привилегий по умолчанию
    end if;
  end if;

  -- 2.2–2.5 и 3.5–3.8. Привилегии и баланс
  return query
  select
    v_user_id,
    coalesce(
      (select jsonb_agg(jsonb_build_object('id', up.privilege_id, 'code', p.code) order by up.privilege_id)
       from banquiz.user_privileges up
       join banquiz.privileges p on p.id = up.privilege_id
       where up.user_id = v_user_id),
      '[]'::jsonb),
    (select b.balance
     from banquiz.user_balances b
     where b.user_id = v_user_id);
end;
$$;

comment on function banquiz.user_auto_login(text) is
  'Вход по ID устройства: находит пользователя или создаёт нового. Возвращает user_id, привилегии (JSON-массив {id, code}) и баланс очков';

-- Вызывать может только сервер (service_role). Функция работает с правами владельца
-- (security definer), поэтому, если понадобится вызывать её прямо из браузера, выдайте
-- роли anon две вещи — таблицы при этом останутся закрытыми:
--   grant usage on schema banquiz to anon;
--   grant execute on function banquiz.user_auto_login(text) to anon;
revoke all on function banquiz.user_auto_login(text) from public, anon, authenticated;
grant execute on function banquiz.user_auto_login(text) to service_role;

commit;
