(() => {
  'use strict';

  const TOTAL_TIME = 60;
  const POT_STROKES = 8;
  const POT_STROKE_MS = 4000;
  const STALL_LIMIT = 15;
  const CUP_LABELS = { petal: 'лепесток', leaf: 'листок', band: 'каёмка' };
  const CUP_POS = {
    petal: 'translate(-23 5) rotate(-50) scale(.8)',
    leaf: 'translate(17 -11) rotate(12) scale(.55)',
    band: 'translate(0 -7) scale(.9)',
  };

  const stage = document.getElementById('stage');
  const hintbar = document.getElementById('hintbar');
  const sr = document.getElementById('sr');
  const hudCups = document.getElementById('hud-cups');
  const hudPot = document.getElementById('hud-pot');
  const soundBtn = document.getElementById('sound');

  const app = {
    phase: 'briefing', sound: true, round: 0,
    cups: [], pot: { done: 0, rot: 0 }, active: null,
    elapsed: 0, left: TOTAL_TIME, startedAt: 0, lastProgressElapsed: 0,
    parked: false, parkUsed: false, readyPark: false,
    finished: false, success: false, raf: 0, lastTickSec: 0,
    drag: null, ghost: null, suppressClick: false,
    autoReturnTimer: null, resultTimer: null,
  };

  /* ---------- Утилиты ---------- */
  const shuffle = arr => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cupLabel = type => CUP_LABELS[type] || type;
  const cupsDone = () => app.cups.filter(c => c.done).length;

  function bloom(x, y, n) {
    const petals = Array.from({ length: 8 }, (_, i) => `<g transform="rotate(${i * 45})">
      <path d="M0 0C-27-12-18-35 0-32C19-35 22-12 0 0Z" fill="url(#petal)" stroke="#2664ad" stroke-width=".6"/>
      <path d="M0-5Q4-15 1-24" fill="none" stroke="#fffefa" stroke-width="1.3" stroke-linecap="round"/>
    </g>`).join('');
    const dots = Array.from({ length: 7 }, (_, i) => `<circle cx="0" cy="-6" r="1.6" fill="#fffefa" transform="rotate(${(i * 360 / 7).toFixed(1)})"/>`).join('');
    return `<g transform="translate(${x} ${y}) scale(${n})">${petals}<circle r="9" fill="#0e3980"/>${dots}</g>`;
  }

  function motifShape(type) {
    if (type === 'petal') {
      return `<path d="M0 0C-16-7-11-22 0-20C12-22 14-7 0 0Z" fill="url(#petal)" stroke="#2664ad" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M0-3Q3-10 1-15" fill="none" stroke="#fffefa" stroke-width="1.2"/>`;
    }
    if (type === 'leaf') {
      return `<path d="M0 0Q14-10 26 0Q14 10 0 0Z" fill="#2664ad" stroke="#0e3980" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M3 0h19" fill="none" stroke="#fffefa" stroke-width="1.1"/>`;
    }
    return `<path d="M-28 0Q0-6 28 0" fill="none" stroke="#2664ad" stroke-width="5" stroke-linecap="round"/>
      <circle cx="-20" cy="7" r="2" fill="#2664ad"/><circle cx="0" cy="5" r="2" fill="#2664ad"/><circle cx="20" cy="7" r="2" fill="#2664ad"/>`;
  }

  function rosette() {
    const petals = Array.from({ length: 8 }, (_, k) => `<path d="M0 0C-27-12-18-35 0-32C19-35 22-12 0 0Z" fill="url(#petal)" stroke="#2664ad" stroke-width="1.6" transform="rotate(${k * 45})"/>`).join('');
    return `${petals}<circle r="11" fill="#0e3980"/><circle r="4" fill="#fffefa"/>`;
  }

  function sprigSVG(cls) {
    return `<svg class="sprig ${cls}" viewBox="0 0 150 80" aria-hidden="true">
      <g fill="none" stroke="#2664ad" stroke-width="2" stroke-linecap="round">
        <path d="M4 76Q22 30 76 14Q120 2 146 6"/>
        <path d="M36 42Q58 22 60 4M52 28Q84 36 110 26M18 58Q40 62 54 52"/>
      </g>
      <g fill="url(#petal)" stroke="#2664ad" stroke-width=".7">
        <path d="M62 30Q82 20 86 38Q68 42 62 30Z"/><path d="M88 22Q106 12 110 30Q92 34 88 22Z"/>
        <path d="M104 14Q122 4 126 22Q108 26 104 14Z"/><path d="M74 44Q96 44 98 60Q78 58 74 44Z"/>
      </g>
      <circle cx="58" cy="36" r="7" fill="#0e3980"/><circle cx="86" cy="22" r="4" fill="#fffefa" stroke="#2664ad" stroke-width="1.5"/>
      <circle cx="116" cy="16" r="5" fill="#0e3980"/>
    </svg>`;
  }

  function cupSVG(cup) {
    return `<svg viewBox="-70 -48 150 116" class="cup-svg" aria-hidden="true">
      <path d="M29-12C73-26 56 24 30 18" fill="none" stroke="#0e3980" stroke-width="5" stroke-linecap="round"/>
      <path d="M-41-22Q-35 32-11 32H11Q35 32 41-22Z" fill="url(#china)" stroke="#0e3980" stroke-width="2"/>
      ${bloom(0, 3, .42)}
      <path d="M-34-13Q0-18 34-13" fill="none" stroke="#2664ad" stroke-width="1.6" stroke-linecap="round"/>
      <g data-missing="${cup.slot}"></g>
      <path d="M-46 36Q0 48 46 36M-40-18H40" fill="none" stroke="#0e3980" stroke-width="3" stroke-linecap="round"/>
    </svg>`;
  }

  function teapotSVG() {
    return `<svg viewBox="-115 -82 235 155" class="pot-svg" aria-hidden="true">
      <path d="M35 2C113-37 90 76 41 43" fill="none" stroke="#0e3980" stroke-width="8" stroke-linecap="round"/>
      <path d="M-36 37Q-62 32-76-9L-91-22L-66-25Q-57-10-36-8Z" fill="url(#china)" stroke="#2664ad" stroke-width="3" stroke-linejoin="round"/>
      <path d="M-32-22Q-71-6-44 42Q-38 53-19 52H22Q47 52 50 30Q64-6 32-22Z" fill="url(#china)" stroke="#0e3980" stroke-width="2"/>
      <path d="M-37-22Q0-59 37-22Z" fill="#fffefa" stroke="#2664ad" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="0" cy="-41" r="7" fill="#0e3980"/>
      <path d="M-31 51H31M-29 56H29" fill="none" stroke="#0e3980" stroke-width="3" stroke-linecap="round"/>
      ${bloom(0, 14, .36)}
      <g id="potorn"></g>
      <g class="pot-sparkle" fill="none" stroke="#2664ad" stroke-width="2.4" stroke-linecap="round">
        <path d="M-58 -40l-6 -8M-48 -48l-2 -9M58 -40l6 -8M48 -48l2 -9M-76 -44l-8 -3M76 -44l8 -3"/>
      </g>
    </svg>`;
  }

  function cupsHTML() {
    return app.cups.map(cup => `<button class="item cup" type="button" data-slot="${cup.slot}" aria-label="Чашка ${cup.slot + 1}: не хватает элемента «${cupLabel(cup.type)}», ${cup.dur} секунд">
      ${cupSVG(cup)}
      <span class="item-name">Чашка ${cup.slot + 1}</span>
      <span class="item-sub" data-cupsub="${cup.slot}">${cupLabel(cup.type)} · ${cup.dur} с</span>
      <span class="iprog"><b data-cupprog="${cup.slot}"></b></span>
    </button>`).join('');
  }

  /* ---------- Звук ---------- */
  let ac = null;
  function ensureAudio() {
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; } }
    if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
  }
  function tone(freq, dur, type = 'sine', vol = 0.035, delay = 0) {
    if (!app.sound || !ac) return;
    const t = ac.currentTime + delay;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ac.destination);
    o.start(t); o.stop(t + dur + 0.03);
  }
  function sfx(name) {
    if (!app.sound) return;
    ensureAudio();
    if (name === 'start') { tone(523, 0.1, 'sine', 0.035); tone(784, 0.14, 'sine', 0.03, 0.1); }
    if (name === 'stroke') tone(520, 0.07, 'triangle', 0.03);
    if (name === 'strokeDone') tone(660, 0.09, 'sine', 0.032);
    if (name === 'cup') { tone(587, 0.1, 'sine', 0.04); tone(880, 0.14, 'sine', 0.035, 0.09); }
    if (name === 'potdone') [659, 880, 1047].forEach((f, i) => tone(f, 0.14, 'sine', 0.04, i * 0.09));
    if (name === 'park') { tone(440, 0.09, 'sine', 0.032); tone(349, 0.12, 'sine', 0.03, 0.09); }
    if (name === 'return') { tone(349, 0.09, 'sine', 0.032); tone(523, 0.13, 'sine', 0.032, 0.09); }
    if (name === 'ready') tone(880, 0.12, 'sine', 0.03);
    if (name === 'warn') tone(240, 0.12, 'triangle', 0.03);
    if (name === 'tick') tone(760, 0.04, 'square', 0.018);
    if (name === 'win') [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.18, 'sine', 0.04, i * 0.09));
    if (name === 'timeout') { tone(330, 0.18, 'triangle', 0.035); tone(247, 0.25, 'triangle', 0.035, 0.16); }
  }
  function playSfx(file) {
    if (!app.sound) return;
    try {
      const audio = new Audio('audio/' + file);
      audio.play().catch(() => {});
    } catch {}
  }
  function setHint(text) { hintbar.textContent = text; }
  function announce(text) { sr.textContent = ''; setTimeout(() => { sr.textContent = text; }, 20); }

  /* ---------- HUD ---------- */
  function updateHud() {
    if (app.phase === 'briefing') {
      hudCups.textContent = '0 / 3';
      hudPot.textContent = '0 / 8';
      return;
    }
    hudCups.textContent = cupsDone() + ' / 3';
    hudPot.textContent = app.pot.done + ' / 8';
  }

  /* ---------- Брифинг ---------- */
  function renderBriefing() {
    cancelAnimationFrame(app.raf);
    clearTimeout(app.autoReturnTimer);
    clearTimeout(app.resultTimer);
    removeGhost();
    app.phase = 'briefing'; app.finished = false; app.active = null; app.parked = false;
    app.readyPark = false; app.cups = []; app.pot = { done: 0, rot: 0 }; app.left = TOTAL_TIME;
    stage.innerHTML = `<section class="plate briefing">
      ${['tl', 'tr', 'bl', 'br'].map(sprigSVG).join('')}
      <div class="plate-head">
        <div><span class="kicker">Фарфоровый сервиз · 60 секунд</span><h2>Резерв на блюдце</h2>
          <p>На подносе три чашки и чайник. Чашкам не хватает по одному простому элементу, у чайника — восемь повторяющихся элементов узора. Порядок росписи выбираете вы.</p></div>
      </div>
      <div class="brief-grid">
        <div class="bcard"><b>Быстрые чашки</b><span>Кликните по чашке — мазок занимает 5, 7 или 8 секунд (распределяются случайно). Готовая чашка засчитывается сразу.</span></div>
        <div class="bcard"><b>Сложный чайник</b><span>Восемь элементов узора по 4 секунды. Кликните по чайнику — начнётся следующий элемент, и узор изменится.</span></div>
        <div class="bcard"><b>Блюдце для резерва</b><span>После 15 секунд без готовой чашки чайник можно перетащить на блюдце или нажать на блюдце. Когда три чашки готовы, оно само вернёт чайник в центр.</span></div>
      </div>
      <ul class="brief-list">
        <li>Пока идёт мазок, кисть занята: дождитесь его конца.</li>
        <li>Если начать с чайника, через 15 секунд его можно припарковать и сначала забрать быстрые чашки.</li>
        <li>Если чайник расписан быстро, парковать его незачем.</li>
        <li>Таймер 60 секунд стартует только после нажатия кнопки «Начать роспись».</li>
      </ul>
      <div class="brief-foot">
        <p>Управление: клик или касание по предмету; чайник можно перетащить на блюдце. Всё видно на экране, звук отключается кнопкой вверху.</p>
        <div class="actions"><button class="btn btn-primary" type="button" data-action="start">Начать роспись — 60 секунд</button></div>
      </div>
    </section>`;
    updateHud();
    setHint('Брифинг без таймера. Изучите правила и нажмите «Начать роспись».');
  }

  /* ---------- Запуск партии ---------- */
  function startGame() {
    parent.postMessage('banquiz:game-started', '*');
    cancelAnimationFrame(app.raf);
    clearTimeout(app.autoReturnTimer);
    clearTimeout(app.resultTimer);
    removeGhost();
    const types = shuffle(['petal', 'leaf', 'band']);
    const durs = shuffle([5, 7, 8]);
    app.cups = types.map((type, slot) => ({ slot, type, dur: durs[slot], done: false }));
    app.pot = { done: 0, rot: Math.floor(Math.random() * 8) };
    app.active = null; app.parked = false; app.parkUsed = false; app.readyPark = false;
    app.finished = false; app.success = false;
    app.elapsed = 0; app.left = TOTAL_TIME; app.lastProgressElapsed = 0; app.lastTickSec = 0;
    app.phase = 'play'; app.round++;
    app.startedAt = performance.now();
    renderPlate();
    updatePotVisual();
    updateAllCups();
    updateParkUI();
    updateFoot();
    updateHud();
    updateTimerUI(TOTAL_TIME);
    setHint('Нажмите на чашку или чайник, чтобы начать мазок. Порядок росписи выбираете вы.');
    sfx('start');
    announce('Роспись началась. Шестьдесят секунд.');
    app.raf = requestAnimationFrame(frame);
  }

  function renderPlate() {
    stage.innerHTML = `<section class="plate" id="plate">
      ${['tl', 'tr', 'bl', 'br'].map(sprigSVG).join('')}
      <div class="plate-head">
        <div><span class="kicker">Фарфоровый сервиз · 60 секунд</span><h2>Резерв на блюдце</h2>
          <p>Распишите три чашки и чайник. Порядок выбираете вы — а сложную работу можно припарковать.</p></div>
        <div class="timerbox" id="timerbox">
          <div class="timerline"><b id="timer">60.0</b><span>с</span></div>
          <div class="tlabel" id="tlabel">Очередь росписи</div>
          <div class="tbar"><i id="timerfill"></i></div>
        </div>
      </div>
      <div class="work">
        <div class="cups" id="cups">${cupsHTML()}</div>
        <div class="pot-area">
          <div class="center-slot" id="centerslot">
            <button class="item teapot" id="teapot" type="button" aria-label="Чайник: расписать следующий элемент узора">
              ${teapotSVG()}
              <span class="item-name">Чайник</span>
              <span class="item-sub" id="potsub">Узор 0 / 8 · мазок 4 с</span>
              <span class="iprog"><b id="potprog"></b></span>
            </button>
            <button class="parkbtn" id="parkbtn" type="button" data-action="park" hidden>Отложить на блюдце →</button>
            <span class="slot-hint" aria-hidden="true">Место для чайника</span>
          </div>
          <div class="saucer empty" id="saucer" role="button" tabindex="0" aria-label="Блюдце для резерва">
            <span class="saucer-label" id="saucerlabel">Блюдце для резерва</span>
          </div>
        </div>
      </div>
      <div class="plate-foot">
        <span id="platestatus"></span>
        <span class="stall-chip" id="stallchip">Без готовой чашки: 0 с из 15</span>
      </div>
    </section>`;
  }

  /* ---------- Прогресс и отрисовка предметов ---------- */
  function currentProgress(now = performance.now()) {
    if (!app.active) return 0;
    return Math.max(0, Math.min(1, (now - app.active.start) / app.active.dur));
  }
  function remainingSec(now = performance.now()) {
    if (!app.active) return 0;
    return Math.max(0, (app.active.start + app.active.dur - now) / 1000);
  }

  function missingHTML(cup, now = performance.now()) {
    const tp = CUP_POS[cup.type];
    if (cup.done) return `<g transform="${tp}"><g class="orn">${motifShape(cup.type)}</g></g>`;
    const painting = app.active && app.active.kind === 'cup' && app.active.slot === cup.slot;
    if (painting) {
      const p = currentProgress(now);
      return `<g transform="${tp}"><g class="orn" style="opacity:${(0.3 + 0.7 * p).toFixed(2)};transform:scale(${(0.4 + 0.6 * p).toFixed(2)})">${motifShape(cup.type)}</g></g>`;
    }
    return `<g transform="${tp}"><g class="ghost">${motifShape(cup.type)}</g></g>`;
  }

  function updateCupVisual(slot, now = performance.now()) {
    const cup = app.cups.find(c => c.slot === slot);
    const el = document.querySelector(`.item.cup[data-slot="${slot}"]`);
    if (!cup || !el) return;
    const painting = !!(app.active && app.active.kind === 'cup' && app.active.slot === slot);
    el.classList.toggle('done', cup.done);
    el.classList.toggle('painting', painting);
    const missing = el.querySelector(`[data-missing="${slot}"]`);
    if (missing) missing.innerHTML = missingHTML(cup, now);
    const sub = el.querySelector(`[data-cupsub="${slot}"]`);
    if (sub) {
      if (cup.done) sub.innerHTML = '<span class="ok">Готово ✓</span>';
      else if (painting) sub.textContent = `Роспись… ${remainingSec(now).toFixed(1)} с`;
      else sub.textContent = `${cupLabel(cup.type)} · ${cup.dur} с`;
    }
    const prog = el.querySelector(`[data-cupprog="${slot}"]`);
    if (prog) prog.style.width = (cup.done ? 100 : painting ? currentProgress(now) * 100 : 0).toFixed(1) + '%';
  }
  function updateAllCups(now = performance.now()) {
    for (const cup of app.cups) updateCupVisual(cup.slot, now);
  }

  function potMotifPos(i) {
    const a = -Math.PI / 2 + (i + app.pot.rot) * Math.PI / 4;
    return { x: (31 * Math.cos(a)).toFixed(1), y: (15 + 21 * Math.sin(a)).toFixed(1) };
  }

  function potOrnamentMarkup(now = performance.now()) {
    const done = app.pot.done;
    const active = app.active && app.active.kind === 'pot';
    const p = active ? currentProgress(now) : 0;
    let html = '';
    for (let i = 0; i < POT_STROKES; i++) {
      const pos = potMotifPos(i);
      let inner = '';
      if (i < done) inner = `<g class="orn">${rosette()}</g>`;
      else if (i === done && active) inner = `<g class="orn" style="opacity:${(0.25 + 0.75 * p).toFixed(2)};transform:scale(${(0.35 + 0.65 * p).toFixed(2)})">${rosette()}</g>`;
      else if (i === done) inner = `<g class="ghost">${rosette()}</g>`;
      html += `<g transform="translate(${pos.x} ${pos.y}) scale(.18)">${inner}</g>`;
    }
    return html;
  }

  function updatePotVisual(now = performance.now()) {
    const el = document.getElementById('teapot');
    if (!el) return;
    const done = app.pot.done;
    const active = !!(app.active && app.active.kind === 'pot');
    el.classList.toggle('done', done >= POT_STROKES);
    el.classList.toggle('painting', active);
    const orn = document.getElementById('potorn');
    if (orn) orn.innerHTML = potOrnamentMarkup(now);
    const prog = document.getElementById('potprog');
    if (prog) prog.style.width = ((done + (active ? currentProgress(now) : 0)) / POT_STROKES * 100).toFixed(1) + '%';
    const sub = document.getElementById('potsub');
    if (sub) {
      if (app.parked) sub.textContent = `На блюдце · узор ${done} / ${POT_STROKES}`;
      else if (done >= POT_STROKES) sub.innerHTML = '<span class="ok">Узор готов ✓</span>';
      else if (active) sub.textContent = `Роспись… ${remainingSec(now).toFixed(1)} с`;
      else sub.textContent = `Узор ${done} / ${POT_STROKES} · мазок 4 с`;
    }
  }

  function updateParkUI() {
    const btn = document.getElementById('parkbtn');
    const saucer = document.getElementById('saucer');
    const label = document.getElementById('saucerlabel');
    const cslot = document.getElementById('centerslot');
    if (!btn || !saucer || !label || !cslot) return;
    const cupsAll = app.cups.length === 3 && app.cups.every(c => c.done);
    const potDone = app.pot.done >= POT_STROKES;
    const eligible = app.readyPark && !app.parked && !app.finished;
    cslot.classList.toggle('empty', app.parked);
    saucer.classList.toggle('occupied', app.parked);
    saucer.classList.toggle('empty', !app.parked);
    saucer.classList.toggle('ready', eligible);
    if (!app.parked) {
      btn.hidden = !(app.readyPark && !potDone && !cupsAll && !app.finished);
      btn.disabled = !!app.active || app.finished;
      btn.textContent = btn.disabled ? 'Сначала закончите мазок' : 'Отложить на блюдце →';
      label.textContent = app.readyPark ? (app.active ? 'Блюдце ждёт: закончите мазок' : 'Перенесите чайник сюда') : 'Блюдце для резерва';
      saucer.setAttribute('aria-label', app.readyPark ? 'Блюдце для резерва: перенести сюда чайник' : 'Блюдце для резерва');
    } else {
      btn.hidden = true;
      label.textContent = 'Резерв · нажмите, чтобы вернуть';
      saucer.setAttribute('aria-label', 'Чайник на блюдце. Нажмите, чтобы вернуть его в центр');
    }
  }

  function updateTimerUI(left) {
    const timerEl = document.getElementById('timer');
    const fill = document.getElementById('timerfill');
    const box = document.getElementById('timerbox');
    const label = document.getElementById('tlabel');
    if (!timerEl) return;
    timerEl.textContent = left.toFixed(1);
    if (fill) fill.style.width = Math.max(0, Math.min(100, left / TOTAL_TIME * 100)) + '%';
    if (box) box.classList.toggle('danger', left <= 10 && !app.finished);
    if (label) {
      const cupsAll = app.cups.length === 3 && app.cups.every(c => c.done);
      if (app.finished) label.textContent = app.success ? 'Сервиз готов' : 'Время вышло';
      else if (app.parked) label.textContent = 'Резерв на финал';
      else if (cupsAll && app.pot.done < POT_STROKES) label.textContent = 'Финал: узор чайника';
      else if (app.readyPark && !app.active) label.textContent = 'Чайник можно припарковать';
      else label.textContent = 'Очередь росписи';
    }
  }

  function updateFoot(stallArg) {
    const status = document.getElementById('platestatus');
    const chip = document.getElementById('stallchip');
    if (!status || !chip) return;
    const stall = stallArg != null ? stallArg : Math.max(0, app.elapsed - app.lastProgressElapsed);
    const cupsAll = app.cups.length === 3 && app.cups.every(c => c.done);
    status.innerHTML = `<b>Чашки:</b> ${cupsDone()} из 3 · <b>Узор чайника:</b> ${app.pot.done} из 8${app.parked ? ' · чайник на блюдце' : ''}`;
    if (cupsAll && app.parked) chip.textContent = 'Блюдце возвращает чайник в центр';
    else if (cupsAll) chip.textContent = 'Чашки готовы · финал за чайником';
    else if (app.parked) chip.textContent = 'Чайник на блюдце · прогресс сохранён';
    else if (app.readyPark) chip.textContent = 'Блюдце готово принять чайник';
    else chip.textContent = `Без готовой чашки: ${Math.min(STALL_LIMIT, Math.floor(stall))} с из 15`;
    chip.classList.toggle('ready', app.readyPark || cupsAll || app.parked);
  }

  /* ---------- Перенос чайника (FLIP) ---------- */
  function moveTeapot(toSaucer) {
    const pot = document.getElementById('teapot');
    if (!pot) return;
    const first = pot.getBoundingClientRect();
    if (toSaucer) {
      const saucer = document.getElementById('saucer');
      if (!saucer) return;
      saucer.insertBefore(pot, document.getElementById('saucerlabel'));
    } else {
      const slot = document.getElementById('centerslot');
      if (!slot) return;
      slot.insertBefore(pot, document.getElementById('parkbtn'));
    }
    const last = pot.getBoundingClientRect();
    if (first.width && last.width) {
      const dx = first.left - last.left, dy = first.top - last.top;
      pot.style.transition = 'none';
      pot.style.transform = `translate(${dx}px, ${dy}px)`;
      requestAnimationFrame(() => {
        pot.style.transition = 'transform .4s cubic-bezier(.2,.8,.2,1)';
        pot.style.transform = '';
      });
      setTimeout(() => { pot.style.transition = ''; }, 440);
    }
  }

  /* ---------- Игровые действия ---------- */
  function clickCup(slot) {
    if (app.phase !== 'play' || app.finished) return;
    const cup = app.cups.find(c => c.slot === slot);
    if (!cup) return;
    ensureAudio();
    if (cup.done) { playSfx('item-inactive.mp3'); setHint('Эта чашка уже расписана. Возьмитесь за следующую или за чайник.'); return; }
    if (app.active) {
      sfx('warn');
      setHint('Кисть занята: дождитесь конца текущего мазка.');
      return;
    }
    app.active = { kind: 'cup', slot, start: performance.now(), dur: cup.dur * 1000 };
    sfx('stroke');
    setHint(`Расписываем чашку «${cupLabel(cup.type)}»: ${cup.dur} с. Пока кисть работает, она занята.`);
    updateCupVisual(slot);
    updateParkUI();
    updateTimerUI(app.left);
  }

  function clickPot() {
    if (app.phase !== 'play' || app.finished) return;
    ensureAudio();
    if (app.parked) {
      playSfx('item-inactive.mp3');
      setHint('Чайник на блюдце. Распишите три чашки — блюдце вернёт его само, или нажмите на блюдце, чтобы вернуть раньше.');
      return;
    }
    if (app.pot.done >= POT_STROKES) { playSfx('item-inactive.mp3'); setHint('Узор чайника уже готов. Осталось закончить чашки.'); return; }
    if (app.active) {
      sfx('warn');
      setHint('Кисть занята: дождитесь конца текущего мазка.');
      return;
    }
    app.active = { kind: 'pot', start: performance.now(), dur: POT_STROKE_MS };
    sfx('stroke');
    setHint(`Роспись чайника: элемент ${app.pot.done + 1} из ${POT_STROKES}, мазок 4 с.`);
    updatePotVisual();
    updateParkUI();
    updateTimerUI(app.left);
  }

  function completeStroke() {
    const a = app.active;
    if (!a) return;
    app.active = null;
    const now = performance.now();
    if (a.kind === 'cup') {
      const cup = app.cups.find(c => c.slot === a.slot);
      if (!cup) return;
      cup.done = true;
      app.lastProgressElapsed = (now - app.startedAt) / 1000;
      sfx('cup');
      const allCups = app.cups.every(c => c.done);
      setHint(allCups
        ? 'Все три чашки расписаны! Остался чайник.'
        : `Чашка «${cupLabel(cup.type)}» готова! Можно браться за следующую.`);
      updateCupVisual(a.slot, now);
      updateHud();
      if (allCups && app.parked) {
        setHint('Три чашки готовы — блюдце возвращает чайник в центр.');
        app.autoReturnTimer = setTimeout(() => {
          if (app.phase === 'play' && !app.finished && app.parked) returnPot(true);
        }, 520);
      }
      updateParkUI();
      updateFoot();
      updateTimerUI(app.left);
      checkSuccess();
      return;
    }
    app.pot.done++;
    if (app.pot.done >= POT_STROKES) app.lastProgressElapsed = (now - app.startedAt) / 1000;
    sfx(app.pot.done >= POT_STROKES ? 'potdone' : 'strokeDone');
    setHint(app.pot.done >= POT_STROKES
      ? 'Узор чайника готов!'
      : `Элемент узора готов (${app.pot.done} из ${POT_STROKES}). Нажмите на чайник, чтобы продолжить.`);
    updatePotVisual(now);
    updateHud();
    updateParkUI();
    updateFoot();
    updateTimerUI(app.left);
    checkSuccess();
  }

  function checkSuccess() {
    if (app.finished) return;
    if (app.cups.length === 3 && app.cups.every(c => c.done) && app.pot.done >= POT_STROKES) finish(true);
  }

  function parkPot() {
    if (app.phase !== 'play' || app.finished || app.parked) return;
    if (!app.readyPark) {
      setHint('Блюдце пока не готово: оно открывается после 15 секунд без готовой чашки.');
      return;
    }
    if (app.active) {
      sfx('warn');
      setHint('Сначала дождитесь конца мазка — потом переносите чайник на блюдце.');
      return;
    }
    ensureAudio();
    app.parked = true;
    app.parkUsed = true;
    moveTeapot(true);
    sfx('park');
    setHint('Чайник на блюдце: прогресс сохранён. Заберите быстрые победы — распишите чашки.');
    announce('Чайник отложен на блюдце. Прогресс сохранён.');
    updatePotVisual(); updateParkUI(); updateTimerUI(app.left); updateFoot();
  }

  function returnPot(auto) {
    if (!app.parked || app.phase !== 'play' || app.finished) return;
    app.parked = false;
    moveTeapot(false);
    sfx('return');
    if (auto) {
      setHint('Три чашки готовы — блюдце вернуло чайник в центр. Дорисуйте оставшиеся элементы узора.');
      announce('Блюдце вернуло чайник в центр.');
    } else {
      setHint('Чайник возвращён в центр досрочно. Узор можно продолжать.');
    }
    updatePotVisual(); updateParkUI(); updateTimerUI(app.left); updateFoot();
  }

  /* ---------- Основной цикл ---------- */
  function frame() {
    if (app.phase !== 'play') return;
    const now = performance.now();
    if (!app.finished) {
      app.elapsed = (now - app.startedAt) / 1000;
      app.left = Math.max(0, TOTAL_TIME - app.elapsed);
      updateTimerUI(app.left);
      if (app.active) {
        const p = currentProgress(now);
        if (app.active.kind === 'cup') updateCupVisual(app.active.slot, now);
        else updatePotVisual(now);
        if (p >= 1) completeStroke();
      }
      const sec = Math.ceil(app.left);
      if (app.left <= 5.05 && sec > 0 && sec !== app.lastTickSec) { app.lastTickSec = sec; sfx('tick'); }
      const stall = Math.max(0, app.elapsed - app.lastProgressElapsed);
      const allCups = app.cups.length === 3 && app.cups.every(c => c.done);
      const ready = stall >= STALL_LIMIT && !app.parked && app.pot.done < POT_STROKES && !allCups && !app.finished;
      if (ready !== app.readyPark) {
        app.readyPark = ready;
        updateParkUI();
        if (ready) {
          sfx('ready');
          setHint('15 секунд без готовой чашки — чайник можно отложить на блюдце: перетащите его, нажмите на блюдце или кнопку под чайником.');
          announce('Блюдце готово. Чайник можно отложить.');
        }
      }
      updateFoot(stall);
      if (app.left <= 0 && !app.finished) finish(false);
    }
    app.raf = requestAnimationFrame(frame);
  }

  /* ---------- Финал ---------- */
  function finish(success) {
    if (app.finished) return;
    app.finished = true;
    app.success = success;
    if (success) parent.postMessage('banquiz:game-completed', '*');
    app.active = null;
    clearTimeout(app.autoReturnTimer);
    if (success) {
      app.left = Math.max(0, TOTAL_TIME - (performance.now() - app.startedAt) / 1000);
      app.elapsed = TOTAL_TIME - app.left;
      sfx('win');
      setHint('Сервиз готов: три чашки и чайник расписаны.');
      announce('Сервиз готов!');
    } else {
      app.left = 0; app.elapsed = TOTAL_TIME;
      sfx('timeout');
      setHint('Время вышло. Сервиз не успели расписать полностью — попробуйте другой порядок.');
      announce('Время вышло.');
    }
    updatePotVisual(); updateAllCups(); updateParkUI(); updateFoot(); updateHud(); updateTimerUI(app.left);
    clearTimeout(app.resultTimer);
    app.resultTimer = setTimeout(showResult, success ? 700 : 350);
  }

  function showResult() {
    if (app.phase !== 'play') return;
    const doneCups = cupsDone();
    const stroked = app.pot.done;
    const left = app.success ? app.left : 0;
    const title = app.success ? 'Сервиз готов!' : 'Время вышло';
    let note;
    if (app.success) {
      note = app.parkUsed
        ? 'Чайник побывал на блюдце и вернулся в центр на финал — успели всё.'
        : 'Чайник расписан без парковки — блюдце не понадобилось.';
    } else {
      note = app.parkUsed
        ? `Успели: чашки ${doneCups} из 3, узор чайника ${stroked} из 8. Блюдце сохранило прогресс, но времени всё равно не хватило.`
        : `Успели: чашки ${doneCups} из 3, узор чайника ${stroked} из 8. Попробуйте после 15 секунд без готовой чашки отложить чайник на блюдце и сначала забрать быстрые чашки.`;
    }
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.innerHTML = `<div class="result ${app.success ? 'ok' : 'bad'}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div><span class="kicker">${app.success ? 'Роспись завершена' : 'Таймер остановлен'}</span><h2>${title}</h2></div>
      <div class="res-stats">
        <div class="res-stat"><b>${doneCups} / 3</b><span>Чашки</span></div>
        <div class="res-stat"><b>${stroked} / 8</b><span>Узор чайника</span></div>
        <div class="res-stat"><b>${left.toFixed(1)} с</b><span>Осталось</span></div>
        <div class="res-stat"><b>${app.parkUsed ? 'да' : 'нет'}</b><span>Блюдце</span></div>
      </div>
      <p class="res-summary">${esc(note)}</p>
      <p class="lesson"><b>Вывод.</b> Порядок задач в списке — не приказ: сильный тимлид сам решает, что закрыть сейчас, а что припарковать на финал.</p>
      <div class="actions">
        <button class="btn btn-primary" type="button" data-action="restart">Новая роспись</button>
        <button class="btn btn-ghost" type="button" data-action="briefing">К правилам</button>
      </div>
    </div>`;
    stage.appendChild(overlay);
    const primary = overlay.querySelector('.btn-primary');
    if (primary) primary.focus({ preventScroll: true });
  }

  /* ---------- Перетаскивание чайника ---------- */
  function removeGhost() {
    if (app.ghost) { app.ghost.remove(); app.ghost = null; }
    const pot = document.getElementById('teapot');
    if (pot) pot.classList.remove('dragging');
    const saucer = document.getElementById('saucer');
    if (saucer) saucer.classList.remove('drop');
  }

  function onStagePointerDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    if (app.phase !== 'play' || app.finished || app.parked) return;
    if (!app.readyPark || app.active) return;
    const pot = e.target.closest && e.target.closest('#teapot');
    if (!pot) return;
    app.drag = { startX: e.clientX, startY: e.clientY, active: false, target: false };
    window.addEventListener('pointermove', onDragMove, { passive: false });
    window.addEventListener('pointerup', onDragEnd);
    window.addEventListener('pointercancel', onDragEnd);
  }
  function onDragMove(e) {
    const d = app.drag;
    if (!d) return;
    if (!d.active) {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 7) return;
      d.active = true;
      playSfx('pot-lift.mp3');
      const pot = document.getElementById('teapot');
      if (pot) pot.classList.add('dragging');
      const ghost = document.createElement('div');
      ghost.className = 'drag-ghost';
      ghost.textContent = `Чайник · узор ${app.pot.done} / ${POT_STROKES}`;
      document.body.appendChild(ghost);
      app.ghost = ghost;
    }
    e.preventDefault();
    if (app.ghost) {
      app.ghost.style.left = e.clientX + 'px';
      app.ghost.style.top = e.clientY + 'px';
    }
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const saucer = document.getElementById('saucer');
    const over = !!(under && saucer && (under === saucer || saucer.contains(under)));
    d.target = over;
    if (saucer) saucer.classList.toggle('drop', over);
  }
  function onDragEnd() {
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragEnd);
    window.removeEventListener('pointercancel', onDragEnd);
    const d = app.drag;
    app.drag = null;
    const wasActive = !!(d && d.active);
    const target = !!(d && d.target);
    removeGhost();
    if (!d) return;
    if (!wasActive) return; // обычный клик начнёт мазок
    app.suppressClick = true;
    setTimeout(() => { app.suppressClick = false; }, 90);
    if (target) parkPot();
    else {
      playSfx('pot-miss.mp3');
      setHint('Чайник остался на месте: отпустите его над блюдцем.');
    }
  }

  /* ---------- События ---------- */
  function handleAction(action) {
    if (action === 'start') { ensureAudio(); startGame(); }
    else if (action === 'restart') {
      const ov = stage.querySelector('.overlay');
      if (ov) ov.remove();
      ensureAudio();
      startGame();
    } else if (action === 'briefing') { playSfx('briefing.mp3'); renderBriefing(); }
    else if (action === 'park') { ensureAudio(); parkPot(); }
  }

  stage.addEventListener('click', e => {
    if (app.suppressClick) return;
    const actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      if (actionEl.disabled) return;
      handleAction(actionEl.dataset.action);
      return;
    }
    if (app.phase !== 'play' || app.finished) return;
    const cupEl = e.target.closest('.item.cup');
    if (cupEl) { ensureAudio(); clickCup(parseInt(cupEl.dataset.slot, 10)); return; }
    if (e.target.closest('#teapot')) { ensureAudio(); clickPot(); return; }
    const saucer = e.target.closest('#saucer');
    if (saucer) {
      ensureAudio();
      if (app.parked) returnPot(false);
      else if (app.readyPark) parkPot();
      else { playSfx('saucer-locked.mp3'); setHint('Блюдце пока не готово: оно открывается после 15 секунд без готовой чашки.'); }
      return;
    }
  });

  stage.addEventListener('pointerdown', onStagePointerDown);

  stage.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const saucer = e.target.closest && e.target.closest('#saucer');
    if (!saucer) return;
    e.preventDefault();
    if (app.phase !== 'play' || app.finished) return;
    ensureAudio();
    if (app.parked) returnPot(false);
    else if (app.readyPark) parkPot();
    else { playSfx('saucer-locked.mp3'); setHint('Блюдце пока не готово: оно открывается после 15 секунд без готовой чашки.'); }
  });

  soundBtn.addEventListener('click', () => {
    app.sound = !app.sound;
    soundBtn.setAttribute('aria-pressed', String(app.sound));
    soundBtn.textContent = app.sound ? 'Звук: вкл' : 'Звук: выкл';
    if (app.sound) { ensureAudio(); sfx('stroke'); }
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') removeGhost();
  });

  renderBriefing();
})();
