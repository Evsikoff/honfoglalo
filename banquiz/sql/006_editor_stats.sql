-- =====================================================================================
-- banquiz, дополнение 006: настройки для статистики редактора
-- Запускать после 005_editor.sql. Скрипт можно запускать повторно.
--
-- Статистику (сколько активных вопросов в темах, на сколько партий их хватит) редактор
-- считает сам по списку вопросов. Из базы ему нужны только настройки партии из config,
-- например bi.plan.quantity.numbers.question.game. Их и отдаёт эта функция.
-- =====================================================================================

begin;

-- Значения config по списку ключей. Каких ключей нет в config, тех нет и в ответе.
-- Ключи выбирает сервер, а не страница, поэтому лишнего редактор не получит.
create or replace function banquiz.editor_get_config(device_id text, config_keys text[])
returns table (key text, value text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform banquiz.require_privilege(editor_get_config.device_id, 'manage_content');
  return query
  select c.key, c.value
  from banquiz.config c
  where c.key = any (coalesce(editor_get_config.config_keys, '{}'))
  order by c.key;
end;
$$;

-- Доступ: только сервер (service_role)
revoke all on function banquiz.editor_get_config(text, text[]) from public, anon, authenticated;
grant execute on function banquiz.editor_get_config(text, text[]) to service_role;

commit;
