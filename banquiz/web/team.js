// Командная игра «iTeam Lead»: лобби (#/play) и игровой экран (#/team/<id>).
// Правила и то, что видит каждый игрок, решает сервер (team.go); страница только показывает
// партию и отправляет действия. О переменах узнаёт длинным опросом: запрос с номером версии
// сервер держит, пока партия не изменится.

import { h, fill, plural } from './dom.js';
import { courseCatalog, debriefDialog } from './debrief.js';
import { showCourse } from './course.js';
import { miniGameBoard } from './mini-game-board.js';
import { awardsShortcut } from './awards.js';
import { loadLobbyCatalog } from './lobby-catalog.js';
import { createTrack, ballRadius } from './snowball.js';
import { showRules } from './rules.js';
import { mountMemory, memoryTitle } from './memory.js';
import { mountWells, wellsTitle } from './wells.js';
import { mountSwarm, swarmTitle } from './swarm.js';
import { mountOrch, orchTitle } from './orch.js';
import { mountChaos, chaosTitle } from './chaos.js';
import { mountAdHoc } from './adhoc.js';
import { mountCalibration } from './calibration.js';
import { mountReview } from './review.js';
import { mountTotals } from './totals.js';
import { doorSounds, playSfx } from './sounds.js';
import { teamVoice } from './voice.js';

let upcomingIntro = null;
function openNewGame(id, frame, audio) {
  upcomingIntro = { id, rect: frame.getBoundingClientRect(), audio };
  location.hash = `#/team/${id}`;
}

const NAME_KEY = 'banquiz.player_name';
const RULES_KEY = 'banquiz.team_rules'; // какие правила-сторис уже показаны: {id партии: [ключи]}
const LETTERS = ['А', 'Б', 'В', 'Г'];

// Правила раунда подробно показывают сторис (rules.js), здесь — название, награда и одна строка.
const ROUNDS = [
  null,
  { title: 'Позовите того, кто знает', reward: 'S', tldr: 'Один вопрос на всех — засчитается первый ответ любого из вас.' },
  { title: memoryTitle, reward: 'S + 1', tldr: 'Один вопрос — правильно должны ответить все. Кто как ответил, видно.' },
  { title: wellsTitle, reward: 'S + 2', tldr: 'У каждого кусочек вопроса — вычислите, у кого правильный вариант.' },
  { title: swarmTitle, reward: 'S × 2', tldr: 'Четыре вопроса — все отвечают на все, и без ошибок.' },
  { title: orchTitle, reward: 'S × 3', tldr: 'Вопросы у одних, варианты у других — сопоставьте.' },
  { title: chaosTitle, reward: 'S × 4', tldr: '16 вариантов вперемешку — выберите четыре правильных.' },
];
const MASS_ROUNDS = new Set([2, 4, 5, 6]);

// ------------------------------------------------------------------ помощники

// Те же четыре шага, что в teamCatalog.generalPool. На сервере история
// проверяется заново при создании партии, каталог лобби даёт предварительный счёт.
export function teamPoolCounts(cat, selected) {
  const profile = cat.questions.filter((q) => q.specialty_ids?.some((id) => selected.has(id)));
  const topics = new Set(profile.flatMap((q) => q.links.map((link) => link.topic)));
  const common = cat.questions.filter((q) => !q.specialty_ids?.length
    && q.links.every((link) => !link.subtopics?.length)
    && q.links.some((link) => topics.has(link.topic)));
  const all = [...profile, ...common];
  const count = (questions) => {
    const choice = questions.filter((q) => q.kind === 'choice').length;
    return { total: questions.length, choice, number: questions.length - choice };
  };
  const fresh = count(all.filter((q) => !q.asked));
  return fresh.choice >= cat.need.choice && fresh.number >= cat.need.number ? fresh : count(all);
}

function fmt(v, digits = 1) {
  return Number(v).toLocaleString('ru-RU', { maximumFractionDigits: digits });
}

function load(key, def) {
  try {
    const v = localStorage.getItem(key);
    return v == null ? def : JSON.parse(v);
  } catch {
    return def;
  }
}

function save(key, v) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    // хранилище недоступно: просто не запомним
  }
}

function rulesSeen(game, key) {
  return (load(RULES_KEY, {})[game] || []).includes(key);
}

function markRulesSeen(game, ...keys) {
  const all = load(RULES_KEY, {});
  const list = new Set([...(all[game] || []), ...keys]);
  delete all[game];
  all[game] = [...list]; // недавние — в конце
  const ids = Object.keys(all);
  for (const old of ids.slice(0, Math.max(0, ids.length - 30))) delete all[old];
  save(RULES_KEY, all);
}

function gameLink(id) {
  return `${location.origin}${location.pathname}#/team/${id}`;
}

// Ссылка для коллег остаётся прежней. Возврат из «Ваших игр» не является приглашением.
export function teamRoute(hash) {
  const match = /^#\/team\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})(\?resume)?$/.exec(hash);
  return match && { id: match[1], invited: !match[2] && upcomingIntro?.id !== match[1] };
}

// parseNumber понимает «1 024», «1024,5», «-3», «1e6».
function parseNumber(s) {
  const t = String(s).replace(/[\s  ]/g, '').replace(',', '.');
  if (t === '' || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

function loading(text) {
  return h('div', { class: 'loading' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), text);
}

function errorPanel(title, message, retry) {
  return h('section', { class: 'panel narrow center' },
    h('h1', {}, title),
    h('p', { class: 'muted' }, message),
    retry ? h('button', { class: 'btn primary', onclick: retry }, 'Повторить') : null,
    h('a', { class: 'btn', href: '#/play' }, 'К лобби'));
}

// confirmButton: первое нажатие спрашивает «Точно?», второе — действует.
// topicTags — темы и подтемы вопроса: «IT › Сети, Безопасность». Пусто — ничего.
function topicTags(topics) {
  if (!topics || topics.length === 0) return null;
  return h('div', { class: 'qtopics' }, topics.map((t) =>
    h('span', { class: 'qtopic' },
      h('b', {}, t.name),
      t.subtopics && t.subtopics.length ? [h('span', { class: 'qtopic-sep', 'aria-hidden': 'true' }, ' › '), t.subtopics.join(', ')] : null)));
}

function confirmButton(label, sure, onConfirm, { disabled = false, cls = 'btn primary' } = {}) {
  let timer = null;
  const btn = h('button', { class: cls, type: 'button', disabled }, label);
  btn.addEventListener('click', () => {
    if (btn.classList.contains('armed')) {
      clearTimeout(timer);
      onConfirm();
      return;
    }
    btn.classList.add('armed');
    btn.textContent = sure;
    timer = setTimeout(() => {
      btn.classList.remove('armed');
      btn.textContent = label;
    }, 5000);
  });
  return btn;
}

export function boardList(teams, empty) {
  if (!teams || teams.length === 0) return h('p', { class: 'muted' }, empty);
  const top = Math.max(1, ...teams.map((t) => t.distance));
  return h('ol', { class: 'board' }, teams.map((t) =>
    h('li', { class: t.current ? 'current' : null },
      h('span', { class: 'board-place' }, t.place),
      h('span', { class: 'board-name' }, t.team_name, t.current ? h('span', { class: 'badge you' }, 'вы') : null),
      h('span', { class: 'board-bar', 'aria-hidden': 'true' }, h('i', { style: `width:${(t.distance / top) * 100}%` })),
      h('span', { class: 'board-dist' }, `${fmt(t.distance)} м`),
      h('span', { class: 'board-meta' }, boardMeta(t)))));
}

function boardMeta(t) {
  if (t.best_distance != null) {
    return `${t.games} ${plural(t.games, 'партия', 'партии', 'партий')} · рекорд за партию — ${fmt(t.best_distance)} м`;
  }
  const games = t.games > 1 ? ` · лучшая из ${t.games} ${plural(t.games, 'игры', 'игр', 'игр')}` : '';
  if (t.finished) {
    return `${t.members} ${plural(t.members, 'человек', 'человека', 'человек')} · пройдено ${t.rounds_won} из 6${games}`;
  }
  return `играет · раунд ${t.round}${games}`;
}

// ------------------------------------------------------------------ лобби

function icon(name, size = 20, file = 'lobby-icons.svg') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `${file}#${name}`);
  svg.append(use);
  return svg;
}

function counter(id, label, min, max, value) {
  const input = h('input', { id, type: 'number', min, max, value, inputmode: 'numeric', required: true });
  // Первый клик может поставить курсор уже после focus. Повторным можно редактировать одну цифру.
  let firstClick = false;
  input.addEventListener('pointerdown', () => { firstClick = document.activeElement !== input; });
  input.addEventListener('focus', () => input.select());
  input.addEventListener('click', () => {
    if (firstClick) input.select();
    firstClick = false;
  });
  function step(delta) {
    return h('button', {
      type: 'button', 'aria-label': `${delta > 0 ? 'Увеличить' : 'Уменьшить'} — ${label}`,
      onclick: () => {
        input.stepUp(delta);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      },
    }, delta > 0 ? '+' : '−');
  }
  const minus = step(-1);
  const plus = step(1);
  function refresh() {
    minus.disabled = input.valueAsNumber <= min;
    plus.disabled = input.valueAsNumber >= max;
  }
  input.addEventListener('input', refresh);
  if (min === 0) input.addEventListener('blur', () => {
    if (input.value === '') {
      input.value = '0';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  refresh();
  return { input, el: h('div', { class: 'win-counter' }, minus, input, plus) };
}

// Заголовок захватывает указатель, даже когда мышь или палец выходит за его границы.
function movableWindow(frame, bar) {
  let x = 0, y = 0, drag = null;
  function move(pointer) {
    const r = frame.getBoundingClientRect();
    const maxX = document.documentElement.clientWidth - r.width;
    const maxY = document.documentElement.clientHeight - r.height;
    const left = pointer ? pointer.clientX - drag.left : r.left;
    const top = pointer ? pointer.clientY - drag.top : r.top;
    x = maxX > 0 ? x + Math.max(0, Math.min(left, maxX)) - r.left : 0;
    y = maxY > 0 ? y + Math.max(0, Math.min(top, maxY)) - r.top : 0;
    frame.style.translate = `${x}px ${y}px`;
  }
  bar.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0 || e.target.closest('button, a')) return;
    const r = frame.getBoundingClientRect();
    drag = { id: e.pointerId, left: e.clientX - r.left, top: e.clientY - r.top };
    bar.setPointerCapture(e.pointerId);
  });
  bar.addEventListener('pointermove', (e) => {
    if (drag?.id === e.pointerId) move(e);
  });
  bar.addEventListener('lostpointercapture', () => { drag = null; });
  // При загрузке списка игр и изменении размеров экрана окно должно оставаться доступным.
  const observer = new ResizeObserver(() => {
    if ((x || y) && frame.getClientRects().length) move();
  });
  observer.observe(frame);
  observer.observe(document.documentElement);
  return () => observer.disconnect();
}

// games отсортированы от новых к старым, last_team содержит только завершённую партию.
// В браузере сохраняем только поля формы, без секретных ссылок и остальных данных игры.
export function lobbySettings(cat, draft, fallbackName = '') {
  const recent = cat.games?.[0] ?? cat.last_team;
  const source = draft && typeof draft.team_name === 'string' && typeof draft.player_name === 'string'
    && Array.isArray(draft.specialty_ids) && draft.specialty_ids.every(Number.isSafeInteger) ? draft : recent;
  return {
    team_name: source?.team_name ?? '',
    player_name: source?.player_name ?? fallbackName,
    specialty_ids: source?.specialty_ids ?? [],
  };
}

export function mountLobby(root, { api, balance, userId }) {
  let alive = true;
  const dialog = h('dialog', { class: 'win-frame win-dialog', 'aria-labelledby': 'win-caption' });
  const debrief = debriefDialog(icon, api);
  const body = h('div', { class: 'win-body' });
  const close = h('a', { class: 'win-button win-close', href: '#/', title: 'В меню', 'aria-label': 'В меню' }, '×');
  const help = h('button', { type: 'button', title: 'Справка', 'aria-label': 'Справка', onclick: showHelp }, '?');
  const bar = h('header', { class: 'win-bar' }, icon('pc', 18), h('b', {}, 'iTeam Lead'), help, close);
  const lobby = h('section', { class: 'win-frame lobby' }, bar,
    h('div', { class: 'win-banner' },
      h('img', { src: 'iTeam_Lead-clean.png', alt: 'iTeam Lead', width: 2170, height: 725 }),
      h('p', {}, 'Тренажёр для тимлидов IT-команд')),
    body, dialog, debrief.el);
  fill(root, lobby);
  const startup = new Audio('windows-98-startup.mp3');
  const banjo = new Audio('adhoc.mp3');
  const gestures = new AbortController();
  function retryStartup() {
    gestures.abort();
    startup.play().catch(() => {}); // отказ в звуке не мешает игре
  }
  startup.play().catch((err) => {
    // При прямом входе по ссылке браузер может ждать первого действия игрока.
    if (!alive || err.name !== 'NotAllowedError') return;
    window.addEventListener('click', retryStartup, { signal: gestures.signal });
    window.addEventListener('keydown', retryStartup, { signal: gestures.signal });
  });
  const stopLobby = movableWindow(lobby, bar);
  const dialogBar = h('header', { class: 'win-bar' });
  const stopDialog = movableWindow(dialog, dialogBar);

  function popup(title, content, { gamesSummary = '', symbol = 'pc', closeLabel = 'OK' } = {}) {
    fill(dialogBar, icon(symbol, 18), h('b', { id: 'win-caption' }, title),
      h('button', { class: 'win-close', 'aria-label': 'Закрыть', onclick: () => dialog.close() }, '×'));
    dialog.classList.toggle('win-games-dialog', !!gamesSummary);
    const ok = h('button', { class: 'win-ok', onclick: () => dialog.close() }, gamesSummary ? 'Закрыть' : closeLabel);
    fill(dialog, dialogBar, content, gamesSummary
      ? h('footer', { class: 'win-games-footer' }, h('span', {}, gamesSummary), ok)
      : ok);
    dialog.showModal();
  }

  function showHelp() {
    popup('Как начать игру', h('div', { class: 'win-info' },
      h('p', {}, 'Введите название команды и своё имя.'),
      h('p', {}, 'Укажите количество людей каждой специальности, включая себя. Используйте кнопки − и + или введите числа с клавиатуры. Размер команды посчитается автоматически.'),
      h('p', {}, 'В первом раунде узнайте ответ у коллеги, выберите вариант и соберите команду по секретной ссылке. При верном ответе вас ждёт числовой вопрос на время. При ошибке команда получит 0 м и перейдёт ко второму раунду.'),
      h('p', {}, 'В раундах, где отвечают все, каждый участник сверх четырёх увеличивает пройденное расстояние на 10%.')));
  }

  async function showRanking() {
    const content = h('div', { class: 'win-info win-ranking', tabindex: 0, 'aria-live': 'polite' }, 'Загружаем рейтинг…');
    const modes = h('div', { class: 'win-ranking-modes', role: 'group', 'aria-label': 'Как считать результат' });
    popup('Рейтинг команд', h('div', {}, modes, content), { symbol: 'cup', closeLabel: 'Закрыть' });
    try {
      const { teams, totals } = await api('GET', '/api/team/leaderboard');
      if (!dialog.open || !dialog.contains(content)) return;
      function select(sum) {
        best.setAttribute('aria-pressed', String(!sum));
        total.setAttribute('aria-pressed', String(sum));
        fill(content, boardList(sum ? totals : teams, 'Пока ни одна команда не играла. Будьте первыми!'));
        content.scrollTop = 0;
      }
      const best = h('button', { type: 'button', onclick: () => select(false) }, 'Лучшая партия');
      const total = h('button', { type: 'button', onclick: () => select(true) }, 'Сумма за все партии');
      fill(modes, best, total);
      select(false);
    } catch (e) {
      fill(content, h('p', { class: 'db-status', role: 'alert' }, e.message,
        h('button', { type: 'button', onclick: showRanking }, 'Повторить')));
    }
  }

  async function showMiniGameBoard() {
    const status = h('p', { class: 'db-status', role: 'status' }, 'Загружаем результаты…');
    const content = h('div', { class: 'win-info mg-board', tabindex: 0 }, status);
    popup('Отступники — антирейтинг', content, { symbol: 'retreat', closeLabel: 'Закрыть' });
    try {
      const { leaders } = await api('GET', '/api/team/mini-games');
      fill(content, miniGameBoard(leaders, icon));
    } catch (e) {
      fill(status, e.message, h('button', { type: 'button', onclick: showMiniGameBoard }, 'Повторить'));
    }
  }

  async function showTheory() {
    const status = h('p', { class: 'db-status', role: 'status' }, 'Загружаем курсы…');
    const content = h('div', { class: 'win-info' }, status);
    popup('Теория', content, { symbol: 'theory', closeLabel: 'Закрыть' });
    let courses;
    try {
      courses = courseCatalog(await api('GET', '/api/courses'));
    } catch (e) {
      fill(status, e.message, h('button', { type: 'button', onclick: showTheory }, 'Повторить'));
      return;
    }
    if (!dialog.open || !dialog.contains(content)) return;
    if (!courses.length) {
      status.textContent = 'Пока нет доступных курсов.';
      return;
    }
    content.classList.add('win-courses');
    fill(content, courses.map(({ code, name, slides }) => h('button', {
      type: 'button', 'aria-haspopup': 'dialog',
      onclick: () => showCourse(dialog, icon, code, name, slides, { fromTheory: true }),
    }, icon(code, 32, 'debrief-icons.svg'), h('b', {}, code), h('span', {}, name), icon('play', 20, 'debrief-icons.svg'))));
  }

  function showGames(games) {
    if (!games?.length) {
      popup('Ваши игры', h('div', { class: 'win-info win-games-empty' }, icon('games', 64),
        h('b', {}, 'У вас пока нет игр'), h('p', {}, 'Здесь появятся игры, в которых вы участвовали.')), { gamesSummary: '0 игр' });
      return;
    }
    const list = h('ul', { class: 'win-info win-games' });
    const dates = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
    for (const g of games) {
      const date = g.finished_at || g.updated_at;
      const when = dates.format(new Date(date));
      const review = g.failed_round || (g.gather_until && Date.now() >= Date.parse(g.gather_until));
      const symbol = !g.finished_at ? 'team' : review ? 'finish' : 'cup';
      list.append(h('li', { class: 'win-game-row' },
        h('a', { class: 'win-game', href: `#/team/${g.id}?resume` },
          icon(symbol, 32),
          h('span', { class: 'win-game-team' },
            h('b', {}, g.team_name), h('time', { datetime: date }, when)),
          h('span', { class: 'win-game-result' },
            h('b', {}, g.finished_at ? `${fmt(g.distance)} м` : `Раунд ${g.round} из 6`),
            h('small', {}, g.finished_at ? 'Завершена' : 'В процессе')),
          review ? null : h('span', { class: 'win-game-open' }, g.finished_at ? 'Итоги' : 'Продолжить')),
        review ? h('button', {
          class: 'win-debrief', type: 'button', 'aria-haspopup': 'dialog',
          'aria-description': `${g.team_name}, ${when}`, onclick: () => debrief.show(g),
        }, h('img', { src: 'debrief-plane.png', alt: '', width: 24, height: 24 }), 'Разбор полётов') : null));
    }
    const active = games.filter(g => !g.finished_at).length;
    const count = `${games.length} ${plural(games.length, 'игра', 'игры', 'игр')}`;
    popup('Ваши игры', list, { gamesSummary: active ? `${count} · ${active} в процессе` : count });
  }

  const loading = new AbortController();
  async function start() {
    const message = h('p', { class: 'win-loading', role: 'status' });
    fill(body, message);
    try {
      const cat = await loadLobbyCatalog(api, loading.signal, text => { message.textContent = text; });
      if (!cat.specialties?.length) throw new Error('В справочнике нет специальностей.');
      if (alive) build(cat);
    } catch (e) {
      if (alive) fill(body, h('div', { class: 'win-loading' }, h('p', { role: 'alert' }, e.message),
        h('button', { onclick: start }, 'Повторить')));
    }
  }
  start();
  return {
    destroy() {
      alive = false;
      loading.abort();
      gestures.abort();
      startup.pause();
      dialog.querySelector('.course[open]')?.close();
      dialog.close();
      debrief.destroy();
      stopLobby();
      stopDialog();
    },
  };

  function build(cat) {
    const settingsKey = `banquiz.team_settings.${userId}`;
    const last = lobbySettings(cat, load(settingsKey, null), load(NAME_KEY, ''));
    if (last.specialty_ids.length) save(settingsKey, last);
    const team = h('input', { id: 'lobby-team', maxlength: cat.limits.team_name, autocomplete: 'off',
      placeholder: 'Введите название', value: last.team_name, required: true });
    const name = h('input', { id: 'lobby-name', maxlength: cat.limits.player_name, autocomplete: 'nickname',
      placeholder: 'Как вас зовут?', value: last.player_name, required: true });
    const roles = cat.specialties.map((sp) => {
      const n = last.specialty_ids.filter((id) => id === sp.id).length;
      const count = counter(`role-${sp.id}`, sp.name, 0, cat.max_size, n);
      return { ...sp, count };
    });
    const total = h('strong', { 'aria-live': 'polite' });
    const pool = h('span', {});
    const status = h('p', { class: 'win-error', role: 'alert' });
    const play = h('button', { class: 'win-start', type: 'submit' }, 'Начать игру');
    const games = h('button', { class: 'win-shortcut', type: 'button', onclick: () => showGames(cat.games) },
      icon('games', 80), h('span', {}, 'Ваши игры'));
    const ranking = h('button', { class: 'win-shortcut', type: 'button', 'aria-haspopup': 'dialog', onclick: showRanking },
      icon('cup', 80), h('span', {}, 'Рейтинг команд'));
    const theory = h('button', { class: 'win-shortcut', type: 'button', 'aria-haspopup': 'dialog', onclick: showTheory },
      icon('theory', 80), h('span', {}, 'Теория'));
    const retreat = h('button', { class: 'win-shortcut', type: 'button', 'aria-haspopup': 'dialog', onclick: showMiniGameBoard },
      icon('retreat', 80), h('span', {}, 'Отступники'));
    const awards = awardsShortcut({ api, userId, popup, dialog, icon, signal: loading.signal });
    const form = h('form', { class: 'win-form', onsubmit: create },
      h('div', { class: 'win-heading' }, icon('team', 36), h('h1', {}, 'Моя команда')),
      h('div', { class: 'win-fields' },
        h('label', {}, 'Название команды', team),
        h('label', {}, 'Ваше имя', name)),
      h('p', { class: 'win-roster-hint' }, 'Укажите состав вашей команды, который доступен прямо сейчас'),
      h('div', { class: 'win-roster' },
        h('div', { class: 'win-columns' }, h('span', {}, 'Специальность'), h('span', {}, 'Количество')),
        roles.map((sp) => h('div', { class: 'win-role' },
          h('label', { for: sp.count.input.id }, icon(sp.code, 20), sp.name),
          sp.count.el))),
      status,
      h('div', { class: 'win-actions' }, h('div', { class: 'win-assigned' }, total,
        h('span', {}, `От ${cat.min_size} до ${cat.max_size} человек, включая вас`)), play));

    fill(body, h('div', { class: 'win-workspace' }, form,
      h('nav', { class: 'win-links', 'aria-label': 'Игры, рейтинги, теория и награды' }, games, ranking, theory, retreat, awards)),
      h('footer', { class: 'win-status' },
        h('a', { href: '#/' }, '← Меню'), pool, h('span', {}, `Очки: ${fmt(balance || 0)}`)));

    function settings() {
      return {
        team_name: team.value, player_name: name.value,
        specialty_ids: roles.flatMap(sp => Array(sp.count.input.valueAsNumber).fill(sp.id)),
      };
    }

    function update(event) {
      const selected = new Set();
      let n = 0;
      let invalidCount = false;
      for (const sp of roles) {
        const input = sp.count.input;
        if (!input.validity.valid) invalidCount = true;
        if (input.validity.valid && input.valueAsNumber > 0) {
          selected.add(sp.id);
          n += input.valueAsNumber;
        }
      }
      total.textContent = invalidCount ? 'Проверьте состав команды' : `В команде ${n} ${plural(n, 'человек', 'человека', 'человек')}`;
      const { total: count, choice, number } = teamPoolCounts(cat, selected);
      pool.textContent = `${count} ${plural(count, 'вопрос', 'вопроса', 'вопросов')}`;
      status.textContent = '';
      if (invalidCount) status.textContent = `Введите целые числа от 0 до ${cat.max_size}.`;
      else if (n > cat.max_size) status.textContent = `В команде может быть не больше ${cat.max_size} человек.`;
      else if (n >= cat.min_size) {
        if (choice < cat.need.choice) status.textContent = `Нужно хотя бы ${cat.need.choice} вопросов с вариантами, доступно ${choice}.`;
        else if (number < cat.need.number) status.textContent = `Нужно хотя бы ${cat.need.number} вопросов с числом, доступно ${number}.`;
      }
      play.disabled = n < cat.min_size || !!status.textContent;
      if (event && !invalidCount && n <= cat.max_size) save(settingsKey, settings());
    }

    async function create(e) {
      e.preventDefault();
      if (play.disabled) return;
      const teamName = team.value.trim();
      const playerName = name.value.trim();
      if (!teamName || !playerName) {
        status.textContent = !teamName ? 'Введите название команды.' : 'Введите своё имя.';
        (!teamName ? team : name).focus();
        return;
      }
      const setup = { ...settings(), team_name: teamName, player_name: playerName };
      form.inert = true;
      play.disabled = true;
      play.textContent = 'Создаём игру…';
      try {
        const res = await api('POST', '/api/team/games', {
          ...setup, team_size: setup.specialty_ids.length,
        });
        if (!alive) return;
        save(settingsKey, setup);
        save(NAME_KEY, playerName);
        openNewGame(res.id, lobby, banjo);
      } catch (err) {
        if (!alive) return;
        form.inert = false;
        play.disabled = false;
        play.textContent = 'Начать игру';
        status.textContent = err.message;
      }
    }

    form.addEventListener('input', update);
    update();
    if (matchMedia('(pointer: fine)').matches) team.focus({ preventScroll: true });
  }
}

// ------------------------------------------------------------------ игровой экран

export function mountTeamGame(root, { api, id }) {
  const doors = doorSounds(id);
  const voice = teamVoice(api, id);
  let alive = true;
  let v = null; // последнее состояние партии
  let version = null;
  let busy = false;
  let flash = null; // ошибка последнего действия
  let flashTimer = null;
  let board = [];
  const drafts = {}; // введённое в поля: переживает перерисовку
  const picks = {}; // черновик ответа первого раунда старых партий
  const keys = {};
  let rules = null; // открытые правила-сторис
  let connectionLost = false;

  const zones = {
    link: h('section', { class: 'tzone tz-link', 'aria-label': 'Ссылка и команда' }),
    round: h('section', { class: 'tzone tz-round', 'aria-label': 'Раунд и задание' }),
    task: h('section', { class: 'tzone tz-task', 'aria-label': 'Задание', 'aria-live': 'polite' }),
    track: h('section', { class: 'tzone tz-track', 'aria-label': 'Снежный ком' }),
  };
  const track = createTrack();
  const trackCaption = h('div', { class: 'track-caption' });
  zones.track.append(track.el, trackCaption);
  const game = h('div', { class: 'tgame' }, zones.link, zones.round, zones.task, zones.track);
  let adhoc, memory, wells, swarm, orch, chaos, calibration, review, totals;
  const intro = upcomingIntro?.id === id ? upcomingIntro : null;
  upcomingIntro = null;
  if (intro) showAdHoc(intro);
  else fill(root, game);
  fill(zones.task, loading('Подключаемся к игре…'));
  poll();

  return { destroy };

  function destroy() {
    alive = false;
    clearTimeout(flashTimer);
    rules?.close();
    adhoc?.destroy();
    memory?.destroy();
    wells?.destroy();
    swarm?.destroy();
    orch?.destroy();
    chaos?.destroy();
    calibration?.destroy();
    review?.destroy();
    totals?.destroy();
    doors.stop();
    voice.stop();
  }

  function showAdHoc(opening) {
    adhoc = mountAdHoc(root, { opening, act, restart, joinForm, parseNumber, icon, link: gameLink(id), fmt, voice });
  }

  async function restart(frame) {
    if (busy || !v.restart) return;
    const audio = new Audio('adhoc.mp3');
    busy = true;
    render();
    try {
      const res = await api('POST', '/api/team/games', v.restart);
      if (alive) openNewGame(res.id, frame, audio);
    } catch (e) {
      busy = false;
      if (alive) setFlash(e.message);
    }
  }

  // ---------------------------------------------------------------- связь

  async function poll() {
    let failures = 0;
    while (alive) {
      try {
        const next = await api('GET', `/api/team/games/${id}${version != null ? `?v=${version}` : ''}`);
        if (!alive) return;
        failures = 0;
        apply(next);
      } catch (e) {
        if (!alive) return;
        if (e.status === 404 || e.status === 403 || e.status === 401) {
          destroy();
          fill(root, errorPanel(e.status === 404 ? 'Игра не найдена' : 'Нет доступа', e.message));
          return;
        }
        if (!connectionLost) {
          connectionLost = true;
          playSfx('connection-lost.mp3');
        }
        failures++;
        setFlash(`Связь с сервером прервалась, переподключаемся… (${e.message})`);
        await new Promise((r) => setTimeout(r, Math.min(10000, 1000 * 2 ** Math.min(failures, 4))));
      }
    }
  }

  function apply(next) {
    if (v && (next.version < version || (next.version === version && v.me != null && next.me == null))) return;
    if (connectionLost) {
      connectionLost = false;
      playSfx('connection-back.mp3');
    }
    const phaseChanged = !v || v.phase !== next.phase || v.round !== next.round;
    doors.update(v, next);
    v = next;
    version = next.version;
    if (flash && flash.startsWith('Связь')) flash = null;
    document.title = `${next.team_name} — iTeam Lead`;
    render();
    if (v.ad_hoc || memory || wells || swarm || orch || chaos || calibration || review || totals) {
      if (totals && phaseChanged) loadBoard();
      return;
    }
    if (phaseChanged) loadBoard();
    showRulesOnce();
  }

  // ---------------------------------------------------------------- правила-сторис

  // Сторис показываются сами, по разу на устройство: перед каждым раундом.
  // Тому, кто видит игру впервые, сначала — карточка о самой игре.
  function rulesKey() {
    if (v.phase === 'task') return `r${v.round}`;
    return null;
  }

  function showRulesOnce() {
    const key = rulesKey();
    if (memory || wells || swarm || orch || chaos || v.me == null || rules || !key || rulesSeen(id, key)) return;
    openRules(key);
  }

  function openRules(key) {
    rules?.close();
    const intro = !rulesSeen(id, 'intro');
    markRulesSeen(id, key, 'intro');
    const cal = key === 'cal';
    const r = ROUNDS[v.round];
    rules = showRules({
      deck: cal ? 'cal' : v.round,
      heading: cal ? `Пристрелка после раунда ${v.round}` : `Раунд ${v.round} из 6 · ${r.title}`,
      reward: cal ? null : `${r.reward} м${MASS_ROUNDS.has(v.round) ? ` × снежная масса ${fmt(v.multiplier)}` : ''}`,
      task: v.me != null && v.phase === 'task' ? v.task : null,
      intro,
      onClose: () => {
        rules = null;
        if (alive && v) showRulesOnce(); // пока смотрели, мог начаться следующий этап
      },
    });
  }

  async function loadBoard() {
    try {
      const res = await api('GET', `/api/team/leaderboard?game=${id}`);
      if (!alive) return;
      board = res.teams || [];
      render();
    } catch {
      // рекорды — не главное
    }
  }

  function setFlash(text) {
    flash = text;
    clearTimeout(flashTimer);
    if (text) flashTimer = setTimeout(() => { flash = null; renderTask(); }, 6000);
    if (v) renderTask();
  }

  async function send(path, body) {
    if (busy) return;
    const removing = body?.type === 'remove';
    busy = true;
    flash = null;
    renderTask();
    try {
      const next = await api('POST', path, body);
      if (alive && (!v || next.version >= v.version)) apply(next);
      if (alive && removing) playSfx('roster-remove.mp3');
    } catch (e) {
      if (alive) {
        playSfx('action-rejected.mp3');
        setFlash(e.message);
      }
    } finally {
      busy = false;
      if (alive) render();
    }
  }

  function act(body) {
    return send(`/api/team/games/${id}/act`, body);
  }

  // ---------------------------------------------------------------- отрисовка

  function render() {
    if (!v) return;
    if (v.ad_hoc) {
      if (!adhoc) showAdHoc();
      adhoc.render(v, busy, flash);
      return;
    }
    if (v.round === 2 && v.phase === 'task' && v.me != null) {
      if (!memory) {
        adhoc?.destroy();
        adhoc = null;
        calibration?.destroy();
        calibration = null;
        review?.destroy();
        review = null;
        const intro = !rulesSeen(id, 'r2');
        markRulesSeen(id, 'r2', 'intro');
        memory = mountMemory(root, v, { intro, voice, icon, act, link: gameLink(id), topicTags, rules: () => openRules('r2') });
      }
      memory.render(v, busy, flash);
      return;
    }
    if (v.round === 3 && v.phase === 'task' && v.me != null) {
      if (!wells) {
        adhoc?.destroy();
        adhoc = null;
        memory?.destroy();
        memory = null;
        calibration?.destroy();
        calibration = null;
        review?.destroy();
        review = null;
        const intro = !rulesSeen(id, 'r3-intro');
        markRulesSeen(id, 'r3-intro', 'intro');
        wells = mountWells(root, v, { intro, voice, icon, act, link: gameLink(id), topicTags, rules: () => openRules('r3') });
      }
      wells.render(v, busy, flash);
      return;
    }
    if (v.round === 4 && v.phase === 'task' && v.me != null) {
      if (!swarm) {
        adhoc?.destroy();
        adhoc = null;
        memory?.destroy();
        memory = null;
        wells?.destroy();
        wells = null;
        calibration?.destroy();
        calibration = null;
        review?.destroy();
        review = null;
        const intro = !rulesSeen(id, 'r4-intro');
        markRulesSeen(id, 'r4-intro', 'intro');
        swarm = mountSwarm(root, v, { intro, voice, icon, act, link: gameLink(id), topicTags, rules: () => openRules('r4') });
      }
      swarm.render(v, busy, flash);
      return;
    }
    if (v.round === 5 && v.phase === 'task' && v.me != null) {
      if (!orch) {
        adhoc?.destroy();
        adhoc = null;
        memory?.destroy();
        memory = null;
        wells?.destroy();
        wells = null;
        swarm?.destroy();
        swarm = null;
        calibration?.destroy();
        calibration = null;
        review?.destroy();
        review = null;
        const intro = !rulesSeen(id, 'r5-intro');
        markRulesSeen(id, 'r5-intro', 'intro');
        orch = mountOrch(root, v, { intro, voice, icon, act, link: gameLink(id), topicTags, rules: () => openRules('r5') });
      }
      orch.render(v, busy, flash);
      return;
    }
    if (v.round === 6 && v.phase === 'task' && v.me != null) {
      if (!chaos) {
        adhoc?.destroy();
        adhoc = null;
        memory?.destroy();
        memory = null;
        wells?.destroy();
        wells = null;
        swarm?.destroy();
        swarm = null;
        orch?.destroy();
        orch = null;
        calibration?.destroy();
        calibration = null;
        review?.destroy();
        review = null;
        const intro = !rulesSeen(id, 'r6-intro');
        markRulesSeen(id, 'r6-intro', 'intro');
        chaos = mountChaos(root, v, { intro, voice, icon, act, link: gameLink(id), topicTags, rules: () => openRules('r6') });
      }
      chaos.render(v, busy, flash);
      return;
    }
    if (v.phase === 'calibration' || (v.phase === 'result' && v.result?.calibrated)) {
      if (!calibration) {
        adhoc?.destroy();
        memory?.destroy();
        adhoc = memory = null;
        wells?.destroy();
        wells = null;
        swarm?.destroy();
        swarm = null;
        orch?.destroy();
        orch = null;
        chaos?.destroy();
        chaos = null;
        review?.destroy();
        review = null;
        calibration = mountCalibration(root, { act, joinForm, parseNumber, icon, fmt, voice });
      }
      calibration.render(v, busy, flash);
      return;
    }
    if (v.phase === 'finished' && !v.ad_hoc) {
      if (!totals) {
        adhoc?.destroy();
        memory?.destroy();
        wells?.destroy();
        swarm?.destroy();
        orch?.destroy();
        chaos?.destroy();
        calibration?.destroy();
        review?.destroy();
        adhoc = memory = wells = swarm = orch = chaos = calibration = review = null;
        totals = mountTotals(root, { icon, fmt, voice, api });
      }
      totals.render(v, board);
      return;
    }
    if (v.phase === 'result' && v.me != null && v.result && !v.result.calibrated && v.round >= 2) {
      if (!review) {
        adhoc?.destroy();
        memory?.destroy();
        wells?.destroy();
        swarm?.destroy();
        orch?.destroy();
        chaos?.destroy();
        calibration?.destroy();
        adhoc = memory = wells = swarm = orch = chaos = calibration = null;
        review = mountReview(root, v, { voice, icon, act, topicTags });
      }
      review.render(v, busy, flash);
      return;
    }
    if (adhoc || memory || wells || swarm || orch || chaos || calibration || review || totals) {
      adhoc?.destroy();
      memory?.destroy();
      wells?.destroy();
      swarm?.destroy();
      orch?.destroy();
      chaos?.destroy();
      calibration?.destroy();
      review?.destroy();
      totals?.destroy();
      adhoc = memory = wells = swarm = orch = chaos = calibration = review = totals = null;
      fill(root, game);
    }
    renderLink();
    voice.show(v.me != null && v.phase !== 'finished' ? game : null);
    renderRound();
    renderTask();
    renderTrack();
  }

  // renderZone перерисовывает зону, только если её данные изменились, и сохраняет фокус.
  function renderZone(name, key, build) {
    if (keys[name] === key) return;
    keys[name] = key;
    const zone = zones[name];
    const active = document.activeElement;
    const focusKey = active && zone.contains(active) ? active.dataset.key : null;
    let caret = null;
    try { caret = focusKey ? active.selectionStart : null; } catch { caret = null; }
    fill(zone, build());
    if (focusKey) {
      const el = zone.querySelector(`[data-key="${focusKey}"]`);
      if (el) {
        el.focus();
        try { if (caret != null) el.setSelectionRange(caret, caret); } catch { /* не текстовое поле */ }
      }
    }
  }

  function nameOf(mid) {
    return (v.members.find((m) => m.id === mid) || { name: '?' }).name;
  }

  function renderLink() {
    renderZone('link', JSON.stringify([v.members, v.me, v.team_size, v.multiplier, v.team_name, v.phase]), () => {
      const url = gameLink(id);
      const input = h('input', { class: 'input link-input', readonly: true, value: url, 'aria-label': 'Секретная ссылка на игру' });
      input.addEventListener('focus', () => input.select());
      const copy = h('button', { class: 'btn', type: 'button' }, 'Копировать');
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(url);
        } catch {
          input.focus();
          input.select();
          document.execCommand && document.execCommand('copy');
        }
        playSfx('link-copied.mp3');
        copy.textContent = 'Скопировано ✓';
        setTimeout(() => { copy.textContent = 'Копировать'; }, 2000);
      });
      const n = v.members.length;
      return [
        h('div', { class: 'zone-head' },
          h('div', {},
            h('div', { class: 'zone-kicker' }, 'Секретная ссылка на игру'),
            h('p', { class: 'muted small' }, 'Все, кто перейдёт по ней, — в вашей команде. Отправьте её коллегам.')),
          h('div', { class: 'team-title' }, h('b', {}, v.team_name))),
        h('div', { class: 'link-row' }, input, copy),
        h('div', { class: 'members-row' },
          h('span', { class: `members-count${n < v.team_size ? ' short' : ''}` },
            n < v.team_size ? `В команде ${n} из ${v.team_size}` : `В команде ${n} ${plural(n, 'человек', 'человека', 'человек')}`),
          h('span', { class: 'mass', title: 'Снежная масса: в раундах 2, 4, 5 и 6 откат умножается на неё' }, `Снежная масса ×${fmt(v.multiplier)}`),
          h('ul', { class: 'members' }, v.members.map(memberChip))),
      ];
    });
  }

  function memberChip(m) {
    const roles = { question: 'вопрос', option: 'вариант', holder: v.round === 5 ? 'набор' : 'варианты', viewer: 'вопросы' };
    const canRemove = v.me != null && m.id !== v.me && !m.online;
    return h('li', { class: `member${m.online ? ' on' : ' off'}${m.id === v.me ? ' me' : ''}`, title: m.online ? 'в игре' : 'вышел из игры' },
      h('span', { class: 'dot', 'aria-hidden': 'true' }),
      m.captain ? h('span', { class: 'captain', title: 'Капитан' }, '★') : null,
      h('span', { class: 'member-name' }, m.name, m.id === v.me ? ' (вы)' : ''),
      m.role ? h('span', { class: 'member-role' }, roles[m.role] || m.role) : null,
      m.done ? h('span', { class: 'member-done', title: 'ответил' }, '✓') : null,
      canRemove ? h('button', {
        class: 'member-remove', type: 'button', title: `Убрать ${m.name} из команды: вышел из игры`,
        onclick: () => { if (confirm(`Убрать из команды игрока ${m.name}? Вернуться можно по той же ссылке.`)) act({ type: 'remove', member: m.id }); },
      }, '×') : null);
  }

  function renderRound() {
    renderZone('round', JSON.stringify([v.round, v.phase, v.history, v.multiplier]), () => {
      const r = ROUNDS[v.round];
      const steps = h('ol', { class: 'round-steps' }, [1, 2, 3, 4, 5, 6].map((no) => {
        const hist = v.history.find((x) => x.round === no);
        let cls = 'todo';
        if (hist) cls = hist.success ? (hist.pending ? 'pending' : 'won') : 'lost';
        if (no === v.round && v.phase === 'task') cls = 'current';
        const tip = hist ? (hist.success ? (hist.pending ? 'пройден, идёт пристрелка' : `+${fmt(hist.gained)} м`) : 'не пройден') : '';
        return h('li', { class: cls, title: `Раунд ${no}. ${ROUNDS[no].title}${tip ? `: ${tip}` : ''}` }, no);
      }));
      if (v.phase === 'finished') {
        return [steps, h('h2', {}, 'Игра окончена'), h('p', { class: 'muted' }, 'Все шесть раундов позади. Посмотрите, как далеко докатили ком другие команды.')];
      }
      const mass = MASS_ROUNDS.has(v.round);
      const cal = v.phase === 'calibration';
      return [
        steps,
        h('div', { class: 'zone-kicker' }, `Раунд ${v.round} из 6`),
        h('div', { class: 'round-head' },
          h('h2', {}, r.title),
          h('button', {
            class: 'btn rules-btn', type: 'button',
            onclick: () => openRules(cal ? 'cal' : `r${v.round}`),
          }, cal ? '▶ Как работает пристрелка' : '▶ Как играть')),
        h('p', { class: 'round-task' }, r.tldr),
        h('p', { class: 'round-reward' },
          'Пройдёте — ком покатится на ', h('b', {}, `${r.reward} м`),
          mass ? [' × снежная масса ', h('b', {}, `${fmt(v.multiplier)}`)] : null,
          '. S — меткость команды в пристрелочном вопросе после раунда, от 0 до 100 м.'),
      ];
    });
  }

  function renderTrack() {
    const marks = [];
    let sum = 0;
    for (const x of v.history) {
      if (x.success && !x.pending) {
        sum += x.gained;
        marks.push({ label: `Р${x.round}`, distance: Math.round(sum * 10) / 10 });
      }
    }
    const flags = board.filter((b) => !b.current && b.distance > 0).slice(0, 5).map((b) => ({ name: b.team_name, distance: b.distance }));
    track.update({
      distance: v.distance,
      radius: ballRadius(v.pool_size, v.pool_total, v.members.length),
      layers: v.members.length,
      flags,
      marks,
    });
    const best = flags.length ? Math.max(...flags.map((f) => f.distance)) : 0;
    fill(trackCaption,
      h('span', {}, 'Ком прокатился на ', h('b', {}, `${fmt(v.distance)} м`)),
      best > 0 ? h('span', { class: 'muted' }, best > v.distance ? `До рекорда других команд — ${fmt(best - v.distance)} м` : 'Вы впереди всех команд!') : null);
  }

  function renderTask() {
    if (!v) return;
    if (v.ad_hoc) return adhoc.render(v, busy, flash);
    if (memory) return memory.render(v, busy, flash);
    if (wells) return wells.render(v, busy, flash);
    if (swarm) return swarm.render(v, busy, flash);
    if (orch) return orch.render(v, busy, flash);
    // присутствие игроков здесь не показывается: из-за него задание не перерисовываем
    const members = v.members.map((m) => [m.id, m.name, m.done, m.role]);
    const key = JSON.stringify([v.phase, v.round, v.me, v.task, v.calibration, v.result, members, v.need_members,
      busy, flash, picks[v.round], v.phase === 'finished' ? board : null]);
    renderZone('task', key, () => {
      const flashEl = flash ? h('div', { class: 'status error task-flash' }, flash) : null;
      if (v.me == null) return [flashEl, joinForm()];
      let body;
      switch (v.phase) {
        case 'task': body = taskBody(); break;
        case 'calibration': body = calibrationBody(); break;
        case 'result': body = resultBody(); break;
        default: body = finishedBody();
      }
      return [flashEl, body];
    });
  }

  // ---------------------------------------------------------------- присоединение

  function joinForm() {
    if (v.phase === 'finished') {
      return h('div', { class: 'join' },
        h('h2', {}, `Команда «${v.team_name}» уже доиграла`),
        h('p', { class: 'muted' }, `Её ком докатился до ${fmt(v.distance)} м. Соберите свою команду — и попробуйте перекатить.`),
        h('div', {}, h('a', { class: 'btn primary', href: '#/play' }, 'Новая игра')));
    }
    const input = h('input', {
      class: 'input', 'data-key': 'join-name', maxlength: 40, autocomplete: 'nickname',
      value: drafts.join ?? load(NAME_KEY, ''), placeholder: 'Ваше имя',
    });
    input.addEventListener('input', () => { drafts.join = input.value; });
    const submit = async (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) { setFlash('Введите имя: его увидит команда'); return; }
      save(NAME_KEY, name);
      await send(`/api/team/games/${id}/join`, { name });
    };
    return h('form', { class: 'join', onsubmit: submit },
      h('h2', {}, `Вас зовут в команду «${v.team_name}»`),
      h('p', { class: 'muted' }, 'Введите имя — его увидят остальные. Вы сразу включитесь в текущий раунд.'),
      h('div', { class: 'join-row' }, input, h('button', { class: 'btn primary', type: 'submit', disabled: busy }, 'Присоединиться')));
  }

  // ---------------------------------------------------------------- задания раундов

  function options(opts, { selected, onPick, disabled = false }) {
    return h('div', { class: 'options' }, opts.map((text, i) =>
      h('button', {
        class: `option${selected === i ? ' selected' : ''}`, type: 'button', disabled: disabled || busy,
        'aria-pressed': String(selected === i), onclick: () => onPick(i),
      }, h('span', { class: 'option-letter' }, LETTERS[i]), h('span', { class: 'option-text' }, text))));
  }

  function questionCard(q, no, extra) {
    return h('article', { class: 'qcard-game' },
      h('div', { class: 'qcard-head' },
        no != null ? h('span', { class: 'qno' }, `Вопрос ${no}`) : null,
        q.hard && v.round !== 4 ? h('span', { class: 'badge hard' }, 'сложный') : null),
      topicTags(q.topics),
      h('p', { class: 'qtext' }, q.text),
      extra);
  }

  // waiting — кто уже ответил. needTeam: ответ засчитывается, только когда в команде не меньше
  // заявленного числа людей (раунды 2 и 4)
  function waiting(doneLabel, needTeam = false) {
    const done = v.members.filter((m) => m.done);
    const rest = v.members.filter((m) => !m.done);
    return h('div', { class: 'waiting' },
      h('div', {}, h('b', {}, `${doneLabel}: ${done.length} из ${v.members.length}`)),
      rest.length ? h('div', { class: 'muted small' }, 'Ждём: ', rest.map((m) => m.name).join(', ')) : null,
      needTeam && v.need_members > 0
        ? h('div', { class: 'status warn-box' }, `В команде должно быть не меньше ${v.team_size} человек: позовите ещё ${v.need_members} по ссылке сверху.`)
        : null);
  }

  function taskBody() {
    const t = v.task;
    switch (v.round) {
      case 1: {
        const q = t.questions[0];
        const sel = picks[1] ?? null;
        return h('div', { class: 'task' },
          questionCard(q, null, options(q.options, { selected: sel, onPick: (i) => { picks[1] = i; renderTask(); } })),
          h('div', { class: 'task-actions' },
            confirmButton('Ответить за команду', 'Точно? Нажмите ещё раз', () => act({ type: 'answer', question: 0, option: sel }), { disabled: sel == null || busy }),
            h('span', { class: 'muted small' }, 'Засчитается первый ответ любого из команды.')));
      }
      case 4:
        return h('div', { class: 'task' },
          h('div', { class: `qgrid${t.questions.length > 1 ? ' four' : ''}` }, t.questions.map((q, i) =>
            questionCard(q, t.questions.length > 1 ? i + 1 : null,
              options(q.options, { selected: q.my, onPick: (o) => act({ type: 'answer', question: i, option: o }) })))),
          h('p', { class: 'muted small' }, 'Ответ можно поменять, пока не ответили все.'),
          waiting(v.round === 4 ? 'Ответили на все четыре' : 'Ответили', true));
      case 3: return partsBody(t);
      case 5: return setsBody(t);
      case 6: return poolBody(t);
      default: return null;
    }
  }

  function partsBody(t) {
    const holders = (role) => v.members.filter((m) => m.role === role).map((m) => m.name);
    const options = t.part_options?.length ? t.part_options : (t.part_kind === 'option' && t.part_text ? [t.part_text] : []);
    const mine = t.part_kind === 'question'
      ? h('div', { class: 'part question' },
        h('div', { class: 'zone-kicker' }, 'Вам достался текст вопроса'),
        topicTags(t.part_topics),
        h('p', { class: 'qtext' }, t.part_text),
        h('p', { class: 'muted small' }, 'Прочитайте его команде: варианты ответа у других.'))
      : t.part_kind === 'option'
        ? h('div', { class: 'part option-part' },
          h('div', { class: 'zone-kicker' }, options.length > 1 ? 'Вам достались два варианта ответа' : 'Вам достался один вариант ответа'),
          options.map(text => h('p', { class: 'part-option' }, text)),
          confirmButton(options.length > 1 ? 'Среди моих вариантов есть правильный' : 'Мой вариант — правильный', 'Точно? Нажмите ещё раз', () => act({ type: 'claim' }), { disabled: !t.correct_shown || busy }),
          !t.correct_shown ? h('p', { class: 'muted small' }, 'Нажать можно, когда правильный вариант у кого-нибудь появится.') : null)
        : h('div', { class: 'part' }, h('p', { class: 'muted' }, 'Ждём, пока вам достанется часть вопроса…'));
    return h('div', { class: 'task' },
      h('div', { class: `shown ${t.correct_shown ? 'yes' : 'no'}` },
        h('b', {}, t.correct_shown ? 'Правильный вариант у кого-то из вас есть' : 'Правильного варианта пока нет ни у кого'),
        h('span', {}, t.correct_shown
          ? 'Вычислите, какой вариант верный и у кого он.'
          : 'Зовите в игру ещё людей по ссылке: каждому новому достанется следующая часть.'),
        h('span', { class: 'muted small' }, `Роздано частей: ${t.parts_shown || 0} из ${t.parts_total}`)),
      mine,
      h('p', { class: 'muted small' },
        `Текст вопроса: ${holders('question').join(', ') || '—'}. Варианты: ${holders('option').join(', ') || '—'}.`));
  }

  function setsBody(t) {
    const mySets = (t.sets || []).filter((s) => s.options);
    return h('div', { class: 'task' },
      t.role === 'holder'
        ? h('p', { class: 'role-note' }, h('b', {}, 'Вы хранитель вариантов. '), 'К какому вопросу ваш набор — не сказано. Слушайте вопросы и выберите правильный вариант. Выбор можно менять, пока не выбрано во всех наборах.')
        : h('p', { class: 'role-note' }, h('b', {}, 'Вы видите вопросы. '), 'Читайте их вслух: варианты у хранителей наборов, и они выбирают ответ.'),
      t.questions ? h('ol', { class: 'qlist-plain' }, t.questions.map((q) =>
        h('li', {}, q.text, q.hard ? h('span', { class: 'badge hard' }, 'сложный') : null, topicTags(q.topics)))) : null,
      mySets.length ? h('div', { class: 'qgrid four' }, mySets.map((s) =>
        h('article', { class: 'qcard-game' },
          h('div', { class: 'qcard-head' }, h('span', { class: 'qno' }, `Набор ${s.label}`)),
          options(s.options, { selected: s.picked, onPick: (o) => act({ type: 'pick', set: s.set, option: o }) })))) : null,
      h('ul', { class: 'set-status' }, t.sets.map((s) =>
        h('li', { class: s.done ? 'done' : null },
          h('b', {}, `Набор ${s.label}`), ` — ${nameOf(s.owner)}`, s.done ? ' ✓ выбран' : ' · ждём выбора'))));
  }

  function poolBody(t) {
    const holder = t.role === 'holder';
    const need = 4;
    const selected = t.selected || [];
    const count = holder ? selected.length : (t.selected_count || 0);
    return h('div', { class: 'task' },
      holder
        ? h('p', { class: 'role-note' }, h('b', {}, 'Вы видите все варианты. '), 'Каждый выбирает сам: наборы должны совпасть и быть правильными.')
        : h('p', { class: 'role-note' }, h('b', {}, 'Вы видите вопросы. '), 'Читайте их вслух: варианты вперемешку у других, и выбирают они.'),
      t.questions ? h('ol', { class: 'qlist-plain' }, t.questions.map((q) =>
        h('li', {}, q.text, q.hard ? h('span', { class: 'badge hard' }, 'сложный') : null, topicTags(q.topics)))) : null,
      holder ? h('div', { class: 'pool' }, t.pool.map((text, i) => {
        const on = selected.includes(i);
        return h('button', {
          class: `pool-option${on ? ' selected' : ''}`, type: 'button', 'aria-pressed': String(on),
          disabled: busy || (!on && count >= need), onclick: () => act({ type: 'toggle', option: i }),
        }, text);
      })) : null,
      h('div', { class: 'task-actions' },
        h('b', {}, `Выбрано ${count} из ${need}`),
        holder ? confirmButton('Отправить ответ', 'Точно? Нажмите ещё раз', () => act({ type: 'submit' }), { disabled: count !== need || busy }) : null));
  }

  function calibrationBody() {
    const c = v.calibration;
    const dkey = `estimate-${v.round}`;
    const input = h('input', {
      class: 'input estimate', 'data-key': dkey, inputmode: 'decimal', autocomplete: 'off',
      value: drafts[dkey] ?? (c.my != null ? String(c.my) : ''), placeholder: 'Число', 'aria-label': 'Ваш ответ числом',
    });
    input.addEventListener('input', () => { drafts[dkey] = input.value; });
    const submit = (e) => {
      e.preventDefault();
      const value = parseNumber(input.value);
      if (value == null) { setFlash('Введите число, например 1024 или 3,5'); return; }
      delete drafts[dkey];
      act({ type: 'estimate', value });
    };
    return h('div', { class: 'task' },
      h('div', { class: 'banner ok' }, h('b', {}, 'Раунд пройден! '), 'Теперь пристрелочный вопрос: от него зависит, как далеко покатится ком.'),
      questionCard({ text: c.text, topics: c.topics }, null,
        h('form', { class: 'estimate-row', onsubmit: submit },
          input,
          h('button', { class: 'btn primary', type: 'submit', disabled: busy }, c.my != null ? 'Изменить ответ' : 'Ответить'))),
      c.my != null ? h('p', { class: 'muted small' }, `Ваш ответ: ${fmt(c.my, 6)}. Можно поменять, пока не ответили все.`) : null,
      h('p', { class: 'muted small' }, 'У каждого — меньшее число, делённое на большее, × 100 баллов: ошибка вдвое стоит 50. S — среднее по команде.'),
      waiting('Ответили'));
  }

  function resultBody() {
    const res = v.result;
    const r = ROUNDS[v.round];
    const last = v.round === 6;
    const blocked = !last && v.need_members > 0;
    const parts = [];
    if (res.success && res.calibrated) {
      parts.push(h('div', { class: 'banner ok big' },
        h('b', {}, `Ком покатился на ${fmt(res.gained)} м!`), h('span', {}, res.reason)));
      parts.push(h('p', { class: 'formula' },
        `Меткость команды S = ${fmt(res.s)}. Откат: ${r.reward} = ${fmt(res.base)} м`,
        res.multiplier !== 1 ? ` × снежная масса ${fmt(res.multiplier)} (${res.members} ${plural(res.members, 'человек', 'человека', 'человек')}) = ${fmt(res.gained)} м` : ''));
      if (res.number) {
        parts.push(h('section', { class: 'reveal' },
          h('div', { class: 'zone-kicker' }, 'Пристрелочный вопрос'),
          topicTags(res.number.topics),
          h('p', { class: 'qtext' }, res.number.text),
          h('p', {}, 'Правильный ответ: ', h('b', {}, fmt(Number(res.number.correct), 6))),
          res.number.explanation ? h('p', { class: 'explain' }, res.number.explanation) : null,
          h('table', { class: 'scores' },
            h('thead', {}, h('tr', {}, h('th', {}, 'Игрок'), h('th', {}, 'Ответ'), h('th', {}, 'Баллы'))),
            h('tbody', {}, (res.scores || []).map((s) =>
              h('tr', {}, h('td', {}, s.name), h('td', {}, fmt(s.answer, 6)), h('td', {}, fmt(s.points)))),
            h('tr', { class: 'total' }, h('td', { colspan: '2' }, 'S — среднее'), h('td', {}, fmt(res.s)))))));
      }
    } else {
      parts.push(h('div', { class: 'banner bad big' }, h('b', {}, 'Ком не покатился'), h('span', {}, res.reason)));
    }
    parts.push(h('section', { class: 'reveal' },
      h('div', { class: 'zone-kicker' }, res.questions.length > 1 ? 'Вопросы раунда' : 'Вопрос раунда'),
      res.questions.map((q) => h('article', { class: 'reveal-q' },
        topicTags(q.topics),
        h('p', { class: 'qtext' }, q.label ? h('span', { class: 'badge' }, `Набор ${q.label}`) : null, q.hard ? h('span', { class: 'badge hard' }, 'сложный') : null, ' ', q.text),
        h('p', {}, 'Правильный ответ: ', h('b', {}, q.correct)),
        q.explanation ? h('p', { class: 'explain' }, q.explanation) : null,
        q.answers && q.answers.length ? h('ul', { class: 'answers' }, q.answers.map((a) =>
          h('li', { class: a.ok ? 'ok' : 'bad' }, a.ok ? '✓ ' : '✗ ', h('b', {}, a.name), ': ', a.text, a.claimed ? ' — нажал «мой вариант»' : ''))) : null)),
      res.selected && res.selected.length ? h('div', {},
        h('p', {}, 'Команда выбрала:'),
        h('ul', { class: 'answers' }, res.selected.map((a) => h('li', { class: a.ok ? 'ok' : 'bad' }, a.ok ? '✓ ' : '✗ ', a.text)))) : null));
    parts.push(h('div', { class: 'task-actions' },
      h('button', { class: 'btn primary', type: 'button', disabled: busy || blocked, onclick: () => act({ type: 'next' }) },
        last ? 'Подвести итоги' : `Раунд ${v.round + 1} →`),
      blocked ? h('span', { class: 'warn-text' }, `Ждём команду: нужно ещё ${v.need_members} ${plural(v.need_members, 'человек', 'человека', 'человек')}. Отправьте им ссылку.`) : null));
    return h('div', { class: 'task' }, parts);
  }

  function finishedBody() {
    const won = v.history.filter((x) => x.success).length;
    return h('div', { class: 'task' },
      h('div', { class: `banner ${v.distance > 0 ? 'ok' : 'bad'} big` },
        h('b', {}, v.distance > 0 ? `Релиз докатился до ${fmt(v.distance)} м` : 'Ком не сдвинулся с места'),
        h('span', {}, `Пройдено раундов: ${won} из 6. В команде ${v.members.length} ${plural(v.members.length, 'человек', 'человека', 'человек')}.`)),
      h('ol', { class: 'summary' }, [1, 2, 3, 4, 5, 6].map((no) => {
        const x = v.history.find((y) => y.round === no);
        return h('li', { class: x && x.success ? 'ok' : 'bad' },
          h('span', {}, `${no}. ${ROUNDS[no].title}`),
          h('b', {}, x && x.success ? `+${fmt(x.gained)} м` : 'не пройден'));
      })),
      h('section', { class: 'reveal' },
        h('div', { class: 'zone-kicker' }, 'Как далеко докатили ком другие команды'),
        boardList(board, 'Вы первая команда, которая доиграла до конца!')),
      h('div', { class: 'task-actions' }, h('a', { class: 'btn primary', href: '#/play' }, 'Новая игра')));
  }
}
