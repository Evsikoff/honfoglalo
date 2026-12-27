import { h, fill } from './dom.js';
import { roundWindow, invitation, portrait } from './round-window.js';
import { playSfx } from './sounds.js';

export const orchTitle = 'Оркестрация';
const title = `Раунд 5. ${orchTitle}.`;
const letters = 'АБВГ';

export function mountOrch(root, initial, { intro, voice, icon, act, link, topicTags, rules }) {
  const opening = intro ? { audio: new Audio('orch-intro.mp3') } : null;
  const shell = roundWindow(root, { title, icon, opening, onReady: showTask });
  const { frame, stage, caption, error } = shell;
  frame.classList.add('orch-round');
  const lead = initial.members.find(m => m.id === initial.me).captain;
  let state, busy;
  let peerDoneSets = null, hadTask = null, prevPending = null, completeSounded = false;
  const notice = h('p', { class: 'orch-notice', role: 'status' });
  const count = h('b');
  const list = h('div', { class: 'orch-list' });
  const invite = h('details', {}, h('summary', {}, 'Секретная ссылка'), invitation(link));
  const play = h('div', { class: 'orch-play' });
  const captionEl = h('p', { class: 'orch-caption' });

  function showTask() {
    caption.textContent = `iTeam Lead  —  ${initial.team_name}  —  ${title}`;
    const hint = lead
      ? 'Здесь легко утонуть в шуме. Веди команду по шагам: зачитывайте вопросы по очереди и сразу ищите владельца нужного набора. Простые закрывайте мгновенно, а сложный «припаркуй» на финал, чтобы разобрать его всей командой.'
      : 'Не выбирайте наугад. Разбирайте по одному вопросу за раз: найдите, у кого нужный набор вариантов, и вместе определите правильный ответ. Если попался сложный вопрос — не оставайтесь с ним в одиночку.';
    fill(stage, h('div', { class: 'orch-layout' },
      h('section', { class: 'orch-task' },
        h('p', { class: 'orch-rule' }, 'Каждый, кто видит варианты ответов, должен сделать правильный выбор'),
        captionEl,
        h('div', { class: 'orch-area', 'aria-label': 'Игровая область' }, play),
        h('div', { class: 'ah-hint' }, icon('team', 40), h('p', {}, hint)),
        notice),
      h('aside', { class: 'orch-team', 'aria-label': 'Команда' },
        h('div', { class: 'ah-roster' },
          h('div', { class: 'ah-strip' }, h('strong', {}, 'Команда'), count), list),
        h('div', { class: 'orch-tools' }, invite, h('button', { type: 'button', onclick: rules }, 'Как играть')))));
    update();
  }

  function mySets(task) {
    return (task.sets || []).filter(s => s.options);
  }

  function captionOf(task) {
    const sets = mySets(task).length;
    const questions = !!task.questions?.length;
    if (questions && !sets) return 'На этом экране — тексты 4 вопросов. Наборы вариантов ответа распределены между коллегами.';
    if (!questions && sets === 1) return 'На этом экране — 1 набор вариантов ответа (к одному из четырех вопросов). Тексты вопросов — у коллег.';
    if (!questions && sets === 2) return 'На этом экране — 2 набора вариантов ответа (к двум разным вопросам). Тексты вопросов — у коллег.';
    if (!questions && sets === 3) return 'На этом экране — 3 набора вариантов ответа (к трём разным вопросам). Тексты вопросов — у коллег.';
    if (!questions && sets > 3) return 'На этом экране — все наборы вариантов ответа. Тексты вопросов — у коллег.';
    if (questions && sets === 1) return 'На этом экране — тексты 4 вопросов и 1 набор вариантов ответа.';
    if (questions && sets > 1) return `На этом экране — тексты 4 вопросов и ${sets} набора вариантов ответа.`;
    return 'Задание ещё раздаётся.';
  }

  function nameOf(id) {
    return state.members.find(m => m.id === id)?.name || '—';
  }

  function pick(set, option) {
    if (busy) return;
    playSfx('orch-pick.mp3');
    act({ type: 'pick', set, option });
  }

  function questionCard(question, i) {
    return h('article', { class: 'ah-paper orch-q' },
      h('div', { class: 'orch-qhead' }, h('span', { class: 'orch-qno' }, `Вопрос ${i + 1}`)),
      topicTags(question.topics),
      h('h2', {}, question.text));
  }

  function setCard(set) {
    return h('article', { class: 'ah-paper orch-set' },
      h('div', { class: 'orch-qhead' }, h('span', { class: 'orch-qno' }, `Набор ${set.label}`)),
      h('div', { class: 'ah-options' }, set.options.map((text, option) =>
        h('button', {
          type: 'button',
          disabled: busy,
          'aria-pressed': String(set.picked === option),
          onclick: () => pick(set.set, option),
        }, h('b', {}, letters[option]), h('span', {}, text)))));
  }

  function updatePlay() {
    const task = state.task;
    const sets = mySets(task);
    const questions = task.questions || [];
    const hasTask = questions.length > 0 || sets.length > 0;
    if (hadTask === false && hasTask) playSfx('role-arrived.mp3');
    hadTask = hasTask;
    captionEl.textContent = captionOf(task);
    const body = [];
    if (questions.length) {
      body.push(h('div', { class: questions.length > 1 ? 'orch-questions' : 'orch-questions one' },
        questions.map(questionCard)));
    }
    if (sets.length) {
      body.push(h('div', { class: sets.length > 1 ? 'orch-sets two' : 'orch-sets' }, sets.map(setCard)));
    }
    if (!body.length) body.push(h('div', { class: 'ah-paper' }, h('p', {}, 'Ждём, пока вам достанется часть задания…')));
    if (task.sets?.length) {
      body.push(h('ul', { class: 'orch-status' }, task.sets.map(s =>
        h('li', { class: s.done ? 'done' : null },
          h('b', {}, `Набор ${s.label}`), ` — ${nameOf(s.owner)}`, s.done ? ' · выбран' : ' · ждём выбора'))));
    }
    fill(play, body);
  }

  function seat(member) {
    const role = member.role === 'holder'
      ? (member.done ? 'Набор · выбран' : 'Набор · ждём выбора')
      : member.role === 'viewer' ? 'Вопросы' : 'Ждём роль';
    return h('div', { class: 'ah-seat' + (member.online ? '' : ' offline'), 'data-voice-id': member.id },
      portrait(member),
      h('div', { class: 'orch-info' },
        h('b', {}, member.name, member.id === state.me ? ' (ты)' : '', member.captain ? ' · Тимлид' : ''),
        h('span', { class: 'orch-role' }, role),
        !member.online && h('span', { class: 'orch-offline' }, 'Нет связи ',
          h('button', { type: 'button', disabled: busy, onclick: () => {
            if (confirm(`Убрать ${member.name} из команды? Вернуться можно по той же ссылке.`)) {
              act({ type: 'remove', member: member.id });
            }
          } }, 'Убрать'))));
  }

  function update() {
    const { task, members, need_members } = state;
    const holders = members.filter(m => m.role === 'holder');
    const done = holders.filter(m => m.done).length;
    count.textContent = holders.length ? `Выбрали ${done} из ${holders.length}` : `${members.length} в команде`;
    const scroll = list.scrollTop;
    fill(list, members.map(seat));
    list.scrollTop = scroll;
    const mine = mySets(task);
    const pending = mine.filter(s => s.picked == null).length;
    const othersDoneSets = (task.sets || []).filter(s => s.done && s.owner !== state.me).length;
    if (peerDoneSets != null && othersDoneSets !== peerDoneSets) playSfx('peer-progress.mp3');
    peerDoneSets = othersDoneSets;
    const completeNow = mine.length > 0 && pending === 0 && !completeSounded
      && prevPending != null && prevPending > 0;
    if (completeNow) { completeSounded = true; playSfx('orch-complete.mp3'); }
    if (mine.length > 0 && pending === 0) completeSounded = true;
    prevPending = pending;
    notice.classList.toggle('important', !!need_members);
    if (need_members) notice.textContent = `Для завершения раунда нужно ещё ${need_members} чел. Пригласите их по секретной ссылке.`;
    else if (mine.length && pending) notice.textContent = 'Выберите правильный вариант в каждом своём наборе. Выбор можно менять, пока не выбрано во всех наборах.';
    else if (mine.length) notice.textContent = 'Выбор можно менять, пока не выбрано во всех наборах.';
    else notice.textContent = 'Читайте вопросы вслух: выбирать будут те, у кого наборы вариантов.';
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
    destroy: shell.destroy,
  };
}
