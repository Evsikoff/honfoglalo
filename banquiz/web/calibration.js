// Пристрелочный вопрос: тот же экран, что у второго этапа первого раунда.

import { h, fill } from './dom.js';
import { roundWindow } from './round-window.js';
import { countdownSounds, playSfx } from './sounds.js';
import { mountReleaseRoll, releaseRollCourse, releaseRollState } from './release-roll.js';

export function createNumberRound({ stage, parseNumber, act }) {
  let ticker, deadline, numberForm, countdown, v, busy;

  function show(state, sending) {
    v = state;
    busy = sending;
    const c = v.calibration;
    const timed = c.duration_ms > 0;
    if (timed) deadline = Math.min(deadline ?? Infinity, performance.now() + (c.remaining_ms || 0));
    if (!numberForm) {
      const field = h('input', { inputmode: 'decimal', autocomplete: 'off', placeholder: 'Твой ответ',
        'aria-label': 'Числовой ответ', required: true, oninput: () => field.setCustomValidity('') });
      field.addEventListener('invalid', () => playSfx('estimate-invalid.mp3'));
      const submit = h('button', { type: 'submit', title: 'Отправить ответ', 'aria-label': 'Отправить ответ' }, '↵');
      const clock = timed ? h('b', { class: 'ah-clock', role: 'timer', 'aria-label': 'Осталось времени' }) : null;
      const line = timed ? h('div') : null;
      const form = h('form', { class: 'ah-number', onsubmit: e => {
        e.preventDefault();
        if (busy || v.calibration.my != null || (timed && performance.now() >= deadline)) return;
        const value = parseNumber(field.value);
        if (value == null || Math.abs(value) > 1e15) {
          field.setCustomValidity('Введи число от −10¹⁵ до 10¹⁵');
          field.reportValidity();
          return;
        }
        playSfx('estimate-sent.mp3');
        act({ type: 'estimate', value });
      } }, h('h1', {}, c.text), h('div', { class: 'ah-entry' }, h('div', { class: 'ah-answer' }, field, clock), submit),
      timed ? h('div', { class: 'ah-time' }, line) : null);
      fill(stage, form);
      if (timed) {
        countdown = countdownSounds(form, deadline - performance.now());
        playSfx('estimate-start.mp3');
      }
      numberForm = () => {
        const answer = v.calibration.my;
        if (!timed) {
          field.readOnly = submit.disabled = busy || answer != null;
          if (answer != null) field.value = String(answer);
          submit.textContent = answer != null ? '✓' : '↵';
          return;
        }
        const left = Math.max(0, deadline - performance.now());
        if (!left) {
          clearInterval(ticker);
          countdown.finish(true);
        }
        field.readOnly = submit.disabled = busy || answer != null || !left;
        if (answer != null) field.value = String(answer);
        const remaining = Math.ceil(left / 1000) + ' с';
        if (clock.textContent !== remaining) clock.textContent = remaining;
        submit.textContent = answer != null ? '✓' : '↵';
        line.style.transform = `scaleX(${left / c.duration_ms})`;
        form.classList.toggle('urgent', left <= 3000);
      };
      if (timed) ticker = setInterval(numberForm, 80);
      if (c.my == null) field.focus();
    }
    numberForm();
  }

  function leave(expired, completed = false) {
    const wasTimed = !!countdown;
    if (completed && wasTimed && !expired) playSfx('estimate-early.mp3');
    clearInterval(ticker);
    countdown?.finish(expired);
    ticker = numberForm = countdown = deadline = null;
  }

  function destroy() {
    leave(false);
    countdown?.stop();
  }

  return { show, leave, destroy, get active() { return !!numberForm; } };
}

export function calibrationResult(v, fmt, action, sound = false) {
  if (sound) playSfx('estimate-target.mp3');
  const { scores, number, s } = v.result;
  const values = scores.map(p => fmt(p.points));
  const sum = scores.length > 6 ? 'Сумма баллов команды' : values.join(' + ');
  return h('div', { class: 'ah-result' },
    h('h1', {}, number.text), h('p', {}, 'Правильный ответ — ', h('strong', {}, number.correct)),
    target(scores, v.members, fmt),
    h('div', { class: 'ah-formula' }, h('b', {}, 'S ='),
      h('span', {}, h('span', {}, sum), h('span', {}, scores.length)), h('b', {}, `≈ ${fmt(s)} м`)),
    action);
}

export function mountCalibration(root, { act, joinForm, parseNumber, icon, fmt, voice }) {
  let v, me, busy, lastScreen, roll, rollAnim, targetSounded = false;
  const shell = roundWindow(root, { title: 'Пристрелка', icon, onReady() {} });
  const { caption, bar, stage, error, frame } = shell;
  const number = createNumberRound({ stage, parseNumber, act });

  return {
    render(state, sending, flash) {
      if (state.version === v?.version && busy === sending && error.textContent === (flash || '')) return;
      v = state;
      busy = sending;
      me = v.members.find(m => m.id === v.me);
      error.textContent = flash || '';
      draw();
    },
    destroy() {
      rollAnim?.destroy();
      number.destroy();
      shell.destroy();
    },
  };

  function draw() {
    caption.textContent = `iTeam Lead  —  ${v.team_name}  —  Раунд ${v.round}. Пристрелка.`;
    const course = me ? releaseRollCourse(v) : null;
    if (course) roll ??= releaseRollState(v.id, v.round);
    const rolling = !!(course && !roll.seen);
    if (rolling && lastScreen === 'roll') return;
    const screen = rolling ? 'roll' : me ? v.phase : 'join';
    const timed = screen === 'calibration';
    bar.hidden = timed;
    frame.classList.toggle('ah-timed', timed);
    if (!timed && lastScreen === 'calibration') {
      number.leave((screen === 'result' || screen === 'roll') && v.result.scores.some(p => p.timed_out),
        screen === 'result' || screen === 'roll');
    }
    if (screen !== lastScreen) {
      stage.scrollTop = 0;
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
    if (rolling) {
      const box = h('div', { class: 'ah-roll-host' });
      fill(stage, box);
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
      voice.show(frame);
      return;
    }
    if (!me) {
      voice.stop();
      if (v.phase === 'calibration') return fill(stage, h('p', {}, 'Команда отвечает на вопрос. Дождитесь результатов.'));
      if (!stage.querySelector('.join')) fill(stage, joinForm());
      stage.querySelector('button').disabled = busy;
      return;
    }
    fill(stage, calibrationResult(v, fmt, nextAction(), !targetSounded));
    targetSounded = true;
    voice.show(frame);
  }

  function nextAction() {
    const last = v.round === 6;
    const blocked = !last && v.need_members > 0;
    return h('button', { class: 'ah-action', disabled: busy || blocked, onclick: () => act({ type: 'next' }) },
      last ? 'Подвести итоги' : 'Запустить следующий раунд');
  }
}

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
