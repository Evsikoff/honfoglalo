import { h, fill, plural } from './dom.js';
import { roundWindow } from './round-window.js';
import { memoryTitle } from './memory.js';
import { wellsTitle } from './wells.js';
import { swarmTitle } from './swarm.js';
import { orchTitle } from './orch.js';
import { chaosTitle } from './chaos.js';

const titles = [
  null,
  'Позовите того, кто знает',
  memoryTitle,
  wellsTitle,
  swarmTitle,
  orchTitle,
  chaosTitle,
];

export function mountTotals(root, { icon, fmt, voice }) {
  const shell = roundWindow(root, { title: 'Итоги', icon, onReady() {} });
  const { frame, stage, caption } = shell;
  frame.classList.add('totals-round');
  const dialog = debriefDialog();
  frame.append(dialog.el);
  let state = null;
  let teams = [];

  return {
    render(next, board) {
      const same = state && state.version === next.version && JSON.stringify(teams) === JSON.stringify(board || []);
      if (same) return;
      state = next;
      teams = board || [];
      draw();
    },
    destroy() {
      dialog.el.close();
      voice.stop();
      shell.destroy();
    },
  };

  function draw() {
    caption.textContent = `iTeam Lead  —  ${state.team_name}  —  Итоги.`;
    const won = (state.history || []).filter((x) => x.success).length;
    const guest = state.me == null;
    fill(stage, h('div', { class: 'totals-layout' },
      h('p', { class: `totals-banner ${state.distance > 0 ? 'ok' : 'bad'}` },
        h('b', {}, state.distance > 0 ? `Релиз докатился до ${fmt(state.distance)} м` : 'Ком не сдвинулся с места'),
        h('span', {}, guest
          ? `Команда «${state.team_name}» уже доиграла.`
          : `Пройдено раундов: ${won} из 6. В команде ${state.members.length} ${plural(state.members.length, 'человек', 'человека', 'человек')}.`)),
      h('div', { class: 'totals-grid' },
        h('section', { class: 'totals-panel' },
          h('h2', {}, 'Раунды'),
          h('ol', { class: 'totals-rounds' }, [1, 2, 3, 4, 5, 6].map((no) => {
            const x = (state.history || []).find((y) => y.round === no);
            return h('li', { class: x && x.success ? 'ok' : 'bad' },
              h('span', { class: 'totals-no' }, no),
              h('span', {}, titles[no]),
              h('b', {}, x && x.success ? `+${fmt(x.gained)} м` : 'не пройден'));
          }))),
        h('section', { class: 'totals-panel' },
          h('h2', {}, 'Рейтинг команд'),
          boardList(teams, fmt))),
      h('div', { class: 'totals-actions' },
        h('a', { class: 'win-start win-button totals-btn', href: '#/play' }, 'Новая игра'),
        failedRound(state.history) ? h('button', {
          class: 'win-button totals-btn totals-debrief', type: 'button', onclick: () => dialog.el.showModal(),
        }, h('img', { class: 'totals-debrief-icon', src: 'debrief-plane.png', alt: '', width: 28, height: 28 }), 'Разбор полётов') : null,
        h('a', { class: 'win-button totals-btn', href: '#/play' }, icon('team', 22), 'Лобби'))));
    voice.stop();
  }
}

function failedRound(history) {
  return [1, 2, 3, 4, 5, 6].some((no) => !(history || []).find((x) => x.round === no)?.success);
}

function debriefDialog() {
  const caption = h('b', { id: 'totals-debrief-caption' }, 'Разбор полётов');
  const close = h('button', { class: 'win-close', type: 'button', 'aria-label': 'Закрыть' }, '×');
  const el = h('dialog', { class: 'win-frame win-dialog totals-dialog', 'aria-labelledby': 'totals-debrief-caption' },
    h('header', { class: 'win-bar' }, caption, close),
    h('div', { class: 'win-info' }, h('p', {}, 'Разбор полётов появится позже.')),
    h('button', { class: 'win-ok', type: 'button' }, 'OK'));
  const hide = () => el.close();
  close.addEventListener('click', hide);
  el.querySelector('.win-ok').addEventListener('click', hide);
  return { el };
}

function boardList(teams, fmt) {
  if (!teams.length) return h('p', { class: 'totals-empty' }, 'Пока нет других результатов.');
  const top = Math.max(1, ...teams.map((t) => t.distance));
  return h('ol', { class: 'totals-board' }, teams.map((t) =>
    h('li', { class: t.current ? 'current' : null },
      h('span', { class: 'totals-place' }, t.place),
      h('span', { class: 'totals-name' }, t.team_name, t.current ? h('span', { class: 'totals-you' }, 'вы') : null),
      h('span', { class: 'totals-bar', 'aria-hidden': 'true' }, h('i', { style: `width:${(t.distance / top) * 100}%` })),
      h('span', { class: 'totals-dist' }, `${fmt(t.distance)} м`),
      h('span', { class: 'totals-meta' }, boardMeta(t)))));
}

function boardMeta(t) {
  const games = t.games > 1 ? ` · лучшая из ${t.games} ${plural(t.games, 'игры', 'игр', 'игр')}` : '';
  if (t.finished) {
    return `${t.members} ${plural(t.members, 'человек', 'человека', 'человек')} · пройдено ${t.rounds_won} из 6${games}`;
  }
  return `играет · раунд ${t.round}${games}`;
}
