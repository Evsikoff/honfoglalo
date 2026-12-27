import { h, fill } from './dom.js';
import { playSfx } from './sounds.js';

const introMs = 5000;
const animals = [...'🐸🦊🐼🐵🐙🦁🐨🐯🐰🐱🐶🐹🐷🦄🐲🐔🦉🐧🦖🐳🐝🦀🐮🦝'];
const hats = ['👑', '🎩', '🎀', '🧢', '🎓', '🎉'];

export function portrait(member) {
  const n = member.avatar ?? member.id;
  return h('span', { class: 'ah-face', 'aria-hidden': 'true', style: `--hue:${(n * 137) % 360}` },
    animals[n % animals.length], h('i', {}, hats[member.captain ? 0 : 1 + Math.floor(n / animals.length) % (hats.length - 1)]));
}

export function invitation(link) {
  const input = h('input', { readonly: true, 'aria-label': 'Секретная ссылка', value: link, onclick: () => input.select() });
  const copy = h('button', { onclick: async () => {
    try {
      await navigator.clipboard.writeText(link);
      playSfx('link-copied.mp3');
      copy.textContent = 'Скопировано!';
    } catch {
      input.select();
      copy.textContent = 'Нажми Ctrl+C';
    }
  } }, 'Копировать');
  return h('div', { class: 'ah-link' }, input, copy);
}

export function roundWindow(root, { title, icon, opening, onReady }) {
  const caption = h('b');
  const bar = h('header', { class: 'win-bar' }, icon('pc', 18), caption,
    h('a', { class: 'win-button win-close', href: '#/play', title: 'В лобби', 'aria-label': 'В лобби' }, '×'));
  const stage = h('div', { class: 'ah-stage' });
  const error = h('div', { class: 'ah-error', role: 'alert' });
  const frame = h('section', { class: 'win-frame lobby adhoc', 'aria-label': title }, bar, stage, error);
  document.body.classList.add('lobby-mode', 'adhoc-mode');
  fill(root, frame);
  let introTimer;
  if (opening) {
    caption.textContent = 'iTeam Lead';
    if (opening.rect && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const { x, y, width, height } = opening.rect;
      frame.animate([{ transform: `translate(${x}px,${y}px) scale(${width / frame.offsetWidth},${height / frame.offsetHeight})` },
        { transform: 'none' }], { duration: 280, easing: 'ease-out' });
    }
    const trail = ['#313fc1', '#285de6', '#1983eb', '#02c6eb', '#17ffce', '#ffdd37', '#fff'];
    const staggerMs = 32;
    const flightMs = introMs - (trail.length - 1) * staggerMs;
    fill(stage, h('div', { class: 'ah-intro', 'aria-label': title, style: `--flight:${flightMs}ms` },
      trail.map((color, i) => h('span', { style: `color:${color};animation-delay:${(trail.length - 1 - i) * staggerMs}ms`, 'aria-hidden': 'true' }, title))));
    if (opening.audio) {
      opening.audio.loop = true;
      opening.audio.play().catch(() => {});
    }
    introTimer = setTimeout(() => {
      introTimer = null;
      opening.audio?.pause();
      onReady();
    }, introMs);
  }

  return {
    caption, bar, stage, error, frame,
    get presenting() { return !!introTimer; },
    destroy() {
      clearTimeout(introTimer);
      opening?.audio?.pause();
      document.body.classList.remove('lobby-mode', 'adhoc-mode');
    },
  };
}
