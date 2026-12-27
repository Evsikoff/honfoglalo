(() => {
  'use strict';

  const TOTAL = 10;
  const ICONS = {
    drop: '<path d="M-20 8Q0-29 20 8L0 22Z"/><circle cx="0" cy="5" r="4" fill="currentColor" stroke="none"/>',
    ring: '<circle r="20"/><path d="M-8-4h16M-8 5h16"/>',
    letter: '<path d="M-20 15V-15H20V15ZM-20-15L0 0L20-15"/>',
    menu: '<path d="M-20 16L0-21L20 16ZM0 15V0"/>',
    speed: '<path d="M-20-15H18L-9 13H18"/>',
    repeat: '<circle cx="-8" cy="0" r="15"/><circle cx="8" cy="0" r="15"/>',
    home: '<path d="M-18 17V-4H18V17ZM-18-4L0-19L18-4"/>',
    report: '<path d="M-22 8L-11-6L-1 6L20-16M3-16H20V0"/>',
    pin: '<path d="M0 22C-14 6-18-2-18-9A18 18 0 0 1 18-9C18-2 14 6 0 22Z"/><circle cy="-9" r="6"/>',
    cloud: '<path d="M-20 9a10 10 0 0 1 4-19a14 14 0 0 1 26-2a9 9 0 0 1 8 21Z"/>',
    star: '<path d="M0-20L6-7L20-5L10 5L12 19L0 12L-12 19L-10 5L-20-5L-6-7Z"/>',
    box: '<path d="M-18 12V-12L0-20L18-12V12L0 20ZM-18-12L0-3L18-12M0-3V20"/>',
    user: '<circle cy="-8" r="9"/><path d="M-16 18Q-16 2 0 2Q16 2 16 18"/>',
    clock: '<circle r="19"/><path d="M0-11V0L10 6"/>',
    bell: '<path d="M-14 10Q-14-4-9-10Q0-22 9-10Q14-4 14 10ZM-18 10H18M-4 17a4 4 0 0 0 8 0"/>',
  };

  const SCENARIOS = [
    {
      id: 'money', complaint: 'Деньги сняли дважды',
      notes: [
        { id: 'm1', icon: 'drop', label: 'Цвет', question: 'Почему изменился цвет кнопки?', kind: 'wrong', why: 'цвет кнопки не связан с двойным списанием.' },
        { id: 'm2', icon: 'ring', label: 'Тариф', question: 'Правильно ли выбран тариф?', kind: 'wrong', why: 'тариф не объясняет, почему списание прошло дважды.' },
        { id: 'm3', icon: 'letter', label: 'Письмо', question: 'Почему письмо не открылось?', kind: 'wrong', why: 'письмо — не причина списания.' },
        { id: 'm4', icon: 'menu', label: 'Меню', question: 'Как изменить меню?', kind: 'wrong', why: 'сужает поле, но теряет цель: меню не связано с оплатой.' },
        { id: 'm5', icon: 'speed', label: 'Скорость', question: 'Как ускорить загрузку?', kind: 'wrong', why: 'скорость страницы не объясняет двойное списание.' },
        { id: 'm6', icon: 'repeat', label: 'Повтор', question: 'Был ли повторный запрос оплаты?', kind: 'root', check: 'Сверить журнал платежей: был ли повторный запрос оплаты в течение 24 часов после первого списания.' },
        { id: 'm7', icon: 'home', label: 'Магазин', question: 'Как улучшить магазин?', kind: 'wrong', why: 'слишком общий вопрос: он оставляет почти все идеи.' },
        { id: 'm8', icon: 'report', label: 'Отчёт', question: 'Как улучшить отчёт?', kind: 'wrong', why: 'отчёт — про анализ, а не про причину списания.' },
      ],
    },
    {
      id: 'delivery', complaint: 'Заказ не пришёл за 5 дней',
      notes: [
        { id: 'd1', icon: 'pin', label: 'Адрес', question: 'Совпадает ли адрес в заказе и накладной?', kind: 'root', check: 'Сверить адрес в заказе и в накладной курьера.' },
        { id: 'd2', icon: 'cloud', label: 'Погода', question: 'Была ли плохая погода?', kind: 'wrong', why: 'внешний фактор: он не сужает поиск к нашему процессу.' },
        { id: 'd3', icon: 'star', label: 'Отзывы', question: 'Как улучшить отзывы о доставке?', kind: 'wrong', why: 'слишком общий вопрос: он оставляет все идеи.' },
        { id: 'd4', icon: 'menu', label: 'Упаковка', question: 'Какого цвета упаковка?', kind: 'wrong', why: 'упаковка не объясняет, где заказ.' },
        { id: 'd5', icon: 'user', label: 'Курьер', question: 'Кто виноват: курьер или склад?', kind: 'wrong', why: 'вопрос ищет виноватого, а не проверяемую причину.' },
        { id: 'd6', icon: 'speed', label: 'Приложение', question: 'Как ускорить приложение?', kind: 'wrong', why: 'скорость приложения не связана с конкретным заказом.' },
        { id: 'd7', icon: 'box', label: 'Склад', question: 'Сколько всего заказов на складе?', kind: 'wrong', why: 'общая цифра не проверяет конкретный заказ.' },
        { id: 'd8', icon: 'bell', label: 'Уведомления', question: 'Пришло ли письмо о доставке?', kind: 'wrong', why: 'уведомление — следствие, а не местонахождение заказа.' },
      ],
    },
    {
      id: 'report', complaint: 'В отчёте не сходятся суммы',
      notes: [
        { id: 'r1', icon: 'report', label: 'Данные', question: 'Сходятся ли суммы отчёта с заказами за день?', kind: 'root', check: 'Сверить одну строку отчёта с первичными заказами за тот же день.' },
        { id: 'r2', icon: 'drop', label: 'Шрифт', question: 'Какой шрифт выбрать для отчёта?', kind: 'wrong', why: 'шрифт не влияет на суммы.' },
        { id: 'r3', icon: 'menu', label: 'Вёрстка', question: 'Как улучшить вёрстку отчёта?', kind: 'wrong', why: 'слишком общий вопрос: он оставляет почти все идеи.' },
        { id: 'r4', icon: 'ring', label: 'Доступ', question: 'У всех ли есть доступ к отчёту?', kind: 'wrong', why: 'доступ не меняет суммы в отчёте.' },
        { id: 'r5', icon: 'ring', label: 'Валюта', question: 'В какой валюте показывать суммы?', kind: 'wrong', why: 'валюта не объясняет расхождение, пока нет сверки.' },
        { id: 'r6', icon: 'clock', label: 'График', question: 'Когда приходит отчёт?', kind: 'wrong', why: 'время прихода не связано с суммой.' },
        { id: 'r7', icon: 'speed', label: 'Скорость', question: 'Как ускорить формирование отчёта?', kind: 'wrong', why: 'сужает поле, но теряет цель: скорость не про суммы.' },
        { id: 'r8', icon: 'star', label: 'Цвет', question: 'Какого цвета графики в отчёте?', kind: 'wrong', why: 'цвет графиков не объясняет расхождение.' },
      ],
    },
  ];

  const stage = document.getElementById('stage');
  const hintbar = document.getElementById('hintbar');
  const sr = document.getElementById('sr');
  const soundBtn = document.getElementById('sound');

  const app = {
    phase: 'briefing', sound: true, scenarioOrder: [], ptr: 0, scenario: null,
    notes: [], root: null, mistakes: 0, wrongPicked: new Set(),
    running: false, finished: false, revealed: false,
    startAt: 0, left: TOTAL, elapsed: 0, lastTickSec: 0, raf: 0,
    overlayShown: false, resultTimer: null,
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

  function iconSVG(key) {
    return `<svg class="picto" viewBox="-28 -28 56 56" aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[key] || ICONS.drop}</g>
    </svg>`;
  }

  function rockBG() {
    const patches = [
      [120, 80, 40, '#fde6bb', 0.26], [430, 50, -25, '#6e3218', 0.09], [820, 95, 70, '#f6d7a6', 0.2],
      [650, 215, -40, '#5a2a16', 0.07], [170, 320, 15, '#f7d9aa', 0.18], [900, 350, -15, '#6e3218', 0.09],
      [330, 490, 55, '#f3cf9a', 0.16], [760, 500, -60, '#5a2a16', 0.07],
    ];
    return `<svg class="rockbg" viewBox="0 0 1000 620" preserveAspectRatio="none" aria-hidden="true">
      ${patches.map(([x, y, r, c, o]) => `<path d="M-120-14L-40-86L22-78L124-4L80 70L-36 48Z" fill="${c}" opacity="${o}" transform="translate(${x} ${y}) rotate(${r}) scale(1.45)"/>`).join('')}
    </svg>`;
  }

  /* ---------- Звук ---------- */
  let ac = null;
  function ensureAudio() {
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; } }
    if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
  }
  function tone(freq, dur, type = 'sine', vol = 0.04, delay = 0) {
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
    if (name === 'start') { tone(392, 0.09, 'triangle', 0.038); tone(523, 0.12, 'triangle', 0.035, 0.09); }
    if (name === 'select') tone(520, 0.05, 'triangle', 0.028);
    if (name === 'tick') tone(860, 0.04, 'square', 0.018);
    if (name === 'err') { tone(190, 0.14, 'sawtooth', 0.034); tone(130, 0.17, 'sawtooth', 0.028, 0.08); }
    if (name === 'win') [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.16, 'sine', 0.04, i * 0.09));
    if (name === 'timeout') { tone(320, 0.18, 'triangle', 0.036); tone(230, 0.25, 'triangle', 0.036, 0.15); }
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

  /* ---------- Таймер ---------- */
  function updateTimerUI(left) {
    const timerEl = document.getElementById('timer');
    if (!timerEl) return;
    timerEl.textContent = left.toFixed(1);
    const fill = document.getElementById('timerfill');
    if (fill) fill.style.width = Math.max(0, Math.min(100, left / TOTAL * 100)) + '%';
    const box = document.getElementById('clockbox');
    if (box) box.classList.toggle('danger', app.running && left <= 4);
  }

  /* ---------- Брифинг ---------- */
  function renderBriefing() {
    cancelAnimationFrame(app.raf);
    clearTimeout(app.resultTimer);
    if (!app.scenarioOrder.length) app.scenarioOrder = shuffle([0, 1, 2]);
    app.phase = 'briefing'; app.running = false; app.finished = false; app.scenario = null;
    stage.innerHTML = `<section class="cave">
      ${rockBG()}
      <div class="wall-head">
        <div><span class="kicker">Фильтрация шума · 10 секунд на поиск</span><h2>След на стене</h2>
          <p>На скале восемь записок с рисунками и одна жалоба. Найдите среди формулировок корневой вопрос, который сразу сузит поиск.</p></div>
        <div class="clockbox"><span class="clabel">на поиск · после старта</span><b class="num" id="timer">10.0</b><i class="tfill"><b id="timerfill"></b></i></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:10px">
        <p class="brief-lead">Время стартует после того, как вы прочитаете жалобу и нажмёте «Начать поиск». Верный вопрос отсекает семь лишних идей и оставляет одну полезную проверку. Причина остаётся открытой до проверки.</p>
        <div class="briefing-grid">
          <div class="bcard"><b>1 · Прочитать жалобу</b><span>Жалоба — короткая и конкретная. Вопрос должен сужать поиск именно к ней.</span></div>
          <div class="bcard"><b>2 · Выбрать вопрос</b><span>Восемь записок. Слишком общий вопрос оставляет почти все идеи, а узкий не по делу теряет цель.</span></div>
          <div class="bcard"><b>3 · Увидеть проверку</b><span>Семь следов тускнеют и перечёркиваются углём. Остаётся один вопрос и одна полезная проверка.</span></div>
        </div>
        <div class="sample-sum">
          <span>Пример:</span>
          <span class="sample-q"><b>«Как улучшить магазин?»</b> — оставляет почти все идеи</span>
          <span class="sample-q"><b>«Как изменить меню?»</b> — сужает поле, но теряет цель</span>
          <span class="sample-q"><b>«Был ли повторный запрос оплаты?»</b> — одна проверка</span>
        </div>
        <ul class="brief-list">
          <li>Неверный вопрос отнимает время и объясняет, почему он не сужает поиск.</li>
          <li>Верный вопрос отсекает семь идей и показывает первую проверку.</li>
          <li>Сама причина остаётся открытой до проверки — вопрос лишь направляет её.</li>
          <li>В следующих партиях меняются жалоба, содержание записок и их позиции на стене.</li>
        </ul>
        <div class="brief-foot">
          <p>Таймера в брифинге нет. Нажмите кнопку, когда будете готовы: на поиск будет 10 секунд. Звук отключается кнопкой вверху.</p>
          <div class="actions"><button class="btn btn-primary" type="button" data-action="start">Начать поиск — 10 секунд</button></div>
        </div>
      </div>
    </section>`;
    setHint('Брифинг без таймера. Нажмите «Начать поиск», когда будете готовы.');
  }

  /* ---------- Партия ---------- */
  function startRound() {
    parent.postMessage('banquiz:game-started', '*');
    cancelAnimationFrame(app.raf);
    clearTimeout(app.resultTimer);
    const ov = stage.querySelector('.overlay'); if (ov) ov.remove();
    if (!app.scenarioOrder.length) app.scenarioOrder = shuffle([0, 1, 2]);
    app.scenario = SCENARIOS[app.scenarioOrder[app.ptr % app.scenarioOrder.length]];
    app.ptr++;
    app.notes = shuffle(app.scenario.notes.map(n => Object.assign({}, n)));
    app.root = app.notes.find(n => n.kind === 'root');
    app.mistakes = 0; app.wrongPicked = new Set();
    app.finished = false; app.revealed = false; app.overlayShown = false;
    app.phase = 'play'; app.running = true;
    app.startAt = performance.now();
    app.left = TOTAL; app.elapsed = 0; app.lastTickSec = 0;
    renderWall();
    updateTimerUI(TOTAL);
    setHint('Найдите корневой вопрос, который отсечёт семь идей и оставит одну полезную проверку.');
    announce('Жалоба: ' + app.scenario.complaint + '. Десять секунд на поиск.');
    ensureAudio();
    sfx('start');
    app.raf = requestAnimationFrame(frame);
  }

  function renderWall() {
    stage.innerHTML = `<section class="cave" id="cave">
      ${rockBG()}
      <div class="wall-head">
        <div><span class="kicker">Жалоба на стене · 8 записок</span><h2>${esc(app.scenario.complaint)}</h2>
          <p>Найдите один вопрос, который сразу отсечёт семь лишних идей и оставит одну полезную проверку.</p></div>
        <div class="clockbox" id="clockbox"><span class="clabel">на поиск · 10 секунд</span><b class="num" id="timer">10.0</b><i class="tfill"><b id="timerfill"></b></i></div>
      </div>
      <div class="slab">
        <div class="notes" id="notes">
          ${app.notes.map((n, i) => `<button type="button" class="rocknote" data-nid="${n.id}" style="--i:${i}">
            <svg class="crossmark" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path d="M8 10L92 90" pathLength="340"/><path d="M90 12L10 88" pathLength="340"/>
            </svg>
            <svg class="ringmark" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path d="M52 5C82 4 97 23 96 50C95 79 74 96 47 95C19 94 4 75 5 48C6 21 25 6 58 6" pathLength="640"/>
            </svg>
            ${iconSVG(n.icon)}
            <span class="nlabel">${esc(n.label)}</span>
            <span class="nq">${esc(n.question)}</span>
          </button>`).join('')}
        </div>
      </div>
      <div class="finalslab" id="finalslab">
        <span class="fslabel" id="fslabel">Какой вопрос отсечёт семь идей?</span>
        <p id="fstext">Выберите одну записку на стене. До конца поиска — 10 секунд.</p>
      </div>
    </section>`;
  }

  function setFinalslab(label, html) {
    const l = document.getElementById('fslabel');
    const t = document.getElementById('fstext');
    if (l) l.textContent = label;
    if (t) t.innerHTML = html;
  }

  function pickNote(nid) {
    if (app.phase !== 'play' || app.finished || app.revealed) return;
    const note = app.notes.find(n => n.id === nid);
    if (!note || app.wrongPicked.has(nid)) return;
    ensureAudio();
    if (note.kind === 'root') {
      finish(true);
      return;
    }
    app.mistakes++;
    app.wrongPicked.add(nid);
    const el = document.querySelector(`.rocknote[data-nid="${nid}"]`);
    if (el) { el.classList.add('wrongpick'); el.disabled = true; }
    sfx('err');
    setFinalslab('Не тот вопрос', `«${esc(note.question)}» — ${esc(note.why)}`);
    setHint(`«${note.question}» — ${note.why} Ищите вопрос, который ведёт к одной проверке, связанной с жалобой.`);
    announce('Не тот вопрос. ' + note.why);
  }

  function frame() {
    if (app.phase !== 'play' || !app.running) return;
    const now = performance.now();
    app.elapsed = (now - app.startAt) / 1000;
    app.left = Math.max(0, TOTAL - app.elapsed);
    updateTimerUI(app.left);
    const sec = Math.ceil(app.left);
    if (app.left <= 3.05 && sec > 0 && sec !== app.lastTickSec) { app.lastTickSec = sec; sfx('tick'); }
    if (app.left <= 0) { finish(false); return; }
    app.raf = requestAnimationFrame(frame);
  }

  function finish(success) {
    if (app.finished) return;
    app.finished = true;
    app.revealed = true;
    if (success) parent.postMessage('banquiz:game-completed', '*');
    app.running = false;
    cancelAnimationFrame(app.raf);
    const now = performance.now();
    app.elapsed = Math.min(TOTAL, (now - app.startAt) / 1000);
    app.left = success ? Math.max(0, TOTAL - app.elapsed) : 0;
    const root = app.root;
    app.notes.forEach(n => {
      const el = document.querySelector(`.rocknote[data-nid="${n.id}"]`);
      if (!el) return;
      el.disabled = true;
      if (n.id === root.id) {
        el.classList.remove('wrongpick', 'dimmed');
        el.classList.add('rootpick');
      } else if (n.id !== root.id) {
        el.classList.add('dimmed');
        if (!app.wrongPicked.has(n.id)) el.classList.add('anim');
      }
    });
    const box = document.getElementById('clockbox');
    if (box) { box.classList.remove('danger'); box.classList.add('stopped'); }
    updateTimerUI(app.left);
    if (success) {
      sfx('win');
      setFinalslab('Корневой вопрос · первая проверка', `«${esc(root.question)}»<span class="check">Проверка: ${esc(root.check)}</span>`);
      setHint('Корневой вопрос найден: он отсекает семь идей и оставляет одну полезную проверку.');
      announce('Корневой вопрос найден. ' + root.check);
      clearTimeout(app.resultTimer);
      app.resultTimer = setTimeout(() => showResult(true), 1450);
    } else {
      sfx('timeout');
      setFinalslab('Время вышло · корневой вопрос', `«${esc(root.question)}»<span class="check">Первая проверка: ${esc(root.check)}</span>`);
      setHint('Время вышло. Корневой вопрос — «' + root.question + '».');
      announce('Время вышло. Корневой вопрос: ' + root.question);
      clearTimeout(app.resultTimer);
      app.resultTimer = setTimeout(() => showResult(false), 900);
    }
  }

  function showResult(success) {
    if (app.phase !== 'play' || app.overlayShown) return;
    app.overlayShown = true;
    const root = app.root;
    const sc = app.scenario;
    const title = success ? 'Корневой вопрос найден' : 'Время вышло';
    const summary = success
      ? `<b>«${esc(root.question)}»</b> отсекает семь лишних идей и оставляет одну полезную проверку: ${esc(root.check)} Причина «${esc(sc.complaint.toLowerCase())}» остаётся открытой до проверки.`
      : `Правильный вопрос был: <b>«${esc(root.question)}»</b>. Он отсекает семь лишних идей и оставляет проверку: ${esc(root.check)} Причина «${esc(sc.complaint.toLowerCase())}» остаётся открытой до проверки.`;
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.innerHTML = `<div class="result ${success ? 'ok' : 'bad'}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div><span class="kicker">${esc(sc.complaint)} · ${success ? 'поиск завершён' : 'таймер остановлен'}</span><h2>${esc(title)}</h2></div>
      <div class="res-stats">
        <div class="res-stat"><b>${app.left.toFixed(1)} с</b><span>Осталось</span></div>
        <div class="res-stat"><b>${app.mistakes}</b><span>Ошибок</span></div>
        <div class="res-stat"><b>${success ? '7' : '0'}</b><span>Идей отсечено</span></div>
        <div class="res-stat"><b>${success ? '1' : '—'}</b><span>Проверка</span></div>
      </div>
      <p class="res-summary">${summary}</p>
      <p class="lesson"><b>Вывод.</b> В информационном шторме побеждает не тот, кто быстрее читает шум, а тот, кто первым задаёт правильный вопрос.</p>
      <div class="actions">
        <button class="btn btn-primary" type="button" data-action="restart">Следующая партия</button>
        <button class="btn btn-ghost" type="button" data-action="briefing">К правилам</button>
      </div>
    </div>`;
    stage.appendChild(overlay);
    const btn = overlay.querySelector('.btn-primary');
    if (btn) btn.focus({ preventScroll: true });
  }

  /* ---------- События ---------- */
  function handleAction(action) {
    if (action === 'start') { ensureAudio(); startRound(); }
    else if (action === 'restart') { ensureAudio(); startRound(); }
    else if (action === 'briefing') { playSfx('briefing.mp3'); renderBriefing(); }
  }

  stage.addEventListener('click', e => {
    const actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      if (actionEl.disabled) return;
      handleAction(actionEl.dataset.action);
      return;
    }
    if (app.phase !== 'play') return;
    const note = e.target.closest('.rocknote');
    if (note) pickNote(note.dataset.nid);
  });

  soundBtn.addEventListener('click', () => {
    app.sound = !app.sound;
    soundBtn.setAttribute('aria-pressed', String(app.sound));
    soundBtn.textContent = app.sound ? 'Звук: вкл' : 'Звук: выкл';
    if (app.sound) { ensureAudio(); sfx('select'); }
  });

  renderBriefing();
})();
