// Редактор вопросов и тем.
//
// Вкладка «Вопросы»: слева список (поиск, фильтр по теме и типу), справа карточка вопроса.
// Новый вопрос сразу получает темы и подтемы предыдущего — того, который последним открывали
// или сохраняли (при первом заходе — самого нового в списке).
// Вкладка «Темы»: добавить, переименовать, удалить; у каждой темы — её подтемы.
// Подтема принадлежит одной теме. У вопроса подтемы необязательны, и выбрать можно только
// подтемы выбранных у него тем.
// Вкладка «Загрузка из JSON»: подготовить промпт для чата и загрузить вопросы из ответа или файла.
// Вкладка «Статистика»: настройки партии из config, на сколько партий хватит активных
// вопросов в выделенных темах, сколько активных вопросов в каждой теме и всего.
// Длина текста вопроса и вариантов ответа ограничена (пределы приходят из базы).

import { h, fill, plural } from './dom.js';
import {
  SCHEMA_FILE_NAME, buildImportSchema, charCount, checkImport,
  PROMPT_STEP, PROMPT_MAX, promptCounts, buildImportPrompt, promptWarnings,
} from './bulk.js';

const KINDS = [
  { code: 'choice', label: 'С вариантами', short: 'Варианты' },
  { code: 'number', label: 'С числом', short: 'Число' },
];
const AI_BUTTON_TEXT = 'Придумать неверные ответы через ИИ';
// в статистике сначала вопросы с числом, потом с вариантами
const STAT_KINDS = ['number', 'choice'].map((code) => KINDS.find((k) => k.code === code));

export function mountEditor(root, { api }) {
  const st = {
    difficulties: [],
    topics: [],
    subtopics: [], // подтемы всех тем: {id, topic_id, name, description, question_count}
    questions: [], // новые сверху
    tab: 'questions',
    selected: null, // null — ничего не открыто, 'new' — новый вопрос, число — id вопроса
    form: null, // карточка, которую редактируют
    saved: null, // та же карточка в сохранённом виде: по ней видно, есть ли изменения
    prev: null, // предыдущий вопрос: его темы и подтемы получает новый вопрос
    prefilled: false, // темы новой карточки взяты из предыдущего вопроса
    filter: { q: '', topic: '', kind: '' }, // topic: '', 'none', id темы или 's' + id подтемы
    busy: false,
    aiBusy: false,
    cardStatus: null, // {type: 'ok' | 'error', text}
    topicsStatus: null,
    openTopics: new Set(), // темы, у которых на вкладке «Темы» раскрыты подтемы
    plan: null, // настройки партии из config: {number: {key, value, per_game}, choice: {…}}
    planLoading: false,
    planError: null,
    statsOff: new Set(), // темы, которые сняли в статистике; новые темы выделены сразу
    limits: null, // {question_text, answer}: сколько символов самое большее
    imp: { result: null, stale: false, busy: false, status: null, onlyProblems: false }, // загрузка из JSON
  };

  // ---------------------------------------------------------------- каркас

  const tabQ = h('button', { class: 'tab', role: 'tab', onclick: () => setTab('questions') });
  const tabT = h('button', { class: 'tab', role: 'tab', onclick: () => setTab('topics') });
  const tabI = h('button', { class: 'tab', role: 'tab', onclick: () => setTab('import') }, 'Загрузка из JSON');
  const tabS = h('button', { class: 'tab', role: 'tab', onclick: () => setTab('stats') }, 'Статистика');
  const body = h('div', { class: 'editor-body' });
  fill(root,
    h('section', { class: 'editor' },
      h('div', { class: 'editor-head' },
        h('h1', {}, 'Редактор вопросов'),
        h('div', { class: 'tabs', role: 'tablist' }, tabQ, tabT, tabI, tabS)),
      body));

  // вкладка «Вопросы» строится один раз: поле поиска не теряет фокус при обновлении списка
  const search = h('input', {
    type: 'search', class: 'input', placeholder: 'Поиск по тексту и ответам', 'aria-label': 'Поиск',
    oninput: (e) => { st.filter.q = e.target.value; renderItems(); },
  });
  const topicFilter = h('select', {
    class: 'input', 'aria-label': 'Фильтр по теме и подтеме',
    onchange: (e) => { st.filter.topic = e.target.value; renderItems(); },
  });
  const kindFilter = h('select', {
    class: 'input', 'aria-label': 'Фильтр по типу',
    onchange: (e) => { st.filter.kind = e.target.value; renderItems(); },
  }, h('option', { value: '' }, 'Любой тип'), KINDS.map((k) => h('option', { value: k.code }, k.label)));
  const counter = h('div', { class: 'muted small' });
  const items = h('ul', { class: 'qitems' });
  const card = h('section', {
    class: 'qcard', 'aria-label': 'Карточка вопроса',
    onkeydown: (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && st.form) {
        e.preventDefault();
        save(false);
      }
    },
  });
  const qpane = h('div', { class: 'qpane' },
    h('aside', { class: 'qlist' },
      h('div', { class: 'qlist-tools' },
        h('div', { class: 'qlist-add' },
          h('button', { class: 'btn primary', onclick: () => openNew() }, '+ Новый вопрос'),
          h('button', { class: 'btn', onclick: () => setTab('import'), title: 'Загрузить сразу много вопросов из JSON-файла' }, 'Загрузить из JSON')),
        search,
        h('div', { class: 'filters' }, topicFilter, kindFilter),
        counter),
      items),
    card);

  load();

  async function load() {
    fill(body, h('div', { class: 'loading' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Загружаем вопросы…'));
    try {
      const d = await api('GET', '/api/editor');
      st.difficulties = d.difficulties;
      st.topics = d.topics;
      st.subtopics = d.subtopics;
      st.questions = d.questions.map(normalize);
      st.limits = d.limits || null;
      st.prev = st.questions[0] || null;
    } catch (e) {
      fill(body,
        h('div', { class: 'panel narrow center' },
          h('p', {}, e.message),
          h('button', { class: 'btn primary', onclick: load }, 'Повторить')));
      return;
    }
    renderTabs();
    renderBody();
  }

  function setTab(tab) {
    st.tab = tab;
    if (tab === 'stats') loadPlan(); // настройки могли поменять в базе: берём свежие
    renderTabs();
    renderBody();
  }

  function renderTabs() {
    fill(tabQ, 'Вопросы ', h('span', { class: 'tab-count' }, st.questions.length));
    fill(tabT, 'Темы ', h('span', { class: 'tab-count' }, st.topics.length));
    tabQ.setAttribute('aria-selected', String(st.tab === 'questions'));
    tabT.setAttribute('aria-selected', String(st.tab === 'topics'));
    tabI.setAttribute('aria-selected', String(st.tab === 'import'));
    tabS.setAttribute('aria-selected', String(st.tab === 'stats'));
  }

  function renderBody() {
    if (st.tab === 'questions') {
      fill(body, qpane);
      renderTopicFilter();
      renderItems();
      renderCard();
    } else if (st.tab === 'topics') {
      fill(body, renderTopicsTab());
    } else if (st.tab === 'import') {
      fill(body, importPane());
      runImportCheck(); // темы и вопросы могли поменяться
    } else {
      renderStats();
    }
  }

  // ---------------------------------------------------------------- данные

  function normalize(q) {
    return { ...q, topic_ids: sortIds(q.topic_ids || []), subtopic_ids: sortIds(q.subtopic_ids || []) };
  }

  function sortIds(ids) {
    return [...new Set(ids.map(Number))].sort((a, b) => a - b);
  }

  function topicById(id) {
    return st.topics.find((t) => t.id === id);
  }

  function subtopicById(id) {
    return st.subtopics.find((s) => s.id === id);
  }

  function subtopicsOf(topicId) {
    return st.subtopics.filter((s) => s.topic_id === topicId);
  }

  // темы вопроса с его подтемами: ['IT (Сети, Основы)', 'HR']
  function topicLabels(q) {
    return q.topic_ids.map((id) => topicById(id)).filter(Boolean).map((t) => topicLabel(t.name,
      subtopicsOf(t.id).filter((s) => q.subtopic_ids.includes(s.id)).map((s) => s.name)));
  }

  function topicLabel(name, subtopics) {
    return subtopics.length ? `${name} (${subtopics.join(', ')})` : name;
  }

  function difficultyName(id) {
    const d = st.difficulties.find((x) => x.id === id);
    return d ? d.name : '—';
  }

  function recountTopics() {
    for (const t of st.topics) {
      t.question_count = st.questions.filter((q) => q.topic_ids.includes(t.id)).length;
    }
    for (const s of st.subtopics) {
      s.question_count = st.questions.filter((q) => q.subtopic_ids.includes(s.id)).length;
    }
  }

  // добавить в список тем (или подтем) новую либо заменить сохранённую
  function upsert(list, x) {
    const i = list.findIndex((y) => y.id === x.id);
    if (i >= 0) list[i] = x;
    else list.push(x);
    list.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }

  function short(s, n = 60) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  }

  // ---------------------------------------------------------------- список вопросов

  function renderTopicFilter() {
    const keep = st.filter.topic;
    fill(topicFilter,
      h('option', { value: '' }, 'Все темы'),
      h('option', { value: 'none' }, 'Без темы'),
      st.topics.map((t) => [
        h('option', { value: String(t.id) }, t.name),
        subtopicsOf(t.id).map((s) => h('option', { value: `s${s.id}` }, `\u00a0\u00a0– ${s.name}`)),
      ]));
    const ok = [...topicFilter.options].some((o) => o.value === keep); // тему могли удалить
    st.filter.topic = ok ? keep : '';
    topicFilter.value = st.filter.topic;
  }

  function norm(s) {
    return String(s ?? '').toLowerCase().replaceAll('ё', 'е');
  }

  function matches(q) {
    const f = st.filter;
    if (f.kind && q.kind !== f.kind) return false;
    if (f.topic === 'none') {
      if (q.topic_ids.length > 0) return false;
    } else if (f.topic.startsWith('s')) {
      if (!q.subtopic_ids.includes(Number(f.topic.slice(1)))) return false;
    } else if (f.topic && !q.topic_ids.includes(Number(f.topic))) return false;
    const needle = norm(f.q.trim());
    if (needle) {
      const hay = norm([q.text, q.correct_answer, q.wrong_answer_1, q.wrong_answer_2, q.wrong_answer_3, q.answer].join(' '));
      if (!hay.includes(needle)) return false;
    }
    return true;
  }

  function renderItems() {
    const total = st.questions.length;
    const list = st.questions.filter(matches);
    counter.textContent = !total ? ''
      : list.length === total ? `${total} ${plural(total, 'вопрос', 'вопроса', 'вопросов')}`
        : `Найдено ${list.length} из ${total}`;
    if (!total) {
      fill(items, h('li', { class: 'empty' }, 'Вопросов пока нет. Создайте первый!'));
    } else if (!list.length) {
      fill(items, h('li', { class: 'empty' }, 'Ничего не найдено'));
    } else {
      fill(items, ...list.map(itemEl));
    }
  }

  function itemEl(q) {
    const selected = st.selected === q.id;
    const names = topicLabels(q);
    return h('li', {},
      h('button', {
        class: 'qitem' + (selected ? ' selected' : '') + (q.is_active ? '' : ' inactive'),
        'aria-current': selected ? 'true' : null,
        onclick: () => openQuestion(q.id),
      },
      h('span', { class: 'qitem-text' }, q.text),
      h('span', { class: 'qitem-meta' },
        h('span', { class: `tag ${q.kind}` }, KINDS.find((k) => k.code === q.kind)?.short),
        h('span', { class: 'tag' }, difficultyName(q.difficulty_id)),
        q.is_active ? null : h('span', { class: 'tag off' }, 'выключен'),
        h('span', { class: 'qitem-topics' + (names.length ? '' : ' none') }, names.length ? names.join(', ') : 'без темы'))));
  }

  // ---------------------------------------------------------------- открыть вопрос

  function isDirty() {
    return !!(st.form && st.saved && JSON.stringify(st.form) !== JSON.stringify(st.saved));
  }

  function canLeave() {
    return !isDirty() || confirm('Есть несохранённые изменения. Уйти без сохранения?');
  }

  function fromQuestion(q) {
    const s = (v) => (v == null ? '' : String(v));
    return {
      id: q.id,
      kind: q.kind,
      text: q.text,
      difficulty_id: q.difficulty_id,
      topic_ids: [...q.topic_ids],
      subtopic_ids: [...q.subtopic_ids],
      explanation: q.explanation || '',
      is_active: q.is_active,
      correct_answer: s(q.correct_answer),
      wrong_answer_1: s(q.wrong_answer_1),
      wrong_answer_2: s(q.wrong_answer_2),
      wrong_answer_3: s(q.wrong_answer_3),
      answer: s(q.answer),
      min_value: s(q.min_value),
      max_value: s(q.max_value),
    };
  }

  function blankForm(topicIds, subtopicIds) {
    return {
      id: null, kind: 'choice', text: '', difficulty_id: null,
      topic_ids: [...topicIds], subtopic_ids: [...subtopicIds],
      explanation: '', is_active: true,
      correct_answer: '', wrong_answer_1: '', wrong_answer_2: '', wrong_answer_3: '',
      answer: '', min_value: '', max_value: '',
    };
  }

  function openQuestion(id) {
    if (st.selected === id) {
      showCard(true);
      return;
    }
    if (!canLeave()) return;
    const q = st.questions.find((x) => x.id === id);
    st.selected = id;
    st.form = fromQuestion(q);
    st.saved = fromQuestion(q);
    st.prev = q;
    st.prefilled = false;
    st.cardStatus = null;
    renderItems();
    renderCard();
    showCard(true);
  }

  function openNew({ force = false } = {}) {
    if (!force && !canLeave()) return;
    const topics = st.prev ? st.prev.topic_ids.filter((id) => topicById(id)) : [];
    const subtopics = st.prev ? st.prev.subtopic_ids.filter((id) => topics.includes(subtopicById(id)?.topic_id)) : [];
    st.selected = 'new';
    st.form = blankForm(topics, subtopics);
    st.saved = blankForm(topics, subtopics);
    st.prefilled = topics.length > 0;
    st.cardStatus = null;
    renderItems();
    renderCard();
    showCard(true);
    card.querySelector('textarea')?.focus({ preventScroll: true });
  }

  // На телефоне список и карточка показываются по очереди. На большом экране только
  // следим, чтобы начало новой карточки не осталось выше края окна
  function showCard(on) {
    qpane.classList.toggle('show-card', on);
    if (matchMedia('(max-width: 900px)').matches) {
      if (on) window.scrollTo(0, 0);
      else items.querySelector('.selected')?.scrollIntoView({ block: 'center' });
    } else if (on) {
      const top = card.getBoundingClientRect().top;
      if (top < 0) window.scrollBy(0, top - 80);
    }
  }

  // ---------------------------------------------------------------- карточка

  let dirtyBadge, revertBtn, statusBox, actionButtons, aiButton, subtopicsField;

  function renderCard() {
    aiButton = null;
    if (st.selected == null) {
      fill(card,
        h('div', { class: 'card-empty' },
          statusEl(st.cardStatus),
          h('p', { class: 'muted' }, st.questions.length
            ? 'Выберите вопрос в списке или создайте новый'
            : 'Здесь появится карточка вопроса'),
          h('button', { class: 'btn primary', onclick: () => openNew() }, '+ Новый вопрос')));
      return;
    }
    const f = st.form;
    const isNew = f.id == null;
    const q = isNew ? null : st.questions.find((x) => x.id === f.id);
    const used = q ? q.answers_count : 0;

    const onText = (key) => (e) => { f[key] = e.target.value; changed(); };

    dirtyBadge = h('span', { class: 'badge warn', hidden: !isDirty() }, 'Не сохранено');
    statusBox = h('div', { class: 'status-box', 'aria-live': 'polite' }, statusEl(st.cardStatus));

    const head = h('div', { class: 'card-head' },
      h('button', { class: 'btn link back', onclick: () => showCard(false) }, '← К списку'),
      h('div', { class: 'card-title' },
        h('h2', {}, isNew ? 'Новый вопрос' : `Вопрос № ${f.id}`),
        dirtyBadge),
      q ? h('div', { class: 'muted small' },
        `Создан ${new Date(q.created_at).toLocaleDateString('ru-RU')}`,
        used ? ` · ответов в партиях: ${used}` : '') : null);

    const kind = h('fieldset', { class: 'field' },
      h('legend', {}, 'Тип вопроса'),
      h('div', { class: 'segmented' },
        KINDS.map((k) => h('label', {},
          h('input', {
            type: 'radio', name: 'kind', value: k.code, checked: f.kind === k.code, disabled: !isNew,
            onchange: () => { f.kind = k.code; changed(); renderCard(); },
          }),
          h('span', {}, k.label)))),
      isNew ? null : h('div', { class: 'hint' }, 'Тип сохранённого вопроса менять нельзя'));

    const text = h('label', { class: 'field' },
      h('span', { class: 'label' }, 'Текст вопроса'),
      limited(h('textarea', { class: 'input', rows: 3, value: f.text, oninput: onText('text') }), st.limits?.question_text));

    if (f.kind === 'choice') {
      aiButton = h('button', {
        type: 'button', class: 'btn ai-generate', onclick: generateWrongAnswers,
        title: 'Нужны текст вопроса и правильный ответ',
      }, AI_BUTTON_TEXT);
    }

    const answers = f.kind === 'choice'
      ? h('div', { class: 'field answers' },
        h('label', { class: 'field tight' },
          h('span', { class: 'label' }, 'Правильный ответ'),
          limited(h('input', { class: 'input correct', value: f.correct_answer, oninput: onText('correct_answer') }), st.limits?.answer)),
        h('div', { class: 'wrong-head' },
          h('div', { class: 'label' }, 'Неверные ответы'),
          aiButton),
        h('div', { class: 'wrongs' },
          [1, 2, 3].map((i) => limited(h('input', {
            class: 'input wrong', value: f[`wrong_answer_${i}`], placeholder: `Неверный ответ ${i}`,
            'aria-label': `Неверный ответ ${i}`, oninput: onText(`wrong_answer_${i}`),
          }), st.limits?.answer))),
        h('div', { class: 'hint' }, 'В игре варианты перемешиваются',
          st.limits ? ` · каждый вариант — не длиннее ${st.limits.answer} символов` : ''))
      : h('div', { class: 'field' },
        h('div', { class: 'numbers' },
          h('label', {},
            h('span', { class: 'label' }, 'Правильный ответ'),
            h('input', { class: 'input correct', inputmode: 'decimal', value: f.answer, oninput: onText('answer') })),
          h('label', {},
            h('span', { class: 'label' }, 'Минимум'),
            h('input', { class: 'input', inputmode: 'decimal', value: f.min_value, placeholder: 'необязательно', oninput: onText('min_value') })),
          h('label', {},
            h('span', { class: 'label' }, 'Максимум'),
            h('input', { class: 'input', inputmode: 'decimal', value: f.max_value, placeholder: 'необязательно', oninput: onText('max_value') }))),
        h('div', { class: 'hint' }, 'Побеждает самый близкий ответ. Минимум и максимум — разумные пределы, в которых имеет смысл гадать'));

    const difficulty = h('fieldset', { class: 'field' },
      h('legend', {}, 'Сложность'),
      h('div', { class: 'segmented' },
        st.difficulties.map((d) => h('label', {},
          h('input', {
            type: 'radio', name: 'difficulty', value: String(d.id), checked: f.difficulty_id === d.id,
            onchange: () => { f.difficulty_id = d.id; changed(); },
          }),
          h('span', {}, d.name)))));

    const topics = h('fieldset', { class: 'field' },
      h('legend', {}, 'Темы ', h('span', { class: 'muted' }, '· можно несколько')),
      st.topics.length
        ? h('div', { class: 'chips' }, st.topics.map((t) => topicChip(t)))
        : h('div', { class: 'hint' }, 'Тем пока нет — добавьте первую'),
      st.prefilled && isNew && st.prev
        ? h('div', { class: 'hint accent' },
          `Темы${st.prev.subtopic_ids.length ? ' и подтемы' : ''} взяты из предыдущего вопроса: «${short(st.prev.text)}»`)
        : null,
      topicAdder());

    subtopicsField = h('fieldset', { class: 'field' });
    renderSubtopics();

    const explanation = h('label', { class: 'field' },
      h('span', { class: 'label' }, 'Пояснение к ответу ', h('span', { class: 'muted' }, '· необязательно')),
      h('textarea', { class: 'input', rows: 2, value: f.explanation, placeholder: 'Почему ответ именно такой: для обучения', oninput: onText('explanation') }));

    const active = h('label', { class: 'check field' },
      h('input', { type: 'checkbox', checked: f.is_active, onchange: (e) => { f.is_active = e.target.checked; changed(); } }),
      h('span', {}, 'Активен — вопрос попадается в игре'));

    revertBtn = isNew ? null : h('button', { class: 'btn ghost', disabled: !isDirty(), onclick: revert }, 'Отменить изменения');
    const del = isNew ? null : h('button', {
      class: 'btn danger', disabled: used > 0, onclick: removeQuestion,
      title: used > 0 ? 'На вопрос уже отвечали в партиях — его можно только выключить' : null,
    }, 'Удалить');
    actionButtons = [
      h('button', { class: 'btn primary', onclick: () => save(false) }, 'Сохранить'),
      h('button', { class: 'btn', onclick: () => save(true) }, 'Сохранить и создать следующий'),
    ];
    const actions = h('div', { class: 'card-actions' },
      actionButtons, revertBtn, h('span', { class: 'spacer' }), del);
    const usedHint = used > 0
      ? h('div', { class: 'hint' }, 'На вопрос уже отвечали в партиях, поэтому удалить его нельзя. Чтобы он больше не попадался, снимите «Активен».')
      : null;

    fill(card, head, kind, text, answers, difficulty, topics, subtopicsField, explanation, active, actions, usedHint, statusBox);
    setBusy(st.busy);
  }

  // Поле с пределом длины: рядом счётчик «сколько / предел», он и поле краснеют, когда
  // текст длиннее. Считается, как в базе: без пробелов по краям, символы Юникода
  let limitSeq = 0;
  function limited(input, max) {
    if (!max) return input;
    const area = input.tagName === 'TEXTAREA';
    // счётчик — описание поля, а не часть его названия (поле обёрнуто в <label>)
    const count = h('span', { class: 'limit-count', id: `limit-${++limitSeq}`, 'aria-hidden': 'true' });
    input.setAttribute('aria-describedby', count.id);
    const sync = () => {
      const n = charCount(input.value.trim());
      const over = n > max;
      count.textContent = `${n} / ${max}`;
      count.title = over ? `Длиннее ${max} символов: сократите на ${n - max}` : `Не длиннее ${max} символов`;
      count.classList.toggle('over', over);
      count.classList.toggle('near', !over && n > max * 0.85);
      input.classList.toggle('over', over);
      input.setAttribute('aria-invalid', String(over));
    };
    input.addEventListener('input', sync);
    sync();
    return h('span', { class: 'limited' + (area ? ' area' : '') }, input, count);
  }

  function topicChip(t) {
    const f = st.form;
    const chip = h('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(f.topic_ids.includes(t.id)),
      onclick: () => {
        const on = !f.topic_ids.includes(t.id);
        f.topic_ids = on ? sortIds([...f.topic_ids, t.id]) : f.topic_ids.filter((id) => id !== t.id);
        // без темы нет и её подтем
        if (!on) f.subtopic_ids = f.subtopic_ids.filter((id) => subtopicById(id)?.topic_id !== t.id);
        chip.setAttribute('aria-pressed', String(on));
        renderSubtopics();
        changed();
      },
    }, h('span', { class: 'chip-mark', 'aria-hidden': 'true' }), t.name);
    return chip;
  }

  // Подтемы выбранных тем, по группе на тему. Пока не выбрана ни одна тема, поля нет
  function renderSubtopics() {
    const topics = st.topics.filter((t) => st.form.topic_ids.includes(t.id));
    subtopicsField.hidden = !topics.length;
    fill(subtopicsField,
      h('legend', {}, 'Подтемы ', h('span', { class: 'muted' }, '· необязательно, можно несколько')),
      topics.map(subtopicGroup));
  }

  function subtopicGroup(t) {
    return h('div', { class: 'subtopic-group', role: 'group', 'aria-label': `Подтемы темы «${t.name}»` },
      h('span', { class: 'subtopic-topic' }, t.name),
      h('div', { class: 'chips' }, subtopicsOf(t.id).map(subtopicChip), subtopicAdder(t)));
  }

  function subtopicChip(s) {
    const f = st.form;
    const chip = h('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(f.subtopic_ids.includes(s.id)), title: s.description,
      onclick: () => {
        const on = !f.subtopic_ids.includes(s.id);
        f.subtopic_ids = on ? sortIds([...f.subtopic_ids, s.id]) : f.subtopic_ids.filter((id) => id !== s.id);
        chip.setAttribute('aria-pressed', String(on));
        changed();
      },
    }, h('span', { class: 'chip-mark', 'aria-hidden': 'true' }), s.name);
    return chip;
  }

  // «+ подтема»: по нажатию открывает поле, создаёт подтему и сразу отмечает её у вопроса
  function subtopicAdder(t) {
    const f = st.form;
    const label = `Новая подтема темы «${t.name}»`;
    const open = h('button', {
      type: 'button', class: 'chip add', 'data-add-subtopic': t.id, 'aria-label': label,
      onclick: () => { open.hidden = true; box.hidden = false; input.focus(); },
    }, '+ подтема');
    const input = h('input', {
      class: 'input', placeholder: 'Новая подтема', 'aria-label': label, maxlength: 200,
      oninput: () => fill(error),
      onkeydown: (e) => {
        if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          add();
        } else if (e.key === 'Escape') {
          close();
        }
      },
    });
    const btn = h('button', { type: 'button', class: 'btn', onclick: add }, 'Добавить');
    const box = h('div', { class: 'chip-add', hidden: true }, input, btn,
      h('button', { type: 'button', class: 'btn ghost', onclick: close }, 'Отмена'));
    const error = h('div', { class: 'status-box', 'aria-live': 'polite' }); // рядом с полем: низ карточки может быть не виден

    function close() {
      input.value = '';
      fill(error);
      box.hidden = true;
      open.hidden = false;
      open.focus();
    }

    async function add() {
      if (btn.disabled) return;
      if (!input.value.trim()) {
        input.focus();
        return;
      }
      btn.disabled = true;
      try {
        const s = await api('POST', '/api/editor/subtopics', { topic_id: t.id, name: input.value });
        upsert(st.subtopics, s);
        renderTopicFilter();
        if (st.form !== f) return; // пока создавали, открыли другой вопрос
        if (f.topic_ids.includes(t.id)) f.subtopic_ids = sortIds([...f.subtopic_ids, s.id]);
        renderSubtopics();
        changed();
        subtopicsField.querySelector(`[data-add-subtopic="${t.id}"]`)?.focus();
      } catch (e) {
        btn.disabled = false;
        fill(error, statusEl({ type: 'error', text: e.message }));
      }
    }

    return [open, box, error];
  }

  // «+ тема» прямо из карточки: создаёт тему и сразу отмечает её у вопроса
  function topicAdder() {
    const input = h('input', { class: 'input', placeholder: 'Новая тема', 'aria-label': 'Название новой темы', maxlength: 200 });
    const btn = h('button', { type: 'button', class: 'btn', onclick: add }, 'Добавить тему');
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        add();
      }
    });
    async function add() {
      if (!input.value.trim()) {
        input.focus();
        return;
      }
      btn.disabled = true;
      try {
        const t = await api('POST', '/api/editor/topics', { name: input.value });
        upsert(st.topics, t);
        st.form.topic_ids = sortIds([...st.form.topic_ids, t.id]);
        st.cardStatus = null;
        renderTabs();
        renderTopicFilter();
        renderCard();
      } catch (e) {
        btn.disabled = false;
        setCardStatus('error', e.message);
      }
    }
    return h('div', { class: 'chip-add' }, input, btn);
  }

  function changed() {
    if (dirtyBadge) dirtyBadge.hidden = !isDirty();
    if (revertBtn) revertBtn.disabled = !isDirty() || st.busy;
    syncAIButton();
    if (st.cardStatus && st.cardStatus.type === 'ok') setCardStatus(null);
  }

  function canGenerateWrongAnswers() {
    return !!(st.form && st.form.kind === 'choice'
      && st.form.text.trim() && st.form.correct_answer.trim());
  }

  function syncAIButton() {
    if (!aiButton) return;
    aiButton.disabled = st.busy || st.aiBusy || !canGenerateWrongAnswers();
    aiButton.textContent = st.aiBusy ? 'ИИ придумывает ответы…' : AI_BUTTON_TEXT;
    aiButton.setAttribute('aria-busy', String(st.aiBusy));
  }

  async function generateWrongAnswers() {
    if (!canGenerateWrongAnswers() || st.busy || st.aiBusy) return;
    const form = st.form;
    const question = form.text.trim();
    const correctAnswer = form.correct_answer.trim();
    const unchanged = () => st.form === form && form.text.trim() === question
      && form.correct_answer.trim() === correctAnswer;

    st.aiBusy = true;
    setBusy(true);
    setCardStatus(null);
    try {
      const d = await api('POST', '/api/editor/generate-wrong-answers', {
        text: question,
        correct_answer: correctAnswer,
      });
      if (!d || !Array.isArray(d.answers) || d.answers.length !== 3
        || d.answers.some((a) => typeof a !== 'string' || !a.trim())) {
        throw new Error('ИИ вернул неожиданный ответ. Попробуйте ещё раз');
      }
      if (!unchanged()) return;
      for (let i = 0; i < 3; i++) form[`wrong_answer_${i + 1}`] = d.answers[i].trim();
      renderCard();
      const max = st.limits?.answer;
      const long = max ? d.answers.filter((a) => charCount(a.trim()) > max).length : 0;
      setCardStatus('ok', 'Неверные ответы добавлены. Проверьте их перед сохранением'
        + (long ? `. ${long > 1 ? 'Некоторые длиннее' : 'Один длиннее'} ${max} символов — сократите` : ''));
    } catch (e) {
      if (unchanged()) setCardStatus('error', e.message);
    } finally {
      st.aiBusy = false;
      setBusy(false);
    }
  }

  function statusEl(s) {
    if (!s) return null;
    return h('div', { class: `status ${s.type}`, role: s.type === 'error' ? 'alert' : 'status' }, s.text);
  }

  function setCardStatus(type, text) {
    st.cardStatus = type ? { type, text } : null;
    if (statusBox) fill(statusBox, statusEl(st.cardStatus));
  }

  function setBusy(on) {
    st.busy = on;
    for (const b of actionButtons || []) b.disabled = on;
    card.classList.toggle('busy', on);
    syncAIButton();
  }

  function revert() {
    st.form = JSON.parse(JSON.stringify(st.saved));
    st.cardStatus = null;
    renderCard();
  }

  // ---------------------------------------------------------------- сохранить и удалить

  function parseNumber(s, label) {
    const t = String(s).replace(/\s/g, '').replace(',', '.');
    if (t === '') return null;
    const n = Number(t);
    if (!Number.isFinite(n)) throw new Error(`В поле «${label}» должно быть число`);
    return n;
  }

  // Длиннее предела не сохраняем: та же проверка есть в базе, здесь — чтобы сказать сразу
  function checkLength(label, s, max) {
    const n = charCount(s);
    if (max && n > max) throw new Error(`${label} длиннее ${max} символов: сейчас ${n}. Сократите его`);
  }

  function payload(f) {
    const p = {
      id: f.id, kind: f.kind, text: f.text.trim(), difficulty_id: f.difficulty_id,
      topic_ids: f.topic_ids, subtopic_ids: f.subtopic_ids,
      explanation: f.explanation.trim() || null, is_active: f.is_active,
    };
    checkLength('Текст вопроса', p.text, st.limits?.question_text);
    if (f.kind === 'choice') {
      Object.assign(p, {
        correct_answer: f.correct_answer.trim(), wrong_answer_1: f.wrong_answer_1.trim(),
        wrong_answer_2: f.wrong_answer_2.trim(), wrong_answer_3: f.wrong_answer_3.trim(),
      });
      checkLength('Правильный ответ', p.correct_answer, st.limits?.answer);
      for (const i of [1, 2, 3]) checkLength(`Неверный ответ ${i}`, p[`wrong_answer_${i}`], st.limits?.answer);
    } else {
      p.answer = parseNumber(f.answer, 'Правильный ответ');
      p.min_value = parseNumber(f.min_value, 'Минимум');
      p.max_value = parseNumber(f.max_value, 'Максимум');
    }
    return p;
  }

  async function save(next) {
    if (st.busy || !st.form) return;
    let p;
    try {
      p = payload(st.form);
    } catch (e) {
      setCardStatus('error', e.message);
      return;
    }
    setCardStatus(null);
    setBusy(true);
    try {
      const q = normalize(await api('POST', '/api/editor/questions', p));
      const i = st.questions.findIndex((x) => x.id === q.id);
      if (i >= 0) st.questions[i] = q;
      else st.questions.unshift(q);
      recountTopics();
      st.prev = q;
      setBusy(false);
      if (next) {
        openNew({ force: true });
        setCardStatus('ok', `Вопрос № ${q.id} сохранён. Можно вводить следующий`);
      } else {
        st.selected = q.id;
        st.form = fromQuestion(q);
        st.saved = fromQuestion(q);
        st.prefilled = false;
        st.cardStatus = { type: 'ok', text: 'Сохранено' };
        renderCard();
      }
      renderItems();
      renderTabs();
    } catch (e) {
      setBusy(false);
      setCardStatus('error', e.message);
    }
  }

  async function removeQuestion() {
    const f = st.form;
    if (!confirm(`Удалить вопрос «${short(f.text, 80)}»? Это нельзя отменить.`)) return;
    setBusy(true);
    try {
      await api('DELETE', `/api/editor/questions/${f.id}`);
      st.questions = st.questions.filter((x) => x.id !== f.id);
      if (st.prev && st.prev.id === f.id) st.prev = null;
      recountTopics();
      st.selected = null;
      st.form = null;
      st.saved = null;
      st.cardStatus = { type: 'ok', text: 'Вопрос удалён' };
      setBusy(false);
      showCard(false);
      renderItems();
      renderCard();
      renderTabs();
    } catch (e) {
      setBusy(false);
      setCardStatus('error', e.message);
    }
  }

  // ---------------------------------------------------------------- вкладка «Темы»

  function renderTopicsTab() {
    const name = h('input', { class: 'input', placeholder: 'Название новой темы', 'aria-label': 'Название новой темы', maxlength: 200 });
    const desc = h('input', { class: 'input', placeholder: 'Описание (необязательно)', 'aria-label': 'Описание новой темы' });
    const addBtn = h('button', { class: 'btn primary', type: 'submit' }, 'Добавить тему');
    const status = h('div', { class: 'status-box', 'aria-live': 'polite' }, statusEl(st.topicsStatus));
    const say = (type, text) => {
      st.topicsStatus = type ? { type, text } : null;
      fill(status, statusEl(st.topicsStatus));
    };

    const form = h('form', {
      class: 'topic-add',
      onsubmit: async (e) => {
        e.preventDefault();
        if (!name.value.trim()) {
          name.focus();
          return;
        }
        addBtn.disabled = true;
        try {
          const t = await api('POST', '/api/editor/topics', { name: name.value, description: desc.value || null });
          upsert(st.topics, t);
          st.topicsStatus = { type: 'ok', text: `Тема «${t.name}» добавлена` };
          renderTabs();
          renderBody();
        } catch (err) {
          addBtn.disabled = false;
          say('error', err.message);
        }
      },
    }, name, desc, addBtn);

    const rows = st.topics.map((t) => topicRow(t, say));
    return h('div', { class: 'panel topics' },
      h('p', { class: 'muted' }, 'Темы помогают подбирать вопросы для партий. У вопроса может быть несколько тем. ',
        'Тему можно разбить на подтемы: указывать их у вопроса необязательно.'),
      form,
      status,
      h('ul', { class: 'topic-rows' }, rows.length ? rows : h('li', { class: 'empty' }, 'Тем пока нет')));
  }

  function topicRow(t, say) {
    return h('li', { class: 'topic-row' },
      nameRow(t, {
        of: 'темы',
        say,
        async save(fields) {
          const saved = await api('POST', '/api/editor/topics', { id: t.id, ...fields });
          upsert(st.topics, saved);
          st.topicsStatus = { type: 'ok', text: `Тема «${saved.name}» сохранена` };
          renderBody();
        },
        question() {
          const n = t.question_count;
          const subs = subtopicsOf(t.id).length;
          return `Удалить тему «${t.name}»?`
            + (subs ? ` Вместе с ней ${plural(subs, 'удалится', 'удалятся', 'удалятся')} ${subs} ${plural(subs, 'подтема', 'подтемы', 'подтем')}.` : '')
            + (n ? ` Она отвяжется от ${n} ${plural(n, 'вопроса', 'вопросов', 'вопросов')}, сами вопросы останутся.` : '');
        },
        async remove() {
          await api('DELETE', `/api/editor/topics/${t.id}`);
          removeTopicLocally(t.id);
          st.topicsStatus = { type: 'ok', text: `Тема «${t.name}» удалена` };
          renderTabs();
          renderBody();
        },
      }),
      subtopicsPanel(t));
  }

  // Части строки, общие у темы и подтемы: название и описание, сколько вопросов,
  // «Сохранить» и «Удалить». save({name, description}) и remove() сами обновляют страницу;
  // если они не удались, строка показывает ошибку через say
  function nameRow(x, { of, say, save, question, remove }) {
    const name = h('input', { class: 'input', value: x.name, 'aria-label': `Название ${of}`, maxlength: 200, oninput: edited });
    const desc = h('input', { class: 'input', value: x.description || '', placeholder: 'Описание', 'aria-label': `Описание ${of}`, oninput: edited });
    const saveBtn = h('button', { class: 'btn', disabled: true, onclick: submit }, 'Сохранить');
    const delBtn = h('button', { class: 'btn danger ghost', onclick: del }, 'Удалить');
    for (const input of [name, desc]) {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !saveBtn.disabled) submit();
      });
    }

    function edited() {
      saveBtn.disabled = name.value === x.name && desc.value === (x.description || '');
    }

    async function submit() {
      saveBtn.disabled = true;
      try {
        await save({ name: name.value, description: desc.value || null });
      } catch (e) {
        edited();
        say('error', e.message);
      }
    }

    async function del() {
      if (!confirm(question())) return;
      delBtn.disabled = true;
      try {
        await remove();
      } catch (e) {
        delBtn.disabled = false;
        say('error', e.message);
      }
    }

    return [
      h('div', { class: 'topic-fields' }, name, desc),
      h('span', { class: 'muted small topic-count' }, `${x.question_count} ${plural(x.question_count, 'вопрос', 'вопроса', 'вопросов')}`),
      saveBtn,
      delBtn,
    ];
  }

  // Подтемы темы: раскрываются под её строкой. Обновляются отдельно от остальной вкладки,
  // чтобы не пропали несохранённые правки в других строках
  function subtopicsPanel(t) {
    const panel = h('div', { class: 'subtopics', id: `subtopics-${t.id}`, hidden: !st.openTopics.has(t.id) });
    const toggle = h('button', {
      type: 'button', class: 'btn link subtopics-toggle', 'aria-controls': panel.id,
      onclick: () => {
        if (st.openTopics.has(t.id)) st.openTopics.delete(t.id);
        else st.openTopics.add(t.id);
        render();
      },
    });

    // status: {type, text} — что показать под списком
    function render(status = null) {
      const subs = subtopicsOf(t.id);
      const open = st.openTopics.has(t.id);
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      fill(toggle, h('span', { class: 'arrow', 'aria-hidden': 'true' }, open ? '▾' : '▸'),
        subs.length ? `Подтемы: ${subs.length}` : 'Добавить подтемы');

      const statusBox = h('div', { class: 'status-box', 'aria-live': 'polite' }, statusEl(status));
      const say = (type, text) => fill(statusBox, statusEl({ type, text }));
      fill(panel,
        subs.length ? h('ul', { class: 'topic-rows' }, subs.map((s) => subtopicRow(s, say, render))) : null,
        addForm(say),
        statusBox);
    }

    function addForm(say) {
      const name = h('input', { class: 'input', placeholder: 'Название новой подтемы', 'aria-label': `Название новой подтемы темы «${t.name}»`, maxlength: 200 });
      const desc = h('input', { class: 'input', placeholder: 'Описание (необязательно)', 'aria-label': 'Описание новой подтемы' });
      const btn = h('button', { class: 'btn', type: 'submit' }, 'Добавить подтему');
      return h('form', {
        class: 'topic-add',
        onsubmit: async (e) => {
          e.preventDefault();
          if (!name.value.trim()) {
            name.focus();
            return;
          }
          btn.disabled = true;
          try {
            const s = await api('POST', '/api/editor/subtopics', { topic_id: t.id, name: name.value, description: desc.value || null });
            upsert(st.subtopics, s);
            render({ type: 'ok', text: `Подтема «${s.name}» добавлена` });
            panel.querySelector('.topic-add input').focus(); // можно сразу вводить следующую
          } catch (err) {
            btn.disabled = false;
            say('error', err.message);
          }
        },
      }, name, desc, btn);
    }

    render();
    return [toggle, panel];
  }

  function subtopicRow(s, say, render) {
    return h('li', { class: 'topic-row' },
      nameRow(s, {
        of: 'подтемы',
        say,
        async save(fields) {
          const saved = await api('POST', '/api/editor/subtopics', { id: s.id, ...fields });
          upsert(st.subtopics, saved);
          render({ type: 'ok', text: `Подтема «${saved.name}» сохранена` });
        },
        question() {
          const n = s.question_count;
          return `Удалить подтему «${s.name}»?`
            + (n ? ` Она отвяжется от ${n} ${plural(n, 'вопроса', 'вопросов', 'вопросов')}, сами вопросы и их темы останутся.` : '');
        },
        async remove() {
          await api('DELETE', `/api/editor/subtopics/${s.id}`);
          removeSubtopicsLocally(new Set([s.id]));
          render({ type: 'ok', text: `Подтема «${s.name}» удалена` });
        },
      }));
  }

  // тема удалена в базе: убираем её отовсюду на странице
  function removeTopicLocally(id) {
    const drop = (ids) => ids.filter((x) => x !== id);
    st.topics = st.topics.filter((t) => t.id !== id);
    for (const q of st.questions) q.topic_ids = drop(q.topic_ids);
    if (st.form) st.form.topic_ids = drop(st.form.topic_ids);
    if (st.saved) st.saved.topic_ids = drop(st.saved.topic_ids);
    if (st.filter.topic === String(id)) st.filter.topic = '';
    st.statsOff.delete(id);
    st.openTopics.delete(id);
    removeSubtopicsLocally(new Set(subtopicsOf(id).map((s) => s.id))); // база удалила и их
  }

  // фильтр по удалённой подтеме сбросит renderTopicFilter
  function removeSubtopicsLocally(ids) {
    const drop = (list) => list.filter((x) => !ids.has(x));
    st.subtopics = st.subtopics.filter((s) => !ids.has(s.id));
    for (const x of [...st.questions, st.form, st.saved]) {
      if (x) x.subtopic_ids = drop(x.subtopic_ids);
    }
  }

  // ---------------------------------------------------------------- вкладка «Загрузка из JSON»
  //
  // 1. Выбрать тему, подтему и размер партии, скопировать промпт вместе со схемой.
  // 2. Выбрать файл или вставить JSON: страница сразу проверяет каждый вопрос.
  // 3. Загрузить годные. Вопросы, текст которых уже есть в базе или выше в файле,
  //    пропускаются, поэтому исправленный файл можно загрузить целиком ещё раз.
  // Вкладка строится один раз: вставленный текст не пропадает при переходах между вкладками.

  const IMPORT_SUMMARY = { ok: 'к загрузке', exists: 'уже есть в базе', repeat: 'повторяются в файле', error: 'с ошибками' };
  const IMPORT_STATUS = { ok: 'к загрузке', exists: 'уже есть в базе', repeat: 'повтор в файле', error: 'ошибка' };
  const IMPORT_FILE_MAX = 8 << 20; // больше сервер всё равно не примет

  let impPane = null;
  let impSource, impFileName, impSummary, impActions, impLoadBtn, impStatusBox, impList;
  let impTopic, impSubtopic, impCount, impPlan, impCopy, impPreview, impPrompt, impCopyStatus, impDownload;
  let impWarnings;
  let impTimer = null;

  function importPane() {
    if (impPane) {
      refreshPromptTopics();
      return impPane;
    }

    impTopic = h('select', { class: 'input', onchange: refreshPromptSubtopics });
    impSubtopic = h('select', { class: 'input', onchange: renderPrompt });
    impCount = h('input', {
      class: 'input', type: 'number', inputmode: 'numeric', min: PROMPT_STEP, max: PROMPT_MAX,
      step: PROMPT_STEP, value: PROMPT_STEP, required: true, oninput: renderPrompt,
    });
    const field = (label, input) => h('label', { class: 'field' }, h('span', { class: 'label' }, label), input);
    const fields = h('div', { class: 'prompt-fields' },
      field('Тема', impTopic), field('Подтема', impSubtopic), field('Вопросов каждого типа', impCount));
    impPlan = h('div', { class: 'prompt-plan', 'aria-live': 'polite' });
    impCopy = h('button', { class: 'btn primary', onclick: copyPrompt }, 'Копировать промпт');
    impCopyStatus = h('span', { class: 'small', role: 'status' });
    impPrompt = h('textarea', {
      class: 'input import-source', rows: 10, readonly: true, spellcheck: 'false', 'aria-label': 'Промпт с JSON-схемой',
    });
    impPreview = h('details', { class: 'prompt-preview' }, h('summary', {}, 'Посмотреть промпт и JSON-схему'), impPrompt);
    impDownload = h('button', { class: 'btn link', onclick: downloadSchema }, 'Скачать общую JSON-схему');

    const fileInput = h('input', {
      type: 'file', accept: '.json,application/json,text/plain', hidden: true,
      onchange: (e) => {
        readImportFile(e.target.files[0]);
        e.target.value = ''; // тот же файл можно выбрать ещё раз
      },
    });
    impFileName = h('span', { class: 'muted small import-file' });
    impSource = h('textarea', {
      class: 'input import-source', rows: 10, spellcheck: 'false', 'aria-label': 'JSON с вопросами',
      placeholder: '{\n  "questions": [\n    { "kind": "choice", "text": "…", … }\n  ]\n}',
      oninput: () => {
        impFileName.textContent = '';
        st.imp.status = null;
        st.imp.stale = true; // пока не проверили, загружать нечего
        clearTimeout(impTimer);
        impTimer = setTimeout(runImportCheck, 300);
        renderImportState();
      },
    });
    const hasFiles = (e) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    const drop = h('div', {
      class: 'import-drop',
      ondragover: (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        drop.classList.add('drag');
      },
      ondragleave: () => drop.classList.remove('drag'),
      ondrop: (e) => {
        drop.classList.remove('drag');
        if (!hasFiles(e)) return;
        e.preventDefault();
        readImportFile(e.dataTransfer.files[0]);
      },
    },
    h('div', { class: 'import-actions' },
      h('button', { class: 'btn', onclick: () => fileInput.click() }, 'Выбрать файл…'),
      fileInput, impFileName,
      h('span', { class: 'muted small' }, 'или перетащите его сюда'), h('span', { class: 'spacer' }), impDownload),
    impSource);

    impSummary = h('div', { class: 'import-summary-box' });
    impWarnings = h('div', { class: 'prompt-warnings', role: 'status', hidden: true });
    impLoadBtn = h('button', { class: 'btn primary', onclick: uploadImport }, 'Загрузить');
    impActions = h('div', { class: 'import-actions' },
      impLoadBtn,
      h('button', { class: 'btn ghost', onclick: clearImport }, 'Очистить'));
    impStatusBox = h('div', { class: 'status-box', 'aria-live': 'polite' });
    impList = h('div', {});

    const step = (no, title, ...content) => h('section', { class: 'import-step' },
      h('h2', {}, h('span', { class: 'step-no', 'aria-hidden': 'true' }, no), title), content);

    impPane = h('div', { class: 'panel import' },
      step('1', 'Подготовьте промпт для чата', fields, impPlan,
        h('div', { class: 'import-actions' }, impCopy, impCopyStatus), impPreview),
      step('2', 'Вставьте ответ чата в формате JSON или выберите файл', drop),
      step('3', 'Проверьте и загрузите', impSummary, impWarnings, impActions, impStatusBox, impList));
    refreshPromptTopics();
    return impPane;
  }

  function refreshSelect(select, items, placeholder) {
    const selected = select.value;
    fill(select, h('option', { value: '' }, placeholder),
      items.map((item) => h('option', { value: item.id }, item.name)));
    select.disabled = !items.length;
    if (items.some((item) => String(item.id) === selected)) select.value = selected;
  }

  function refreshPromptTopics() {
    impDownload.disabled = !st.topics.length || !st.limits;
    refreshSelect(impTopic, st.topics, st.topics.length ? 'Выберите тему' : 'Нет тем');
    refreshPromptSubtopics();
  }

  function refreshPromptSubtopics() {
    const subs = subtopicsOf(Number(impTopic.value));
    refreshSelect(impSubtopic, subs, impTopic.value && !subs.length ? 'Нет подтем' : 'Выберите подтему');
    renderPrompt();
  }

  function promptOptions() {
    return {
      topic: topicById(Number(impTopic.value)), subtopic: subtopicById(Number(impSubtopic.value)),
      n: impCount.valueAsNumber, difficulties: st.difficulties, limits: st.limits,
    };
  }

  function renderPrompt() {
    const options = promptOptions();
    const { n, topic } = options;
    const counts = promptCounts(n);
    impPrompt.value = buildImportPrompt(options);
    impCopy.disabled = impPreview.hidden = !impPrompt.value;
    impCopyStatus.textContent = '';
    impCount.setAttribute('aria-invalid', String(!counts));
    let warning = '';
    if (!st.topics.length || (topic && impSubtopic.disabled)) warning = 'Добавьте тему и подтему на вкладке «Темы».';
    else if (!st.limits || st.difficulties.length < 2) warning = 'Для промпта нужны пределы длины и два уровня сложности.';
    else if (!counts) warning = `Введите число от ${PROMPT_STEP} до ${PROMPT_MAX} с шагом ${PROMPT_STEP} для точного соотношения 70/30.`;
    fill(impPlan, warning ? h('span', { class: 'hint accent' }, warning) : [
      h('strong', {}, `Всего ${counts.total} вопросов`),
      h('span', {}, `С вариантами — ${n} (простых — ${counts.easy}, сложных — ${counts.hard})`),
      h('span', {}, `С числом — ${n} (любая сложность)`),
    ]);
    renderPromptWarnings();
  }

  function renderPromptWarnings() {
    const items = st.imp.result?.items;
    const warnings = items && impPrompt.value ? promptWarnings(items, promptOptions()) : [];
    impWarnings.hidden = !warnings.length;
    fill(impWarnings, h('strong', {}, 'Есть отличия от промпта. '), warnings.join(' '),
      ' Проверьте перед загрузкой. Редактор сохранит значения из JSON.');
  }

  function schemaText() {
    const schema = buildImportSchema({ topics: st.topics, subtopics: st.subtopics, difficulties: st.difficulties, limits: st.limits });
    return JSON.stringify(schema, null, 2) + '\n';
  }

  function downloadSchema() {
    const url = URL.createObjectURL(new Blob([schemaText()], { type: 'application/json' }));
    const a = h('a', { href: url, download: SCHEMA_FILE_NAME, hidden: true });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async function copyPrompt() {
    const text = impPrompt.value;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      if (text === impPrompt.value) impCopyStatus.textContent = 'Скопировано. Вставьте промпт в чат.';
    } catch {
      if (text !== impPrompt.value) return;
      impPreview.open = true;
      impPrompt.focus();
      impPrompt.select();
      impCopyStatus.textContent = 'Браузер запретил копирование. Скопируйте выделенный текст вручную.';
    }
  }

  async function readImportFile(file) {
    if (!file) return;
    if (file.size > IMPORT_FILE_MAX) {
      st.imp.status = { type: 'error', text: `Файл «${file.name}» слишком большой. Разделите его на части` };
      renderImportState();
      return;
    }
    let text;
    try {
      text = await file.text();
    } catch {
      st.imp.status = { type: 'error', text: `Не удалось прочитать файл «${file.name}»` };
      renderImportState();
      return;
    }
    impSource.value = text;
    impFileName.textContent = file.name;
    st.imp.status = null;
    runImportCheck();
  }

  function runImportCheck() {
    clearTimeout(impTimer);
    if (!impSource) return;
    st.imp.stale = false;
    st.imp.result = checkImport(impSource.value, {
      topics: st.topics, subtopics: st.subtopics, difficulties: st.difficulties,
      limits: st.limits || {}, questions: st.questions,
    });
    renderImportPreview();
    renderImportState();
  }

  function renderImportPreview() {
    const r = st.imp.result;
    renderPromptWarnings();
    impActions.hidden = !r || !!r.empty || !!r.error;
    if (!r || r.empty) {
      fill(impSummary, h('p', { class: 'muted' }, 'Здесь появится проверка файла: какие вопросы готовы к загрузке, какие уже есть и где ошибки.'));
      fill(impList);
      return;
    }
    if (r.error) {
      fill(impSummary, h('div', { class: 'status error', role: 'alert' }, r.error));
      fill(impList);
      return;
    }
    const c = r.counts;
    const problems = c.total - c.ok;
    const only = st.imp.onlyProblems && problems > 0;
    fill(impSummary,
      h('div', { class: 'import-summary' },
        h('strong', {}, `В файле ${fmt(c.total)} ${plural(c.total, 'вопрос', 'вопроса', 'вопросов')}:`),
        ['ok', 'exists', 'repeat', 'error'].filter((k) => k === 'ok' || c[k])
          .map((k) => h('span', { class: `badge imp-${k}` }, `${IMPORT_SUMMARY[k]}: ${fmt(c[k])}`))),
      c.exists || c.repeat
        ? h('p', { class: 'hint' }, 'Вопросы, которые уже есть в базе или повторяются в файле, пропускаются. Сравнивается текст вопроса без учёта регистра и лишних пробелов.')
        : null,
      c.error
        ? h('p', { class: 'hint' }, 'Вопросы с ошибками не загрузятся. Исправьте их здесь или в файле и проверьте снова: уже загруженные вопросы пропустятся как повторы.')
        : null,
      problems
        ? h('label', { class: 'check small' },
          h('input', {
            type: 'checkbox', checked: st.imp.onlyProblems,
            onchange: (e) => { st.imp.onlyProblems = e.target.checked; renderImportPreview(); },
          }),
          h('span', {}, 'Показывать только вопросы, которые не загрузятся'))
        : null);
    const shown = only ? r.items.filter((it) => it.status !== 'ok') : r.items;
    fill(impList, h('ul', { class: 'import-items' }, shown.map(importItemEl)));
  }

  function importItemEl(it) {
    const kind = KINDS.find((k) => k.code === it.kind);
    const note = it.status === 'exists' ? `Такой вопрос уже есть: № ${it.sameAs}`
      : it.status === 'repeat' ? `Повторяет вопрос № ${it.sameAs} из этого файла` : null;
    const answers = [];
    if (it.correct != null) {
      answers.push(h('span', { class: 'ans correct', title: 'Правильный ответ' },
        typeof it.correct === 'number' ? fmt(it.correct) : it.correct));
    }
    for (const w of it.wrong) answers.push(h('span', { class: 'ans', title: 'Неверный ответ' }, w));
    if (it.range) {
      answers.push(h('span', { class: 'muted' },
        `от ${it.range.min != null ? fmt(it.range.min) : '…'} до ${it.range.max != null ? fmt(it.range.max) : '…'}`));
    }
    return h('li', { class: `import-item ${it.status}` },
      h('div', { class: 'import-item-head' },
        h('span', { class: 'import-no' }, `№ ${it.no}`),
        kind ? h('span', { class: `tag ${kind.code}` }, kind.short) : null,
        it.difficulty ? h('span', { class: 'tag' }, it.difficulty.name) : null,
        it.payload && !it.payload.is_active ? h('span', { class: 'tag off' }, 'выключен') : null,
        h('span', { class: 'spacer' }),
        h('span', { class: `badge imp-${it.status}` }, IMPORT_STATUS[it.status])),
      h('div', { class: 'import-item-text' + (it.text ? '' : ' muted') }, it.text || 'Без текста'),
      answers.length ? h('div', { class: 'import-item-answers' }, answers) : null,
      it.topics.length
        ? h('div', { class: 'muted small' }, `Темы: ${it.topics.map((t) => topicLabel(t.name, t.subtopics)).join(', ')}`)
        : null,
      note ? h('div', { class: 'muted small' }, note) : null,
      it.status === 'error' ? h('ul', { class: 'import-errors' }, it.errors.map((e) => h('li', {}, e))) : null);
  }

  function renderImportState() {
    if (!impLoadBtn) return;
    const n = st.imp.result?.counts?.ok || 0;
    impLoadBtn.textContent = st.imp.busy ? 'Загружаем…'
      : n ? `Загрузить ${fmt(n)} ${plural(n, 'вопрос', 'вопроса', 'вопросов')}` : 'Загружать нечего';
    impLoadBtn.disabled = st.imp.busy || st.imp.stale || !n;
    impLoadBtn.setAttribute('aria-busy', String(st.imp.busy));
    impSource.readOnly = st.imp.busy;
    fill(impStatusBox, statusEl(st.imp.status));
  }

  function clearImport() {
    impSource.value = '';
    impFileName.textContent = '';
    st.imp.status = null;
    st.imp.onlyProblems = false;
    runImportCheck();
    impSource.focus();
  }

  async function uploadImport() {
    const ready = st.imp.result?.items?.filter((it) => it.status === 'ok') || [];
    if (!ready.length || st.imp.busy || st.imp.stale) return;
    st.imp.busy = true;
    st.imp.status = null;
    renderImportState();
    try {
      const d = await api('POST', '/api/editor/questions/import', {
        questions: ready.map((it) => ({ ...it.payload, no: it.no })),
      });
      const added = (d.questions || []).map(normalize);
      st.questions = [...added, ...st.questions].sort((a, b) => b.id - a.id);
      recountTopics();
      renderTabs();
      const n = added.length;
      st.imp.status = {
        type: 'ok',
        text: `${plural(n, 'Загружен', 'Загружено', 'Загружено')} ${fmt(n)} ${plural(n, 'вопрос', 'вопроса', 'вопросов')}. Они уже в списке на вкладке «Вопросы»`,
      };
    } catch (e) {
      st.imp.status = { type: 'error', text: e.message };
    } finally {
      st.imp.busy = false;
    }
    runImportCheck(); // загруженные теперь «уже есть в базе»
  }

  // ---------------------------------------------------------------- вкладка «Статистика»
  //
  // Всё, кроме настроек партии, считается здесь же по списку вопросов, поэтому цифры сразу
  // учитывают сохранённые правки. Учитываются только активные вопросы. Вопрос с несколькими
  // темами входит в каждую из них, а в итоговые строки — один раз.

  async function loadPlan() {
    if (st.planLoading) return;
    st.planLoading = true;
    st.planError = null;
    try {
      st.plan = await api('GET', '/api/editor/game-plan');
    } catch (e) {
      st.planError = e.message;
    } finally {
      st.planLoading = false;
    }
    if (st.tab === 'stats') renderStats();
  }

  // перерисовать вкладку, не потеряв фокус на флажке темы
  function renderStats() {
    const focus = document.activeElement?.dataset?.statsFocus;
    fill(body, statsTab());
    if (focus) body.querySelector(`[data-stats-focus="${focus}"]`)?.focus();
  }

  // {total, number: {total, by: Map(id сложности → сколько)}, choice: {…}}
  function countQuestions(qs) {
    const out = { total: 0 };
    for (const k of STAT_KINDS) out[k.code] = { total: 0, by: new Map() };
    for (const q of qs) {
      const c = out[q.kind];
      if (!c) continue;
      c.total++;
      c.by.set(q.difficulty_id, (c.by.get(q.difficulty_id) || 0) + 1);
      out.total++;
    }
    return out;
  }

  // На сколько партий хватит вопросов: для каждого вида — сколько их есть, делённое на
  // сколько уходит на партию (с округлением вниз); итог — наименьшее из этого. Вид, которого
  // по настройкам в партии 0, партии не ограничивает.
  function estimateGames(counts) {
    const parts = STAT_KINDS.map((k) => {
      const per = st.plan?.[k.code]?.per_game ?? null;
      const have = counts[k.code].total;
      return { kind: k, have, per, games: per > 0 ? Math.floor(have / per) : null };
    });
    const used = parts.filter((p) => p.per > 0);
    const games = st.plan && used.length && parts.every((p) => p.per != null)
      ? Math.min(...used.map((p) => p.games)) : null;
    for (const p of parts) p.limits = games != null && used.length > 1 && p.games === games;
    return { parts, games };
  }

  function fmt(n) {
    return Number(n).toLocaleString('ru-RU');
  }

  function statsTab() {
    const active = st.questions.filter((q) => q.is_active);
    const inactive = st.questions.length - active.length;
    const selected = st.topics.filter((t) => !st.statsOff.has(t.id));
    const selectedIds = new Set(selected.map((t) => t.id));
    const inSelected = countQuestions(active.filter((q) => q.topic_ids.some((id) => selectedIds.has(id))));
    const noTopic = active.filter((q) => !q.topic_ids.length);

    const planProblem = st.planError && !st.planLoading
      ? h('div', { class: 'status error stats-error', role: 'alert' },
        h('span', {}, `Не удалось загрузить настройки партии: ${st.planError}`),
        h('button', { class: 'btn', onclick: loadPlan }, 'Повторить'))
      : null;

    const tiles = h('div', { class: 'stat-tiles' },
      gamesTile(estimateGames(inSelected), selected.length),
      planTile('number', 'Вопросов с числом в партии, не больше'),
      planTile('choice', 'Вопросов с вариантами в партии, не больше'));

    const all = h('input', {
      type: 'checkbox', 'data-stats-focus': 'all',
      checked: st.topics.length > 0 && selected.length === st.topics.length,
      disabled: !st.topics.length,
      onchange: (e) => {
        if (e.target.checked) st.statsOff.clear();
        else for (const t of st.topics) st.statsOff.add(t.id);
        renderStats();
      },
    });
    all.indeterminate = selected.length > 0 && selected.length < st.topics.length;

    const diffs = st.difficulties;
    const head = h('thead', {},
      h('tr', {},
        h('th', { rowspan: 2, class: 'name' },
          h('label', { class: 'check' }, all, h('span', {}, 'Тема'))),
        STAT_KINDS.map((k) => h('th', { colspan: diffs.length + 1, class: 'grp sep' },
          h('span', { class: `tag ${k.code}` }, k.label))),
        h('th', { rowspan: 2, class: 'sep' }, 'Всего')),
      h('tr', {},
        STAT_KINDS.map(() => [
          diffs.map((d, i) => h('th', { class: i ? null : 'sep' }, d.name)),
          h('th', {}, 'Всего'),
        ])));

    const rows = st.topics.map((t) => {
      const on = !st.statsOff.has(t.id);
      const box = h('input', {
        type: 'checkbox', checked: on, 'data-stats-focus': `topic-${t.id}`,
        onchange: (e) => {
          if (e.target.checked) st.statsOff.delete(t.id);
          else st.statsOff.add(t.id);
          renderStats();
        },
      });
      return statsRow(h('label', { class: 'check' }, box, h('span', {}, t.name)),
        countQuestions(active.filter((q) => q.topic_ids.includes(t.id))), on ? '' : 'off');
    });
    if (noTopic.length) {
      rows.push(statsRow(
        h('span', { class: 'no-topic', title: 'У этих вопросов нет темы, поэтому в расчёт партий они не входят' }, 'Без темы'),
        countQuestions(noTopic), 'off'));
    }
    if (!rows.length) {
      rows.push(h('tr', {}, h('td', { class: 'empty', colspan: 2 + 2 * (diffs.length + 1) }, 'Тем пока нет')));
    }

    const foot = h('tfoot', {},
      statsRow(h('span', {}, 'В выделенных темах', h('span', { class: 'muted small' }, ' · без повторов')), inSelected, ''),
      statsRow(h('span', {}, 'Все активные вопросы'), countQuestions(active), ''));

    const notes = [
      'Вопрос с несколькими темами считается в каждой своей теме, а в итоговых строках — один раз.',
      noTopic.length ? '«Без темы» — вопросы без единой темы: в расчёт партий они не входят.' : null,
      inactive ? `Выключенные вопросы не учитываются: их ${fmt(inactive)}.` : null,
    ].filter(Boolean).join(' ');

    return h('div', { class: 'stats' },
      planProblem,
      tiles,
      h('section', { class: 'panel stats-panel', 'aria-labelledby': 'stats-table-title' },
        h('div', { class: 'stats-head' },
          h('h2', { id: 'stats-table-title' }, 'Активные вопросы по темам'),
          h('span', { class: 'muted small' }, `В расчёте партий ${fmt(selected.length)} из ${fmt(st.topics.length)} ${plural(st.topics.length, 'темы', 'тем', 'тем')}`)),
        h('div', { class: 'table-wrap' },
          h('table', { class: 'stats-table', 'aria-labelledby': 'stats-table-title' }, head, h('tbody', {}, rows), foot)),
        h('p', { class: 'hint' }, notes)));
  }

  function statsRow(name, c, cls) {
    const num = (n, extra) => h('td', { class: [n ? '' : 'zero', extra].filter(Boolean).join(' ') || null }, fmt(n));
    return h('tr', { class: cls || null },
      h('th', { scope: 'row', class: 'name' }, name),
      STAT_KINDS.map((k) => [
        st.difficulties.map((d, i) => num(c[k.code].by.get(d.id) || 0, i ? '' : 'sep')),
        num(c[k.code].total, 'kind-total'),
      ]),
      num(c.total, 'total sep'));
  }

  function gamesTile({ parts, games }, selectedCount) {
    let note = null;
    if (!st.topics.length) note = 'Тем пока нет';
    else if (!selectedCount) note = 'Не выделено ни одной темы — отметьте темы в таблице ниже';
    else if (!st.plan) note = st.planLoading ? 'Загружаем настройки партии…' : 'Нет настроек партии';
    else if (parts.every((p) => p.per === 0)) note = 'По настройкам в партии нет вопросов';
    else if (games == null) note = 'Задайте в config, сколько вопросов каждого вида в партии';
    else note = `Вопросы из ${fmt(selectedCount)} ${plural(selectedCount, 'выделенной темы', 'выделенных тем', 'выделенных тем')}, без повторов`;

    const value = games == null
      ? h('div', { class: 'stat-value' }, st.planLoading && !st.plan ? '…' : '—')
      : h('div', { class: 'stat-value' }, fmt(games), h('span', { class: 'stat-unit' }, plural(games, 'партия', 'партии', 'партий')));

    return h('div', { class: 'stat-tile hero' },
      h('div', { class: 'stat-label' }, 'Активных вопросов хватит на'),
      value,
      h('div', { class: 'stat-note' }, note),
      h('ul', { class: 'stat-parts' }, parts.map((p) => h('li', {},
        h('span', { class: `tag ${p.kind.code}` }, p.kind.short),
        h('span', {}, `${fmt(p.have)} ${plural(p.have, 'активный', 'активных', 'активных')}`,
          p.per > 0 ? ` ÷ ${fmt(p.per)} в партии = ${fmt(p.games)}`
            : p.per === 0 ? ' · в партии не используются'
              : st.plan ? ' · нет настройки' : ''),
        p.limits ? h('span', { class: 'badge limit' }, 'ограничивает') : null))));
  }

  function planTile(kind, label) {
    const p = st.plan?.[kind];
    let value = st.planLoading ? '…' : '—';
    let note = null;
    if (p && p.per_game != null) {
      value = fmt(p.per_game);
    } else if (p) {
      note = p.value == null ? 'Нет записи в config' : `В config записано «${short(p.value, 30)}», а нужно целое число`;
    }
    return h('div', { class: 'stat-tile' },
      h('div', { class: 'stat-label' }, label),
      h('div', { class: 'stat-value' }, value),
      note ? h('div', { class: 'stat-note warn' }, note) : null,
      p ? h('code', { class: 'stat-key', title: 'Ключ в таблице config' }, p.key) : null);
  }

  return { canLeave, isDirty };
}
