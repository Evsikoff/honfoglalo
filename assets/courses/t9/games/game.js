(() => {
  'use strict';

  const A = '#142344';
  const HELPERS = {
    sonya: { name: 'Соня',  focus: 'сверяет даты',         color: '#e2a93b', style: 2, hair: '#3b2436', skin: '#ffc095', shirt: '#bc2b1d' },
    timur: { name: 'Тимур', focus: 'проверяет версии',     color: '#2f9c84', style: 1, hair: '#142344', skin: '#ffc99c', shirt: '#254f67' },
    vera:  { name: 'Вера',  focus: 'ищет повторяемость',   color: '#e07a45', style: 3, hair: '#5a2d2d', skin: '#f3ab7e', shirt: '#3b6ea5' },
  };
  const HELPER_IDS = ['sonya', 'timur', 'vera'];

  const SCENARIOS = [
    {
      topic: 'Доставка',
      blocked: 'Заказы не попадают в маршрут',
      owner: 'Паша',
      correct: 'D',
      versions: [
        { id: 'A', text: 'Виноват вчерашний релиз' },
        { id: 'B', text: 'Ошибка только у одного клиента' },
        { id: 'C', text: 'Кэш браузера на компьютере' },
        { id: 'D', text: 'В справочнике адресов нет нового региона' },
      ],
      clues: {
        sonya: { refutes: 'A', text: 'Сверяю даты: сбой начался 3 дня назад, а релиз вышел только вчера.' },
        timur: { refutes: 'C', text: 'Проверил версии: на чистом тестовом контуре без кэша ошибка та же.' },
        vera:  { refutes: 'B', text: 'Проверила повторяемость: ошибка у всех клиентов на всех устройствах.' },
      },
    },
    {
      topic: 'Оплаты',
      blocked: 'Платёж зависает на подтверждении',
      owner: 'Паша',
      correct: 'D',
      versions: [
        { id: 'A', text: 'Банк-эквайер не отвечает' },
        { id: 'B', text: 'Сбой только в мобильном приложении' },
        { id: 'C', text: 'Закончился лимит попыток оплаты' },
        { id: 'D', text: 'Новый ключ подписи не добавлен в справочник' },
      ],
      clues: {
        sonya: { refutes: 'C', text: 'Сверяю даты: блокировки начались ровно после смены ключа, а лимит не менялся с весны.' },
        timur: { refutes: 'B', text: 'Проверил версии: в браузере и в приложении ошибка одинаковая.' },
        vera:  { refutes: 'A', text: 'Проверила повторяемость: банк отвечает за 120 мс, в его журнале ошибок нет.' },
      },
    },
    {
      topic: 'Поиск',
      blocked: 'Товары не находятся по названию',
      owner: 'Паша',
      correct: 'D',
      versions: [
        { id: 'A', text: 'Товары сняли с продажи' },
        { id: 'B', text: 'Сломался браузер пользователя' },
        { id: 'C', text: 'Переполнен диск поискового сервера' },
        { id: 'D', text: 'Ночной пересчёт не перенёс новые названия в индекс' },
      ],
      clues: {
        sonya: { refutes: 'A', text: 'Сверяю даты: поиск сломался после ночного пересчёта, а карточки активны уже месяц.' },
        timur: { refutes: 'B', text: 'Проверил версии: ошибка в разных браузерах и на тестовом стенде.' },
        vera:  { refutes: 'C', text: 'Проверила повторяемость: ошибка у всех, диск заполнен на 40%, логи чистые.' },
      },
    },
  ];

  const stage = document.getElementById('stage');
  const hintbar = document.getElementById('hintbar');
  const sr = document.getElementById('sr');
  const hudHelp = document.getElementById('hud-help');
  const hudOut = document.getElementById('hud-out');
  const soundBtn = document.getElementById('sound');

  const app = {
    phase: 'briefing', scenario: null, scenarios: [], scenarioPtr: 0,
    helperOrder: [], place: {}, selected: null, excluded: new Set(), errors: 0,
    versions: [], launched: false, finished: false, sound: true,
    drag: null, ghost: null, suppressClick: false, ownerTimer: null,
    startedAt: 0, elapsedAtLaunch: 0, resultTimer: null, raf: 0,
    ownerIdx: 0, ownerWarned: false, ownerDone: false,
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

  function avatar(id) {
    const p = HELPERS[id];
    const hairPath = [
      'M-17 1Q-25-30 2-29Q23-28 17 2L10-16Q2-9-13-9Z',
      'M-16-3L-22-20L-13-18L-16-28Q19-33 17-11L14-4L11-15L-12-13Z',
      'M-17-1Q-21-26 4-24L18-8L6-12L0-9L-8-15Z',
      'M-17 0Q-25-25-6-27Q17-33 18-3L9-17Q-1-10-12-12Z',
    ][p.style];
    return `<svg class="ava" viewBox="-46 -46 92 92" aria-hidden="true">
      <circle cx="0" cy="0" r="42" fill="#fff7e4" stroke="${p.color}" stroke-width="4"/>
      <g transform="scale(.82)">
        ${p.style === 0 ? `<circle cx="13" cy="-22" r="11" fill="${p.hair}"/>` : ''}
        ${p.style === 2 ? `<circle cx="0" cy="-6" r="25" fill="${p.hair}"/>` : ''}
        <path d="M-25 26Q-24 13 0 11Q24 13 25 26Q0 47 -25 26Z" fill="${p.shirt}"/>
        <rect x="-6" y="4" width="12" height="16" rx="6" fill="${p.skin}"/>
        <rect x="-16" y="-23" width="32" height="36" rx="14" fill="${p.skin}"/>
        <path d="${hairPath}" fill="${p.hair}"/>
        <circle cx="-6" cy="-4" r="1.8" fill="${A}"/><circle cx="6" cy="-4" r="1.8" fill="${A}"/>
        <path d="M-4 4q4 4 8 0" fill="none" stroke="${A}" stroke-width="1.6" stroke-linecap="round"/>
        ${p.style === 3 ? `<circle cx="-7" cy="-4" r="6" fill="none" stroke="${A}" stroke-width="1.6"/><circle cx="7" cy="-4" r="6" fill="none" stroke="${A}" stroke-width="1.6"/>` : ''}
      </g>
    </svg>`;
  }
  function gearSVG() {
    const teeth = Array.from({ length: 12 }, (_, i) => `<rect x="-7" y="-48" width="14" height="16" rx="2" fill="#252524" transform="rotate(${i * 30})"/>`).join('');
    return `<svg class="gear" viewBox="-50 -50 100 100" aria-hidden="true">${teeth}<circle r="34" fill="#252524"/><circle r="25" fill="none" stroke="#f8eaca" stroke-width="4"/><circle r="11" fill="#f8eaca"/><circle r="5" fill="#252524"/></svg>`;
  }
  const tickSVG = '<span class="tickmark"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12l6 6 10-12" fill="none" stroke="#fff7e4" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';

  /* ---------- Звук ---------- */
  let ac = null;
  function ensureAudio() {
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; } }
    if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
  }
  function tone(freq, dur, type = 'sine', vol = 0.045, delay = 0) {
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
    if (name === 'start') { tone(392, 0.09, 'triangle', 0.04); tone(523, 0.12, 'triangle', 0.04, 0.1); }
    if (name === 'select') tone(540, 0.05, 'triangle', 0.035);
    if (name === 'detach') tone(320, 0.06, 'triangle', 0.03);
    if (name === 'collect') { tone(660, 0.09, 'sine', 0.045); tone(990, 0.12, 'sine', 0.04, 0.08); }
    if (name === 'neutral') tone(310, 0.09, 'triangle', 0.035);
    if (name === 'err') { tone(170, 0.16, 'sawtooth', 0.04); tone(120, 0.18, 'sawtooth', 0.03, 0.09); }
    if (name === 'ready') [523, 659, 784].forEach((f, i) => tone(f, 0.14, 'sine', 0.045, i * 0.09));
    if (name === 'win') { [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, 0.2, 'sine', 0.05, i * 0.1 + 0.25)); }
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
  function atBlocker(hid) { return app.place[hid] === 'w4'; }
  function blockerCount() { return HELPER_IDS.filter(atBlocker).length; }
  function allExcluded() { return app.excluded.size === 3; }
  function updateHud() {
    hudHelp.textContent = blockerCount() + ' / 3';
    hudOut.textContent = app.excluded.size + ' / 3';
  }

  /* ---------- Брифинг ---------- */
  function renderBriefing() {
    stopOwnerTimer();
    clearTimeout(app.resultTimer);
    removeGhost();
    if (!app.scenarios.length) app.scenarios = shuffle([0, 1, 2]);
    app.phase = 'briefing'; app.finished = false; app.launched = false; app.selected = null;
    app.place = {}; app.excluded = new Set(); app.errors = 0; app.versions = [];
    app.ownerIdx = 0; app.ownerWarned = false; app.ownerDone = false;
    const helps = HELPER_IDS.map(hid => {
      const h = HELPERS[hid];
      return `<div class="helpcard">${avatar(hid)}<div><b>${h.name}</b><span>${h.focus[0].toUpperCase() + h.focus.slice(1)}. В четвёртом цехе откроет свою улику.</span></div></div>`;
    }).join('');
    stage.innerHTML = `<section class="briefing">
      <div class="brief-head">
        <div><span class="kicker">Канбан-плакат · узкое горлышко</span><h2>Три цеха закрыты, четвёртый стоит</h2></div>
        <p>На доске четыре задачи. Три уже готовы, а четвёртая заблокирована. Свободные коллеги простаивают в резерве — перебросьте их к блокеру и разберите версии владельца.</p>
      </div>
      <div class="helps">${helps}</div>
      <div class="steps">
        <div class="step"><b>1</b><span>Перетащите свободного коллегу в цех 4 — или нажмите на коллегу, затем на цех.</span></div>
        <div class="step"><b>2</b><span>Каждый помощник у блокера открывает улику. В закрытых цехах 1–3 помощь простаивает.</span></div>
        <div class="step"><b>3</b><span>Кликните по ложной версии, которую опровергает улика. Останется одна причина — запустите конвейер.</span></div>
      </div>
      <div class="brief-foot">
        <p class="fine">У владельца четыре версии: три ложные и одна настоящая. Исключить версию можно только уликой из четвёртого цеха; попытка убрать настоящую причину — ошибка. Владелец объясняет тупик 15 секунд, таймер начинается после старта.</p>
        <div class="actions"><button class="btn btn-primary" type="button" data-action="start">Занять место у доски</button></div>
      </div>
    </section>`;
    updateHud();
    setHint('Брифинг без таймера. Нажмите «Занять место у доски», когда будете готовы.');
  }

  /* ---------- Старт смены ---------- */
  function stopOwnerTimer() {
    if (app.ownerTimer) { clearInterval(app.ownerTimer); app.ownerTimer = null; }
  }

  function startGame() {
    parent.postMessage('banquiz:game-started', '*');
    stopOwnerTimer();
    clearTimeout(app.resultTimer);
    removeGhost();
    app.phase = 'play';
    app.scenario = SCENARIOS[app.scenarios[app.scenarioPtr % app.scenarios.length]];
    app.scenarioPtr++;
    app.helperOrder = shuffle(HELPER_IDS);
    app.place = {};
    HELPER_IDS.forEach(id => { app.place[id] = 'pool'; });
    app.selected = null;
    app.excluded = new Set();
    app.errors = 0;
    app.launched = false; app.finished = false;
    app.versions = shuffle(app.scenario.versions.map(v => Object.assign({}, v)));
    app.startedAt = performance.now();
    app.elapsedAtLaunch = 0;
    app.ownerIdx = 0; app.ownerWarned = false; app.ownerDone = false;
    renderPlay();
    updateAll();
    updateOwner(0);
    startOwnerTimer();
    setHint('Перетащите свободных коллег в ЦЕХ 4 или выберите коллегу и нажмите на цех.');
    sfx('start');
    announce('Смена началась. Задача четвёртого цеха: ' + app.scenario.blocked);
  }

  function startOwnerTimer() {
    stopOwnerTimer();
    app.ownerTimer = setInterval(() => {
      if (app.phase !== 'play' || app.launched) return;
      const elapsed = (performance.now() - app.startedAt) / 1000;
      updateOwner(Math.min(15, elapsed));
      if (elapsed >= 15) stopOwnerTimer();
    }, 100);
  }

  function updateOwner(elapsed) {
    const left = Math.max(0, 15 - elapsed);
    const timer = document.getElementById('otimer');
    if (timer) {
      timer.textContent = left.toFixed(1) + ' с';
      timer.parentElement.classList.toggle('low', left <= 5);
    }
    const text = document.getElementById('ownertext');
    if (!text) return;
    if (app.launched) {
      text.innerHTML = `<em>Готово:</em> ${esc(app.scenario.correctText || '')}`;
      return;
    }
    if (left <= 0) {
      if (!app.ownerDone) { app.ownerDone = true; playSfx('owner-done.mp3'); }
      text.innerHTML = 'Объяснение закончено. Решайте, какие версии отсекают улики, и запускайте конвейер.';
      return;
    }
    if (left <= 5 && !app.ownerWarned) { app.ownerWarned = true; playSfx('owner-warn.mp3'); }
    const idx = Math.min(app.versions.length - 1, Math.floor(elapsed / 3.75));
    if (idx !== app.ownerIdx) { app.ownerIdx = idx; playSfx('version-next.mp3'); }
    const v = app.versions[idx];
    if (v) text.innerHTML = `<em>${app.scenario.owner} объясняет, версия ${idx + 1} из 4:</em> ${esc(v.text)}.`;
  }

  function renderPlay() {
    const sc = app.scenario;
    const burst = `<svg class="burst" viewBox="-100 -100 200 200" aria-hidden="true">${Array.from({ length: 26 }, (_, i) => `<path d="M0 0L-21 -96H21Z" fill="#efbb59" transform="rotate(${i * 360 / 26})"/>`).join('')}</svg>`;
    const doneShop = (n, task) => `<div class="shop done" data-wid="w${n}" tabindex="0" role="button" aria-label="Цех ${n}, ${task}, уже закрыт. Нажмите, чтобы перенести сюда выбранного коллегу.">
      <div class="shop-head"><span>Цех ${n}</span><span>готов</span></div>
      <div class="shop-body">${tickSVG}<span class="shop-task">${task}</span><span class="shop-note">закрыто</span></div>
      <div class="shop-slots" data-slots="w${n}"></div>
    </div>`;
    const versionsHtml = app.versions.map((v, i) => `<button type="button" class="vcard" data-vid="${v.id}" aria-pressed="false">
      <span class="vnum">${i + 1}</span>
      <span class="vtext">${esc(v.text)}</span>
      <span class="vtag" data-vtag>в работе</span>
    </button>`).join('');
    const cluesHtml = app.helperOrder.map(hid => `<div class="clue locked" data-clue="${hid}" style="--c:${HELPERS[hid].color}"></div>`).join('');
    const rollers = Array.from({ length: 6 }, () => '<span class="roller"></span>').join('');
    stage.innerHTML = `<section class="poster" id="poster">
      ${burst}
      <div class="ribbon"><span id="headline">Три готовы. Линия стоит!</span></div>
      <div class="toprow">
        <div class="pool" id="pool">
          <h3 class="sect">Свободные коллеги <small>перетащите к цеху или нажмите на коллегу, затем на цех</small></h3>
          <div class="chips" id="chips"></div>
        </div>
        <div class="ownerbox">
          <div class="owner-head"><span>Владелец цеха 4 · ${esc(sc.owner)}</span><span class="otimer">Объяснение: <b id="otimer">15.0 с</b></span></div>
          <p id="ownertext"></p>
        </div>
      </div>
      <div class="workshops" id="workshops">
        ${doneShop(1, 'Оплата')}
        ${doneShop(2, 'Поиск')}
        ${doneShop(3, 'Кабинет')}
        <div class="shop blocked" data-wid="w4" id="shop4" tabindex="0" role="button" aria-label="Цех 4, заблокирован: ${esc(sc.blocked)}. Нажмите, чтобы направить сюда выбранного коллегу.">
          <div class="shop-head"><span>Цех 4</span><span>блок</span></div>
          <div class="shop-body">
            <span class="block-stamp">БЛОК</span>
            ${gearSVG()}
            <div class="shop-text">
              <div class="shop-task">${esc(sc.blocked)}</div>
              <div class="shop-note">нужны свободные руки</div>
            </div>
          </div>
          <div class="shop-slots" data-slots="w4"></div>
        </div>
      </div>
      <div class="clues" id="clues">${cluesHtml}</div>
      <div class="versions-wrap">
        <h3 class="sect">Версии владельца <small>нажмите на ложную версию, которую опровергает улика</small></h3>
        <div class="versions" id="versions">${versionsHtml}</div>
      </div>
      <div class="conveyor-wrap">
        <div class="conveyor" id="conveyor" aria-hidden="true">${rollers}<span class="belt-mark">Цех 4 → готово</span></div>
        <div class="launch-row">
          <p class="statusline" id="statusline"></p>
          <button class="btn btn-launch" id="launch" type="button" data-action="launch" disabled>Запустить конвейер</button>
        </div>
      </div>
    </section>`;
  }

  /* ---------- Отрисовка состояния ---------- */
  function helperChip(hid, cls) {
    const h = HELPERS[hid];
    return `${avatar(hid)}<b>${h.name}</b>`;
  }

  function updateHelpers() {
    const pool = document.getElementById('chips');
    if (pool) {
      const ids = app.helperOrder.filter(id => app.place[id] === 'pool');
      if (!ids.length) {
        pool.innerHTML = '<span class="empty">Резерв пуст. Проверьте, все ли коллеги стоят у блокера, а не в закрытых цехах.</span>';
      } else {
        pool.innerHTML = ids.map(id => {
          const h = HELPERS[id];
          return `<button type="button" class="helper${app.selected === id ? ' selected' : ''}" data-helper="${id}" data-from="pool" style="--c:${h.color}" aria-pressed="${app.selected === id}">
            ${avatar(id)}<span><b>${h.name}</b><small>${h.focus}</small></span>
          </button>`;
        }).join('');
      }
    }
    for (const wid of ['w1', 'w2', 'w3', 'w4']) {
      const box = document.querySelector(`[data-slots="${wid}"]`);
      if (!box) continue;
      const ids = app.helperOrder.filter(id => app.place[id] === wid);
      if (!ids.length) {
        box.innerHTML = wid === 'w4' ? '<span class="slots-hint">Перетащите сюда свободных коллег</span>' : '';
        continue;
      }
      box.innerHTML = ids.map(id => {
        const h = HELPERS[id];
        const fixed = wid === 'w4';
        const cls = 'mini ' + (fixed ? 'fixed' : 'stuck') + (app.selected === id ? ' selected' : '');
        const title = fixed ? `${h.name} помогает в цехе 4` : `${h.name} простаивает в закрытом цехе — нажмите, чтобы вернуть в резерв`;
        return `<button type="button" class="${cls}" data-helper="${id}" data-from="${wid}" data-fixed="${fixed ? '1' : ''}" style="--c:${h.color}" title="${title}">
          ${avatar(id)}<span>${h.name}</span>
        </button>`;
      }).join('');
    }
  }

  function updateClues() {
    for (const hid of app.helperOrder) {
      const el = document.querySelector(`.clue[data-clue="${hid}"]`);
      if (!el) continue;
      const h = HELPERS[hid];
      const open = atBlocker(hid);
      el.classList.toggle('locked', !open);
      el.classList.toggle('open', open);
      if (open) {
        el.innerHTML = `<div class="clue-head"><span class="dot"></span>${h.name} <span>· ${h.focus}</span></div><p>${esc(app.scenario.clues[hid].text)}</p>`;
      } else {
        el.innerHTML = `<div class="clue-head"><span class="dot"></span>${h.name} <span>· ${h.focus}</span></div><p>Улика появится, когда ${h.name} начнёт помогать в цехе 4.</p>`;
      }
    }
  }

  function updateVersions() {
    const done = allExcluded();
    for (const v of app.versions) {
      const card = document.querySelector(`.vcard[data-vid="${v.id}"]`);
      if (!card) continue;
      const out = app.excluded.has(v.id);
      const truth = done && v.id === app.scenario.correct;
      card.classList.toggle('excluded', out);
      card.classList.toggle('truth', truth);
      card.setAttribute('aria-pressed', out ? 'true' : 'false');
      const tag = card.querySelector('[data-vtag]');
      if (tag) tag.textContent = out ? '' : truth ? 'причина найдена' : 'в работе';
    }
  }

  function updateStatusline() {
    const line = document.getElementById('statusline');
    const launch = document.getElementById('launch');
    const head = document.getElementById('headline');
    const n = blockerCount();
    if (head) head.textContent = app.launched ? 'Все вместе — линия идёт!' : 'Три готовы. Линия стоит!';
    if (line) {
      if (app.launched) line.textContent = 'Линия пошла! Четвёртый цех разблокирован, поток снова движется.';
      else if (allExcluded()) line.textContent = `Все три ложные версии отсечены. Причина: «${app.scenario.versions.find(v => v.id === app.scenario.correct).text}». Запускайте конвейер.`;
      else line.textContent = `У блокера ${n} из 3 помощников · исключено ${app.excluded.size} из 3 ложных версий.`;
    }
    if (launch) launch.disabled = app.launched || !allExcluded();
  }

  function updateAll() {
    updateHelpers();
    updateClues();
    updateVersions();
    updateHud();
    updateStatusline();
  }

  /* ---------- Действия с помощниками ---------- */
  function flashCard(vid, cls) {
    const card = document.querySelector(`.vcard[data-vid="${vid}"]`);
    if (!card) return;
    card.classList.remove('shake', 'badflash', 'warnflash');
    void card.offsetWidth;
    card.classList.add('shake', cls);
    setTimeout(() => card.classList.remove('shake', 'badflash', 'warnflash'), 460);
  }

  function assignHelper(hid, wid) {
    if (app.phase !== 'play' || app.finished || app.launched) return;
    const from = app.place[hid];
    if (from === wid) { playSfx('helper-back.mp3'); app.selected = null; updateHelpers(); return; }
    if (from === 'w4') return;
    const h = HELPERS[hid];
    app.selected = null;
    if (wid === 'pool') {
      app.place[hid] = 'pool';
      sfx('detach');
      setHint(`${h.name} вернулся(лась) в резерв.`);
    } else if (wid === 'w4') {
      app.place[hid] = 'w4';
      sfx('collect');
      setHint(`Улика ${h.name}: ${app.scenario.clues[hid].text}`);
      announce(`${h.name} в цехе 4. Улика: ${app.scenario.clues[hid].text}`);
      if (blockerCount() === 3) {
        sfx('ready');
        setHint('Все три улики открыты. Нажмите на версию, которую опровергает улика, чтобы исключить её.');
      }
    } else {
      app.place[hid] = wid;
      sfx('neutral');
      const n = wid.slice(1);
      setHint(`Цех ${n} уже закрыт: ${h.name} там простаивает. Перенесите коллегу к блокеру в цех 4.`);
      announce(`${h.name} в закрытом цехе ${n}. Помощь простаивает.`);
    }
    updateAll();
  }

  function onShopClick(wid) {
    if (app.phase !== 'play' || app.finished || app.launched) return;
    if (!app.selected) {
      playSfx('helper-needed.mp3');
      setHint('Сначала выберите свободного коллегу или перетащите его к цеху.');
      return;
    }
    ensureAudio();
    assignHelper(app.selected, wid);
  }

  function onVersionClick(vid) {
    if (app.phase !== 'play' || app.finished || app.launched) return;
    const v = app.versions.find(x => x.id === vid);
    if (!v) return;
    const sc = app.scenario;
    ensureAudio();
    if (app.excluded.has(vid)) {
      app.excluded.delete(vid);
      sfx('detach');
      setHint(`Версия «${v.text}» возвращена в работу.`);
      updateAll();
      return;
    }
    if (vid === sc.correct) {
      app.errors++;
      sfx('err');
      setHint(`Улики не опровергают версию «${v.text}» — она остаётся в работе.`);
      announce('Эту версию улики не опровергают. Ошибка.');
      updateAll();
      flashCard(vid, 'badflash');
      return;
    }
    const helperId = HELPER_IDS.find(h => sc.clues[h].refutes === vid);
    if (helperId && atBlocker(helperId)) {
      app.excluded.add(vid);
      sfx('collect');
      setHint(`Версия исключена. Улика ${HELPERS[helperId].name}: ${sc.clues[helperId].text}`);
      announce(`Версия исключена уликой ${HELPERS[helperId].name}.`);
      if (allExcluded()) {
        sfx('ready');
        setHint('Все три ложные версии отсечены. Осталась одна причина — запускайте конвейер.');
      }
      updateAll();
    } else {
      sfx('neutral');
      const h = helperId ? HELPERS[helperId].name : '';
      setHint(`Эту версию пока нечем опровергнуть: нужна улика помощника в цехе 4${h ? ' (' + h + ')' : ''}.`);
      announce('Пока нет улики, которая опровергает эту версию.');
      flashCard(vid, 'warnflash');
    }
  }

  /* ---------- Перетаскивание ---------- */
  function removeGhost() {
    if (app.ghost) { app.ghost.remove(); app.ghost = null; }
    document.querySelectorAll('.helper.dragging').forEach(el => el.classList.remove('dragging'));
    document.querySelectorAll('.shop.drop, .shop.wrongdrop').forEach(el => el.classList.remove('drop', 'wrongdrop'));
  }

  function onStagePointerDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    if (app.phase !== 'play' || app.finished || app.launched) return;
    const el = e.target.closest && e.target.closest('[data-helper]');
    if (!el) return;
    if (el.dataset.fixed === '1') return;
    app.drag = { hid: el.dataset.helper, el, startX: e.clientX, startY: e.clientY, active: false, target: null };
    window.addEventListener('pointermove', onDragMove, { passive: false });
    window.addEventListener('pointerup', onDragEnd);
    window.addEventListener('pointercancel', onDragEnd);
  }

  function onDragMove(e) {
    const d = app.drag;
    if (!d) return;
    if (!d.active) {
      const dist = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
      if (dist < 7) return;
      d.active = true;
      playSfx('helper-lift.mp3');
      d.el.classList.add('dragging');
      const h = HELPERS[d.hid];
      const ghost = document.createElement('div');
      ghost.className = 'ghost';
      ghost.innerHTML = `${avatar(d.hid)}<b>${h.name}</b>`;
      document.body.appendChild(ghost);
      app.ghost = ghost;
    }
    e.preventDefault();
    if (app.ghost) {
      app.ghost.style.left = e.clientX + 'px';
      app.ghost.style.top = e.clientY + 'px';
    }
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const shop = under && under.closest ? under.closest('.shop') : null;
    const wid = shop ? shop.dataset.wid : null;
    d.target = wid;
    document.querySelectorAll('.shop.drop, .shop.wrongdrop').forEach(el => {
      if (el.dataset.wid !== wid || wid === 'w4') el.classList.remove('drop', 'wrongdrop');
    });
    if (wid === 'w4') {
      shop.classList.add('drop'); shop.classList.remove('wrongdrop');
    } else if (shop) {
      shop.classList.add('wrongdrop'); shop.classList.remove('drop');
    }
  }

  function onDragEnd() {
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragEnd);
    window.removeEventListener('pointercancel', onDragEnd);
    const d = app.drag;
    app.drag = null;
    removeGhost();
    if (!d) return;
    if (!d.active) return; // обычный клик обработает click
    app.suppressClick = true;
    setTimeout(() => { app.suppressClick = false; }, 90);
    if (d.target) {
      if (d.target === 'w4' || (d.target === 'w1' || d.target === 'w2' || d.target === 'w3')) {
        assignHelper(d.hid, d.target);
      }
    } else {
      playSfx('helper-back.mp3');
      setHint(`${HELPERS[d.hid].name} остался(лась) на месте: отпустите его над цехом.`);
    }
  }

  /* ---------- Запуск конвейера и итог ---------- */
  function launch() {
    if (app.phase !== 'play' || app.finished || app.launched || !allExcluded()) return;
    ensureAudio();
    app.launched = true;
    parent.postMessage('banquiz:game-completed', '*');
    stopOwnerTimer();
    app.elapsedAtLaunch = (performance.now() - app.startedAt) / 1000;
    sfx('win');
    const poster = document.getElementById('poster');
    if (poster) poster.classList.add('run');
    const shop4 = document.getElementById('shop4');
    if (shop4) shop4.classList.add('cleared');
    app.selected = null;
    updateAll();
    // Владелец называет причину в облачке.
    const text = document.getElementById('ownertext');
    const correct = app.scenario.versions.find(v => v.id === app.scenario.correct);
    if (text && correct) text.innerHTML = `<em>Причина найдена:</em> ${esc(correct.text)}. Конвейер пошёл!`;
    setHint('Конвейер пошёл! Четвёртый цех разблокирован, три готовых цеха снова в потоке.');
    announce('Конвейер пошёл. Все вместе линия идёт.');
    app.resultTimer = setTimeout(showResult, 1450);
  }

  function showResult() {
    if (app.phase !== 'play' || app.finished) return;
    app.finished = true;
    const sc = app.scenario;
    const correct = sc.versions.find(v => v.id === sc.correct);
    const elapsed = app.elapsedAtLaunch;
    const inTime = elapsed <= 15;
    const clues = HELPER_IDS.map(h => `${HELPERS[h].name} — ${sc.clues[h].text}`).join(' ');
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.innerHTML = `<div class="result ok" role="dialog" aria-modal="true" aria-label="Линия пошла">
      <div><span class="kicker">Смена закрыта · ${esc(sc.topic)}</span><h2>Линия пошла!</h2></div>
      <div class="res-stats">
        <div class="res-stat"><b>3 / 3</b><span>У блокера</span></div>
        <div class="res-stat"><b>3 / 4</b><span>Версий отсечено</span></div>
        <div class="res-stat"><b>${app.errors}</b><span>Ошибок</span></div>
        <div class="res-stat"><b>${elapsed.toFixed(1)} с</b><span>До запуска</span></div>
      </div>
      <p class="res-summary"><b>Причина:</b> ${esc(correct.text)}.<br><b>Улики:</b> ${esc(clues)}</p>
      <p class="fine">${inTime ? 'Владелец уложился в 15 секунд объяснения, решение пришло следом.' : 'Владелец объяснял тупик 15 секунд, решение пришло позже — это нормально.'}</p>
      <p class="lesson"><b>Вывод.</b> Команда побеждает не тогда, когда трое сделали своё, а когда все вместе пробили главный блокер.</p>
      <div class="actions">
        <button class="btn btn-primary" type="button" data-action="restart">Новая смена</button>
        <button class="btn btn-ghost" type="button" data-action="briefing">К правилам</button>
      </div>
    </div>`;
    stage.appendChild(overlay);
    const primary = overlay.querySelector('.btn-primary');
    if (primary) primary.focus({ preventScroll: true });
  }

  /* ---------- События ---------- */
  function handleAction(action) {
    if (action === 'start') { ensureAudio(); startGame(); }
    else if (action === 'restart') { ensureAudio(); startGame(); }
    else if (action === 'briefing') { playSfx('briefing.mp3'); renderBriefing(); }
    else if (action === 'launch') { launch(); }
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
    if (app.phase !== 'play' || app.launched) return;
    const helperEl = e.target.closest('[data-helper]');
    if (helperEl) {
      const hid = helperEl.dataset.helper;
      const from = app.place[hid];
      if (from === 'w4') return;
      ensureAudio();
      if (from === 'pool') {
        app.selected = app.selected === hid ? null : hid;
        sfx(app.selected ? 'select' : 'detach');
        setHint(app.selected
          ? `${HELPERS[hid].name} выбран(а). Нажмите на цех: нужен цех 4 — заблокированный.`
          : 'Выбор снят.');
        updateHelpers();
      } else {
        assignHelper(hid, 'pool');
      }
      return;
    }
    const shop = e.target.closest('.shop');
    if (shop) { ensureAudio(); onShopClick(shop.dataset.wid); return; }
    const vcard = e.target.closest('.vcard');
    if (vcard) { onVersionClick(vcard.dataset.vid); return; }
  });

  stage.addEventListener('pointerdown', onStagePointerDown);

  stage.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const shop = e.target.closest && e.target.closest('.shop');
    if (!shop || e.target.closest('[data-helper]') || e.target.closest('.vcard')) return;
    e.preventDefault();
    ensureAudio();
    onShopClick(shop.dataset.wid);
  });

  soundBtn.addEventListener('click', () => {
    app.sound = !app.sound;
    soundBtn.setAttribute('aria-pressed', String(app.sound));
    soundBtn.textContent = app.sound ? 'Звук: вкл' : 'Звук: выкл';
    if (app.sound) { ensureAudio(); sfx('select'); }
  });

  renderBriefing();
})();
