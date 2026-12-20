-- Необязательные назначения после 011_subtopic_specialties.sql.
-- Выполните целиком для предпросмотра новых связей. Чтобы сохранить их,
-- замените последнюю строку на commit; и повторите запуск всего скрипта.
-- Подтемы ищем по паре названий. Отсутствующие пропускаем, существующие связи сохраняем.

begin;

with suggestions (topic, subtopic, code) as (
  values
    ('IT', 'Системный анализ',             'system_analyst'),
    ('IT', 'Системная архитектура',        'system_analyst'),
    ('IT', 'Системная архитектура',        'backend_developer'),
    ('IT', 'Системный дизайн',             'system_analyst'),
    ('IT', 'Системный дизайн',             'backend_developer'),
    ('IT', 'Frontend',                     'frontend_developer'),
    ('IT', 'Backend',                      'backend_developer'),
    ('IT', 'Тестирование',                 'tester'),
    ('IT', 'Компьютерные сети',            'backend_developer'),
    ('IT', 'Информационная безопасность',  'backend_developer'),
    ('IT', 'Информационная безопасность',  'frontend_developer'),
    ('IT', 'Информационная безопасность',  'tester'),
    ('IT', 'Базы данных',                  'system_analyst'),
    ('IT', 'Базы данных',                  'backend_developer'),
    ('IT', 'Базы данных',                  'tester'),

    ('Банковское дело', 'Аккредитивы',                  'banking_product_owner'),
    ('Банковское дело', 'Кредиты',                      'banking_product_owner'),
    ('Банковское дело', 'РЕПО',                         'banking_product_owner'),
    ('Банковское дело', 'Платёжные системы',            'banking_product_owner'),
    ('Банковское дело', 'Платёжные системы',            'system_analyst'),
    ('Банковское дело', 'Банковские карты',             'banking_product_owner'),
    ('Банковское дело', 'Комплаенс и ПОД/ФТ',           'banking_product_owner'),
    ('Банковское дело', 'Комплаенс и ПОД/ФТ',           'system_analyst'),
    ('Банковское дело', 'Банковские счета',             'banking_product_owner'),
    ('Банковское дело', 'Банковские счета',             'system_analyst'),
    ('Банковское дело', 'Вклады и депозиты',            'banking_product_owner'),
    ('Банковское дело', 'Страхование вкладов',          'banking_product_owner')
    -- Для scrum_master пока нет профильной подтемы.
), added as (
  insert into banquiz.subtopic_specialties (subtopic_id, specialty_id)
  select s.id, p.id
  from suggestions x
  join banquiz.topics t on t.name = x.topic
  join banquiz.subtopics s on s.topic_id = t.id and s.name = x.subtopic
  join banquiz.specialties p on p.code = x.code
  on conflict (subtopic_id, specialty_id) do nothing
  returning subtopic_id, specialty_id
)
select t.name as "Тема", s.name as "Подтема", p.name as "Специальность"
from added a
join banquiz.subtopics s on s.id = a.subtopic_id
join banquiz.topics t on t.id = s.topic_id
join banquiz.specialties p on p.id = a.specialty_id
order by t.name, s.name, p.name;

rollback;
