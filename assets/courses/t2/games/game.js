(() => {
  'use strict';

  const SVGNS = 'http://www.w3.org/2000/svg';
  const DEFAULT_ROUND_TIME = 20;
  const PENALTY = 2;
  let roundTime = DEFAULT_ROUND_TIME;
  const secondsText = n => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'секунда' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'секунды' : 'секунд'}`;

  const EXPERTS = {
    max:  { name: 'Макс', role: 'Базы данных', color: '#58a7d6',
            dossier: 'Индексы, медленные запросы и репликация. После первой смены уходит в отпуск.' },
    ira:  { name: 'Ира', role: 'Вход и доступы', color: '#efb637',
            dossier: 'Сессии и права пользователей. Раньше настраивала вход по SMS.' },
    anya: { name: 'Аня', role: 'Касса и платежи', color: '#f36949',
            dossier: 'Чеки, возвраты и сверка оплат. Знает каждый сбой кассы.' },
    yan:  { name: 'Ян', role: 'Поиск', color: '#5eba89',
            dossier: 'Выдача, фильтры и релевантность товаров. Отвечает за поисковый индекс.' },
  };
  const EXPERT_IDS = ['max', 'ira', 'anya', 'yan'];
  const BRIEF_ORDER = ['max', 'ira', 'anya', 'yan'];

  const QUESTIONS = {
    check:   { title: 'Чек', sub: 'Не проходит фискальный чек', expert: 'anya', domain: 'pay' },
    dbi:     { title: 'Индекс БД', sub: 'Запрос по таблице идёт минуту', expert: 'max', domain: 'db' },
    search:  { title: 'Выдача поиска', sub: 'Товары пропали из результатов', expert: 'yan', domain: 'search' },
    sms:     { title: 'Вход по SMS', sub: 'Код подтверждения не приходит', expert: 'ira', domain: 'sms' },
    replica: { title: 'Репликация БД', sub: 'Копия базы отстаёт на час', expert: 'max', domain: 'db' },
    refund:  { title: 'Возврат оплаты', sub: 'Клиент ждёт деньги три дня', expert: 'anya', domain: 'pay' },
    slow:    { title: 'Медленный запрос', sub: 'Отчёт в базе висит 40 секунд', expert: 'max', domain: 'db' },
    backup:  { title: 'Бэкап БД', sub: 'Ночная копия не создалась', expert: 'max', domain: 'db' },
    cash:    { title: 'Сбой кассы', sub: 'Терминал не печатает чек', expert: 'anya', domain: 'pay' },
  };
  const ROUND_QUESTIONS = {
    1: ['check', 'dbi', 'search', 'sms', 'replica', 'refund'],
    2: ['sms', 'refund', 'slow', 'search', 'backup', 'cash'],
  };

  const stage = document.getElementById('stage');
  const hintbar = document.getElementById('hintbar');
  const sr = document.getElementById('sr');
  const timerEl = document.getElementById('timer');
  const linesEl = document.getElementById('lines');
  const hudTimer = document.getElementById('hud-timer');
  const timerFill = document.getElementById('timer-fill');
  const timerTrack = timerFill.parentElement;
  const soundBtn = document.getElementById('sound');

  const app = {
    phase: 'briefing', round: 1, dbOwner: null,
    questionIds: [], expertOrder: [], connections: {}, selected: null,
    errors: 0, remaining: DEFAULT_ROUND_TIME, running: false, endAt: 0, raf: 0,
    lastTickSec: 0, overlayShown: false, sound: true, drag: null,
    suppressClick: false, bubbleTimers: {}, transferChoice: null, history: [],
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

  const avatar = eid => `<span class="ava ${eid}" aria-hidden="true"></span>`;

  /* ---------- Звук ---------- */
  let ac = null;
  function ensureAudio() {
    if (!ac) {
      try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; }
    }
    if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
  }
  function tone(freq, dur, type = 'sine', vol = 0.05, delay = 0) {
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
    if (name === 'select') tone(520, 0.05, 'triangle', 0.035);
    if (name === 'detach') tone(300, 0.06, 'triangle', 0.035);
    if (name === 'connect') { tone(660, 0.07, 'sine', 0.05); tone(990, 0.1, 'sine', 0.045, 0.07); }
    if (name === 'err') { tone(170, 0.16, 'sawtooth', 0.04); tone(120, 0.18, 'sawtooth', 0.03, 0.09); }
    if (name === 'tick') tone(880, 0.04, 'square', 0.022);
    if (name === 'win') [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.16, 'sine', 0.05, i * 0.09));
    if (name === 'timeout') { tone(300, 0.18, 'triangle', 0.05); tone(200, 0.26, 'triangle', 0.05, 0.16); }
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
  function currentLeft(now = performance.now()) {
    return app.running ? Math.max(0, (app.endAt - now) / 1000) : Math.max(0, app.remaining);
  }
  function updateHud() {
    const t = app.phase === 'play' ? currentLeft() : roundTime;
    if (app.phase === 'play' && !app.running) timerEl.textContent = app.remaining.toFixed(1);
    else timerEl.textContent = t.toFixed(1);
    const shown = app.phase === 'play' ? t : roundTime;
    timerFill.style.width = Math.max(0, Math.min(100, shown / roundTime * 100)) + '%';
    const danger = app.phase === 'play' && shown <= 5;
    hudTimer.classList.toggle('danger', danger);
    timerTrack.classList.toggle('danger', danger);
    const count = Object.keys(app.connections).length;
    linesEl.textContent = count + ' / 6';
    document.querySelectorAll('.lamps i').forEach((lamp, i) => lamp.classList.toggle('on', i < count));
  }

  /* ---------- Брифинг ---------- */
  function renderBriefing() {
    cancelAnimationFrame(app.raf);
    app.phase = 'briefing'; app.running = false; app.overlayShown = false;
    app.connections = {}; app.selected = null; app.remaining = roundTime;
    app.round = 1; app.dbOwner = null; app.transferChoice = null; app.history = [];
    window.scrollTo(0, 0);
    const dossiers = shuffle(BRIEF_ORDER).map(eid => {
      const ex = EXPERTS[eid];
      return `<article class="dossier">
        ${avatar(eid)}
        <div><h3>${ex.name} <span>· ${ex.role}</span></h3><p>${ex.dossier}</p></div>
      </article>`;
    }).join('');
    stage.innerHTML = `<section class="briefing">
      <div class="page">
        <div class="brief-head">
          <span class="kicker">T2 · Трансактивная память</span>
          <h2>Коммутатор</h2>
          <p>Направьте шесть заявок нужным экспертам.</p>
        </div>
        <div class="dossiers">${dossiers}</div>
        <p class="guide">Тяните провод от заявки к эксперту или нажмите на них по очереди. Ошибка отнимает ${PENALTY} секунды.</p>
        <button class="btn btn-primary" type="button" data-action="start-round1">Начать смену — ${secondsText(roundTime)}</button>
      </div>
      <div class="picture" aria-hidden="true"></div>
    </section>`;
    setHint('');
    updateHud();
  }

  /* ---------- Игровой экран ---------- */
  function correctExpert(qid) {
    const q = QUESTIONS[qid];
    if (q.domain === 'db' && app.round === 2) return app.dbOwner;
    return q.expert;
  }

  function hintFor(qid, wrongEid) {
    const q = QUESTIONS[qid];
    if (q.domain === 'db' && app.round === 2) {
      if (app.dbOwner) {
        const n = EXPERTS[app.dbOwner].name;
        return `Я не веду базы. После передачи знаний ими занимается ${n}.`;
      }
      return 'Базы данных никто не подхватил — эту линию некому адресовать.';
    }
    const map = {
      check: 'Чеки — не моя зона. Их ведёт Аня.',
      dbi: 'Я не разбираю таблицы. Индекс БД знает Макс.',
      replica: 'Я не трогаю копии базы. Репликацией занимается Макс.',
      sms: 'Я не настраиваю входы. Вход по SMS раньше настраивала Ира.',
      search: 'Я веду поиск по товарам. Выдачу смотрит Ян.',
      refund: 'Возвраты — не моя зона. Их ведёт Аня.',
      cash: 'Сбои кассы разбирает Аня.',
    };
    return map[qid] || 'Это не мой участок.';
  }

  function roundExpertBadge(eid) {
    if (app.round === 2 && eid === 'max') return '<span class="estate">в отпуске</span>';
    if (app.round === 2 && eid === app.dbOwner) return '<span class="estate">подхват БД</span>';
    return '';
  }

  function renderPlay() {
    const qHtml = app.questionIds.map(qid => {
      const q = QUESTIONS[qid];
      return `<button type="button" class="qrow" data-qid="${qid}" aria-pressed="false">
        <span class="qtext"><b>${esc(q.title)}</b><small>${esc(q.sub)}</small></span>
        <span class="qtag" aria-hidden="true"></span>
        <span class="jack" data-qid="${qid}" title="Потяните за штекер" aria-hidden="true"></span>
      </button>`;
    }).join('');
    const eHtml = app.expertOrder.map(eid => {
      const ex = EXPERTS[eid];
      const vac = app.round === 2 && eid === 'max';
      const sub = app.round === 2 && eid === app.dbOwner;
      return `<button type="button" class="expert${vac ? ' vacation' : ''}${sub ? ' sub' : ''}" data-eid="${eid}" style="--ec:${ex.color}"${vac ? ' aria-disabled="true"' : ''}>
        <span class="eport" data-eid="${eid}" aria-hidden="true"></span>
        ${avatar(eid)}
        <span class="einfo"><b>${ex.name}</b><span>${ex.role}</span></span>
        ${roundExpertBadge(eid)}
        <span class="bubble" role="status"></span>
      </button>`;
    }).join('');
    stage.innerHTML = `<div class="board" id="board">
      <svg class="wires" id="wires" aria-hidden="true"></svg>
      <svg class="draglayer" id="draglayer" aria-hidden="true"></svg>
      <section class="panel" aria-label="Заявки">
        <div class="board-head"><span>Заявки</span><em>Смена ${app.round} из 2</em></div>
        <div class="qlist">${qHtml}</div>
      </section>
      <section class="panel" aria-label="Эксперты">
        <div class="board-head"><span>Эксперты</span><em>${app.round === 2 ? 'Макс в отпуске' : '4 на линии'}</em></div>
        <div class="elist">${eHtml}</div>
      </section>
    </div>`;
  }

  function startRound(n) {
    if (n === 1) parent.postMessage('banquiz:game-started', '*');
    cancelAnimationFrame(app.raf);
    app.overlayShown = false;
    app.round = n;
    app.phase = 'play';
    app.questionIds = shuffle(ROUND_QUESTIONS[n]);
    app.expertOrder = shuffle(EXPERT_IDS);
    app.connections = {};
    app.selected = null; app.errors = 0; app.remaining = roundTime; app.lastTickSec = 0;
    app.drag = null; app.bubbleTimers = {};
    renderPlay();
    window.scrollTo(0, 0);
    updateHud();
    app.endAt = performance.now() + roundTime * 1000;
    app.running = true;
    requestAnimationFrame(() => drawWires());
    app.raf = requestAnimationFrame(tick);
    setHint(n === 1
      ? 'Тяните штекер от заявки к эксперту или нажмите заявку, затем эксперта.'
      : (app.dbOwner ? `Макс в отпуске. За базы данных отвечает ${EXPERTS[app.dbOwner].name}.` : 'Макс в отпуске, а базы данных никто не подхватил — попробуйте обойтись без его области.'));
    announce(n === 1 ? `Смена началась. ${secondsText(roundTime)}.` : `Вторая смена началась. Макс в отпуске. ${secondsText(roundTime)}.`);
    if (n === 1 || app.dbOwner) playSfx('shift-start.mp3');
  }

  function tick(now) {
    if (!app.running) return;
    const left = Math.max(0, (app.endAt - now) / 1000);
    app.remaining = left;
    timerEl.textContent = left.toFixed(1);
    timerFill.style.width = Math.min(100, left / roundTime * 100) + '%';
    const danger = left <= 5;
    hudTimer.classList.toggle('danger', danger);
    timerTrack.classList.toggle('danger', danger);
    const sec = Math.ceil(left);
    if (left <= 5.05 && sec > 0 && sec !== app.lastTickSec) {
      app.lastTickSec = sec;
      sfx('tick');
    }
    if (left <= 0) { endRound('time'); return; }
    app.raf = requestAnimationFrame(tick);
  }

  /* ---------- Провода ---------- */
  function wirePath(x1, y1, x2, y2) {
    const dx = x2 - x1;
    const sag = Math.min(120, Math.max(20, Math.abs(dx) * 0.24 + Math.abs(y2 - y1) * 0.08));
    return `M${x1.toFixed(1)} ${y1.toFixed(1)} C${(x1 + dx * 0.5).toFixed(1)} ${(y1 + sag).toFixed(1)} ${(x2 - dx * 0.5).toFixed(1)} ${(y2 + sag).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }
  function centerOf(el, base) {
    const r = el.getBoundingClientRect(), b = base.getBoundingClientRect();
    return { x: r.left + r.width / 2 - b.left, y: r.top + r.height / 2 - b.top };
  }
  function drawWires(animateQid) {
    const board = document.getElementById('board');
    const svg = document.getElementById('wires');
    if (!board || !svg) return;
    let html = '';
    for (const [qid, eid] of Object.entries(app.connections)) {
      const qEl = board.querySelector(`.jack[data-qid="${qid}"]`);
      const eEl = board.querySelector(`.eport[data-eid="${eid}"]`);
      if (!qEl || !eEl) continue;
      const a = centerOf(qEl, board), b = centerOf(eEl, board);
      const d = wirePath(a.x, a.y, b.x, b.y);
      html += `<g${qid === animateQid ? ' class="wire-new"' : ''}>
        <path class="wire-shadow" d="${d}"/><path class="wire-case" d="${d}"/>
        <path class="wire-core" d="${d}" stroke="${EXPERTS[eid].color}"/><path class="wire-pulse" d="${d}"/>
      </g>`;
    }
    svg.innerHTML = html;
  }

  function syncBoard(animateQid) {
    const board = document.getElementById('board');
    if (!board) return;

    for (const qid of app.questionIds) {
      const row = board.querySelector(`.qrow[data-qid="${qid}"]`);
      if (!row) continue;
      const eid = app.connections[qid];
      const ex = eid ? EXPERTS[eid] : null;
      const jack = row.querySelector('.jack');
      row.classList.toggle('connected', !!eid);
      row.classList.toggle('selected', app.selected === qid);
      row.setAttribute('aria-pressed', app.selected === qid ? 'true' : 'false');
      jack.classList.toggle('connected', !!eid);
      if (ex) {
        row.style.setProperty('--ec', ex.color);
        row.querySelector('.qtag').textContent = '→ ' + ex.name;
      } else {
        row.querySelector('.qtag').textContent = '';
      }
    }
    for (const eid of app.expertOrder) {
      const exEl = board.querySelector(`.expert[data-eid="${eid}"]`);
      if (!exEl) continue;
      const on = Object.values(app.connections).includes(eid);
      exEl.querySelector('.eport').classList.toggle('active', on);
    }

    drawWires(animateQid);
    updateHud();
  }

  /* ---------- Взаимодействие ---------- */
  function onQuestionClick(qid) {
    if (app.phase !== 'play' || !app.running) return;
    const q = QUESTIONS[qid];
    ensureAudio();
    if (app.connections[qid]) {
      delete app.connections[qid];
      app.selected = qid;
      sfx('detach');
      setHint(`Линия «${q.title}» снята. Выберите эксперта, чтобы переадресовать заявку.`);
    } else if (app.selected === qid) {
      app.selected = null;
      playSfx('jack-cancel.mp3');
      setHint('Заявка снята с выбора.');
    } else {
      app.selected = qid;
      sfx('select');
      setHint(`Заявка «${q.title}» выбрана. Нажмите на эксперта, которому она адресована.`);
    }
    syncBoard();
  }

  function onExpertClick(eid) {
    if (app.phase !== 'play' || !app.running) return;
    if (!app.selected) {
      playSfx('no-request.mp3');
      setHint('Сначала выберите заявку слева — она подсветится жёлтым.');
      return;
    }
    ensureAudio();
    tryConnect(app.selected, eid);
  }

  function showBubble(eid, text) {
    const el = document.querySelector(`.expert[data-eid="${eid}"] .bubble`);
    if (!el) return;
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(app.bubbleTimers[eid]);
    app.bubbleTimers[eid] = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function flashWrong(qid, eid) {
    const board = document.getElementById('board');
    const dl = document.getElementById('draglayer');
    if (!board || !dl) return;
    const qEl = board.querySelector(`.jack[data-qid="${qid}"]`);
    const eEl = board.querySelector(`.eport[data-eid="${eid}"]`);
    if (!qEl || !eEl) return;
    const a = centerOf(qEl, board), b = centerOf(eEl, board);
    const p = document.createElementNS(SVGNS, 'path');
    p.setAttribute('class', 'wire-wrong');
    p.setAttribute('d', wirePath(a.x, a.y, b.x, b.y));
    dl.appendChild(p);
    setTimeout(() => p.remove(), 600);
  }

  function shakeExpert(eid) {
    const el = document.querySelector(`.expert[data-eid="${eid}"]`);
    if (!el) return;
    el.classList.remove('shake', 'wrongflash');
    void el.offsetWidth;
    el.classList.add('shake', 'wrongflash');
    setTimeout(() => el.classList.remove('shake', 'wrongflash'), 420);
  }

  function wrongAttempt(qid, eid, hint) {
    app.errors++;
    app.endAt -= PENALTY * 1000;
    app.remaining = Math.max(0, (app.endAt - performance.now()) / 1000);
    sfx('err');
    showBubble(eid, hint);
    flashWrong(qid, eid);
    shakeExpert(eid);
    setHint(`−${PENALTY} с. Штекер возвращён: ${hint}`);
    updateHud();
    if (app.endAt <= performance.now()) endRound('time');
  }

  function tryConnect(qid, eid) {
    if (app.phase !== 'play' || !app.running || app.overlayShown) return;
    if (app.connections[qid] === eid) return;
    if (app.round === 2 && eid === 'max') {
      wrongAttempt(qid, eid, 'Макс в отпуске — линия не отвечает.');
      return;
    }
    const correct = correctExpert(qid);
    if (correct && correct === eid) {
      app.connections[qid] = eid;
      app.selected = null;
      sfx('connect');
      const q = QUESTIONS[qid];
      setHint(`«${q.title}» → ${EXPERTS[eid].name}. Линия замкнута.`);
      syncBoard(qid);
      const row = document.querySelector(`.qrow[data-qid="${qid}"]`);
      if (row) { row.classList.add('pulse'); setTimeout(() => row.classList.remove('pulse'), 380); }
      if (Object.keys(app.connections).length === 6) endRound('win');
    } else {
      wrongAttempt(qid, eid, hintFor(qid, eid));
    }
  }

  /* ---------- Перетаскивание ---------- */
  function onPointerDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    const jack = e.target.closest && e.target.closest('.jack');
    if (!jack) return;
    if (app.phase !== 'play' || !app.running) return;
    e.preventDefault();
    e.stopPropagation();
    const qid = jack.dataset.qid;
    if (app.connections[qid]) delete app.connections[qid];
    app.selected = qid;
    if (app.selected) sfx('select');
    app.drag = { qid };
    syncBoard();
    const dl = document.getElementById('draglayer');
    if (dl) dl.innerHTML = '<path class="tempwire-case"/><path class="tempwire"/>';
    moveDrag(e);
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  }

  function dragTargetAt(e) {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const exp = el && el.closest ? el.closest('.expert') : null;
    return exp ? exp.dataset.eid : null;
  }

  function moveDrag(e) {
    if (!app.drag) return;
    const board = document.getElementById('board');
    const dl = document.getElementById('draglayer');
    if (!board || !dl) return;
    const b = board.getBoundingClientRect();
    const x = e.clientX - b.left, y = e.clientY - b.top;
    const qEl = board.querySelector(`.jack[data-qid="${app.drag.qid}"]`);
    if (qEl) {
      const a = centerOf(qEl, board);
      const d = wirePath(a.x, a.y, x, y);
      dl.querySelectorAll('path').forEach(p => p.setAttribute('d', d));
    }
    const target = dragTargetAt(e);
    app.drag.target = target;
    document.querySelectorAll('.expert.drop').forEach(el => {
      if (el.dataset.eid !== target) el.classList.remove('drop');
    });
    if (target) {
      const exEl = document.querySelector(`.expert[data-eid="${target}"]`);
      if (exEl) exEl.classList.add('drop');
    }
  }
  function onPointerMove(e) {
    if (!app.drag) return;
    e.preventDefault();
    moveDrag(e);
  }
  function onPointerUp() {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    const drag = app.drag;
    app.drag = null;
    document.querySelectorAll('.expert.drop').forEach(el => el.classList.remove('drop'));
    const dl = document.getElementById('draglayer');
    if (dl) dl.innerHTML = '';
    app.suppressClick = true;
    setTimeout(() => { app.suppressClick = false; }, 90);
    if (drag && drag.target) tryConnect(drag.qid, drag.target);
    else if (drag) playSfx('jack-cancel.mp3');
  }

  /* ---------- Конец смены ---------- */
  function resultHTML(st) {
    const ok = st.ok;
    const isR2 = st.round === 2;
    const transferText = st.dbOwner
      ? `Теперь за базы данных отвечает ${EXPERTS[st.dbOwner].name}.`
      : 'Базы данных остались без владельца: знания Макса никому не передали.';
    let kicker, title, paragraph, lesson, extra = '', buttons, total = '';
    if (!isR2) {
      kicker = `Смена 1 из 2 · ${secondsText(roundTime)}`;
      title = ok ? 'Все шесть линий замкнуты' : 'Время вышло';
      paragraph = ok
        ? 'Вы точно развели заявки по компетенциям. Ошибок — ' + st.errors + '.'
        : `Успели замкнуть ${st.lines} из 6 линий. Ошибка возвращает штекер с подсказкой и отнимает ${PENALTY} секунды.`;
      lesson = '<b>Вывод.</b> Сильная команда не та, где все знают всё, а та, где каждый знает, к кому повернуться за ответом.';
      extra = 'Дальше: Макс уходит в отпуск. Перед второй сменой можно передать его знания одному коллеге.';
      buttons = `<button class="btn btn-primary" type="button" data-action="transfer">Макс уходит в отпуск →</button>
        <button class="btn btn-ghost" type="button" data-action="restart-round">Пройти смену заново</button>
        <button class="btn-link" type="button" data-action="briefing">К правилам</button>`;
    } else {
      kicker = 'Смена 2 из 2 · Макс в отпуске';
      title = ok ? 'Смена принята без Макса' : 'Время вышло';
      paragraph = ok
        ? `Шесть линий замкнуты. ${transferText}`
        : `Замкнуто ${st.lines} из 6 линий. ${transferText}`;
      lesson = '<b>Вывод.</b> Трансактивная память живёт не в одном незаменимом эксперте, а в связях команды: знания можно передать до того, как человек уйдёт.';
      const first = app.history[0] || { score: 0, lines: 0 };
      const sum = first.score + st.score;
      total = `<p class="res-total">Две смены: ${first.lines}/6 + ${st.lines}/6 линий · ${first.score} + ${st.score} = ${sum} очков</p>`;
      buttons = `<button class="btn btn-primary" type="button" data-action="reset">Сыграть ещё раз</button>
        <button class="btn btn-ghost" type="button" data-action="briefing">К правилам</button>`;
    }
    return `<div class="result ${ok ? 'ok' : 'bad'}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="page">
        <div><span class="kicker">${kicker}</span><h2>${title}</h2></div>
        <p>${esc(paragraph)}</p>
        <div class="res-stats">
          <div class="res-stat"><b>${st.lines} / 6</b><span>Линий</span></div>
          <div class="res-stat"><b>${st.errors}</b><span>Ошибок</span></div>
          <div class="res-stat"><b>${st.left.toFixed(1)} с</b><span>В запасе</span></div>
          <div class="res-stat"><b>${st.score}</b><span>Очков</span></div>
        </div>
        ${total}
        <p class="lesson">${lesson}</p>
        ${extra ? `<p class="res-extra">${esc(extra)}</p>` : ''}
        <div class="actions">${buttons}</div>
      </div>
      <div class="picture" aria-hidden="true"></div>
    </div>`;
  }

  function endRound(reason) {
    if (app.phase !== 'play' || app.overlayShown) return;
    app.running = false;
    cancelAnimationFrame(app.raf);
    const left = reason === 'win' ? Math.max(0, (app.endAt - performance.now()) / 1000) : 0;
    app.remaining = left;
    const lines = Object.keys(app.connections).length;
    const ok = reason === 'win' && lines === 6;
    const score = Math.max(0, lines * 100 + Math.round(left * 10) - app.errors * 40);
    const st = { lines, errors: app.errors, left, ok, score, round: app.round, dbOwner: app.dbOwner };
    app.history[app.round - 1] = st;
    if (app.round === 2 && ok) parent.postMessage('banquiz:game-completed', '*');
    app.overlayShown = true;
    updateHud();
    sfx(ok ? 'win' : 'timeout');
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.innerHTML = resultHTML(st);
    stage.appendChild(overlay);
    const heading = overlay.querySelector('h2');
    announce(overlay.querySelector('.result').getAttribute('aria-label') + '. Линий: ' + lines + ' из 6.');
    const primary = overlay.querySelector('.btn-primary');
    if (primary) primary.focus({ preventScroll: true });
    if (heading) heading.setAttribute('tabindex', '-1');
  }

  /* ---------- Передача знаний ---------- */
  function transferNote() {
    const eid = app.transferChoice;
    const ex = eid ? EXPERTS[eid] : null;
    const to = { ira: 'Ире', anya: 'Ане', yan: 'Яну' }[eid] || '';
    return ex
      ? `${ex.name} принимает область «Базы данных»: индексы, медленные запросы и репликация. Во второй смене заявки по базам идут к ${to}.`
      : 'Выберите одного коллегу: он примет знания Макса и будет вести заявки по базам данных во второй смене.';
  }

  function renderTransfer() {
    cancelAnimationFrame(app.raf);
    app.phase = 'transfer'; app.running = false; app.overlayShown = false;
    app.transferChoice = null; app.connections = {}; app.remaining = roundTime;
    const targets = shuffle(['ira', 'anya', 'yan']);
    window.scrollTo(0, 0);
    stage.innerHTML = `<section class="transfer">
      <div class="page">
        <div class="tr-top">
          <div><span class="kicker">Между сменами</span><h2>Макс уходит в отпуск</h2></div>
          <p>Кому Макс передаст знания о базах данных? Выберите одного коллегу на вторую смену.</p>
        </div>
        <div class="tr-flow" id="trflow">
          <svg id="trwires" aria-hidden="true"></svg>
          <div class="tr-source">
            <div class="max-card">
              ${avatar('max')}
              <div><b>Макс</b><span>Базы данных · отпуск</span></div>
              <span class="port-anchor" id="trsource" aria-hidden="true"></span>
            </div>
            <div class="domains">
              <span class="domain-chip">Индекс БД</span>
              <span class="domain-chip">Медленный запрос</span>
              <span class="domain-chip">Репликация БД</span>
            </div>
            <p class="loose" id="trloose">Провод пока ни к кому не подключён — эти заявки некому адресовать.</p>
          </div>
          <div class="targets" role="group" aria-label="Кому передать знания">
            ${targets.map(eid => {
              const ex = EXPERTS[eid];
              return `<button type="button" class="colleague" data-eid="${eid}" style="--ec:${ex.color}" aria-pressed="false">
                <span class="tr-port" data-eid="${eid}" aria-hidden="true"></span>
                ${avatar(eid)}
                <div class="einfo"><b>${ex.name}</b><span>${ex.role}</span></div>
                <span class="pick">выбрать</span>
              </button>`;
            }).join('')}
          </div>
        </div>
        <p class="tr-note" id="trnote" role="status">${transferNote()}</p>
        <div class="tr-foot">
          <button class="btn btn-primary" id="trstart" type="button" data-action="start-round2" disabled>Начать вторую смену — ${secondsText(roundTime)}</button>
          <button class="btn-link" type="button" data-action="skip-transfer">Начать без передачи знаний</button>
        </div>
      </div>
      <div class="picture" aria-hidden="true"></div>
    </section>`;
    setHint('');
    updateHud();
    announce('Макс уходит в отпуск. Выберите коллегу для передачи знаний.');
    playSfx('transfer-open.mp3');
  }

  function drawTransferWire() {
    const flow = document.getElementById('trflow');
    const svg = document.getElementById('trwires');
    if (!flow || !svg) return;
    svg.innerHTML = '';
    if (!app.transferChoice) return;
    const src = document.getElementById('trsource');
    const dst = flow.querySelector(`.tr-port[data-eid="${app.transferChoice}"]`);
    if (!src || !dst) return;
    const a = centerOf(src, flow), b = centerOf(dst, flow);
    const d = wirePath(a.x, a.y, b.x, b.y);
    const color = EXPERTS[app.transferChoice].color;
    svg.innerHTML = `<g class="wire-new"><path class="wire-shadow" d="${d}"/><path class="wire-case" d="${d}"/>
      <path class="wire-core" d="${d}" stroke="${color}"/><path class="wire-pulse" d="${d}"/></g>`;
  }

  function chooseColleague(eid) {
    if (!EXPERTS[eid] || eid === 'max') return;
    ensureAudio();
    app.transferChoice = eid;
    sfx('connect');
    const flow = document.getElementById('trflow');
    flow.querySelectorAll('.colleague').forEach(el => {
      const on = el.dataset.eid === eid;
      el.classList.toggle('selected', on);
      el.setAttribute('aria-pressed', on ? 'true' : 'false');
      el.querySelector('.pick').textContent = on ? 'выбрано' : 'выбрать';
    });
    const note = document.getElementById('trnote');
    note.textContent = transferNote();
    note.classList.remove('warn');
    document.getElementById('trloose').textContent = `Знания принимает ${EXPERTS[eid].name}.`;
    document.getElementById('trstart').disabled = false;
    requestAnimationFrame(drawTransferWire);
  }

  /* ---------- Действия ---------- */
  function handleAction(action) {
    if (action === 'start-round1') startRound(1);
    else if (action === 'restart-round') startRound(1);
    else if (action === 'transfer') renderTransfer();
    else if (action === 'briefing') { playSfx('briefing.mp3'); renderBriefing(); }
    else if (action === 'reset') { playSfx('briefing.mp3'); renderBriefing(); }
    else if (action === 'start-round2') {
      if (!app.transferChoice) return;
      app.dbOwner = app.transferChoice;
      startRound(2);
    } else if (action === 'skip-transfer') {
      app.dbOwner = null;
      playSfx('shift-unassigned.mp3');
      startRound(2);
    }
  }

  stage.addEventListener('click', e => {
    if (app.suppressClick) return;
    const actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      if (actionEl.disabled) return;
      ensureAudio();
      handleAction(actionEl.dataset.action);
      return;
    }
    if (app.phase === 'transfer') {
      const col = e.target.closest('.colleague');
      if (col) chooseColleague(col.dataset.eid);
      return;
    }
    if (app.phase !== 'play' || !app.running) return;
    const qrow = e.target.closest('.qrow');
    if (qrow) { onQuestionClick(qrow.dataset.qid); return; }
    const exp = e.target.closest('.expert');
    if (exp) { onExpertClick(exp.dataset.eid); return; }
  });

  stage.addEventListener('pointerdown', onPointerDown);

  soundBtn.addEventListener('click', () => {
    app.sound = !app.sound;
    soundBtn.setAttribute('aria-pressed', String(app.sound));
    soundBtn.querySelector('span').textContent = app.sound ? 'Звук вкл.' : 'Звук выкл.';
    if (app.sound) { ensureAudio(); sfx('select'); }
  });

  window.addEventListener('resize', () => {
    if (app.phase === 'play') drawWires();
    if (app.phase === 'transfer') drawTransferWire();
  });
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(() => {
      if (app.phase === 'play' && Object.keys(app.connections).length) drawWires();
    });
    ro.observe(stage);
  }

  async function loadConfig() {
    try {
      const res = await fetch('config', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const n = Number(data && data.timer);
      if (Number.isInteger(n) && n > 0) roundTime = n;
    } catch (e) {
      // Сервер недоступен — играем со временем по умолчанию.
    }
  }

  loadConfig().finally(() => renderBriefing());
})();
