import { h, fill } from './dom.js';
import { roundWindow, invitation, portrait } from './round-window.js';
import { playSfx } from './sounds.js';

export const chaosTitle = 'Порядок из хаоса';
const title = `Раунд 6. ${chaosTitle}.`;

export function mountChaos(root, initial, { intro, voice, icon, act, link, topicTags, rules }) {
  const opening = intro ? { audio: new Audio('chaos-intro.mp3') } : null;
  const shell = roundWindow(root, { title, icon, opening, onReady: showTask });
  const { frame, stage, caption, error } = shell;
  frame.classList.add('chaos-round');
  const lead = initial.members.find(m => m.id === initial.me).captain;
  let state, busy, armed = false, armTimer = null;
  let hadTask = null, prevSelectedCount = null, peerSubmitted = null;
  const notice = h('p', { class: 'chaos-notice', role: 'status' });
  const count = h('b');
  const list = h('div', { class: 'chaos-list' });
  const invite = h('details', {}, h('summary', {}, 'Секретная ссылка'), invitation(link));
  const play = h('div', { class: 'chaos-play' });
  const captionEl = h('p', { class: 'chaos-caption' });

  function showTask() {
    caption.textContent = `iTeam Lead  —  ${initial.team_name}  —  ${title}`;
    const hint = lead
      ? 'Главная ловушка — начать зачитывать вслух все 16 вариантов. Веди процесс от вопросов к вариантам: один человек озвучивает вопрос, а группа с вариантами фильтрует шум. В финале проведи контрольную сверку всех 4 ответов у каждого, кто нажимает.'
      : 'Не пытайтесь охватить весь список сразу и не выбирайте наугад. Слушайте коллег из другой группы, разбирайте вопросы по одному и сверяйте каждый из 4 выбранных ответов.';
    fill(stage, h('div', { class: 'chaos-layout' },
      h('section', { class: 'chaos-task' },
        h('p', { class: 'chaos-rule' }, 'Все, кто видит варианты, должны выбрать одинаковые и правильные'),
        captionEl,
        h('div', { class: 'chaos-area', 'aria-label': 'Игровая область' }, play),
        h('div', { class: 'ah-hint' }, icon('team', 40), h('p', {}, hint)),
        notice),
      h('aside', { class: 'chaos-team', 'aria-label': 'Команда' },
        h('div', { class: 'ah-roster' },
          h('div', { class: 'ah-strip' }, h('strong', {}, 'Команда'), count), list),
        h('div', { class: 'chaos-tools' }, invite, h('button', { type: 'button', onclick: rules }, 'Как играть')))));
    update();
  }

  function captionOf(task) {
    const questions = !!task.questions?.length;
    const pool = !!task.pool?.length;
    if (questions && !pool) return 'На этом экране — тексты 4 вопросов. Варианты ответов (все 16 вперемешку) находятся у другой части команды.';
    if (!questions && pool) return 'На этом экране — 16 вариантов ответа вперемешку к 4 разным вопросам. Выберите 4 правильных с помощью коллег, у которых есть вопросы.';
    if (questions && pool) return 'На этом экране — тексты 4 вопросов и 16 вариантов ответа вперемешку. Выберите 4 правильных.';
    return 'Задание ещё раздаётся.';
  }

  function selectedOf(task) {
    return task.role === 'holder' ? (task.selected || []) : [];
  }

  function toggle(option) {
    if (busy || state.task.role !== 'holder') return;
    const selected = selectedOf(state.task);
    if (!selected.includes(option) && selected.length >= 4) return;
    if (selected.includes(option)) playSfx('chaos-remove.mp3');
    else if (selected.length < 3) playSfx('chaos-add.mp3');
    act({ type: 'toggle', option });
  }

  function submit() {
    if (busy || selectedOf(state.task).length !== 4) return;
    if (!armed) {
      armed = true;
      playSfx('confirm-arm.mp3');
      clearTimeout(armTimer);
      armTimer = setTimeout(() => {
        armed = false;
        playSfx('confirm-expired.mp3');
        updatePlay();
      }, 4000);
      updatePlay();
      return;
    }
    clearTimeout(armTimer);
    armed = false;
    playSfx('chaos-submit.mp3');
    act({ type: 'submit', confirm: true });
  }

  function questionCard(question, i) {
    return h('article', { class: 'ah-paper chaos-q' },
      h('div', { class: 'chaos-qhead' }, h('span', { class: 'chaos-qno' }, `Вопрос ${i + 1}`)),
      topicTags(question.topics),
      h('h2', {}, question.text));
  }

  function updatePlay() {
    const task = state.task;
    const questions = task.questions || [];
    const pool = task.pool || [];
    const selected = selectedOf(task);
    const holder = task.role === 'holder';
    const hasTask = questions.length > 0 || pool.length > 0;
    if (hadTask === false && hasTask) playSfx('role-arrived.mp3');
    hadTask = hasTask;
    if (holder) {
      if (prevSelectedCount != null && prevSelectedCount < 4 && selected.length === 4) playSfx('chaos-four.mp3');
      prevSelectedCount = selected.length;
    }
    const othersSubmitted = (state.members || []).filter(m => m.done && m.id !== state.me).length;
    if (peerSubmitted != null && othersSubmitted !== peerSubmitted) playSfx('peer-progress.mp3');
    peerSubmitted = othersSubmitted;
    captionEl.textContent = captionOf(task);
    const body = [];
    if (questions.length) {
      body.push(h('div', { class: 'chaos-questions' }, questions.map(questionCard)));
    }
    if (pool.length) {
      body.push(h('div', { class: 'chaos-pool' }, pool.map((text, i) => {
        const on = selected.includes(i);
        return h('button', {
          type: 'button',
          'aria-pressed': String(on),
          disabled: busy || (!on && selected.length >= 4),
          onclick: () => toggle(i),
        }, text);
      })));
      body.push(h('div', { class: 'chaos-actions' },
        h('b', {}, `Выбрано ${selected.length} из 4`),
        holder ? h('button', {
          class: 'ah-action', type: 'button',
          disabled: busy || selected.length !== 4,
          onclick: submit,
        }, armed ? 'Точно? Нажмите ещё раз' : 'Отправить ответ') : null));
    } else if (questions.length) {
      body.push(h('p', { class: 'chaos-picked' }, `Отправили ${task.selected_count || 0} из ${task.holders_total || 0}`));
    }
    if (!questions.length && !pool.length) {
      body.push(h('div', { class: 'ah-paper' }, h('p', {}, 'Ждём, пока вам достанется часть задания…')));
    }
    fill(play, body);
  }

  function seat(member) {
    const role = member.role === 'holder'
      ? (member.done ? 'Варианты · отправил' : 'Варианты · выбирает')
      : member.role === 'viewer' ? 'Вопросы' : 'Ждём роль';
    return h('div', { class: 'ah-seat' + (member.online ? '' : ' offline'), 'data-voice-id': member.id },
      portrait(member),
      h('div', { class: 'chaos-info' },
        h('b', {}, member.name, member.id === state.me ? ' (ты)' : '', member.captain ? ' · Тимлид' : ''),
        h('span', { class: 'chaos-role' }, role),
        !member.online && h('span', { class: 'chaos-offline' }, 'Нет связи ',
          h('button', { type: 'button', disabled: busy, onclick: () => {
            if (confirm(`Убрать ${member.name} из команды? Вернуться можно по той же ссылке.`)) {
              act({ type: 'remove', member: member.id });
            }
          } }, 'Убрать'))));
  }

  function update() {
    const { task, members, need_members } = state;
    const holders = members.filter(m => m.role === 'holder');
    const picked = task.role === 'holder' ? (task.selected || []).length : 0;
    const sent = task.selected_count || 0;
    count.textContent = holders.length ? `Отправили ${sent} из ${holders.length}` : `${members.length} в команде`;
    const scroll = list.scrollTop;
    fill(list, members.map(seat));
    list.scrollTop = scroll;
    notice.classList.toggle('important', !!need_members);
    if (need_members) notice.textContent = `Для завершения раунда нужно ещё ${need_members} чел. Пригласите их по секретной ссылке.`;
    else if (task.role === 'holder' && picked < 4) notice.textContent = 'Отметьте четыре правильных варианта. Каждый, кто видит варианты, выбирает сам.';
    else if (task.role === 'holder' && task.final) notice.textContent = 'Вы отправляете последним: раунд закроется. Наборы должны совпасть у всех.';
    else if (task.role === 'holder') notice.textContent = 'Отправьте свой набор. Раунд закончится, когда отправят все, кто видит варианты.';
    else notice.textContent = 'Читайте вопросы вслух: выбирать будут те, у кого варианты.';
    updatePlay();
    voice.show(frame);
  }

  return {
    render(next, sending, flash) {
      if (next.version === state?.version && busy === sending && error.textContent === (flash || '')) return;
      const first = !state;
      state = next;
      busy = sending;
      error.textContent = flash || '';
      if (shell.presenting) voice.show(frame);
      else if (first) showTask();
      else update();
    },
    destroy() {
      clearTimeout(armTimer);
      shell.destroy();
    },
  };
}
