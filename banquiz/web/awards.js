import { h, fill, plural } from './dom.js';

export const awards = [
  { code: 'contact', series: 0, name: 'Есть контакт!',
    description: 'Первый человек открыл вашу секретную ссылку.',
    rule: 'Достаточно одного перехода по ссылке на вашу партию. Учитываются и новые, и уже знакомые с игрой пользователи.' },
  { code: 'quorum', series: 0, name: 'Кворум собран',
    description: 'К вам в одну партию присоединились трое коллег. Можно играть!',
    rule: 'Соберите в одной партии минимум четырёх участников, включая себя. Открытия ссылки без вступления в команду не засчитываются.' },
  { code: 'high-five', series: 0, name: 'Дай пять!',
    description: 'По вашим ссылкам в игру зашли пять разных человек.',
    rule: 'Пригласите пять разных пользователей. Можно собрать их в разных партиях. Повторный переход одного человека счётчик не увеличивает.' },
  { code: 'word-of-mouth', series: 0, name: 'Сарафанное радио',
    description: 'По вашим приглашениям в игру зашли десять разных человек.',
    rule: 'Пригласите десять разных пользователей за любое число партий. Даже если ссылку переслали, приглашение засчитывается создателю партии.' },
  { code: 'first-round', series: 1, name: 'Первый пошёл!',
    description: 'Ваша команда впервые выиграла раунд.',
    rule: 'Выиграйте любой раунд в роли тимлида. Важен успешный результат раунда, независимо от заработанных метров.' },
  { code: 'five-rounds', series: 1, name: 'Победная пятёрка',
    description: 'Вы привели команду к победе в пяти раундах.',
    rule: 'Выиграйте пять раундов в роли тимлида. Победы суммируются по всем вашим партиям и могут идти с перерывами.' },
  { code: 'clean-release', series: 1, name: 'Чистый релиз',
    description: 'Шесть раундов в одной партии. Шесть побед!',
    rule: 'Завершите партию в роли тимлида с результатом 6 из 6. Победы в разных партиях для этого вымпела не складываются.' },
  { code: 'practice', series: 2, name: 'Сразу в дело',
    description: 'Вы прошли первый курс и победили в его мини-игре.',
    rule: 'Завершите любой курс и выиграйте связанную с ним мини-игру. Подойдут и «Теория», и «Разбор полётов».' },
  { code: 'five-courses', series: 2, name: 'Пять с плюсом',
    description: 'Вы прошли пять разных курсов и победили во всех пяти мини-играх.',
    rule: 'Завершите пять разных курсов и выиграйте мини-игру каждого из них. Повторы одного курса считаются один раз.' },
  { code: 'master', series: 2, name: 'Магистр iTeam Lead',
    description: 'Вы прошли все 11 курсов и победили в каждой мини-игре.',
    rule: 'Завершите всю программу и выиграйте каждую из 11 мини-игр. Число попыток не ограничено. Тренировочные победы не учитываются.' },
];

const series = ['Приглашения', 'Победы', 'Обучение'];
const dates = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' });

export function awardCollection(rows, seen) {
  const byCode = new Map(rows.map(row => [row.code, row]));
  return awards.map(item => {
    const row = byCode.get(item.code);
    if (!row || !Number.isInteger(row.target) || !Number.isInteger(row.progress) || row.target < 1) {
      throw new Error('Не удалось получить данные о наградах.');
    }
    return { ...item, ...row, fresh: !!row.awarded_at && !seen.has(item.code) };
  });
}

function renderCollection(content, items, icon) {
  const earned = items.filter(item => item.awarded_at);
  const fresh = earned.filter(item => item.fresh);
  const panel = h('div', { class: 'award-detail', 'aria-live': 'polite' });
  const grid = h('div', { class: 'award-grid', 'aria-label': 'Коллекция вымпелов', role: 'group' });
  const figure = (item, size) => icon(item.code, size, 'awards.svg');
  const first = fresh.at(-1) || earned.at(-1) || items[0];
  const buttons = items.map(item => {
    const label = item.awarded_at ? dates.format(new Date(item.awarded_at)) : `${item.progress} из ${item.target}`;
    return h('button', { type: 'button', class: 'award-tile' + (item.awarded_at ? '' : ' locked'),
      onclick: () => select(item), title: item.rule },
      figure(item, 94), item.fresh ? h('small', { class: 'award-new' }, 'Новая') : null,
      h('b', {}, item.name), h('span', {}, label),
      item.awarded_at ? null : h('progress', { max: item.target, value: item.progress, 'aria-label': item.name }));
  });
  function select(item) {
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(items[i] === item)));
    const date = item.awarded_at && dates.format(new Date(item.awarded_at));
    const tag = !date ? 'Как получить' : item.from_history ? 'За прошлые достижения' : 'Получено';
    fill(panel, figure(item, 88), h('div', {},
      h('small', {}, `${series[item.series]} · ${tag}`, date ? ' · ' + date : ''),
      h('h2', {}, item.name), h('p', {}, date ? item.description : item.rule)));
  }
  grid.append(...buttons);
  const n = fresh.length;
  fill(content, h('div', { class: 'award-status' },
    h('b', {}, `Получено ${earned.length} из ${items.length}`),
    h('progress', { value: earned.length, max: items.length, 'aria-label': 'Получено наград' }),
    n ? h('b', {}, `+${n} ${plural(n, 'новая награда', 'новые награды', 'новых наград')}`) : null),
    panel, grid);
  select(first);
}

export function awardsShortcut({ api, userId, popup, dialog, icon, signal }) {
  const key = 'banquiz.seen_awards.' + userId;
  let seen = new Set();
  try { seen = new Set(JSON.parse(localStorage.getItem(key) || '[]')); } catch { /* Хранилище отключено. */ }
  const counter = h('b', { class: 'award-counter', hidden: true });
  const button = h('button', { class: 'win-shortcut award-shortcut', type: 'button', 'aria-haspopup': 'dialog',
    'aria-label': 'Мои награды', onclick: show }, icon('awards', 80), h('span', {}, 'Мои награды'), counter);
  let pending, audio, active;
  function stop() {
    active = null;
    audio?.pause();
  }
  signal.addEventListener('abort', stop, { once: true });
  dialog.addEventListener('close', stop, { signal });

  async function fetchItems() {
    const request = new AbortController();
    const cancel = () => request.abort();
    const timer = setTimeout(() => request.abort(new Error('Сервер не ответил вовремя.')), 15000);
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const rows = await api('GET', '/api/team/awards', undefined, { signal: request.signal });
      return awardCollection(rows, seen);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    }
  }
  function refresh() {
    // Загрузка наград не задерживает открытие лобби.
    pending ??= display().finally(() => { pending = null; });
    return pending;
  }
  async function display() {
    try {
      const items = await fetchItems();
      if (signal.aborted) return;
      const n = items.filter(item => item.fresh).length;
      if (!active || !dialog.open || !dialog.contains(active)) {
        counter.hidden = !n;
        counter.textContent = n;
        button.title = n ? `Новых наград — ${n}` : 'Мои награды';
        return;
      }
      renderCollection(active, items, icon);
      counter.hidden = true;
      button.title = 'Мои награды';
      if (n) {
        active.classList.add('celebrate');
        for (const item of items) if (item.fresh) seen.add(item.code);
        try { localStorage.setItem(key, JSON.stringify([...seen])); } catch { /* Сеанс без хранилища. */ }
        audio = new Audio('bugle-1.mp3');
        audio.play().catch(() => {});
      }
    } catch (e) {
      if (active && dialog.open && dialog.contains(active)) {
        fill(active, h('p', { class: 'win-info db-status', role: 'alert' }, e.message,
          h('button', { type: 'button', onclick: show }, 'Повторить')));
      }
    }
  }
  function show() {
    active = h('div', { class: 'award-window' }, h('p', { class: 'win-info', role: 'status' }, 'Загружаем награды…'));
    popup('Мои награды', active, { symbol: 'awards', closeLabel: 'Закрыть' });
    refresh();
  }
  window.addEventListener('banquiz:course-win', async () => {
    await pending;
    if (!signal.aborted) refresh();
  }, { signal });
  refresh();
  return button;
}
