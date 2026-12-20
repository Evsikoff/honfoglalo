// Вход по ID устройства. На главной заставка запускается одновременно со входом.

import { h, fill } from './dom.js';
import { mountMenu } from './menu.js';
import { mountEditor } from './editor.js';
import { mountLobby, mountTeamGame } from './team.js';

// ------------------------------------------------------------------ устройство и API

const DEVICE_KEY = 'banquiz.device_id';
let memoryDeviceId = null;

// ID устройства: случайный UUID, создаётся при первом заходе и хранится в браузере.
// Он же — ключ входа, поэтому должен быть непредсказуемым.
export function deviceId() {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = newUUID();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    // браузер не даёт хранить данные (например, приватный режим): живём до перезагрузки
    memoryDeviceId ||= newUUID();
    return memoryDeviceId;
  }
}

function newUUID() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const x = [...b].map((v) => v.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

export async function api(method, path, body) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId() },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('Нет связи с сервером. Проверьте интернет и попробуйте ещё раз');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    // пустой или не JSON-ответ
  }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Ошибка сервера (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// ------------------------------------------------------------------ разделы

// Порядок команд в меню
const SECTIONS = [
  { code: 'play', key: 'F8', label: 'Играть', hash: '#/play', title: 'iTeam Lead', render: renderPlay },
  { code: 'manage_content', key: 'Delete', label: 'Редактировать вопросы', hash: '#/editor', title: 'Редактор вопросов', render: renderEditor },
];

const view = document.getElementById('view');
const menuLink = document.getElementById('menu-link');
const balanceBox = document.getElementById('balance-box');
const balanceEl = document.getElementById('balance');

let user = null;
let current = null; // открытый раздел: {canLeave(), isDirty(), destroy()}
let currentHash = null;

boot();

async function boot() {
  if (!location.hash || location.hash === '#/') {
    show('#/', 'iTeam Lead', mountMenu);
  } else {
    document.body.classList.remove('bios-mode');
    fill(view, h('div', { class: 'loading' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Входим…'));
  }
  try {
    user = await api('POST', '/api/login', { device_id: deviceId() });
  } catch (e) {
    show('#/', 'Не удалось войти', (root) => {
      fill(root,
        h('section', { class: 'panel narrow center' },
          h('h1', {}, 'Не удалось войти'),
          h('p', { class: 'muted' }, e.message),
          h('button', { class: 'btn primary', onclick: boot }, 'Повторить')));
    });
    return;
  }
  balanceEl.textContent = Number(user.balance || 0).toLocaleString('ru-RU');
  balanceBox.hidden = false;
  window.addEventListener('hashchange', onHashChange);
  window.addEventListener('beforeunload', (e) => {
    if (current && current.isDirty && current.isDirty()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  route();
}

function available() {
  const codes = new Set(user.user_privileges.map((p) => p.code));
  return SECTIONS.filter((s) => codes.has(s.code));
}

function onHashChange() {
  if (current && current.canLeave && !current.canLeave()) {
    history.replaceState(null, '', currentHash); // остаёмся, где были
    return;
  }
  route();
}

function route() {
  const hash = location.hash || '#/';
  const sections = available();
  const section = sections.find((s) => s.hash === hash);
  // игра по секретной ссылке: #/team/<id>
  const game = /^#\/team\/([0-9a-f-]{36})$/.exec(hash);
  if (game && sections.some((s) => s.code === 'play')) {
    show(hash, 'iTeam Lead', (root) => mountTeamGame(root, { api, id: game[1] }));
    return;
  }
  if (section) {
    show(hash, section.title, section.render);
    return;
  }
  if (hash !== '#/') {
    location.replace('#/'); // нет такого раздела или нет права на него
    return;
  }
  if (sections.length > 0) {
    if (!current?.setSections) show('#/', 'iTeam Lead', mountMenu);
    current.setSections(sections);
  } else {
    show('#/', 'Нет доступа', renderNoAccess);
  }
}

function show(hash, title, render) {
  if (current && current.destroy) current.destroy();
  currentHash = hash;
  document.body.classList.toggle('bios-mode', render === mountMenu);
  document.body.classList.toggle('lobby-mode', render === renderPlay);
  current = render(view) || null;
  menuLink.hidden = hash === '#/';
  document.title = title === 'iTeam Lead' ? title : `${title} — iTeam Lead`;
  window.scrollTo(0, 0);
}

function renderPlay(root) {
  return mountLobby(root, { api, balance: user.balance, userId: user.user_id });
}

function renderEditor(root) {
  return mountEditor(root, { api });
}

function renderNoAccess(root) {
  fill(root,
    h('section', { class: 'panel narrow center' },
      h('h1', {}, 'Нет доступа'),
      h('p', { class: 'muted' }, 'У вашей учётной записи пока нет прав. Обратитесь к администратору.')));
}
