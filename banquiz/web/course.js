import { h, fill } from './dom.js';
import { courseProgress } from './course-progress.js';
import { playSfx } from './sounds.js';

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

export function showCourse(parent, icon, code, name, slides, { fromTheory = false } = {}) {
  const tracking = courseProgress(code, fromTheory);
  const glyph = (id, size = 20) => icon(id, size, 'debrief-icons.svg');
  const button = (label, image, onclick) => h('button', { type: 'button', onclick }, image, label);
  const close = () => dialog.close();
  let maximized = false;
  function toggleMaximize() {
    maximized = !maximized;
    dialog.classList.toggle('maximized', maximized);
    const label = maximized ? 'Свернуть' : 'Развернуть';
    maximize.title = label;
    maximize.setAttribute('aria-label', label);
    fill(maximize, glyph(maximized ? 'restore' : 'maximize', 12));
  }
  const screen = h('div', { class: 'course-screen' });
  const text = h('div', { class: 'course-text', tabindex: 0 });
  const controls = h('div', { class: 'course-audio' });
  const counter = h('b', { 'aria-live': 'polite' });
  const progress = h('progress', { max: slides.length, 'aria-label': 'Просмотр презентации' });
  const back = button('Назад', glyph('back'), () => show(index - 1));
  const next = button('Вперед', glyph('next'), () => show(index + 1));
  next.className = 'course-next';
  const home = fromTheory
    ? button('К списку курсов', icon('theory', 22), close)
    : button('Разбор полётов', h('img', { src: 'debrief-plane.png', alt: '', width: 22, height: 22 }), close);
  const game = button('Мини-игра', glyph('game', 24), startGame);
  game.className = 'course-game';
  const resume = button('К презентации', glyph('back'), returnToSlide);
  resume.hidden = true;
  const notice = h('div', { class: 'course-notice', role: 'status', hidden: true }, 'Мини-игра пока в разработке.');
  const title = code + ' — ' + name;
  const caption = h('b', {}, title);
  const body = h('div', { class: 'course-body' }, screen,
    h('section', { class: 'course-script' },
      h('header', {}, counter, progress), text, controls, notice));
  const maximize = h('button', { type: 'button', class: 'win-max', onclick: toggleMaximize }, glyph('maximize', 12));
  const dialog = h('dialog', { class: 'win-frame course', 'aria-label': title },
    h('header', { class: 'win-bar' }, glyph(code, 22), caption, maximize,
      h('button', { type: 'button', class: 'win-close', onclick: close,
        'aria-label': fromTheory ? 'Вернуться к списку курсов' : 'Вернуться к разбору' }, '×')),
    body, h('footer', { class: 'course-nav' }, back, resume, home, next, game));

  let index = 0, audio, frame;
  function onGameMessage(event) {
    // У sandbox без allow-same-origin origin равен "null". Принимаем
    // только сообщения из текущего iframe, без переданных игрой ID.
    if (frame && event.origin === 'null' && event.source === frame.contentWindow) {
      tracking.gameMessage(event.data);
    }
  }
  function startGame() {
    if (frame || index !== slides.length - 1) return;
    audio?.pause();
    const url = slides[index].game;
    if (!url) {
      notice.hidden = false;
      return;
    }
    playSfx('course-enter.mp3');
    caption.textContent = 'Мини-игра — ' + title;
    dialog.setAttribute('aria-label', caption.textContent);
    frame = h('iframe', { class: 'course-frame', title: caption.textContent, sandbox: 'allow-scripts', src: url });
    body.hidden = back.hidden = game.hidden = true;
    resume.hidden = false;
    window.addEventListener('message', onGameMessage);
    body.after(frame);
    resume.focus();
  }

  function detachGame() {
    window.removeEventListener('message', onGameMessage);
    tracking.leaveGame();
    frame?.remove();
    frame = null;
  }

  function returnToSlide() {
    detachGame();
    playSfx('course-return.mp3');
    caption.textContent = title;
    dialog.setAttribute('aria-label', title);
    resume.hidden = true;
    body.hidden = game.hidden = false;
    back.hidden = index === 0;
    game.focus();
  }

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
    fill(screen, last && slide.game ? h('button', {
      class: 'course-launch', type: 'button', title: 'Запустить мини-игру',
      'aria-label': 'Запустить мини-игру ' + code, onclick: startGame,
    }, image) : image);
    fill(text, speakerText(slide.html));
    text.scrollTop = 0;
    counter.textContent = `Слайд ${i + 1} из ${slides.length}`;
    progress.value = i + 1;
    if (last) tracking.lastSlide();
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
    if (frame || e.target.matches('input') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowLeft') show(index - 1);
    if (e.key === 'ArrowRight') show(index + 1);
  });
  dialog.addEventListener('cancel', e => {
    if (!frame) return;
    e.preventDefault();
    returnToSlide();
  });
  dialog.addEventListener('close', () => {
    detachGame();
    stop();
    dialog.remove();
  });
  parent.append(dialog);
  dialog.showModal();
  show(0);
  return dialog;
}
