import { h, fill } from './dom.js';
import { roundWindow, invitation, portrait } from './round-window.js';
import { playSfx } from './sounds.js';

export const swarmTitle = 'Эффект роя';
const title = `Раунд 4. ${swarmTitle}.`;
const letters = 'АБВГ';

export function mountSwarm(root, initial, { intro, voice, icon, act, link, topicTags, rules }) {
  const opening = intro ? { audio: new Audio('swarm-intro.mp3') } : null;
  const shell = roundWindow(root, { title, icon, opening, onReady: showTask });
  const { frame, stage, caption, error } = shell;
  frame.classList.add('swarm-round');
  const lead = initial.members.find(m => m.id === initial.me).captain;
  let state, busy;
  let peerDone = null, myAnswered = null, completeSounded = false;
  const notice = h('p', { class: 'swarm-notice', role: 'status' });
  const count = h('b');
  const list = h('div', { class: 'swarm-list' });
  const invite = h('details', {}, h('summary', {}, 'Секретная ссылка'), invitation(link));
  const cards = initial.task.questions.map((question, qi) => {
    const buttons = question.options.map((text, option) =>
      h('button', { type: 'button', onclick: () => choose(qi, option) },
        h('b', {}, letters[option]), h('span', {}, text)));
    return { question, buttons };
  });

  function showTask() {
    caption.textContent = `iTeam Lead  —  ${initial.team_name}  —  ${title}`;
    const hint = lead
      ? 'Вопросы неравной сложности. Не дави на того, кому достался трудный блок, и не позволяй ему угадывать из неловкости: быстро зафиксируйте простые ответы, а затем переключи ресурсы всей команды на помощь в сложном вопросе.'
      : 'Если вопрос по вашей специальности простой — быстро озвучьте ответ. Если попался сложный — не бойтесь сказать «не уверен»: не гадайте в одиночку, разбирайте его всей командой.';
    fill(stage, h('div', { class: 'swarm-layout' },
      h('section', { class: 'swarm-task' },
        h('p', { class: 'swarm-rule' }, 'Коллеги должны ответить на все вопросы одинаково и правильно'),
        h('p', { class: 'swarm-caption' }, 'На этом экране — 4 вопроса из разных специализаций вашей команды. Все участники видят их одинаково.'),
        h('div', { class: 'swarm-area', 'aria-label': 'Игровая область' },
          h('div', { class: 'swarm-questions' }, cards.map(({ question, buttons }, i) =>
            h('article', { class: 'ah-paper swarm-q' },
              h('div', { class: 'swarm-qhead' },
                h('span', { class: 'swarm-qno' }, `Вопрос ${i + 1}`)),
              topicTags(question.topics),
              h('h2', {}, question.text),
              h('div', { class: 'ah-options' }, buttons))))),
        h('div', { class: 'ah-hint' }, icon('team', 40), h('p', {}, hint)),
        notice),
      h('aside', { class: 'swarm-team', 'aria-label': 'Команда' },
        h('div', { class: 'ah-roster' },
          h('div', { class: 'ah-strip' }, h('strong', {}, 'Команда'), count), list),
        h('div', { class: 'swarm-tools' }, invite, h('button', { type: 'button', onclick: rules }, 'Как играть')))));
    update();
  }

  function choose(question, option) {
    if (busy) return;
    playSfx('swarm-pick.mp3');
    act({ type: 'answer', question, option });
  }

  function answeredAll(q) {
    return q.my != null;
  }

  function seat(member) {
    const status = member.done ? 'Ответил на все' : 'Ещё отвечает';
    return h('div', { class: 'ah-seat' + (member.online ? '' : ' offline'), 'data-voice-id': member.id },
      portrait(member),
      h('div', { class: 'swarm-info' },
        h('b', {}, member.name, member.id === state.me ? ' (ты)' : '', member.captain ? ' · Тимлид' : ''),
        h('span', { class: 'swarm-status' }, status),
        !member.online && h('span', { class: 'swarm-offline' }, 'Нет связи ',
          h('button', { type: 'button', disabled: busy, onclick: () => {
            if (confirm(`Убрать ${member.name} из команды? Вернуться можно по той же ссылке.`)) {
              act({ type: 'remove', member: member.id });
            }
          } }, 'Убрать'))));
  }

  function update() {
    const { task, members, need_members } = state;
    const done = members.filter(m => m.done).length;
    const othersDone = members.filter(m => m.done && m.id !== state.me).length;
    if (peerDone != null && othersDone !== peerDone) playSfx('peer-progress.mp3');
    peerDone = othersDone;
    count.textContent = `Ответили ${done} из ${members.length}`;
    const scroll = list.scrollTop;
    fill(list, members.map(seat));
    list.scrollTop = scroll;
    const mine = task.questions.filter(answeredAll).length;
    const completeNow = task.questions.length > 0 && mine === task.questions.length
      && myAnswered != null && myAnswered < task.questions.length && !completeSounded;
    if (completeNow) { completeSounded = true; playSfx('swarm-complete.mp3'); }
    if (!completeNow && myAnswered != null && task.questions.length > 0 && mine === task.questions.length) completeSounded = true;
    myAnswered = mine;
    notice.classList.toggle('important', !!need_members);
    if (need_members) notice.textContent = `Для завершения раунда нужно ещё ${need_members} чел. Пригласите их по секретной ссылке.`;
    else if (mine < task.questions.length) notice.textContent = 'Ответьте на все четыре вопроса. Ответ можно менять, пока не ответили все.';
    else notice.textContent = 'Ответ можно менять, пока не ответили все.';
    cards.forEach(({ buttons }, qi) => {
      const selected = task.questions[qi].my;
      buttons.forEach((button, i) => {
        button.disabled = busy;
        button.setAttribute('aria-pressed', String(selected === i));
      });
    });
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
