// Вход по ID устройства. На главной заставка запускается одновременно со входом.

import { h, fill } from './dom.js';
import { mountMenu } from './menu.js';
import { mountEditor } from './editor.js';
import { mountLobby, mountTeamGame, teamRoute } from './team.js';

import { api, deviceId } from './api.js';
import { resumeCourseEvents } from './course-progress.js';
export { api, deviceId };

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
  const initialGame = teamRoute(location.hash);
  const linkGame = initialGame?.invited ? initialGame.id : undefined;
  try {
    user = await api('POST', '/api/login', { device_id: deviceId(), link_game_id: linkGame });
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
  resumeCourseEvents();
  balanceEl.textContent = Number(user.balance || 0).toLocaleString('ru-RU');
  balanceBox.hidden = false;
  window.addEventListener('hashchange', onHashChange);
  window.addEventListener('beforeunload', (e) => {
    if (current && current.isDirty && current.isDirty()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  route(linkGame);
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

function route(loggedLink) {
  const hash = location.hash || '#/';
  const sections = available();
  const section = sections.find((s) => s.hash === hash);
  // игра по секретной ссылке: #/team/<id>
  const game = teamRoute(hash);
  if (game && sections.some((s) => s.code === 'play')) {
    // В уже открытой вкладке меняется только hash, повторного boot() нет.
    if (game.invited && game.id !== loggedLink) {
      api('POST', '/api/login', { device_id: deviceId(), link_game_id: game.id }, { keepalive: true })
        .catch(() => console.warn('Не удалось записать переход по приглашению'));
    }
    show(hash, 'iTeam Lead', (root) => mountTeamGame(root, { api, id: game.id }));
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
