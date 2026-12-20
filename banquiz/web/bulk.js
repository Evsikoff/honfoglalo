// Массовая загрузка вопросов из JSON: промпт, схема файла и проверка перед загрузкой.
// Здесь только расчёты, без страницы: editor.js показывает результат и отправляет вопросы
// на сервер. Окончательно каждый вопрос проверяет база (sql/009_subtopics_editor.sql).

import { plural } from './dom.js';

// Столько вопросов за раз пропускают сервер и база
export const IMPORT_MAX_QUESTIONS = 500;
export const SCHEMA_FILE_NAME = 'banquiz-questions.schema.json';

const KIND_FIELDS = {
  choice: ['kind', 'text', 'difficulty', 'topics', 'subtopics', 'explanation', 'is_active', 'correct_answer', 'wrong_answers'],
  number: ['kind', 'text', 'difficulty', 'topics', 'subtopics', 'explanation', 'is_active', 'answer', 'min_value', 'max_value'],
};

// Длина как в базе (char_length): символы, а не половинки суррогатных пар
export function charCount(s) {
  let n = 0;
  for (const _ of String(s ?? '')) n++;
  return n;
}

// Ключ для сравнения текстов и названий: регистр, «ё» и лишние пробелы не важны
export function matchKey(s) {
  return String(s ?? '').toLowerCase().replaceAll('ё', 'е').replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------- схема

// JSON Schema (2020-12) файла загрузки: имеющиеся темы, подтемы и сложности перечислены,
// пределы длины указаны. Схему можно отдать ИИ вместе с просьбой придумать вопросы.
export function buildImportSchema({ topics, subtopics, difficulties, limits, now = new Date() }) {
  const topicNames = topics.map((t) => t.name);
  const diffNames = difficulties.map((d) => d.name);
  const date = now.toLocaleDateString('ru-RU');
  const str = (max, description) => ({ type: 'string', minLength: 1, maxLength: max, pattern: '\\S', description });
  const listNames = (xs) => xs
    .map((x) => (x.description ? `«${x.name}» — ${x.description}` : `«${x.name}»`))
    .join('; ');
  // темы, у которых есть подтемы: [{topic, subs}]
  const split = topics
    .map((topic) => ({ topic, subs: subtopics.filter((s) => s.topic_id === topic.id) }))
    .filter((x) => x.subs.length);

  const common = {
    text: str(limits.question_text,
      `Текст вопроса: не длиннее ${limits.question_text} символов, считая пробелы. Такой же текст в базе уже есть — вопрос пропускается`),
    difficulty: { enum: diffNames, description: `Сложность, одно из значений: ${diffNames.join(', ')}` },
    topics: {
      type: 'array',
      minItems: 1,
      uniqueItems: true,
      items: { enum: topicNames },
      description: `Темы вопроса: одна или несколько из имеющихся, название точно как в списке. Темы: ${listNames(topics)}`,
    },
    // Названия подтем в разных темах могут совпадать, поэтому подтемы записаны под своей темой
    ...(split.length ? {
      subtopics: {
        type: 'object',
        additionalProperties: false,
        properties: Object.fromEntries(split.map(({ topic, subs }) => [topic.name, {
          type: 'array',
          uniqueItems: true,
          items: { enum: subs.map((s) => s.name) },
          description: `Подтемы темы «${topic.name}»: ${listNames(subs)}`,
        }])),
        description: 'Подтемы вопроса, необязательно. Ключ — название темы, значение — массив её подтем. Тема должна быть указана у этого же вопроса в topics',
      },
    } : {}),
    explanation: { type: ['string', 'null'], description: 'Пояснение к правильному ответу, для обучения. Необязательно' },
    is_active: {
      type: 'boolean',
      default: true,
      description: 'false — вопрос загрузится выключенным и не будет попадаться в игре. Необязательно, по умолчанию true',
    },
  };
  const answer = (what) => str(limits.answer, `${what}: не длиннее ${limits.answer} символов, считая пробелы`);
  const example = (kind, text, rest) => ({ kind, text, difficulty: diffNames[0], topics: topicNames.slice(0, 1), ...rest });
  // пример с подтемой — у первой темы, где подтемы есть
  const withSubtopic = split.length
    ? { topics: [split[0].topic.name], subtopics: { [split[0].topic.name]: [split[0].subs[0].name] } } : {};

  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'iTeam Lead: файл для массовой загрузки вопросов',
    description: [
      'Файл загружается в редакторе вопросов iTeam Lead, вкладка «Загрузка из JSON».',
      'Это JSON-объект с массивом questions. Каждый элемент — вопрос с вариантами (kind = "choice") или вопрос с числом (kind = "number").',
      `Темы${split.length ? ', подтемы' : ''} и сложность пишите точно как в списках этой схемы: других в базе нет.`,
      `Текст вопроса — не длиннее ${limits.question_text} символов, каждый вариант ответа — не длиннее ${limits.answer}.`,
      `За один раз — не больше ${IMPORT_MAX_QUESTIONS} вопросов.`,
      `Схема составлена ${date}: если темы или подтемы с тех пор менялись, скачайте её заново.`,
    ].join(' '),
    type: 'object',
    required: ['questions'],
    additionalProperties: false,
    properties: {
      $schema: { type: 'string', description: 'Ссылка на эту схему. Необязательно' },
      questions: {
        type: 'array',
        minItems: 1,
        maxItems: IMPORT_MAX_QUESTIONS,
        items: { anyOf: [{ $ref: '#/$defs/choice' }, { $ref: '#/$defs/number' }] },
      },
    },
    $defs: {
      choice: {
        title: 'Вопрос с вариантами',
        description: 'Один правильный ответ и три неверных. В игре варианты перемешиваются',
        type: 'object',
        required: ['kind', 'text', 'difficulty', 'topics', 'correct_answer', 'wrong_answers'],
        additionalProperties: false,
        properties: {
          kind: { const: 'choice' },
          ...common,
          correct_answer: answer('Правильный ответ'),
          wrong_answers: {
            type: 'array',
            minItems: 3,
            maxItems: 3,
            uniqueItems: true,
            items: answer('Неверный ответ'),
            description: 'Ровно три неверных ответа: правдоподобные, разные и не совпадают с правильным (регистр букв не важен)',
          },
        },
      },
      number: {
        title: 'Вопрос с числом',
        description: 'Ответ — число, побеждает самый близкий ответ',
        type: 'object',
        required: ['kind', 'text', 'difficulty', 'topics', 'answer'],
        additionalProperties: false,
        properties: {
          kind: { const: 'number' },
          ...common,
          answer: { type: 'number', description: 'Правильный ответ — число, дробная часть через точку' },
          min_value: { type: ['number', 'null'], description: 'Разумный нижний предел ответа, не больше правильного. Необязательно' },
          max_value: { type: ['number', 'null'], description: 'Разумный верхний предел ответа, не меньше правильного. Необязательно' },
        },
      },
    },
    examples: [{
      questions: [
        example('choice', 'Текст вопроса с вариантами?', {
          ...withSubtopic,
          correct_answer: 'Правильный ответ',
          wrong_answers: ['Неверный ответ 1', 'Неверный ответ 2', 'Неверный ответ 3'],
          explanation: 'Почему правильный ответ именно такой',
        }),
        example('number', 'Текст вопроса с числом?', { answer: 42, min_value: 0, max_value: 100 }),
      ],
    }],
  };
}

// ---------------------------------------------------------------- промпт для чата

// 10 — минимальная партия с точной пропорцией 70/30. В одном файле два типа вопросов.
export const PROMPT_STEP = 10;
export const PROMPT_MAX = Math.floor(IMPORT_MAX_QUESTIONS / (2 * PROMPT_STEP)) * PROMPT_STEP;

export function promptCounts(n) {
  if (!Number.isInteger(n) || n < PROMPT_STEP || n > PROMPT_MAX || n % PROMPT_STEP) return null;
  return { easy: n / 10 * 7, hard: n / 10 * 3, total: n * 2 };
}

// Для чата берём только обязательные поля импорта и одну пару тема/подтема.
// Общая схема файла и проверка вручную подготовленных вопросов остаются шире.
export function buildImportPrompt({ topic, subtopic, difficulties, limits, n }) {
  const counts = promptCounts(n);
  if (!topic || !subtopic || subtopic.topic_id !== topic.id || !counts || difficulties.length < 2 || !limits) return '';
  // editor_list_difficulties возвращает уровни от простого к сложному.
  const names = difficulties.map((d) => d.name);
  const easy = names[0], hard = names.at(-1);
  const str = (maxLength) => ({ type: 'string', minLength: 1, maxLength, pattern: '\\S' });
  const answer = str(limits.answer);
  const common = {
    text: str(limits.question_text),
    topics: { const: [topic.name] },
    subtopics: { const: { [topic.name]: [subtopic.name] } },
  };
  const object = (properties) => ({
    type: 'object', required: Object.keys(properties), additionalProperties: false, properties,
  });
  const choice = object({
    kind: { const: 'choice' }, ...common, difficulty: { enum: [easy, hard] },
    correct_answer: answer,
    wrong_answers: { type: 'array', minItems: 3, maxItems: 3, uniqueItems: true, items: answer },
  });
  const number = object({
    kind: { const: 'number' }, ...common, difficulty: { enum: names },
    answer: { type: 'integer', minimum: 0 },
  });
  // Две точные квоты choice и общий размер массива оставляют ровно N мест для number.
  const quota = (difficulty, count) => ({
    contains: { properties: { kind: { const: 'choice' }, difficulty: { const: difficulty } } },
    minContains: count, maxContains: count,
  });
  const schema = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    ...object({ questions: {
      type: 'array', minItems: counts.total, maxItems: counts.total,
      items: { oneOf: [choice, number] },
      allOf: [quota(easy, counts.easy), quota(hard, counts.hard)],
    } }),
  };

  return [
    `Придумай для викторины iTeam Lead ровно ${counts.total} разных вопросов на русском языке. Тема «${topic.name}», подтема «${subtopic.name}».`,
    subtopic.description && `Содержание подтемы: ${subtopic.description}`,
    `1. Сначала ${n} вопросов с четырьмя вариантами ответа (kind="choice"). Простых — ${counts.easy} (70%, difficulty=${JSON.stringify(easy)}), сложных — ${counts.hard} (30%, difficulty=${JSON.stringify(hard)}).`,
    'Для простых проверь знание основ, для сложных — применение знаний в конкретной ситуации. Дай один однозначно правильный ответ и три правдоподобных неверных. Все четыре варианта должны различаться по смыслу и быть сопоставимы по длине. Без буквенных меток и нумерации.',
    `2. Затем ${n} вопросов с числовым ответом (kind="number"). Ответ — натуральное число или 0. Запиши answer целым числом без кавычек и единиц измерения. Укажи единицу измерения в вопросе, если нужна. Сложность любая, поле difficulty обязательно, пропорции нет.`,
    `Пиши кратко, с учётом пробелов. Ориентир для вопроса — до ${Math.min(90, limits.question_text)} символов, для варианта — до ${Math.min(24, limits.answer)}. Строгие пределы — ${limits.question_text} и ${limits.answer} соответственно.`,
    'Используй проверяемые факты и однозначные условия. Не повторяй вопросы и не подсказывай ответ в других вопросах. Проверь вычисления, количество вопросов, сложность и длину строк.',
    'Верни только один JSON-объект с массивом questions по схеме ниже. Запиши по одному вопросу в строке без отступов. В каждом вопросе укажи topics и subtopics точно как в const. Не возвращай саму схему, Markdown, комментарии или пояснения.',
    JSON.stringify(schema),
  ].filter(Boolean).join('\n\n');
}

// Сверяем весь ответ чата до удаления дублей. Обычные файлы могут отступать от задания.
export function promptWarnings(items, { topic, subtopic, difficulties, n }) {
  const counts = promptCounts(n);
  const warnings = [];
  const choices = items.filter((it) => it.kind === 'choice');
  const numbers = items.filter((it) => it.kind === 'number');
  const easy = choices.filter((it) => it.difficulty?.id === difficulties[0].id).length;
  const hard = choices.filter((it) => it.difficulty?.id === difficulties.at(-1).id).length;
  if (choices.length !== n || numbers.length !== n || easy !== counts.easy || hard !== counts.hard) {
    warnings.push(`С вариантами — ${choices.length} (простых — ${easy}, сложных — ${hard}), с числом — ${numbers.length}.`);
  }
  const other = items.filter(({ topics }) => topics.length !== 1 || topics[0].name !== topic.name
    || topics[0].subtopics.length !== 1 || topics[0].subtopics[0] !== subtopic.name);
  const invalid = numbers.filter(({ correct }) => !Number.isInteger(correct) || correct < 0);
  if (other.length) warnings.push(`Другая тема или подтема у № ${other.map((i) => i.no).join(', ')}.`);
  if (invalid.length) warnings.push(`Нужно целое число от 0 у № ${invalid.map((i) => i.no).join(', ')}.`);
  return warnings;
}

// ---------------------------------------------------------------- проверка файла

// Разбирает текст файла. ctx: {topics, subtopics, difficulties, limits, questions} — что уже есть в
// редакторе. Ответ:
//   {empty: true}       — текста нет;
//   {error}             — файл целиком не годится (не JSON, нет списка вопросов и т. п.);
//   {items, counts}     — вопросы файла по порядку.
// Вопрос: {no, status, errors, kind, text, difficulty, topics, correct, wrong, range, payload, sameAs}.
//   topics — найденные темы вопроса с подтемами: [{name, subtopics: [название, …]}];
//   correct — правильный ответ (строка или число), wrong — неверные ответы, range — {min, max}
//   у вопроса с числом, если пределы заданы: это для предпросмотра;
//   status: ok — можно загружать, exists — такой текст уже есть в базе (sameAs — его номер),
//           repeat — такой текст выше в этом же файле (sameAs — номер в файле), error — ошибки;
//   payload — вопрос в том виде, что ждёт сервер (как из карточки), только у ok.
export function checkImport(source, ctx) {
  let text = String(source ?? '').replace(/^﻿/, '').trim();
  if (!text) return { empty: true };
  // ответ ИИ часто обёрнут в ```json … ```
  const fenced = text.match(/^```[\w-]*[ \t]*\r?\n([\s\S]*?)\r?\n?```$/);
  if (fenced) text = fenced[1];

  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { error: `Это не JSON: ${e.message}` };
  }
  const list = Array.isArray(data) ? data
    : data && typeof data === 'object' ? data.questions : undefined;
  if (!Array.isArray(list)) {
    return { error: 'Нужен объект с массивом questions, как в схеме' };
  }
  if (!list.length) return { error: 'В файле нет вопросов: массив questions пустой' };
  if (list.length > IMPORT_MAX_QUESTIONS) {
    return { error: `В файле ${list.length} ${plural(list.length, 'вопрос', 'вопроса', 'вопросов')}, а за один раз можно загрузить не больше ${IMPORT_MAX_QUESTIONS}. Разделите файл на части` };
  }

  const find = lookups(ctx);
  const existing = new Map();
  for (const q of ctx.questions) {
    const key = matchKey(q.text);
    if (key && !existing.has(key)) existing.set(key, q.id);
  }
  const seen = new Map(); // текст → номер в файле, где он встретился первым

  const items = list.map((raw, i) => {
    const item = checkItem(raw, i + 1, find, ctx.limits);
    const key = matchKey(item.text);
    if (key && existing.has(key)) {
      item.status = 'exists';
      item.sameAs = existing.get(key);
    } else if (key && seen.has(key)) {
      item.status = 'repeat';
      item.sameAs = seen.get(key);
    } else {
      item.status = item.errors.length ? 'error' : 'ok';
    }
    if (key && !seen.has(key)) seen.set(key, item.no);
    if (item.status !== 'ok') item.payload = null;
    return item;
  });

  const counts = { total: items.length, ok: 0, exists: 0, repeat: 0, error: 0 };
  for (const it of items) counts[it.status]++;
  return { items, counts };
}

// Поиск сложности, темы и подтемы (внутри её темы) по названию: сначала без учёта регистра и лишних пробелов, потом
// ещё и без разницы между «е» и «ё», если так находится ровно одна
function lookups(ctx) {
  const index = (list) => {
    const exact = new Map();
    const loose = new Map();
    for (const x of list) {
      exact.set(String(x.name).toLowerCase().replace(/\s+/g, ' ').trim(), x);
      const k = matchKey(x.name);
      loose.set(k, loose.has(k) ? null : x); // null — несколько подходят
    }
    return (name) => exact.get(String(name).toLowerCase().replace(/\s+/g, ' ').trim()) || loose.get(matchKey(name)) || null;
  };
  const subtopics = new Map(ctx.topics.map((t) => [t.id, index(ctx.subtopics.filter((s) => s.topic_id === t.id))]));
  return {
    difficulty: index(ctx.difficulties),
    topic: index(ctx.topics),
    subtopic: (topicId, name) => subtopics.get(topicId)(name),
    difficulties: ctx.difficulties,
  };
}

function checkItem(raw, no, find, limits) {
  const errors = [];
  const item = {
    no, errors, kind: null, text: '', difficulty: null, topics: [],
    correct: null, wrong: [], range: null, payload: null, sameAs: null,
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push('Нужен объект с полями вопроса');
    return item;
  }

  if (raw.kind === 'choice' || raw.kind === 'number') item.kind = raw.kind;
  else if (raw.kind == null) errors.push('Не указан тип (kind): "choice" — с вариантами, "number" — с числом');
  else errors.push(`Неизвестный тип (kind) «${raw.kind}»: нужен "choice" или "number"`);
  if (item.kind) {
    const extra = Object.keys(raw).filter((k) => !KIND_FIELDS[item.kind].includes(k));
    if (extra.length) errors.push(`Лишние поля: ${extra.join(', ')}`);
  }

  const text = textField(raw.text, 'Текст вопроса (text)', limits.question_text, errors);
  item.text = text ?? (typeof raw.text === 'string' ? raw.text.trim() : '');

  const names = find.difficulties.map((d) => d.name).join(', ');
  if (raw.difficulty == null) errors.push(`Не указана сложность (difficulty). Можно: ${names}`);
  else if (typeof raw.difficulty !== 'string') errors.push(`Сложность (difficulty) — строка. Можно: ${names}`);
  else if (!(item.difficulty = find.difficulty(raw.difficulty))) errors.push(`Нет сложности «${raw.difficulty}». Можно: ${names}`);

  const topicIds = [];
  const found = new Map(); // id темы → её запись в item.topics
  if (raw.topics == null) errors.push('Не указаны темы (topics): нужна хотя бы одна из схемы');
  else if (!Array.isArray(raw.topics)) errors.push('Темы (topics) — массив названий');
  else if (!raw.topics.length) errors.push('Список тем (topics) пустой: нужна хотя бы одна тема');
  else {
    const missing = [];
    for (const name of raw.topics) {
      if (typeof name !== 'string') {
        errors.push('Темы (topics) — названия строками');
        break;
      }
      const t = find.topic(name);
      if (!t) missing.push(`«${name}»`);
      else if (!topicIds.includes(t.id)) {
        topicIds.push(t.id);
        found.set(t.id, { name: t.name, subtopics: [] });
        item.topics.push(found.get(t.id));
      }
    }
    if (missing.length) {
      errors.push(`${missing.length > 1 ? 'Нет тем' : 'Нет темы'} ${missing.join(', ')}. Выберите из схемы или добавьте на вкладке «Темы»`);
    }
  }

  // Подтемы необязательны: {"Название темы": ["Подтема", …]}, только у тем из topics
  const subtopicIds = [];
  if (raw.subtopics != null && (typeof raw.subtopics !== 'object' || Array.isArray(raw.subtopics))) {
    errors.push('Подтемы (subtopics) — объект: ключ — название темы, значение — массив её подтем');
  } else {
    for (const [topicName, names] of Object.entries(raw.subtopics ?? {})) {
      const t = find.topic(topicName);
      if (!t || !found.has(t.id)) {
        errors.push(`Подтемы (subtopics) указаны для темы «${topicName}», а среди тем вопроса (topics) её нет`);
        continue;
      }
      if (!Array.isArray(names) || names.some((n) => typeof n !== 'string')) {
        errors.push(`Подтемы темы «${topicName}» (subtopics) — массив названий`);
        continue;
      }
      const missing = [];
      for (const name of names) {
        const s = find.subtopic(t.id, name);
        if (!s) missing.push(`«${name}»`);
        else if (!subtopicIds.includes(s.id)) {
          subtopicIds.push(s.id);
          found.get(t.id).subtopics.push(s.name);
        }
      }
      if (missing.length) {
        errors.push(`В теме «${t.name}» нет ${missing.length > 1 ? 'подтем' : 'подтемы'} ${missing.join(', ')}. Выберите из схемы или добавьте на вкладке «Темы»`);
      }
    }
  }

  let explanation = null;
  if (typeof raw.explanation === 'string') explanation = raw.explanation.trim() || null;
  else if (raw.explanation != null) errors.push('Пояснение (explanation) — строка');

  let isActive = true;
  if (typeof raw.is_active === 'boolean') isActive = raw.is_active;
  else if (raw.is_active != null) errors.push('«Активен» (is_active) — true или false');

  const payload = {
    kind: item.kind,
    text,
    difficulty_id: item.difficulty?.id ?? null,
    topic_ids: topicIds.sort((a, b) => a - b),
    subtopic_ids: subtopicIds.sort((a, b) => a - b),
    explanation,
    is_active: isActive,
  };

  if (item.kind === 'choice') {
    const correct = textField(raw.correct_answer, 'Правильный ответ (correct_answer)', limits.answer, errors);
    let wrong = [];
    if (raw.wrong_answers == null) errors.push('Нет неверных ответов (wrong_answers): нужен массив из трёх строк');
    else if (!Array.isArray(raw.wrong_answers)) errors.push('Неверные ответы (wrong_answers) — массив из трёх строк');
    else if (raw.wrong_answers.length !== 3) errors.push(`Неверных ответов (wrong_answers) нужно ровно три, а здесь ${raw.wrong_answers.length}`);
    else wrong = raw.wrong_answers.map((w, i) => textField(w, `Неверный ответ ${i + 1} (wrong_answers)`, limits.answer, errors));

    const all = [correct, ...wrong].filter((x) => x != null);
    if (all.length === 4 && new Set(all.map((x) => x.toLowerCase())).size < 4) {
      errors.push('Варианты ответа не должны повторяться');
    }
    item.correct = correct;
    item.wrong = wrong.filter((x) => x != null);
    Object.assign(payload, {
      correct_answer: correct, wrong_answer_1: wrong[0] ?? null, wrong_answer_2: wrong[1] ?? null, wrong_answer_3: wrong[2] ?? null,
    });
  } else if (item.kind === 'number') {
    const answer = numberField(raw.answer, 'Правильный ответ (answer)', true, errors);
    const min = numberField(raw.min_value, 'Минимум (min_value)', false, errors);
    const max = numberField(raw.max_value, 'Максимум (max_value)', false, errors);
    if (answer != null && min != null && min > answer) errors.push('Минимум больше правильного ответа');
    if (answer != null && max != null && max < answer) errors.push('Максимум меньше правильного ответа');
    item.correct = answer;
    item.range = min != null || max != null ? { min, max } : null;
    Object.assign(payload, { answer, min_value: min, max_value: max });
  }

  item.payload = errors.length ? null : payload;
  return item;
}

// Строка обязательна и не длиннее max символов (пробелы по краям не считаются: их уберут)
function textField(value, label, max, errors) {
  if (value == null) {
    errors.push(`${label}: не заполнен`);
    return null;
  }
  if (typeof value !== 'string') {
    errors.push(`${label}: нужна строка`);
    return null;
  }
  const s = value.trim();
  if (!s) {
    errors.push(`${label}: пустой`);
    return null;
  }
  const n = charCount(s);
  if (max && n > max) errors.push(`${label} длиннее ${max} символов: сейчас ${n}`);
  return s;
}

// Число; строку вида «1 000,5» тоже понимаем — так её понимает и карточка вопроса
function numberField(value, label, required, errors) {
  if (value == null || value === '') {
    if (required) errors.push(`${label}: не заполнен`);
    return null;
  }
  let n = NaN;
  if (typeof value === 'number') n = value;
  else if (typeof value === 'string') n = Number(value.replace(/\s/g, '').replace(',', '.') || NaN);
  if (!Number.isFinite(n)) {
    errors.push(`${label}: нужно число`);
    return null;
  }
  return n;
}
