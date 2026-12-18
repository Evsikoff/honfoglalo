// Командная игра «Снежный ком»: лобби (#/play) и игровой экран (#/team/<id>).
// Правила и то, что видит каждый игрок, решает сервер (team.go); страница только показывает
// партию и отправляет действия. О переменах узнаёт длинным опросом: запрос с номером версии
// сервер держит, пока партия не изменится.

import { h, fill, plural } from './dom.js';
import { createBall, createTrack, ballRadius } from './snowball.js';

const NAME_KEY = 'banquiz.player_name';
const GAMES_KEY = 'banquiz.team_games';
const LETTERS = ['А', 'Б', 'В', 'Г'];

const ROUNDS = [
  null,
  {
    title: 'Позовите того, кто знает', reward: 'S',
    task: 'Один вопрос. Ответить может любой из команды — засчитывается первый ответ. Не уверены? Отправьте ссылку тому, кто знает.',
  },
  {
    title: 'Договоритесь', reward: 'S + 1',
    task: 'Один вопрос. Ответить должен каждый, и все — правильно. Ответов друг друга не видно: обсуждайте вслух.',
  },
  {
    title: 'Соберите вопрос по частям', reward: 'S + 2',
    task: 'Каждый видит только часть вопроса: кто-то текст, кто-то один вариант. Все видят, достался ли кому-нибудь правильный вариант. '
      + 'Если нет — зовите в игру ещё людей. Если да — вычислите, какой вариант верный и у кого он: этот человек нажимает «Мой вариант — правильный».',
  },
  {
    title: 'Четыре из четырёх', reward: 'S × 2',
    task: 'Четыре вопроса: три простых и один сложный. Каждый отвечает на все четыре, и все ответы должны быть верными.',
  },
  {
    title: 'Вопросы отдельно, ответы отдельно', reward: 'S × 3',
    task: 'Одни видят только четыре вопроса, другие — по набору вариантов к вопросу, которого не видят. '
      + 'Читайте вопросы вслух, а хранители наборов пусть выберут правильные варианты.',
  },
  {
    title: 'Всё вперемешку', reward: 'S × 4',
    task: 'Одни видят четыре вопроса, другие — все шестнадцать вариантов вперемешку. Выберите четыре правильных. Возможно, это невозможно.',
  },
];
const MASS_ROUNDS = new Set([2, 4, 5, 6]);

// ------------------------------------------------------------------ помощники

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

function rememberGame(id, team) {
  const list = load(GAMES_KEY, []).filter((g) => g && g.id !== id);
  list.unshift({ id, team, at: Date.now() });
  save(GAMES_KEY, list.slice(0, 10));
}

function gameLink(id) {
  return `${location.origin}${location.pathname}#/team/${id}`;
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
      h('span', { class: 'board-meta' },
        t.finished
          ? `${t.members} ${plural(t.members, 'человек', 'человека', 'человек')} · пройдено ${t.rounds_won} из 6`
          : `играет · раунд ${t.round}`))));
}

// ------------------------------------------------------------------ лобби

export function mountLobby(root, { api }) {
  let alive = true;
  const st = { cat: null, topics: new Set(), subs: new Set(), open: new Set(), busy: false };

  async function start() {
    fill(root, loading('Загружаем темы…'));
    try {
      st.cat = await api('GET', '/api/team/catalog');
    } catch (e) {
      if (alive) fill(root, errorPanel('Не удалось открыть лобби', e.message, start));
      return;
    }
    if (alive) build();
  }
  start();
  return { destroy() { alive = false; } };

  function build() {
    const cat = st.cat;
    for (const t of cat.topics) {
      st.topics.add(t.id); // по умолчанию выбрано всё
      for (const s of t.subtopics) st.subs.add(s.id);
    }
    const count = { topic: new Map(), sub: new Map(), general: new Map() };
    const inc = (m, k) => m.set(k, (m.get(k) || 0) + 1);
    for (const q of cat.questions) {
      for (const l of q.links) {
        inc(count.topic, l.topic);
        if (l.subtopics.length === 0) inc(count.general, l.topic);
        for (const s of l.subtopics) inc(count.sub, s);
      }
    }

    const teamInput = h('input', { class: 'input', id: 'lobby-team', maxlength: cat.limits.team_name, autocomplete: 'off', placeholder: 'Например, «Платёжный шлюз»' });
    const sizeInput = h('input', { class: 'input size-input', id: 'lobby-size', type: 'number', min: cat.min_size, max: cat.max_size, value: cat.min_size, inputmode: 'numeric' });
    const nameInput = h('input', { class: 'input', id: 'lobby-name', maxlength: cat.limits.player_name, autocomplete: 'nickname', value: load(NAME_KEY, '') });
    const massNote = h('p', { class: 'hint' });
    const tree = h('ul', { class: 'topic-tree' });
    const ball = createBall();
    const poolText = h('div', { class: 'pool-count' });
    const poolParts = h('p', { class: 'muted small' });
    const ready = h('p', { class: 'pool-ready' });
    const status = h('div', { class: 'status-box', 'aria-live': 'polite' });
    const startBtn = h('button', { class: 'btn primary start-btn', type: 'submit' }, 'Начать игру');

    const matches = (q) => q.links.some((l) => (l.subtopics.length === 0
      ? st.topics.has(l.topic)
      : l.subtopics.some((s) => st.subs.has(s))));

    function updateMass() {
      const n = Math.max(cat.min_size, Number(sizeInput.value) || cat.min_size);
      const mass = 1 + 0.1 * (n - cat.min_size);
      massNote.textContent = n > cat.min_size
        ? `Снежная масса ×${fmt(mass)}: каждый налипает на ком новым слоем. В раундах 2, 4, 5 и 6, где отвечают все, ком катится на ${Math.round((mass - 1) * 100)}% дальше — но ошибиться может любой.`
        : `Снежная масса ×1. С каждым человеком сверх ${cat.min_size} ком тяжелеет на 10% и в раундах, где отвечают все, катится дальше.`;
    }

    function updatePool() {
      let easy = 0, hard = 0, numbers = 0;
      for (const q of cat.questions) {
        if (!matches(q)) continue;
        if (q.kind === 'number') numbers++;
        else if (q.hard) hard++;
        else easy++;
      }
      const pool = easy + hard + numbers;
      const choice = easy + hard;
      ball.update({ radius: ballRadius(pool, cat.questions.length, 0, { min: 34, max: 128, base: 34, poolPart: 94, perMember: 0 }), layers: 0 });
      poolText.textContent = `${pool} ${plural(pool, 'вопрос', 'вопроса', 'вопросов')}`;
      poolParts.textContent = `С вариантами: ${easy} ${plural(easy, 'простой', 'простых', 'простых')} и ${hard} ${plural(hard, 'сложный', 'сложных', 'сложных')}; с числом (пристрелочных): ${numbers}`;
      const okChoice = choice >= cat.need.choice;
      ready.className = `pool-ready ${okChoice ? 'ok' : 'bad'}`;
      if (!okChoice) {
        ready.textContent = `Для игры нужно хотя бы ${cat.need.choice} вопросов с вариантами, а выбрано ${choice}. Добавьте темы или подтемы.`;
      } else if (numbers < cat.need.number) {
        ready.textContent = `Хватит на игру. Пристрелочных вопросов в выбранных темах ${numbers} из ${cat.need.number}: остальные возьмём из других тем.`;
      } else {
        ready.textContent = 'Хватит на игру. Чем больше выборка, тем больше ком.';
      }
      startBtn.disabled = st.busy || !okChoice;
    }

    function topicItems(t) {
      const items = t.subtopics.map((s) => ({ kind: 's', id: s.id }));
      if ((count.general.get(t.id) || 0) > 0 || t.subtopics.length === 0) items.unshift({ kind: 't', id: t.id });
      return items;
    }
    const isOn = (it) => (it.kind === 't' ? st.topics.has(it.id) : st.subs.has(it.id));
    const setOn = (it, on) => {
      const set = it.kind === 't' ? st.topics : st.subs;
      if (on) set.add(it.id);
      else set.delete(it.id);
    };

    function renderTree() {
      fill(tree, cat.topics.map((t) => {
        const items = topicItems(t);
        const on = items.filter(isOn).length;
        const box = h('input', { type: 'checkbox', checked: items.length > 0 && on === items.length });
        box.indeterminate = on > 0 && on < items.length;
        box.addEventListener('change', () => {
          const all = on === items.length;
          for (const it of items) setOn(it, !all);
          setOn({ kind: 't', id: t.id }, !all);
          changed();
        });
        const open = st.open.has(t.id);
        const subCount = t.subtopics.length;
        return h('li', { class: 'tt-topic' },
          h('div', { class: 'tt-row' },
            h('label', { class: 'check' }, box, h('span', { class: 'tt-name' }, t.name)),
            h('span', { class: 'tt-count' }, count.topic.get(t.id) || 0),
            subCount ? h('button', {
              class: 'btn link tt-toggle', type: 'button', 'aria-expanded': String(open),
              onclick: () => { if (open) st.open.delete(t.id); else st.open.add(t.id); renderTree(); },
            }, `${open ? '▾' : '▸'} ${subCount} ${plural(subCount, 'подтема', 'подтемы', 'подтем')}`) : null),
          open ? h('ul', { class: 'tt-subs' },
            (count.general.get(t.id) || 0) > 0 ? subRow({ kind: 't', id: t.id }, 'Без подтемы', count.general.get(t.id), true) : null,
            t.subtopics.map((s) => subRow({ kind: 's', id: s.id }, s.name, count.sub.get(s.id) || 0))) : null);
      }));
    }

    function subRow(it, name, n, general = false) {
      const box = h('input', { type: 'checkbox', checked: isOn(it), disabled: n === 0 });
      box.addEventListener('change', () => { setOn(it, box.checked); changed(); });
      return h('li', { class: `tt-sub${n === 0 ? ' empty' : ''}` },
        h('label', { class: 'check' }, box, h('span', { class: general ? 'tt-general' : null }, name)),
        h('span', { class: 'tt-count' }, n));
    }

    function changed() {
      renderTree();
      updatePool();
    }

    function setAll(on) {
      for (const t of cat.topics) {
        setOn({ kind: 't', id: t.id }, on);
        for (const s of t.subtopics) setOn({ kind: 's', id: s.id }, on);
      }
      changed();
    }

    function showStatus(text) {
      fill(status, text ? h('div', { class: 'status error' }, text) : null);
    }

    async function create(e) {
      e.preventDefault();
      const team = teamInput.value.trim();
      const name = nameInput.value.trim();
      const size = Number(sizeInput.value);
      if (!team) { showStatus('Введите название команды'); teamInput.focus(); return; }
      if (!Number.isInteger(size) || size < cat.min_size || size > cat.max_size) {
        showStatus(`В команде должно быть от ${cat.min_size} до ${cat.max_size} человек`);
        sizeInput.focus();
        return;
      }
      if (!name) { showStatus('Введите ваше имя: его увидит команда'); nameInput.focus(); return; }
      showStatus(null);
      st.busy = true;
      startBtn.disabled = true;
      startBtn.textContent = 'Лепим ком…';
      try {
        const res = await api('POST', '/api/team/games', {
          team_name: team, team_size: size, player_name: name,
          topic_ids: [...st.topics], subtopic_ids: [...st.subs],
        });
        save(NAME_KEY, name);
        rememberGame(res.id, team);
        location.hash = `#/team/${res.id}`;
      } catch (err) {
        showStatus(err.message);
      } finally {
        st.busy = false;
        startBtn.textContent = 'Начать игру';
        if (alive) updatePool();
      }
    }

    sizeInput.addEventListener('input', updateMass);
    const board = h('div', {}, loading('Загружаем рекорды…'));
    const mine = load(GAMES_KEY, []).filter((g) => g && g.id).slice(0, 5);

    fill(root,
      h('section', { class: 'lobby' },
        h('header', { class: 'lobby-head' },
          h('h1', {}, 'Снежный ком'),
          h('p', { class: 'muted' }, 'Командная игра на шесть раундов. Отвечайте вместе — и ком с релизом покатится дальше.')),
        h('div', { class: 'lobby-grid' },
          h('form', { class: 'panel lobby-form', onsubmit: create, novalidate: true },
            h('div', { class: 'lobby-fields' },
              h('label', { class: 'field', for: 'lobby-team' }, h('span', { class: 'label' }, 'Название команды'), teamInput),
              h('label', { class: 'field', for: 'lobby-size' }, h('span', { class: 'label' }, 'Сколько вас'), sizeInput),
              h('label', { class: 'field', for: 'lobby-name' }, h('span', { class: 'label' }, 'Ваше имя'), nameInput)),
            massNote,
            h('fieldset', { class: 'field' },
              h('legend', {}, 'Темы и подтемы'),
              h('div', { class: 'tt-tools' },
                h('button', { class: 'btn link', type: 'button', onclick: () => setAll(true) }, 'Выбрать все'),
                h('button', { class: 'btn link', type: 'button', onclick: () => setAll(false) }, 'Снять все')),
              tree),
            status,
            startBtn),
          h('aside', { class: 'panel lobby-ball' },
            h('div', { class: 'ball-stage' }, ball.el),
            poolText, poolParts, ready)),
        mine.length ? h('section', { class: 'panel lobby-mine' },
          h('h2', {}, 'Ваши игры'),
          h('ul', { class: 'mine-list' }, mine.map((g) =>
            h('li', {}, h('a', { href: `#/team/${g.id}` }, g.team || 'Игра'),
              h('span', { class: 'muted small' }, new Date(g.at).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })))))) : null,
        h('section', { class: 'panel lobby-board' },
          h('h2', {}, 'Как далеко докатили ком другие команды'),
          board)));

    updateMass();
    renderTree();
    updatePool();
    teamInput.focus();

    api('GET', '/api/team/leaderboard').then(
      (res) => { if (alive) fill(board, boardList(res.teams, 'Пока ни одна команда не играла. Будьте первыми!')); },
      (e) => { if (alive) fill(board, h('p', { class: 'muted' }, e.message)); });
  }
}

// ------------------------------------------------------------------ игровой экран

export function mountTeamGame(root, { api, id }) {
  let alive = true;
  let v = null; // последнее состояние партии
  let version = null;
  let busy = false;
  let flash = null; // ошибка последнего действия
  let flashTimer = null;
  let board = [];
  let remembered = false;
  const drafts = {}; // введённое в поля: переживает перерисовку
  const picks = {}; // раунд 1: выбранный, но ещё не отправленный вариант
  const keys = {};

  const zones = {
    link: h('section', { class: 'tzone tz-link', 'aria-label': 'Ссылка и команда' }),
    round: h('section', { class: 'tzone tz-round', 'aria-label': 'Раунд и задание' }),
    task: h('section', { class: 'tzone tz-task', 'aria-label': 'Задание', 'aria-live': 'polite' }),
    track: h('section', { class: 'tzone tz-track', 'aria-label': 'Снежный ком' }),
  };
  const track = createTrack();
  const trackCaption = h('div', { class: 'track-caption' });
  zones.track.append(track.el, trackCaption);
  fill(root, h('div', { class: 'tgame' }, zones.link, zones.round, zones.task, zones.track));
  fill(zones.task, loading('Подключаемся к игре…'));
  poll();

  return { destroy() { alive = false; clearTimeout(flashTimer); } };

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
          fill(root, errorPanel(e.status === 404 ? 'Игра не найдена' : 'Нет доступа', e.message));
          alive = false;
          return;
        }
        failures++;
        setFlash(`Связь с сервером прервалась, переподключаемся… (${e.message})`);
        await new Promise((r) => setTimeout(r, Math.min(10000, 1000 * 2 ** Math.min(failures, 4))));
      }
    }
  }

  function apply(next) {
    const phaseChanged = !v || v.phase !== next.phase || v.round !== next.round;
    v = next;
    version = next.version;
    if (next.me != null && !remembered) {
      remembered = true;
      rememberGame(id, next.team_name);
    }
    if (flash && flash.startsWith('Связь')) flash = null;
    document.title = `${next.team_name} — Снежный ком`;
    render();
    if (phaseChanged) loadBoard();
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
    busy = true;
    flash = null;
    renderTask();
    try {
      const next = await api('POST', path, body);
      if (alive && (!v || next.version >= v.version)) apply(next);
    } catch (e) {
      if (alive) setFlash(e.message);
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
    renderLink();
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
      return [
        steps,
        h('div', { class: 'zone-kicker' }, `Раунд ${v.round} из 6`),
        h('h2', {}, r.title),
        h('p', { class: 'round-task' }, r.task),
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
        q.hard ? h('span', { class: 'badge hard' }, 'сложный') : null),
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
      case 2:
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
    const mine = t.part_kind === 'question'
      ? h('div', { class: 'part question' },
        h('div', { class: 'zone-kicker' }, 'Вам достался текст вопроса'),
        h('p', { class: 'qtext' }, t.part_text),
        h('p', { class: 'muted small' }, 'Прочитайте его команде: варианты ответа у других.'))
      : t.part_kind === 'option'
        ? h('div', { class: 'part option-part' },
          h('div', { class: 'zone-kicker' }, 'Вам достался один вариант ответа'),
          h('p', { class: 'part-option' }, t.part_text),
          confirmButton('Мой вариант — правильный', 'Точно? Нажмите ещё раз', () => act({ type: 'claim' }), { disabled: !t.correct_shown || busy }),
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
        h('li', {}, q.text, q.hard ? h('span', { class: 'badge hard' }, 'сложный') : null))) : null,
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
        ? h('p', { class: 'role-note' }, h('b', {}, 'Вы видите все варианты. '), 'Выбор общий для всех, у кого варианты: договоритесь и отметьте ровно четыре правильных.')
        : h('p', { class: 'role-note' }, h('b', {}, 'Вы видите вопросы. '), 'Читайте их вслух: варианты вперемешку у других, и выбирают они.'),
      t.questions ? h('ol', { class: 'qlist-plain' }, t.questions.map((q) =>
        h('li', {}, q.text, q.hard ? h('span', { class: 'badge hard' }, 'сложный') : null))) : null,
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
      questionCard({ text: c.text }, null,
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
