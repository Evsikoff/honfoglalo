import { h, fill } from './dom.js';
import { showCourse } from './course.js';
import { playSfx } from './sounds.js';
import { memoryTitle } from './memory.js';
import { wellsTitle } from './wells.js';
import { swarmTitle } from './swarm.js';
import { orchTitle } from './orch.js';
import { chaosTitle } from './chaos.js';

const rounds = [
  { id: 'R1.1', name: 'Ad-hoc · Вопрос', failure: 'Неверный ответ на первый вопрос', topics: [1, 2, 3] },
  { id: 'R1.2', name: 'Ad-hoc · Сбор команды', failure: 'Не собрались полным составом за 24 часа', topics: [1, 7] },
  { id: 'R2', name: memoryTitle, failure: 'Хотя бы один участник ошибся', topics: [2, 3, 4, 5] },
  { id: 'R3', name: wellsTitle, failure: 'У ответившего не было верного варианта', topics: [6, 7, 8, 11] },
  { id: 'R4', name: swarmTitle, failure: 'Есть ошибка в ответах на четыре вопроса', topics: [2, 4, 5, 9, 10] },
  { id: 'R5', name: orchTitle, failure: 'Ошибка хотя бы в одном наборе ответов', topics: [5, 6, 8, 9, 10] },
  { id: 'R6', name: chaosTitle, failure: 'Ответы не совпали или есть ошибка', topics: [5, 6, 7, 11] },
];

const clusters = [
  { key: 'people', title: 'Люди и доверие', topics: [
    [1, 'Референтная власть и хаддл'],
    [2, 'Трансактивная память'],
    [3, 'Приоритет экспертизы'],
    [4, 'Психологическая безопасность'],
  ] },
  { key: 'comm', title: 'Информация и коммуникация', topics: [
    [5, 'Замкнутый контур'],
    [6, 'Общий контекст / Силосы'],
    [7, 'Протокол эфира'],
    [11, 'Фильтрация шума'],
  ] },
  { key: 'exec', title: 'Процесс и исполнение', topics: [
    [8, 'Децентрализованное исполнение'],
    [9, 'Узкое горлышко и Роение'],
    [10, 'Quick Wins и Парковка'],
  ] },
];

const topicsByCode = new Map(clusters.flatMap(group => group.topics.map(([id, name]) =>
  [`T${id}`, { name, group: group.key }])));

export function courseCatalog(courses) {
  return Object.entries(courses)
    .sort(([a], [b]) => Number(a.slice(1)) - Number(b.slice(1)))
    .map(([code, slides]) => ({ code, name: topicsByCode.get(code)?.name ?? 'Курс', slides }));
}

export function fullDebriefGraph() {
  return { sources: rounds, groups: clusters };
}

export function debriefGraph(history) {
  const failed = new Set(history.filter(x => x.success === false).map(x => x.round === 1 ? 'R1.1' : `R${x.round}`));
  if (history.some(x => x.round === 1 && x.gather_failed)) failed.add('R1.2');
  const sources = rounds.filter(r => failed.has(r.id));
  const ids = new Set(sources.flatMap(r => r.topics));
  const groups = clusters.map(c => ({ ...c, topics: c.topics.filter(([id]) => ids.has(id)) }))
    .filter(c => c.topics.length);
  return { sources, groups };
}

export function debriefDialog(icon, api) {
  const title = h('b', { id: 'debrief-title' });
  const body = h('div', { class: 'db-body' });
  const hint = h('span', { class: 'db-hint' });
  const toggle = h('button', { type: 'button', hidden: true });
  const close = () => el.close();
  const el = h('dialog', { class: 'win-frame win-dialog debrief', 'aria-labelledby': title.id },
    h('header', { class: 'win-bar' },
      h('img', { src: 'debrief-plane.png', alt: '', width: 22, height: 22 }), title,
      h('button', { type: 'button', class: 'win-close', 'aria-label': 'Закрыть', onclick: close }, '×')),
    body,
    h('footer', { class: 'db-footer' }, hint, toggle,
      h('button', { type: 'button', onclick: close }, 'Закрыть')));

  let observer, player;
  function reset() {
    player?.close();
    player = null;
    observer?.disconnect();
    toggle.hidden = true;
    toggle.onclick = null;
    hint.textContent = '';
    fill(body);
  }
  el.addEventListener('close', () => { if (!el.open) reset(); });

  async function show(game) {
    reset();
    playSfx('debrief-open.mp3');
    title.textContent = `Разбор полётов — ${game.team_name}`;
    const status = h('p', { class: 'db-status', role: 'status' }, 'Загружаем результаты…');
    fill(body, status);
    if (!el.open) el.showModal();
    // В каталоге есть только общий признак ошибки. Загружаем историю по запросу.
    let history, courses;
    try {
      [history, courses] = await Promise.all([
        game.history ?? api('GET', `/api/team/games/${game.id}/history`),
        api('GET', '/api/courses').catch(() => null),
      ]);
    } catch (e) {
      fill(status, e.message, h('button', { type: 'button', onclick: () => show(game) }, 'Повторить'));
      return;
    }
    if (!el.open || !body.contains(status)) return;
    const graph = debriefGraph(history || []);
    if (!graph.sources.length) {
      status.textContent = history?.length ? 'Все сыгранные раунды пройдены.' : 'Нет данных о результатах раундов.';
      return;
    }
    function display(all) {
      observer?.disconnect();
      title.textContent = `Разбор полётов — ${all ? 'Все связи' : game.team_name}`;
      toggle.textContent = all ? 'К ошибкам команды' : 'Все связи';
      toggle.onclick = () => display(!all);
      const map = renderGraph(all ? fullDebriefGraph() : graph, icon, courses || {}, (id, name, slides) => {
        player = showCourse(el, icon, id, name, slides);
      });
      hint.textContent = !courses ? 'Не удалось загрузить список презентаций.' :
        map.querySelector('.db-course') ? 'Выберите раунд или этап, чтобы выделить связи. Нажмите на тему с ▶, чтобы открыть курс.' :
          'Выберите раунд, этап или тему, чтобы выделить связи.';
      fill(body, map);
      body.scrollTop = 0;
      observer = new ResizeObserver(() => drawEdges(map));
      observer.observe(map);
    }
    toggle.hidden = graph.sources.length === rounds.length;
    display(false);
  }
  return { el, show, destroy() { reset(); el.close(); } };
}

const svgNS = 'http://www.w3.org/2000/svg';

function renderGraph({ sources, groups }, icon, courses, openCourse) {
  const nodes = new Map();
  let selected = null;
  function highlight(id) {
    for (const [key, { node, links }] of nodes) {
      node.classList.toggle('db-muted', !!id && key !== id && !links.includes(id));
      node.classList.toggle('db-active', key === id);
      if (!courses[key]) node.setAttribute('aria-pressed', String(key === selected));
    }
    for (const path of lines.children) {
      path.classList.toggle('db-muted', !!id && path.dataset.from !== id && path.dataset.to !== id);
      path.classList.toggle('db-lit', !!id && !path.classList.contains('db-muted'));
    }
  }
  function node(id, links, name, ...prefix) {
    const slides = courses[id];
    const button = h('button', {
      class: slides ? 'db-node db-course' : 'db-node', type: 'button', 'data-id': id,
      'aria-pressed': slides ? null : 'false', 'aria-haspopup': slides ? 'dialog' : null,
      title: slides ? 'Открыть презентацию' : null,
      'aria-description': `Связи с ${links.join(', ')}`,
      onclick: () => {
        if (slides) return openCourse(id, name, slides);
        selected = selected === id ? null : id;
        if (selected) playSfx('debrief-link.mp3');
        highlight(selected);
      },
      onpointerenter: e => { if (!selected && e.pointerType === 'mouse') highlight(id); },
      onpointerleave: () => highlight(selected),
      onfocus: () => { if (!selected && button.matches(':focus-visible')) highlight(id); },
      onblur: () => highlight(selected),
    }, ...prefix, h('b', {}, id), h('span', {}, name), slides ? icon('play', 20, 'debrief-icons.svg') : null);
    nodes.set(id, { node: button, links });
    return button;
  }

  const lines = document.createElementNS(svgNS, 'svg');
  lines.setAttribute('aria-hidden', 'true');
  lines.classList.add('db-lines');
  function source({ id, name, failure, topics }) {
    const links = topics.map(t => `T${t}`);
    const refs = links.map(code => h('span', { class: `db-${topicsByCode.get(code).group}` }, code));
    return node(id, links, [name, h('small', {}, failure),
      h('span', { class: 'db-refs', 'aria-hidden': 'true' }, refs)]);
  }
  function topic(id, name, group) {
    const links = sources.filter(r => r.topics.includes(id)).map(r => r.id);
    const target = `T${id}`;
    for (const from of links) {
      const path = document.createElementNS(svgNS, 'path');
      path.dataset.from = from;
      path.dataset.to = target;
      path.classList.add(`db-${group}`);
      lines.append(path);
    }
    return node(target, links, name, icon(target, 32, 'debrief-icons.svg'));
  }

  return h('div', { class: 'db-map' },
    lines,
    h('h2', {}, 'Раунды и этапы'), h('h2', {}, 'Рекомендуемое обучение'),
    h('div', { class: 'db-rounds' }, sources.map(source)),
    h('div', { class: 'db-groups' }, groups.map(group =>
      h('section', { class: `db-group db-${group.key}` }, h('h3', {}, group.title),
        group.topics.map(([id, name]) => topic(id, name, group.key))))));
}

function drawEdges(map) {
  const svg = map.querySelector('svg.db-lines');
  const origin = map.getBoundingClientRect();
  // У каждой связи своя точка на границе карточки, в порядке соседей сверху вниз.
  const paths = [...svg.children];
  const ports = new Map();
  for (const node of map.querySelectorAll('.db-node')) {
    const id = node.dataset.id;
    const box = node.getBoundingClientRect();
    const edges = paths.filter(p => p.dataset.from === id || p.dataset.to === id);
    const step = Math.min(10, box.height / (edges.length + 1));
    const mid = box.top + box.height / 2 - origin.top;
    ports.set(id, { box, y: p => mid + (edges.indexOf(p) - (edges.length - 1) / 2) * step });
  }
  for (const path of paths) {
    const a = ports.get(path.dataset.from), b = ports.get(path.dataset.to);
    const x = a.box.right - origin.left, y = a.y(path);
    const end = b.box.left - origin.left - 1, top = b.y(path);
    const bend = (end - x) * 0.46;
    path.setAttribute('d', `M${x} ${y} C${x + bend} ${y} ${end - bend} ${top} ${end - 3} ${top} m-4 -3 l4 3 -4 3`);
  }
}
