import { h, fill } from './dom.js';
import { celebration } from './bugle.js';

const title = 'Раунд 1. Ad-hoc.';
const introMs = 5000;
const animals = [...'🐸🦊🐼🐵🐙🦁🐨🐯🐰🐱🐶🐹🐷🦄🐲🐔🦉🐧🦖🐳🐝🦀🐮🦝'];
const hats = ['👑', '🎩', '🎀', '🧢', '🎓', '🎉'];

function portrait(member) {
  const n = member.avatar || 0;
  return h('span', { class: 'ah-face', 'aria-hidden': 'true', style: `--hue:${(n * 137) % 360}` },
    animals[n % animals.length], h('i', {}, hats[member.captain ? 0 : 1 + Math.floor(n / animals.length) % (hats.length - 1)]));
}

export function mountAdHoc(root, { opening, act, restart, joinForm, parseNumber, icon, link, fmt }) {
  const caption = h('b');
  const bar = h('header', { class: 'win-bar' }, icon('pc', 18), caption,
    h('a', { class: 'win-button win-close', href: '#/play', title: 'В лобби', 'aria-label': 'В лобби' }, '×'));
  const stage = h('div', { class: 'ah-stage' });
  const error = h('div', { class: 'ah-error', role: 'alert' });
  const frame = h('section', { class: 'win-frame lobby adhoc', 'aria-label': title }, bar, stage, error);
  document.body.classList.add('lobby-mode', 'adhoc-mode');
  fill(root, frame);
  let v, me, busy, introTimer, ticker, deadline, numberForm, lastScreen, win;
  if (opening) {
    caption.textContent = 'iTeam Lead';
    const { x, y, width, height } = opening.rect;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      frame.animate([{ transform: `translate(${x}px,${y}px) scale(${width / frame.offsetWidth},${height / frame.offsetHeight})` },
        { transform: 'none' }], { duration: 280, easing: 'ease-out' });
    }
    const trail = ['#313fc1', '#285de6', '#1983eb', '#02c6eb', '#17ffce', '#ffdd37', '#fff'];
    const staggerMs = 32;
    const flightMs = introMs - (trail.length - 1) * staggerMs;
    fill(stage, h('div', { class: 'ah-intro', 'aria-label': title, style: `--flight:${flightMs}ms` },
      trail.map((color, i) => h('span', { style: `color:${color};animation-delay:${(trail.length - 1 - i) * staggerMs}ms`, 'aria-hidden': 'true' }, title))));
    opening.audio.loop = true;
    opening.audio.play().catch(() => {});
    introTimer = setTimeout(() => {
      introTimer = null;
      opening.audio.pause();
      if (v) draw();
      else fill(stage, h('p', {}, 'Подключаемся к игре…'));
    }, introMs);
  }

  return {
    render(state, sending, flash) {
      if (state.version === v?.version && busy === sending && error.textContent === (flash || '')) return;
      const previousPhase = v?.phase;
      v = state;
      busy = sending;
      me = v.members.find(m => m.id === v.me);
      if (me?.captain && v.phase === 'gather') {
        win ??= celebration(v.id);
        // Только переход после ответа. Повторный опрос и перезагрузка не запускают звук.
        if (previousPhase === 'task') win.show();
      }
      error.textContent = flash || '';
      if (!introTimer) draw();
    },
    destroy() {
      clearTimeout(introTimer);
      clearInterval(ticker);
      opening?.audio.pause();
      win?.stop();
      document.body.classList.remove('lobby-mode', 'adhoc-mode');
    },
  };

  function draw() {
    caption.textContent = `iTeam Lead  —  ${v.team_name}  —  ${title}`;
    const congratulating = me?.captain && v.phase === 'gather' && win?.pending;
    const screen = congratulating ? 'congrats' : me ? v.phase : 'join';
    if (congratulating && lastScreen === screen) return;
    const timed = screen === 'calibration';
    bar.hidden = timed;
    frame.classList.toggle('ah-timed', timed);
    if (!timed) clearInterval(ticker);
    if (screen !== lastScreen) stage.scrollTop = 0;
    lastScreen = screen;
    if (timed) return showNumber();
    if (!me) {
      if (v.phase === 'calibration') return fill(stage, h('p', {}, 'Команда отвечает на вопрос. Дождитесь результатов.'));
      if (v.phase === 'finished') return fill(stage, h('p', {}, 'Игра уже закончилась.'));
      if (!stage.querySelector('.join')) fill(stage, joinForm());
      stage.querySelector('button').disabled = busy;
      return;
    }
    if (screen === 'task' && !me.captain) return fill(stage, h('p', {}, 'Тимлид отвечает на первый вопрос…'));
    const screens = { task: choice, congrats, gather, result, finished };
    fill(stage, screens[screen]());
  }

  function choice() {
    const q = v.task.questions[0];
    return h('div', { class: 'ah-choice' },
      h('div', { class: 'ah-paper' },
        h('p', { class: 'ah-warning' }, 'Не пугайся! Так и задумано, что ты не знаешь ответа на этот вопрос!'),
        h('h1', {}, q.text)),
      h('div', { class: 'ah-options' }, q.options.map((text, option) =>
        h('button', { disabled: busy, onclick: () => act({ type: 'answer', question: 0, option }) },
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
      } }, 'Продолжит'));
  }

  function finished() {
    const q = v.result.questions[0];
    return h('div', { class: 'ah-end' }, h('h1', {}, 'Неверный ответ. Игра окончена.'),
      h('div', { class: 'ah-paper' }, h('p', {}, q.text), h('strong', {}, 'Правильный ответ — ', q.correct)),
      me.captain && h('button', { class: 'ah-action', disabled: busy, onclick: () => restart(frame) }, 'Начать заново'),
      h('a', { href: '#/play' }, 'Изменить состав команды'));
  }

  function invitation() {
    const input = h('input', { readonly: true, 'aria-label': 'Секретная ссылка', value: link, onclick: () => input.select() });
    const copy = h('button', { onclick: async () => {
      try {
        await navigator.clipboard.writeText(link);
        copy.textContent = 'Скопировано!';
      } catch {
        input.select();
        copy.textContent = 'Нажми Ctrl+C';
      }
    } }, 'Копировать');
    return h('div', { class: 'ah-link' }, input, copy);
  }

  function action(startAllowed = true) {
    const next = v.phase === 'result';
    const label = me.captain ? (next ? 'Запустить следующий раунд' : 'Запустить этап')
      : me.ready ? '✓ Готов' : next ? 'Готов к следующему раунду' : 'Готов';
    const type = me.captain ? (next ? 'next' : 'start_stage') : 'ready';
    return h('button', { class: 'ah-action', disabled: busy || (me.captain ? !startAllowed : me.ready),
      onclick: () => act({ type }) }, label);
  }

  function gather() {
    const count = v.members.filter(m => m.online).length;
    const total = Math.max(v.team_size, v.members.length);
    return h('div', { class: 'ah-gather' },
      h('h1', {}, 'Теперь тренируем сбор «Ad-hoc»-встречи.'),
      me.captain && h('p', {}, 'Пригласи коллег в игру, отправив им секретную ссылку ↓'),
      h('p', {}, 'Когда все будут готовы, нужно будет ответить на вопрос за ', h('b', {}, '10 секунд.')),
      me.captain && invitation(),
      h('div', { class: 'ah-roster' },
        h('div', { class: 'ah-strip' }, h('strong', {}, v.team_name), h('b', {}, `В игре ${count} из ${total}`)),
        h('div', { class: 'ah-seats' },
          v.members.map(m => h('div', { class: 'ah-seat' + (!m.online ? ' offline' : '') },
            portrait(m), h('b', {}, m.name, m.id === v.me ? ' (ты)' : ''),
            h('span', { class: m.online && m.ready ? 'ah-ready' : '' },
              !m.online ? 'Нет связи' : m.captain ? 'Тимлид' : m.ready ? '✓ Готов' : 'На связи'),
            !m.online && me.captain && h('button', { disabled: busy, onclick: () => act({ type: 'remove', member: m.id }) }, 'Убрать'))),
          Array.from({ length: total - v.members.length }, () => h('div', { class: 'ah-seat ah-empty' },
            h('span', { class: 'ah-face' }, '?'), 'Ждём коллегу…')))),
      action(count === total));
  }

  function showNumber() {
    const c = v.calibration;
    deadline = Math.min(deadline ?? Infinity, performance.now() + (c.remaining_ms || 0));
    if (!numberForm) {
      const field = h('input', { inputmode: 'decimal', autocomplete: 'off', placeholder: 'Твой ответ',
        'aria-label': 'Числовой ответ', required: true, oninput: () => field.setCustomValidity('') });
      const submit = h('button', { type: 'submit', title: 'Отправить ответ', 'aria-label': 'Отправить ответ' }, '↵');
      const clock = h('b');
      const line = h('div');
      const form = h('form', { class: 'ah-number', onsubmit: e => {
        e.preventDefault();
        if (busy || v.calibration.my != null || performance.now() >= deadline) return;
        const value = parseNumber(field.value);
        if (value == null || Math.abs(value) > 1e15) {
          field.setCustomValidity('Введи число от −10¹⁵ до 10¹⁵');
          field.reportValidity();
          return;
        }
        act({ type: 'estimate', value });
      } }, h('h1', {}, c.text), h('div', { class: 'ah-entry' }, field, clock, submit),
      h('div', { class: 'ah-time' }, line));
      fill(stage, form);
      numberForm = () => {
        const left = Math.max(0, deadline - performance.now());
        const answer = v.calibration.my;
        field.readOnly = submit.disabled = busy || answer != null || !left;
        if (answer != null) field.value = String(answer);
        clock.textContent = Math.ceil(left / 1000) + ' с';
        submit.textContent = answer != null ? '✓' : '↵';
        line.style.transform = `scaleX(${left / c.duration_ms})`;
        form.classList.toggle('urgent', left <= 3000);
      };
      ticker = setInterval(numberForm, 80);
      if (c.my == null) field.focus();
    }
    numberForm();
  }

  function result() {
    const { scores, number, s } = v.result;
    const values = scores.map(p => fmt(p.points));
    const sum = scores.length > 6 ? 'Сумма баллов команды' : values.join(' + ');
    return h('div', { class: 'ah-result' },
      h('h1', {}, number.text), h('p', {}, 'Правильный ответ — ', h('strong', {}, number.correct)),
      target(scores, v.members, fmt),
      h('div', { class: 'ah-formula' }, h('b', {}, 'S ='),
        h('span', {}, h('span', {}, sum), h('span', {}, scores.length)), h('b', {}, `≈ ${fmt(s)} м`)),
      h('p', { class: 'ah-note' }, 'Точность в процентах даёт столько же баллов. Берём модули ответа и верного числа, делим меньшее на большее и умножаем на 100. Разные знаки или один ноль дают 0, два нуля — 100. Для S усредняем баллы без округления.'),
      action());
  }
}

// Радиус задаёт точность. У равных результатов общий номер. Если места
// мало, отдельную отметку можно выделить наведением или фокусом в легенде.
function target(scores, members, fmt) {
  const groups = [];
  const board = h('div', { class: 'ah-board', 'aria-label': 'Мишень' });
  const legend = h('div', { class: 'ah-legend' },
    h('div', { class: 'ah-row ah-head' }, ['№', 'Участник', 'Ответ', 'Точность'].map(label => h('span', {}, label))));
  for (const p of [...scores].sort((a, b) => b.points - a.points)) {
    const r = (100 - p.points) / 2;
    let group = groups.find(g => g.r === r);
    if (!group) {
      let best;
      for (let k = 0; k < 48; k++) {
        const angle = (groups.length * 2.4 - 0.7) + k * Math.PI / 24;
        const x = r * Math.cos(angle), y = r * Math.sin(angle);
        const gap = Math.min(...groups.map(g => Math.hypot(g.x - x, g.y - y)));
        if (!best || gap > best.gap) best = { x, y, gap, r, hits: [] };
      }
      group = best;
      groups.push(group);
    }
    group.hits.push(p);
  }
  groups.forEach(({ x, y, hits }, i) => {
    const names = hits.map(p => p.name).join(', ');
    const dot = () => h('b', { class: 'ah-dot' }, i + 1);
    const crowded = groups.length > 5 || groups.some((g, j) => i !== j && Math.abs(g.x - x) < 32 && Math.abs(g.y - y) < 13);
    const pin = h('div', { class: 'ah-hit', style: `left:${50 + x}%;top:${50 + y}%`, title: names }, dot(),
      h('span', {}, hits[0].name, hits.length > 1 ? ` +${hits.length - 1}` : ''));
    pin.classList.toggle('above', y > 32);
    pin.classList.toggle('compact', crowded);
    pin.classList.toggle('cluster', groups.some((g, j) => i !== j && Math.hypot(g.x - x, g.y - y) < 10));
    board.append(pin);
    hits.forEach(p => {
      const m = members.find(m => m.id === p.member_id);
      const highlight = () => {
        board.querySelector('.selected')?.classList.remove('selected');
        board.classList.add('inspect');
        pin.classList.add('selected');
      };
      const reset = () => board.classList.remove('inspect');
      legend.append(h('div', { class: 'ah-row', tabindex: 0, onmouseenter: highlight, onmouseleave: reset,
        onfocus: highlight, onblur: reset }, dot(),
        h('span', {}, h('b', {}, p.name), m?.ready && h('small', { class: 'ah-ready' }, ' ✓ Готов'),
          p.timed_out && h('small', {}, ' Время вышло')),
        h('span', {}, fmt(p.answer, 15)), h('strong', {}, fmt(p.points), '%')));
    });
  });
  return h('div', { class: 'ah-hits' }, board, legend);
}
