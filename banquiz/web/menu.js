import { h, fill } from './dom.js';

export function mountMenu(root) {
  const logo = h('img', { src: 'iTeam_Lead-clean.png', alt: 'iTeam Lead', width: 2170, height: 725 });
  const title = h('h1', { hidden: true },
    'Интерактивный ', h('span', {}, 'онлайн-тренажёр'), ' ', h('span', {}, 'для тимлидов в IT'));
  const commands = h('nav', { 'aria-label': 'Команды' });
  const details = h('div', { class: 'bios-details', hidden: true },
    h('div', { class: 'bios-checks' },
      h('p', {}, 'Проверка памяти команды', h('span', {}, 'OK')),
      h('p', {}, 'Проверка прав доступа', h('span', {}, 'OK'))),
    commands,
    h('div', { class: 'bios-cursor', 'aria-hidden': 'true' }),
    h('footer', {},
      h('p', {}, '(C) iTeam Lead BIOS v1.0'),
      h('p', {}, '640 КБ хватит на любую планёрку.')));
  fill(root, h('section', { class: 'bios' }, logo, title, details));

  let sections;
  let ready = false;
  let timer;
  let audio;

  // Отсчитываем паузу от появления логотипа, независимо от скорости входа.
  function start() {
    try {
      audio = new AudioContext();
    } catch {
      // Заставка работает и без Web Audio.
    }
    timer = setTimeout(() => {
      title.hidden = false;
      beep(audio, 880);
      timer = setTimeout(() => {
        ready = true;
        reveal();
      }, 300);
    }, 300);
  }
  if (logo.complete) start();
  else logo.onload = logo.onerror = start;

  function reveal() {
    if (!ready || !sections || !details.hidden) return;
    fill(commands, sections.map(({ key, hash, label }) =>
      h('a', { href: hash, 'aria-keyshortcuts': key },
        h('kbd', {}, key === 'Delete' ? '[DEL]' : `[${key}]`), label)));
    details.hidden = false;
    window.addEventListener('keydown', onKey);
    beep(audio, 1320);
    timer = setTimeout(() => audio?.close(), 200);
  }

  function onKey(event) {
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const section = sections.find((s) => s.key === event.key);
    if (!section) return;
    event.preventDefault();
    location.hash = section.hash;
  }

  return {
    setSections(available) {
      sections = available;
      reveal();
    },
    destroy() {
      logo.onload = logo.onerror = null;
      clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
      if (audio && audio.state !== 'closed') audio.close();
    },
  };
}

function beep(audio, frequency) {
  // При запрете автозапуска не накапливаем сигналы для следующего клика.
  if (!audio || audio.state !== 'running') return;
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  const now = audio.currentTime;
  tone.type = 'square';
  tone.frequency.value = frequency;
  volume.gain.setValueAtTime(0.035, now);
  volume.gain.setValueAtTime(0.035, now + 0.075);
  volume.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
  tone.connect(volume).connect(audio.destination);
  tone.start(now);
  tone.stop(now + 0.1);
}
