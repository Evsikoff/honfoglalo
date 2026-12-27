import { h, fill } from './dom.js';
import { roundWindow, invitation, portrait } from './round-window.js';
import { playSfx } from './sounds.js';

export const memoryTitle = 'Трансактивная память команды';
const title = `Раунд 2. ${memoryTitle}.`;
const letters = 'АБВГ';

export function mountMemory(root, initial, { intro, voice, icon, act, link, topicTags, rules }) {
  const opening = intro ? { audio: new Audio('memory-domra.mp3') } : null;
  const shell = roundWindow(root, { title, icon, opening, onReady: showQuestion });
  const { frame, stage, caption, error } = shell;
  frame.classList.add('memory-round');
  const lead = initial.members.find(m => m.id === initial.me).captain;
  const question = initial.task.questions[0];
  let state, busy, draft = null;
  let peerCount = null, lastNotified = false;
  const buttons = question.options.map((text, option) =>
    h('button', { type: 'button', onclick: () => choose(option) },
      h('b', {}, letters[option]), h('span', {}, text)));
  const notice = h('p', { class: 'memory-notice', role: 'status' });
  const submit = h('button', { class: 'ah-action', type: 'button', onclick: () => {
    if (state.task.final && draft != null && !busy) {
      playSfx('memory-send.mp3');
      act({ type: 'answer', question: 0, option: draft, confirm: true });
    }
  } });
  const count = h('b');
  const list = h('div', { class: 'memory-list' });
  const invite = h('details', {}, h('summary', {}, 'Секретная ссылка'), invitation(link));

  function showQuestion() {
    caption.textContent = `iTeam Lead  —  ${initial.team_name}  —  ${title}`;
    const hint = lead
      ? h('ol', {},
        h('li', {}, 'Найди эксперта в команде и дай ему слово.'),
        h('li', {}, 'Проверь логику ответа (не навязывая свой).'),
        h('li', {}, 'Убедись, что каждый услышал решение и отправит тот же ответ.'))
      : h('p', {}, 'Найдите эксперта в команде, прислушайтесь к нему и отправьте ',
        h('strong', {}, 'одинаковый ответ'), ' все вместе.');
    fill(stage, h('div', { class: 'memory-layout' },
      h('section', { class: 'memory-question' },
        h('p', { class: 'memory-rule' }, 'Все члены команды должны ответить одинаково и правильно'),
        h('div', { class: 'ah-paper' },
          h('p', { class: 'ah-warning' }, lead
            ? 'Твоя задача сейчас — не знать ответ, а управлять обсуждением.'
            : 'Не знать этот ответ — нормально. Но среди вас точно есть тот, кто разбирается в теме.'),
          topicTags(question.topics), h('h1', {}, question.text)),
        h('div', { class: question.options.every(o => o.length <= 28) ? 'ah-options compact' : 'ah-options' }, buttons),
        h('div', { class: 'ah-hint' }, icon('team', 40), hint),
        !lead && h('p', { class: 'memory-principle' }, 'Принцип раунда: трансактивная память команды'),
        notice, submit),
      h('aside', { class: 'memory-team', 'aria-label': 'Ответы команды' },
        h('div', { class: 'ah-roster' },
          h('div', { class: 'ah-strip' }, h('strong', {}, 'Команда'), count), list),
        h('div', { class: 'memory-tools' }, invite, h('button', { type: 'button', onclick: rules }, 'Как играть')))));
    update();
  }

  function choose(option) {
    if (busy) return;
    // Параллельный ответ коллеги может сделать нас последними уже на сервере.
    playSfx('memory-pick.mp3');
    draft = option;
    if (state.task.final) updateSelection();
    else act({ type: 'answer', question: 0, option });
  }

  function updateSelection() {
    const final = state.task.final;
    const selected = final ? draft : state.task.questions[0].my;
    buttons.forEach((button, i) => {
      button.disabled = busy;
      button.setAttribute('aria-pressed', String(selected === i));
    });
    submit.hidden = !final;
    submit.disabled = busy || draft == null;
    submit.textContent = draft == null ? 'Подтвердить ответ' : `Отправить вариант ${letters[draft]} и завершить раунд`;
  }

  function seat(member, option) {
    const answered = option != null;
    const answer = answered ? question.options[option] : 'Ждём ответ';
    return h('div', { class: 'ah-seat' + (member.online ? '' : ' offline'), 'data-voice-id': member.id },
      portrait(member),
      h('div', { class: 'memory-info' },
        h('b', {}, member.name, member.id === state.me ? ' (ты)' : '', member.captain ? ' · Тимлид' : ''),
        h('span', { class: 'memory-answer', title: answer }, answer),
        !member.online && h('span', { class: 'memory-offline' }, 'Нет связи ',
          h('button', { type: 'button', disabled: busy, onclick: () => {
            if (confirm(`Убрать ${member.name} из команды? Вернуться можно по той же ссылке.`)) {
              act({ type: 'remove', member: member.id });
            }
          } }, 'Убрать'))),
      answered && h('b', { class: 'memory-vote', 'data-option': option, 'aria-label': 'Вариант ' + letters[option] }, letters[option]));
  }

  function update() {
    const { task, members, need_members } = state;
    const votes = new Map();
    task.questions[0].votes.forEach((ids, i) => {
      for (const id of ids) votes.set(id, i);
    });
    const teammates = [...votes.keys()].filter(id => id !== state.me).length;
    if (peerCount != null && teammates !== peerCount) playSfx('peer-progress.mp3');
    peerCount = teammates;
    count.textContent = `Ответили ${votes.size} из ${members.length}`;
    const scroll = list.scrollTop;
    fill(list, members.map(m => seat(m, votes.get(m.id))));
    list.scrollTop = scroll;
    const last = members.length - votes.size === 1 && members.find(m => !votes.has(m.id));
    if (task.final) {
      if (!lastNotified) { lastNotified = true; playSfx('memory-last.mp3'); }
    } else lastNotified = false;
    notice.classList.toggle('important', !!(task.final || need_members));
    if (task.final) notice.textContent = 'Ты отвечаешь последним. Сверься с командой и подтверди свой выбор.';
    else if (need_members) notice.textContent = `Для завершения раунда нужно ещё ${need_members} чел. Пригласите их по секретной ссылке.`;
    else if (last) notice.textContent = `Остался один ответ (${last.name}). Свой выбор ещё можно изменить.`;
    else notice.textContent = 'Ответ можно менять, пока отвечают другие.';
    updateSelection();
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
      else if (first) showQuestion();
      else update();
    },
    destroy: shell.destroy,
  };
}
