import { h, fill, plural } from './dom.js';
import { roundWindow, invitation, portrait } from './round-window.js';
import { celebration } from './bugle.js';
import { calibrationResult, createNumberRound } from './calibration.js';
import { mountReleaseRoll, releaseRollCourse, releaseRollState, shouldPlayReleaseRoll } from './release-roll.js';
import { playSfx } from './sounds.js';

const title = 'Раунд 1. Ad-hoc.';

export function mountAdHoc(root, { opening, act, restart, joinForm, parseNumber, icon, link, fmt, voice }) {
  let v, me, busy, lastScreen, win, roll, rollAnim;
  let targetSounded = false, teamFullAnnounced = false;
  const shell = roundWindow(root, { title, icon, opening, onReady() {
    if (v) draw();
    else fill(stage, h('p', {}, 'Подключаемся к игре…'));
  } });
  const { caption, bar, stage, error, frame } = shell;
  const number = createNumberRound({ stage, parseNumber, act });

  return {
    render(state, sending, flash) {
      if (state.version === v?.version && busy === sending && error.textContent === (flash || '')) return;
      const previousPhase = v?.phase;
      v = state;
      busy = sending;
      me = v.members.find(m => m.id === v.me);
      if (me?.captain && v.phase === 'gather' && !v.result) {
        win ??= celebration(v.id);
        // Только переход после ответа. Повторный опрос и перезагрузка не запускают звук.
        if (previousPhase === 'task') win.show();
      }
      error.textContent = flash || '';
      if (!shell.presenting) draw();
    },
    destroy() {
      shell.destroy();
      win?.stop();
      number.destroy();
      rollAnim?.destroy();
    },
  };

  function draw() {
    caption.textContent = `iTeam Lead  —  ${v.team_name}  —  ${title}`;
    const congratulating = me?.captain && v.phase === 'gather' && win?.pending;
    if (shouldPlayReleaseRoll(v)) roll ??= releaseRollState(v.id);
    const rolling = me && shouldPlayReleaseRoll(v) && !roll.seen;
    const screen = congratulating ? 'congrats' : rolling ? 'roll' : me ? v.phase : 'join';
    if ((congratulating || rolling) && lastScreen === screen) return;
    const timed = screen === 'calibration';
    bar.hidden = timed;
    frame.classList.toggle('ah-timed', timed);
    if (!timed && lastScreen === 'calibration') {
      // Сервер может прислать результат раньше последнего тика на экране.
      number.leave((screen === 'result' || screen === 'roll') && v.result.scores.some(p => p.timed_out),
        screen === 'result' || screen === 'roll');
    }
    if (screen !== lastScreen) {
      stage.scrollTop = 0;
      if (screen === 'gather' && v.result && v.result.success === false) playSfx('adhoc-miss.mp3');
      if (screen !== 'gather') teamFullAnnounced = false;
      if (lastScreen === 'roll') {
        rollAnim?.destroy();
        rollAnim = null;
      }
    }
    lastScreen = screen;
    if (timed) {
      voice.show(frame);
      return number.show(v, busy);
    }
    if (screen !== 'result' && screen !== 'gather' && screen !== 'roll') voice.stop();
    if (!me) {
      if (v.phase === 'calibration') return fill(stage, h('p', {}, 'Команда отвечает на вопрос. Дождитесь результатов.'));
      if (v.phase === 'finished') return fill(stage, h('p', {}, 'Игра уже закончилась.'));
      if (!stage.querySelector('.join')) fill(stage, joinForm());
      stage.querySelector('button').disabled = busy;
      return;
    }
    if (screen === 'task' && !me.captain) return fill(stage, h('p', {}, 'Тимлид отвечает на первый вопрос…'));
    const screens = { task: choice, congrats, gather, result, finished, roll: rollScreen };
    fill(stage, screens[screen]());
    if (screen === 'result' || screen === 'gather' || screen === 'roll') voice.show(frame);
  }

  function choice() {
    const q = v.task.questions[0];
    return h('div', { class: 'ah-choice' },
      h('div', { class: 'ah-paper' },
        h('p', { class: 'ah-warning' }, 'Не пугайся! Так и задумано, что ты не знаешь ответа на этот вопрос!'),
        h('h1', {}, q.text)),
      h('div', { class: 'ah-options' }, q.options.map((text, option) =>
        h('button', { disabled: busy, onclick: () => { playSfx('answer-pick.mp3'); act({ type: 'answer', question: 0, option }); } },
          h('b', {}, 'АБВГ'[option]), h('span', {}, text)))),
      h('div', { class: 'ah-hint' }, icon('team', 40), h('p', {},
        h('b', {}, 'Тренируем Ad-hoc взаимодействие с членом команды.'),
        'Определи, по какой компетенции вопрос, узнай ответ и выбери его.')));
  }

  function congrats() {
    return h('div', { class: 'ah-congrats' },
      h('div', { class: 'ah-award', role: 'status' },
        h('div', { class: 'ah-trophy', 'aria-hidden': 'true' }, icon('cup', 128)),
        h('h1', {}, 'Поздравляем!'),
        h('p', {}, 'Ответ верный! Пора собрать команду.')),
      h('button', { type: 'button', class: 'ah-action', onclick: () => {
        win.dismiss();
        draw();
      } }, 'Продолжить'));
  }

  function finished() {
    const q = v.result.questions[0];
    return h('div', { class: 'ah-end' }, h('h1', {}, 'Неверный ответ. Игра окончена.'),
      h('div', { class: 'ah-paper' },
        q.hard ? h('span', { class: 'badge hard' }, 'сложный') : null,
        h('p', {}, q.text),
        h('strong', {}, 'Правильный ответ — ', q.correct),
        q.explanation ? h('p', { class: 'ah-explain' }, q.explanation) : null),
      me.captain && h('button', { class: 'ah-action', disabled: busy, onclick: () => restart(frame) }, 'Начать заново'),
      h('a', { href: '#/play' }, 'Изменить состав команды'));
  }

  function action(startAllowed = true) {
    const next = v.phase === 'result';
    const label = me.captain ? (next || v.result?.success === false ? 'Запустить следующий раунд' : 'Запустить этап')
      : me.ready ? '✓ Готов' : next ? 'Готов к следующему раунду' : 'Готов';
    const type = me.captain ? (next ? 'next' : 'start_stage') : 'ready';
    return h('button', { class: 'ah-action', disabled: busy || (me.captain ? !startAllowed : me.ready),
      onclick: () => { if (type === 'ready') playSfx('ready.mp3'); act({ type }); } }, label);
  }

  function gather() {
    const count = v.members.filter(m => m.online).length;
    const total = Math.max(v.team_size, v.members.length);
    if (count === total) {
      if (!teamFullAnnounced) { teamFullAnnounced = true; playSfx('team-full.mp3'); }
    } else teamFullAnnounced = false;
    const seconds = v.number_seconds;
    const missed = v.result?.questions[0];
    return h('div', { class: 'ah-gather' },
      h('h1', {}, missed ? 'Неверный ответ. За первый раунд — 0 м' : 'Теперь тренируем сбор «Ad-hoc»-встречи.'),
      missed && h('div', { class: 'ah-paper ah-missed' },
        h('p', {}, missed.text), h('strong', {}, 'Правильный ответ — ', missed.correct),
        missed.explanation && h('p', { class: 'ah-explain' }, missed.explanation)),
      me.captain && h('p', {}, 'Пригласи коллег в игру, отправив им секретную ссылку ↓'),
      missed ? h('p', {}, 'Когда все соберутся, тимлид сможет запустить второй раунд без пристрелки.')
        : h('p', {}, 'После запуска этапа каждый отвечает числом.',
          seconds && h('b', {}, ` На ответ — ${seconds} ${plural(seconds, 'секунда', 'секунды', 'секунд')}.`)),
      me.captain && !missed && seconds == null && h('p', { class: 'ah-warning', role: 'status' },
        'Старая версия сервера не читает время ответа из базы. После игры перезапустите сервер через start-banquiz.bat.'),
      me.captain && invitation(link),
      h('div', { class: 'ah-roster' },
        h('div', { class: 'ah-strip' }, h('strong', {}, v.team_name), h('b', {}, `В игре ${count} из ${total}`)),
        h('div', { class: 'ah-seats' },
          v.members.map(m => h('div', { class: 'ah-seat' + (!m.online ? ' offline' : ''), 'data-voice-id': m.id },
            portrait(m), h('b', {}, m.name, m.id === v.me ? ' (ты)' : ''),
            h('span', { class: m.online && m.ready ? 'ah-ready' : '' },
              !m.online ? 'Нет связи' : m.captain ? 'Тимлид' : m.ready ? '✓ Готов' : 'На связи'),
            !m.online && me.captain && h('button', { disabled: busy, onclick: () => act({ type: 'remove', member: m.id }) }, 'Убрать'))),
          Array.from({ length: total - v.members.length }, () => h('div', { class: 'ah-seat ah-empty' },
            h('span', { class: 'ah-face' }, '?'), 'Ждём коллегу…')))),
      action(count === total));
  }

  function rollScreen() {
    const box = h('div', { class: 'ah-roll-host' });
    const course = releaseRollCourse(v);
    rollAnim = mountReleaseRoll(box, {
      from: course.from,
      distance: course.to,
      fmt,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      onDone() {
        roll.dismiss();
        draw();
      },
    });
    return box;
  }

  function result() {
    const sound = !targetSounded;
    targetSounded = true;
    return calibrationResult(v, fmt, action(), sound);
  }
}
