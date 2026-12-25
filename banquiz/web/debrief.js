import { h, fill } from './dom.js';
import { showCourse } from './course.js';

const rounds = [
  { id: 'R1.1', name: 'Ad-hoc вопрос', topics: [1, 2, 3] },
  { id: 'R1.2', name: 'Ad-hoc хаддл', topics: [1, 7] },
  { id: 'R2', name: 'Приоритет экспертизы', topics: [2, 3, 4, 5] },
  { id: 'R3', name: 'Скрытый профиль', topics: [6, 7, 8, 11] },
  { id: 'R4', name: 'Узкое горлышко', topics: [2, 4, 5, 9, 10] },
  { id: 'R5', name: 'Оркестрация', topics: [5, 6, 8, 9, 10] },
  { id: 'R6', name: 'Сигнал и шум', topics: [5, 6, 7, 11] },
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
  const close = () => el.close();
  const el = h('dialog', { class: 'win-frame win-dialog debrief', 'aria-labelledby': title.id },
    h('header', { class: 'win-bar' },
      h('img', { src: 'debrief-plane.png', alt: '', width: 22, height: 22 }), title,
      h('button', { type: 'button', class: 'win-close', 'aria-label': 'Закрыть', onclick: close }, '×')),
    body,
    h('footer', { class: 'db-footer' }, hint,
      h('button', { type: 'button', onclick: close }, 'Закрыть')));

  let observer, player;
  function reset() {
    player?.close();
    player = null;
    observer?.disconnect();
    hint.textContent = '';
    fill(body);
  }
  el.addEventListener('close', () => { if (!el.open) reset(); });

  async function show(game) {
    reset();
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
    const map = renderGraph(graph, icon, courses || {}, (id, name, slides) => {
      player = showCourse(el, icon, id, name, slides);
    });
    hint.textContent = !courses ? 'Не удалось загрузить список презентаций.' :
      map.querySelector('.db-course') ? 'Выберите раунд, чтобы выделить связи. Темы со значком ▶ открывают презентацию.' :
        'Выберите раунд или тему, чтобы выделить связи.';
    fill(body, map);
    body.scrollTop = 0;
    observer = new ResizeObserver(() => drawEdges(map));
    observer.observe(map);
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
    h('h2', {}, 'Проваленные раунды'), h('h2', {}, 'Темы для обучения'),
    h('div', { class: 'db-rounds' }, sources.map(r =>
      node(r.id, r.topics.map(t => `T${t}`), r.name))),
    h('div', { class: 'db-groups' }, groups.map(group =>
      h('section', { class: `db-group db-${group.key}` }, h('h3', {}, group.title),
        group.topics.map(([id, name]) => topic(id, name, group.key))))));
}

function drawEdges(map) {
  const svg = map.querySelector('svg.db-lines');
  const origin = map.getBoundingClientRect();
  const boxes = new Map([...map.querySelectorAll('.db-node')].map(node => [node.dataset.id, node.getBoundingClientRect()]));
  for (const path of svg.children) {
    const a = boxes.get(path.dataset.from), b = boxes.get(path.dataset.to);
    const x = a.right - origin.left, y = a.top + a.height / 2 - origin.top;
    const end = b.left - origin.left - 1, top = b.top + b.height / 2 - origin.top;
    const bend = (end - x) * 0.46;
    path.setAttribute('d', `M${x} ${y} C${x + bend} ${y} ${end - bend} ${top} ${end - 3} ${top} m-4 -3 l4 3 -4 3`);
  }
}
