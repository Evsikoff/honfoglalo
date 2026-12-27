-- Одна запись на открытие курса, в котором пользователь дошёл до последнего слайда.
-- У одного прохождения может быть несколько попыток мини-игры.
begin;

create table if not exists banquiz.course_completions (
  id uuid primary key,
  user_id uuid not null references banquiz.users(id) on delete cascade,
  course_code text not null check (course_code ~ '^T[1-9][0-9]*$'),
  source text not null check (source in ('debrief', 'theory')),
  completed_at timestamptz not null default now()
);
create index if not exists course_completions_user_idx
  on banquiz.course_completions (user_id, course_code, completed_at desc);

create table if not exists banquiz.course_game_attempts (
  id uuid primary key,
  completion_id uuid not null references banquiz.course_completions(id) on delete cascade,
  practice boolean not null default false,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  check (completed_at is null or completed_at >= started_at)
);
create index if not exists course_game_attempts_course_idx
  on banquiz.course_game_attempts (completion_id, started_at);

comment on column banquiz.course_completions.source is 'debrief — Разбор полётов, theory — Теория';
comment on column banquiz.course_game_attempts.completed_at is 'Время победы. NULL, если попытка начата, но победы не было';
alter table banquiz.course_completions enable row level security;
alter table banquiz.course_game_attempts enable row level security;
revoke all on banquiz.course_completions, banquiz.course_game_attempts from public, anon, authenticated;
grant select on banquiz.course_completions, banquiz.course_game_attempts to service_role;

create or replace function banquiz.record_course_event(
  p_device_id text, p_course_code text, p_source text, p_completion_id uuid,
  p_event text, p_attempt_id uuid, p_practice boolean
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  select id into v_user_id from banquiz.users where device_id = p_device_id;
  if not found then
    raise exception 'Неизвестное устройство' using errcode = '42501';
  end if;

  if p_event = 'course_completed' and p_attempt_id is null and not p_practice then
    insert into banquiz.course_completions (id, user_id, course_code, source)
    values (p_completion_id, v_user_id, p_course_code, p_source)
    on conflict (id) do nothing;
  end if;

  -- Повторная доставка безопасна. Чужой идентификатор не даёт права менять запись.
  perform 1 from banquiz.course_completions
    where id = p_completion_id and user_id = v_user_id
      and course_code = p_course_code and source = p_source;
  if not found then
    raise exception 'Прохождение курса не найдено' using errcode = 'P0002';
  end if;
  if p_event = 'course_completed' and p_attempt_id is null and not p_practice then
    return;
  elsif p_event = 'game_started' and p_attempt_id is not null then
    insert into banquiz.course_game_attempts (id, completion_id, practice)
    values (p_attempt_id, p_completion_id, p_practice)
    on conflict (id) do nothing;
    perform 1 from banquiz.course_game_attempts
      where id = p_attempt_id and completion_id = p_completion_id and practice = p_practice;
  elsif p_event = 'game_completed' and p_attempt_id is not null then
    update banquiz.course_game_attempts set completed_at = coalesce(completed_at, clock_timestamp())
      where id = p_attempt_id and completion_id = p_completion_id and practice = p_practice;
  else
    raise exception 'Некорректное событие курса' using errcode = '22023';
  end if;
  if not found then
    raise exception 'Попытка мини-игры не найдена' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function banquiz.record_course_event(text,text,text,uuid,text,uuid,boolean)
  from public, anon, authenticated;
grant execute on function banquiz.record_course_event(text,text,text,uuid,text,uuid,boolean)
  to service_role;
notify pgrst, 'reload schema';
commit;
