import { h, fill, plural } from './dom.js';
import { roundWindow } from './round-window.js';
import { playSfx } from './sounds.js';

const titles = {
  2: 'Трансактивная память команды',
  3: 'Информационные колодцы',
  4: 'Эффект роя',
  5: 'Оркестрация',
  6: 'Порядок из хаоса',
};

export function mountReview(root, initial, { voice, icon, act, topicTags }) {
  const shell = roundWindow(root, { title: 'Разбор', icon, onReady() {} });
  const { frame, stage, caption, error } = shell;
  frame.classList.add('review-round');
  let state = null, busy = false, soundedKey = null;

  return {
    render(next, sending, flash) {
      if (state && state.version === next.version && busy === sending && error.textContent === (flash || '')) return;
      state = next;
      busy = sending;
      error.textContent = flash || '';
      draw();
    },
    destroy() {
      voice.stop();
      shell.destroy();
    },
  };

  function draw() {
    const res = state.result;
    const key = `${state.round}:${state.version}`;
    if (soundedKey !== key) {
      soundedKey = key;
      playSfx(res.success ? 'round-pass.mp3' : 'round-fail.mp3');
    }
    const title = titles[state.round] || `Раунд ${state.round}`;
    caption.textContent = `iTeam Lead  —  ${state.team_name}  —  Раунд ${state.round}. ${title}. Разбор.`;
    const questions = res.questions || [];
    fill(stage, h('div', { class: 'review-layout' },
      h('p', { class: `review-banner ${res.success ? 'ok' : 'bad'}` },
        h('b', {}, res.success ? 'Раунд пройден' : 'Раунд не пройден'),
        res.reason ? h('span', {}, res.reason) : null),
      h('div', { class: `review-grid n${Math.min(questions.length, 4)}` },
        questions.map((q, i) => card(q, i, questions.length))),
      res.picks?.length ? h('ul', { class: 'review-selected' },
        res.picks.map((p) => h('li', { class: p.ok ? 'ok' : 'bad' },
          p.name, ': ', (p.selected || []).map((a) => a.text).join(', ') || 'нет выбора')))
        : res.selected?.length ? h('ul', { class: 'review-selected' },
          res.selected.map((a) => h('li', { class: a.ok ? 'ok' : 'bad' }, a.ok ? '✓ ' : '✗ ', a.text))) : null,
      nextButton()));
    voice.show(frame);
  }

  function card(q, index, total) {
    const wrong = (q.answers || []).filter((a) => !a.ok);
    const claimed = (q.answers || []).find((a) => a.claimed);
    const notes = [];
    if (claimed) notes.push(`${claimed.name} нажал «мой вариант»`);
    if (wrong.length) {
      notes.push(...wrong.map((a) => `${a.name}: ${a.text}`));
    } else if (q.answers?.length && !claimed) {
      notes.push(state.round === 5 ? `${q.answers[0].name}: ${q.answers[0].text}` : 'Ошибок нет');
    }
    return h('article', { class: 'review-q' },
      h('div', { class: 'review-q-head' },
        total > 1 ? h('span', { class: 'review-no' }, q.label || `${index + 1}`) : null,
        q.hard ? h('span', { class: 'badge hard' }, 'сложный') : null,
        topicTags(q.topics)),
      h('h2', {}, q.text),
      h('p', { class: 'review-correct' }, 'Правильный ответ: ', h('b', {}, q.correct)),
      q.explanation ? h('p', { class: 'review-explain' }, q.explanation) : null,
      notes.length ? h('p', { class: `review-notes ${wrong.length ? 'bad' : 'ok'}` }, notes.join(' · ')) : null);
  }

  function nextButton() {
    const res = state.result;
    const last = state.round === 6;
    const blocked = !res.success && !last && state.need_members > 0;
    const label = res.success ? 'Пристрелочный вопрос' : last ? 'Подвести итоги' : `Раунд ${state.round + 1}`;
    return h('div', { class: 'review-actions' },
      h('button', { class: 'ah-action', type: 'button', disabled: busy || blocked, onclick: () => act({ type: 'next' }) }, label),
      blocked ? h('p', { class: 'review-wait' },
        `Ждём команду: нужно ещё ${state.need_members} ${plural(state.need_members, 'человек', 'человека', 'человек')}.`) : null);
  }
}
