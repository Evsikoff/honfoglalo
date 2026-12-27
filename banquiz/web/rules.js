// Правила раунда в виде «сторис»: несколько коротких карточек перед раундом — эмодзи-сценка,
// одна крупная фраза и строчка пояснения. Без звука: игроки сидят в зуме.
//
// Карточки листаются сами, как сторис в соцсетях. Тап по левой трети — назад, по остальному —
// дальше, зажать — пауза. Пока вкладку с игрой не видно (её закрыл зум или она свёрнута), листание стоит.
// Последняя карточка — личная: какая роль досталась именно этому игроку.

import { h, fill } from './dom.js';
import { createBall } from './snowball.js';
import { playSfx } from './sounds.js';

const STEP_MS = 5000; // столько висит карточка, если её не листать

// e — эмодзи сценки. a — анимация: pop, float, fly, shake, blink, stamp, spin; d — задержка, с;
// sm — помельче (стрелки, числа).
const e = (emoji, a = 'pop', d = 0, sm = false) => ({ emoji, a, d, sm });

const INTRO = {
  scene: 'ball',
  title: 'Катите ком «Релиз» как можно дальше',
  text: 'Шесть раундов, вопросы — из жизни банковского IT. Каждый, кто зашёл по ссылке, — ещё слой снега на коме.',
};

const DECKS = {
  1: {
    theme: 'r1', vibe: 'разминка',
    cards: [
      { scene: [e('❓', 'float'), e('🙋', 'shake', 0.2)], title: 'Один вопрос на всю команду', text: 'Отвечать может кто угодно, но попытка одна.' },
      { scene: [e('📲', 'pop'), e('➜', 'fly', 0.2, true), e('🧑‍💻', 'pop', 0.4)], title: 'Не шарите? Зовите того, кто шарит', text: 'Кидайте ссылку из верхнего блока в чат: человек зайдёт и ответит.' },
      { scene: [e('⚡', 'shake'), e('✅', 'stamp', 0.3)], title: 'Кто первый нажал — отвечает за всех', text: 'Ответ засчитывается сразу, переиграть нельзя.' },
    ],
  },
  2: {
    theme: 'r2', vibe: 'командный вайб',
    cards: [
      { scene: [e('🙋'), e('🙋‍♀️', 'pop', 0.15), e('🙋‍♂️', 'pop', 0.3)], title: 'Отвечает каждый', text: 'И все должны попасть в правильный вариант.' },
      { scene: [e('👀', 'shake'), e('🗳️', 'float', 0.2)], title: 'Видно, кто что выбрал', text: 'А какой вариант правильный — нет. Спорьте, переубеждайте, меняйте ответ.' },
      { scene: [e('🔒', 'stamp')], title: 'Последний ответ закрывает раунд', text: 'Тому, кто отвечает последним, игра напомнит об этом и попросит подтвердить.' },
    ],
  },
  3: {
    theme: 'r3', vibe: 'детектив',
    cards: [
      { scene: [e('🧩'), e('🧩', 'pop', 0.15), e('🧩', 'pop', 0.3)], title: 'Вопрос разрезан на кусочки', text: 'У одного — текст вопроса, у остальных — варианты ответа. Если в команде четверо, одному достаются два варианта.' },
      { scene: [e('🟢', 'blink'), e('🔴', 'blink', 0.8)], title: 'Зелёный — правильный вариант у кого-то есть', text: 'Красный — ни у кого. Зовите ещё людей: новичку достанется следующая часть.' },
      { scene: [e('🕵️', 'float'), e('👉', 'fly', 0.2, true)], title: 'Вычислите, у кого правильный', text: 'Только он жмёт «Мой вариант — правильный». Не тот человек — раунд мимо.' },
    ],
    role: (t) => (t.part_kind === 'question'
      ? { scene: [e('📜', 'float')], title: 'У тебя текст вопроса', text: 'Прочитай его вслух в зуме: варианты ответа — у других.' }
      : t.part_kind === 'option'
        ? { scene: [e('🃏', 'float')], title: (t.part_options?.length || 1) > 1 ? 'У тебя два варианта ответа' : 'У тебя один вариант ответа', text: (t.part_options?.length || 1) > 1 ? 'Слушай вопрос. Если среди твоих вариантов есть правильный — жми кнопку.' : 'Слушай вопрос. Если твой вариант правильный — жми кнопку.' }
        : { scene: [e('⏳', 'shake')], title: 'Твою часть ещё раздают', text: 'Она появится через секунду.' }),
  },
  4: {
    theme: 'r4', vibe: 'без права на ошибку',
    cards: [
      { scene: [e('4️⃣', 'pop'), e('🌶️', 'shake', 0.3)], title: 'Четыре вопроса, один с перчинкой', text: 'Три простых и один сложный.' },
      { scene: [e('✅', 'stamp'), e('✅', 'stamp', 0.15), e('✅', 'stamp', 0.3), e('✅', 'stamp', 0.45)], title: 'Каждый отвечает на все четыре', text: 'Одна ошибка у кого угодно — и ком стоит.' },
      { scene: [e('💬', 'float'), e('🎧', 'float', 0.4)], title: 'Сверяйтесь голосом', text: 'Ответы друг друга здесь не видны — проговаривайте их в зуме.' },
    ],
  },
  5: {
    theme: 'r5', vibe: 'испорченный телефон',
    cards: [
      { scene: [e('📢', 'shake'), e('⇄', 'fly', 0.2, true), e('🔐', 'pop', 0.4)], title: 'Вопросы у одних, ответы у других', text: 'Чтецы видят четыре вопроса, хранители — по набору вариантов.' },
      { scene: [e('🤷', 'float')], title: 'Хранитель не знает, к какому вопросу его набор', text: 'Слушайте вопросы и сопоставляйте.' },
      { scene: [e('🎯', 'stamp')], title: 'Хранители выбирают правильные', text: 'Раунд закончится, когда выбор сделан во всех наборах.' },
    ],
    role: (t) => (t.role === 'holder'
      ? { scene: [e('🔐', 'float')], title: 'Ты — хранитель набора', text: 'Слушай вопросы и выбери правильный вариант. Передумать можно, пока выбраны не все наборы.' }
      : { scene: [e('📢', 'shake')], title: 'Ты — чтец', text: 'Читай вопросы вслух: выбирать будут хранители.' }),
  },
  6: {
    theme: 'r6', vibe: 'босс-уровень',
    cards: [
      { scene: [e('🌀', 'spin'), e('16', 'pop', 0.2, true)], title: 'Все 16 вариантов — в одной куче', text: 'Чтецы видят вопросы, у хранителей — все варианты вперемешку.' },
      { scene: [e('☑️', 'stamp'), e('×4', 'pop', 0.3, true)], title: 'Отметьте одинаковые правильные', text: 'Каждый, кто видит варианты, выбирает сам. Наборы должны совпасть.' },
      { scene: [e('💀', 'shake'), e('🙃', 'float', 0.3)], title: 'Возможно, это невозможно', text: 'Зато за этот раунд — больше всего метров.' },
    ],
    role: (t) => (t.role === 'holder'
      ? { scene: [e('🧺', 'float')], title: 'У тебя вся куча вариантов', text: 'Выбери четыре правильных. Раунд закончится, когда отправят все хранители.' }
      : { scene: [e('📢', 'shake')], title: 'Ты — чтец', text: 'Читай вопросы вслух и помогай вычислить ответы.' }),
  },
  cal: {
    theme: 'cal', vibe: 'на глаз',
    cards: [
      { scene: [e('🔢', 'pop'), e('🎯', 'float', 0.3)], title: 'Пристрелка: ответ — число', text: 'Не знаешь точно — прикинь. Ответить должен каждый.' },
      { scene: [e('📏', 'shake')], title: 'Чем ближе, тем больше метров', text: 'Промах вдвое — половина баллов, в десять раз — десятая часть.' },
      { scene: [e('❄️', 'spin'), e('➜', 'fly', 0.2, true), e('🏁', 'pop', 0.4)], title: 'Средняя меткость команды — это S', text: 'От неё зависит, как далеко покатится ком за пройденный раунд.' },
    ],
  },
};

// showRules открывает сторис поверх игры. deck — номер раунда или 'cal' (пристрелка);
// heading — подпись сверху; reward — награда за раунд (на последней карточке);
// task — задание игрока, по нему выбирается личная карточка; intro — начать с карточки об игре.
export function showRules({ deck: key, heading, reward = null, task = null, intro = false, onClose = () => {} }) {
  const deck = DECKS[key];
  const cards = [...(intro ? [INTRO] : []), ...deck.cards];
  const mine = deck.role && task ? deck.role(task) : null;
  if (mine) cards.push({ ...mine, mine: true });
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const before = document.activeElement;

  let at = 0;
  let held = false;
  let heldAt = 0;
  let away = document.hidden;
  let downOnBackdrop = false;

  const bars = cards.map(() => h('span', { class: 'story-bar' }));
  const pausedTag = h('span', { class: 'story-paused', 'aria-hidden': 'true' }, '⏸ пауза');
  const body = h('div', { class: 'story-body', 'aria-live': 'polite' });
  const foot = h('div', { class: 'story-foot' });
  const card = h('div', {
    class: `story theme-${deck.theme}`, role: 'dialog', 'aria-modal': 'true',
    'aria-label': `Как играть: ${heading}`, tabindex: '-1',
  },
  h('div', { class: 'story-bars' }, bars),
  h('div', { class: 'story-head' },
    h('div', { class: 'story-kicker' }, heading),
    h('span', { class: 'story-vibe' }, deck.vibe),
    pausedTag,
    h('button', { class: 'story-close', type: 'button', 'aria-label': 'Закрыть правила', onclick: close }, '×')),
  body,
  foot);
  const backdrop = h('div', { class: 'story-backdrop' }, card);

  card.addEventListener('pointerdown', (ev) => {
    if (ev.target.closest('button')) return;
    held = true;
    heldAt = Date.now();
    sync();
  });
  card.addEventListener('pointerup', (ev) => {
    if (!held) return;
    held = false;
    sync();
    if (Date.now() - heldAt > 300) return; // держали — это была пауза, а не тап
    const r = card.getBoundingClientRect();
    go(ev.clientX - r.left < r.width / 3 ? at - 1 : at + 1);
  });
  card.addEventListener('pointercancel', () => { held = false; sync(); });
  card.addEventListener('pointerleave', () => { if (held) { held = false; sync(); } });
  backdrop.addEventListener('pointerdown', (ev) => { downOnBackdrop = ev.target === backdrop; });
  backdrop.addEventListener('click', (ev) => { if (downOnBackdrop && ev.target === backdrop) close(); });
  backdrop.addEventListener('keydown', onKey);
  const onVisibility = () => { away = document.hidden; sync(); };
  document.addEventListener('visibilitychange', onVisibility);

  document.body.append(backdrop);
  document.body.classList.add('story-open');
  sync();
  render();
  card.focus();
  return { close };

  function go(i, auto = false) {
    if (i < 0 || i >= cards.length || i === at) return;
    at = i;
    if (!auto) playSfx('rules-page.mp3');
    render();
  }

  function render() {
    const c = cards[at];
    const last = at === cards.length - 1;
    bars.forEach((bar, i) => {
      const fill = h('i', { class: i < at || (i === at && reduced) ? 'done' : i === at ? 'run' : null });
      if (i === at && !reduced) {
        fill.style.animationDuration = `${STEP_MS}ms`;
        fill.addEventListener('animationend', () => { if (i === at && !last) go(at + 1, true); });
      }
      bar.replaceChildren(fill);
    });
    fill(body,
      c.scene === 'ball' ? rollingBall() : h('div', { class: 'story-scene', 'aria-hidden': 'true' }, c.scene.map((x) =>
        h('span', { class: `se se-${x.a}${x.sm ? ' sm' : ''}`, style: `--d:${x.d}s` }, x.emoji))),
      c.mine ? h('span', { class: 'story-mine' }, 'твоя роль') : null,
      h('h3', { class: 'story-title' }, c.title),
      h('p', { class: 'story-text' }, c.text));
    fill(foot,
      at > 0 ? h('button', { class: 'story-nav', type: 'button', 'aria-label': 'Назад', onclick: () => go(at - 1) }, '←') : h('span'),
      last
        ? h('div', { class: 'story-go' },
          reward ? h('span', { class: 'story-reward' }, '🏔 ', reward) : null,
          h('button', { class: 'story-start', type: 'button', onclick: close }, 'Погнали 🚀'))
        : h('button', { class: 'story-next', type: 'button', onclick: () => go(at + 1) }, 'Дальше →'));
  }

  function rollingBall() {
    const ball = createBall();
    ball.update({ radius: 46, layers: 3 });
    return h('div', { class: 'story-scene' }, h('div', { class: 'story-roll' }, ball.el));
  }

  function sync() {
    const paused = held || away;
    backdrop.classList.toggle('paused', paused);
    pausedTag.hidden = !paused || reduced;
  }

  function onKey(ev) {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      close();
    } else if (ev.key === 'ArrowRight' || (ev.key === ' ' && !ev.target.closest('button'))) {
      ev.preventDefault();
      go(at + 1);
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      go(at - 1);
    } else if (ev.key === 'Tab') {
      // фокус не уходит из окна правил
      const items = [...card.querySelectorAll('button')];
      if (items.length === 0) return;
      const first = items[0], end = items[items.length - 1];
      if (ev.shiftKey && (document.activeElement === first || document.activeElement === card)) {
        ev.preventDefault();
        end.focus();
      } else if (!ev.shiftKey && document.activeElement === end) {
        ev.preventDefault();
        first.focus();
      }
    }
  }

  function close() {
    if (!backdrop.isConnected) return;
    backdrop.remove();
    document.body.classList.remove('story-open');
    document.removeEventListener('visibilitychange', onVisibility);
    if (before && before.isConnected && typeof before.focus === 'function') before.focus();
    onClose();
  }
}
