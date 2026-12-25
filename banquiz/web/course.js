import { h, fill } from './dom.js';

// Переносим из инертного шаблона только текст и разметку без атрибутов.
const formatting = new Set('p br b strong i em u s small sub sup mark ul ol li h1 h2 h3 h4 blockquote div span'.split(' '));
function speakerText(html) {
  const template = h('template');
  template.innerHTML = html;
  function copy(parent) {
    return [...parent.childNodes].flatMap(n => {
      if (n.nodeType === Node.TEXT_NODE) return n.data;
      if (n.nodeType !== Node.ELEMENT_NODE || ['script', 'style', 'iframe', 'object', 'svg', 'math'].includes(n.localName)) return null;
      const children = copy(n);
      return formatting.has(n.localName) ? h(n.localName, {}, children) : children;
    });
  }
  return copy(template.content);
}

function time(seconds) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

export function showCourse(parent, icon, code, name, slides) {
  const glyph = (id, size = 20) => icon(id, size, 'debrief-icons.svg');
  const button = (label, image, onclick) => h('button', { type: 'button', onclick }, image, label);
  const close = () => dialog.close();
  const screen = h('div', { class: 'course-screen' });
  const text = h('div', { class: 'course-text', tabindex: 0 });
  const controls = h('div', { class: 'course-audio' });
  const counter = h('b', { 'aria-live': 'polite' });
  const progress = h('progress', { max: slides.length, 'aria-label': 'Просмотр презентации' });
  const back = button('Назад', glyph('back'), () => show(index - 1));
  const next = button('Вперед', glyph('next'), () => show(index + 1));
  next.className = 'course-next';
  const home = button('Разбор полётов', h('img', { src: 'debrief-plane.png', alt: '', width: 22, height: 22 }), close);
  const game = button('Мини-игра', glyph('game', 24), () => {
    audio?.pause();
    notice.hidden = false;
  });
  game.className = 'course-game';
  const notice = h('div', { class: 'course-notice', role: 'status', hidden: true }, 'Мини-игра пока в разработке.');
  const title = code + ' — ' + name;
  const dialog = h('dialog', { class: 'win-frame course', 'aria-label': title },
    h('header', { class: 'win-bar' }, glyph(code, 22), h('b', {}, title),
      h('button', { type: 'button', class: 'win-close', 'aria-label': 'Вернуться к разбору', onclick: close }, '×')),
    h('div', { class: 'course-body' }, screen,
      h('section', { class: 'course-script' },
        h('header', {}, counter, progress), text, controls, notice)),
    h('footer', { class: 'course-nav' }, back, home, next, game));

  let index = 0, audio;
  function stop() {
    if (!audio) return;
    audio.onended = audio.onplay = audio.onpause = audio.ontimeupdate = audio.onloadedmetadata = audio.onerror = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    audio = null;
  }

  function narrate(url) {
    const track = audio = new Audio(url);
    const toggle = h('button', { type: 'button', onclick: () => track.paused ? play() : track.pause() });
    const seek = h('input', { type: 'range', min: 0, max: 0, value: 0, step: 0.1, 'aria-label': 'Позиция озвучки',
      oninput: () => { track.currentTime = Number(seek.value); } });
    const clock = h('span');
    fill(controls, toggle, seek, clock);
    function updateButton() {
      const label = track.paused ? 'Включить озвучку' : 'Пауза';
      toggle.title = label;
      toggle.setAttribute('aria-label', label);
      fill(toggle, glyph(track.paused ? 'play' : 'pause'));
    }
    function updateTime() {
      const duration = Number.isFinite(track.duration) ? track.duration : 0;
      seek.max = duration;
      seek.value = track.currentTime;
      clock.textContent = time(track.currentTime) + ' / ' + time(duration);
    }
    function play() {
      track.play().catch(() => { if (audio === track) updateButton(); });
    }
    track.onplay = track.onpause = updateButton;
    track.ontimeupdate = track.onloadedmetadata = updateTime;
    track.onerror = () => fill(controls, 'Озвучка недоступна');
    track.onended = () => {
      if (dialog.open && index + 1 < slides.length) show(index + 1);
    };
    updateButton();
    updateTime();
    play();
  }

  function show(i) {
    if (!slides[i]) return;
    const focused = document.activeElement;
    stop();
    index = i;
    const slide = slides[i];
    const last = i === slides.length - 1;
    const image = h('img', { src: slide.image, alt: 'Слайд ' + slide.number,
      onerror: () => image.replaceWith('Не удалось загрузить слайд') });
    fill(screen, image);
    fill(text, speakerText(slide.html));
    text.scrollTop = 0;
    counter.textContent = `Слайд ${i + 1} из ${slides.length}`;
    progress.value = i + 1;
    back.hidden = i === 0;
    home.hidden = i !== 0 && !last;
    next.hidden = last;
    game.hidden = !last;
    notice.hidden = true;
    controls.hidden = !slide.audio;
    if (slide.audio) narrate(slide.audio);
    if (focused.hidden || !focused.isConnected) text.focus({ preventScroll: true });
  }

  dialog.addEventListener('keydown', e => {
    if (e.target.matches('input') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowLeft') show(index - 1);
    if (e.key === 'ArrowRight') show(index + 1);
  });
  dialog.addEventListener('close', () => {
    stop();
    dialog.remove();
  });
  parent.append(dialog);
  dialog.showModal();
  show(0);
  return dialog;
}
