import { h, fill } from './dom.js';
import { roundWindow, invitation, portrait } from './round-window.js';
import { playSfx } from './sounds.js';

export const wellsTitle = 'Информационные колодцы';
const title = `Раунд 3. ${wellsTitle}.`;

export function mountWells(root, initial, { intro, voice, icon, act, link, topicTags, rules }) {
  const opening = intro ? { audio: new Audio('wells-chords.mp3') } : null;
  const shell = roundWindow(root, { title, icon, opening, onReady: showTask });
  const { frame, stage, caption, error } = shell;
  frame.classList.add('wells-round');
  const lead = initial.members.find(m => m.id === initial.me).captain;
  let state, busy, armed = null, armTimer = null, hadPart = null;
  const notice = h('p', { class: 'wells-notice', role: 'status' });
  const count = h('b');
  const list = h('div', { class: 'wells-list' });
  const invite = h('details', {}, h('summary', {}, 'Секретная ссылка'), invitation(link));
  const play = h('div', { class: 'wells-play' });

  function showTask() {
    caption.textContent = `iTeam Lead  —  ${initial.team_name}  —  ${title}`;
    const hint = lead
      ? 'Не дай команде говорить хором: сначала убедись, что все услышали вопрос, затем собери все 4 варианта, примите решение и четко назови того, кто нажимает.'
      : 'Не торопитесь с выбором. По очереди озвучьте, что видите на экранах, сверьте все 4 варианта и переходите к клику только после общего решения.';
    fill(stage, h('div', { class: 'wells-layout' },
      h('section', { class: 'wells-task' },
        h('p', { class: 'wells-rule' }, 'Член команды, который видит правильный вариант ответа, должен его выбрать'),
        play,
        h('div', { class: 'ah-hint' }, icon('team', 40), h('p', {}, hint)),
        notice),
      h('aside', { class: 'wells-team', 'aria-label': 'Команда' },
        h('div', { class: 'ah-roster' },
          h('div', { class: 'ah-strip' }, h('strong', {}, 'Команда'), count), list),
        h('div', { class: 'wells-tools' }, invite, h('button', { type: 'button', onclick: rules }, 'Как играть')))));
    update();
  }

  function optionsOf(task) {
    return task.part_options?.length ? task.part_options : (task.part_kind === 'option' && task.part_text ? [task.part_text] : []);
  }

  function captionOf(task) {
    if (task.part_kind === 'question') return 'На этом экране — текст вопроса. Варианты ответов распределены между коллегами.';
    const n = optionsOf(task).length;
    if (n > 1) return 'На этом экране — 2 варианта ответа. Вопрос и остальные варианты — у коллег.';
    if (n === 1) return 'На этом экране — 1 вариант ответа. Вопрос и остальные варианты — у коллег.';
    return 'Часть вопроса ещё раздаётся.';
  }

  function claim(index) {
    if (busy || !state.task.correct_shown) return;
    if (armed !== index) {
      armed = index;
      playSfx('confirm-arm.mp3');
      clearTimeout(armTimer);
      armTimer = setTimeout(() => {
        armed = null;
        playSfx('confirm-expired.mp3');
        updatePlay();
      }, 4000);
      updatePlay();
      return;
    }
    clearTimeout(armTimer);
    armed = null;
    playSfx('wells-claim.mp3');
    act({ type: 'claim' });
  }

  function updatePlay() {
    const task = state.task;
    const hasPart = !!task.part_kind;
    if (hadPart === false && hasPart) playSfx('role-arrived.mp3');
    hadPart = hasPart;
    const options = optionsOf(task);
    const body = task.part_kind === 'question'
      ? h('div', { class: 'ah-paper' }, topicTags(task.part_topics), h('h1', {}, task.part_text))
      : task.part_kind === 'option'
        ? h('div', { class: options.length > 1 ? 'wells-options two' : 'wells-options' },
          options.map((text, i) => h('button', {
            type: 'button',
            disabled: busy || !task.correct_shown,
            onclick: () => claim(i),
          }, armed === i ? 'Точно? Нажмите ещё раз' : text)))
        : h('div', { class: 'ah-paper' }, h('p', {}, 'Ждём, пока вам достанется часть вопроса…'));
    fill(play, h('p', { class: 'wells-caption' }, captionOf(task)),
      h('div', { class: 'wells-area', 'aria-label': 'Игровая область' }, body));
  }

  function seat(member) {
    const role = member.role === 'question' ? 'Текст вопроса' : member.role === 'option' ? 'Вариант ответа' : 'Ждём часть';
    return h('div', { class: 'ah-seat' + (member.online ? '' : ' offline'), 'data-voice-id': member.id },
      portrait(member),
      h('div', { class: 'wells-info' },
        h('b', {}, member.name, member.id === state.me ? ' (ты)' : '', member.captain ? ' · Тимлид' : ''),
        h('span', { class: 'wells-role' }, role),
        !member.online && h('span', { class: 'wells-offline' }, 'Нет связи ',
          h('button', { type: 'button', disabled: busy, onclick: () => {
            if (confirm(`Убрать ${member.name} из команды? Вернуться можно по той же ссылке.`)) {
              act({ type: 'remove', member: member.id });
            }
          } }, 'Убрать'))));
  }

  function update() {
    const { task, members, need_members } = state;
    count.textContent = `${members.length} в команде`;
    const scroll = list.scrollTop;
    fill(list, members.map(seat));
    list.scrollTop = scroll;
    notice.classList.toggle('important', !task.correct_shown || !!need_members);
    if (!task.part_kind) notice.textContent = 'Ждём, пока вам достанется часть вопроса…';
    else if (!task.correct_shown) notice.textContent = 'Правильного варианта пока нет ни у кого. Позовите ещё людей по секретной ссылке.';
    else if (need_members) notice.textContent = `Для завершения раунда нужно ещё ${need_members} чел. Пригласите их по секретной ссылке.`;
    else notice.textContent = task.part_kind === 'option'
      ? 'Если ваш вариант правильный, нажмите его после общего решения команды.'
      : 'Прочитайте вопрос команде. Нажимать будет тот, у кого правильный вариант.';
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
