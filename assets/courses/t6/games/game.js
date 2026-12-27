(() => {
  'use strict';

  const DEPTS = ['product', 'dev', 'support'];

  const SCENARIOS = [
    {
      id: 'unsafe', title: 'Хроника релиза · запись 1',
      towers: {
        product: {
          name: 'Продукт', flag: '#942f1d', sub: 'хочет включить всем',
          messages: [
            { id: 'p1', fact: true, text: 'Хотим включить новую оплату в один клик для всех клиентов уже в пятницу.', short: 'Хотят включить оплату в один клик для всех клиентов.' },
            { id: 'p2', fact: false, text: 'Маркетинг уже готовит анонс для всех — ждём только отмашку.', noise: 'Это шум: анонс не отвечает на вопрос, кому функция действительно доступна.' },
            { id: 'p3', fact: false, text: 'Конкуренты тоже обещают оплату в один клик — надо спешить.', noise: 'Это мнение о рынке, а не факт о готовности выпуска.' },
          ],
        },
        dev: {
          name: 'Разработка', flag: '#ba8732', sub: 'условия работы',
          messages: [
            { id: 'd1', fact: true, text: 'Новая оплата работает только на версии приложения 5 и выше.', short: 'Оплата работает только с версии приложения 5.' },
            { id: 'd2', fact: false, text: 'Рефакторинг модуля оплаты занял три спринта.', noise: 'Это шум: сроки разработки не говорят, у кого функция заработает.' },
            { id: 'd3', fact: false, text: 'На тестовом стенде новый экран оплаты прошёл проверку.', noise: 'Это шум: тестовый стенд не показывает, какие версии у клиентов.' },
          ],
        },
        support: {
          name: 'Поддержка', flag: '#57895d', sub: 'что видят у клиентов',
          messages: [
            { id: 's1', fact: true, text: 'По нашим данным, 12% активных клиентов ещё на версии 4.', short: '12% активных клиентов ещё на версии 4.' },
            { id: 's2', fact: false, text: 'Большинство обращений за неделю — вопросы по доставке.', noise: 'Это шум: доставка не связана с выпуском оплаты.' },
            { id: 's3', fact: false, text: 'Мы уже подготовили шаблон ответа для клиентов.', noise: 'Это шум: шаблон ответа не говорит, сколько клиентов затронуто.' },
          ],
        },
      },
      conclusion: 'Продукт хочет включить оплату всем, но она работает только с версии 5, а 12% активных клиентов ещё на версии 4. Общий выпуск затронет тех, у кого оплата не заработает.',
      decisionPrompt: 'Что делать с общим выпуском в пятницу?',
      actions: [
        { id: 'stop', kind: 'good', text: 'Остановить общий выпуск и рассказать команде о трёх фактах' },
        { id: 'release', kind: 'bad', text: 'Запустить выпуск для всех, как планировал продукт', ending: 'release',
          consequence: '12% активных клиентов на версии 4 получат ошибку оплаты в один клик. Поддержка захлебнётся обращениями.' },
        { id: 'pass', kind: 'bad', text: 'Передать решение продукту — пусть решает сам', ending: 'pass',
          consequence: 'Продукт не видит переписок разработки и поддержки: без общей карты он запустит выпуск для всех.' },
      ],
      groupPrompt: 'Кого затронет сбой, если выпустить сейчас? Укажите затронутую группу:',
      groups: [
        { id: 'g1', good: true, text: 'Клиенты на версии 4' },
        { id: 'g2', text: 'Все клиенты без исключения' },
        { id: 'g3', text: 'Только новые клиенты' },
      ],
      groupWrong: 'Сбой затронет не всех и не только новых, а часть клиентов на версии 4 — это 12% активных аккаунтов.',
      goodTitle: 'Выпуск остановлен вовремя',
      goodSummary: 'Три факта сошлись: продукт хотел включить оплату всем, разработка поддерживает её только с версии 5, а 12% активных клиентов ещё на версии 4. Вы остановили общий выпуск и назвали затронутую группу — клиенты на версии 4.',
      badSummaries: {
        release: 'Общий выпуск ушёл клиентам на версии 4: часть платежей не прошла, хотя факты на карте говорили об этом заранее.',
        pass: 'Решение осталось разбитым по отделам: продукт запустил выпуск вслепую, не увидев фактов разработки и поддержки.',
      },
    },
    {
      id: 'safe', title: 'Хроника релиза · запись 2',
      towers: {
        product: {
          name: 'Продукт', flag: '#942f1d', sub: 'хочет включить всем',
          messages: [
            { id: 'p1', fact: true, text: 'Хотим включить новую оплату в один клик для всех клиентов уже в пятницу.', short: 'Хотят включить оплату в один клик для всех клиентов.' },
            { id: 'p2', fact: false, text: 'Маркетинг уже готовит анонс для всех — ждём только отмашку.', noise: 'Это шум: анонс не отвечает на вопрос, кому функция действительно доступна.' },
            { id: 'p3', fact: false, text: 'Партнёры просят показать новую оплату на демо в четверг.', noise: 'Это шум: просьба партнёров не говорит о готовности клиентов.' },
          ],
        },
        dev: {
          name: 'Разработка', flag: '#ba8732', sub: 'условия работы',
          messages: [
            { id: 'd1', fact: true, text: 'Новая оплата работает на версии приложения 5 и выше.', short: 'Оплата работает на версии приложения 5 и выше.' },
            { id: 'd2', fact: false, text: 'Мы добавили логирование ошибок оплаты.', noise: 'Это шум: логирование помогает ловить ошибки, но не говорит, у кого какая версия.' },
            { id: 'd3', fact: false, text: 'Сборка проходит без ошибок на тестовом стенде.', noise: 'Это шум: сборка на стенде не показывает, обновились ли клиенты.' },
          ],
        },
        support: {
          name: 'Поддержка', flag: '#57895d', sub: 'что видят у клиентов',
          messages: [
            { id: 's1', fact: true, text: 'Мы сверили базу: все активные клиенты уже обновились до версии 5 — на версии 4 активных аккаунтов нет.', short: 'Все активные клиенты уже обновились до версии 5.' },
            { id: 's2', fact: false, text: 'За прошлый месяц мы закрыли 240 обращений.', noise: 'Это шум: число обращений не связано с версиями клиентов.' },
            { id: 's3', fact: false, text: 'Корпоративные клиенты просят счёт с новой формулировкой.', noise: 'Это шум: формулировка в счёте не влияет на работу оплаты.' },
          ],
        },
      },
      conclusion: 'Оплата работает с версии 5, а все активные клиенты уже обновились до версии 5. Общий выпуск безопасен.',
      decisionPrompt: 'Что делать с общим выпуском в пятницу?',
      actions: [
        { id: 'release', kind: 'good', text: 'Запустить общий выпуск в пятницу' },
        { id: 'stop', kind: 'bad', text: 'Остановить выпуск: на всякий случай, вдруг у кого-то версия 4', ending: 'stop',
          consequence: 'Автоматический запрет — ошибка: поддержка подтвердила, что активных клиентов на версии 4 не осталось. Вы задержали безопасный выпуск.' },
        { id: 'pass', kind: 'bad', text: 'Передать решение продукту — пусть решает сам', ending: 'pass',
          consequence: 'Вывод был общим, а решение снова потерялось между отделами: карта выпуска так и осталась без ответа.' },
      ],
      groupPrompt: 'Кого охватит безопасный выпуск? Подтвердите группу:',
      groups: [
        { id: 'g1', good: true, text: 'Все активные клиенты — они уже на версии 5' },
        { id: 'g2', text: 'Только клиенты на версии 4' },
        { id: 'g3', text: 'Только корпоративные аккаунты' },
      ],
      groupWrong: 'В этот раз на версии 4 активных клиентов не осталось: выпуск безопасен для всех активных клиентов.',
      goodTitle: 'Выпуск можно запускать',
      goodSummary: 'Все три факта сошлись: оплата работает с версии 5, а все активные клиенты уже обновились до версии 5. Общий выпуск безопасен — вы не стали запрещать его автоматически.',
      badSummaries: {
        stop: 'Вы остановили выпуск, хотя все активные клиенты уже на версии 5 — автоматический запрет оказался ошибкой.',
        pass: 'Вывод был общим, а решение снова потерялось между отделами: продукт принял его вслепую.',
      },
    },
  ];

  const stage = document.getElementById('stage');
  const hintbar = document.getElementById('hintbar');
  const sr = document.getElementById('sr');
  const soundBtn = document.getElementById('sound');

  const app = {
    phase: 'briefing', sound: true, scenarioOrder: [], scenarioPtr: 0, scenario: null,
    towerMessages: {}, extracted: {}, found: {}, noisePicked: new Set(), notes: {},
    linked: false, stage: 'collect', pending: null, badOpt: null, attemptedBad: false,
    lastBadEnding: null, mistakes: 0, actions: [], groups: [], note: null,
    finalKind: null, overlayShown: false, resultTimer: null,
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

  function cornerSVG(cls) {
    return `<svg class="corner ${cls}" viewBox="0 0 70 70" aria-hidden="true">
      <path d="M0 63Q0 22 22 22Q39 22 30 35Q23 40 22 31M0 0Q35 8 65 0M0 0Q8 35 0 65M0 0Q17 15 43 12Q18 25 0 0Z" fill="none" stroke="#ba8732" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="12" cy="12" r="4" fill="#ba8732"/>
    </svg>`;
  }
  const corners = () => ['tl', 'tr', 'bl', 'br'].map(cornerSVG).join('');

  function towerSVG(color) {
    return `<svg class="tower-svg" viewBox="-76 -72 152 120" aria-hidden="true">
      <path d="M-66 40V6A66 66 0 0 1 66 6V40Z" fill="#254f67" stroke="#ba8732" stroke-width="4"/>
      <path d="M-63 26L-40 2L-22 18L12-12L46 10L63 0V40H-63Z" fill="#8e925d" stroke="#ba8732" stroke-width="1"/>
      <path d="M-23 40V-16H23V40Z" fill="#faebc9" stroke="#59331e" stroke-width="2"/>
      <path d="M-22 -6H22M-22 8H22M-22 22H22" stroke="#ba8732" stroke-width="1" fill="none"/>
      <path d="M-9 40V22a9 9 0 0 1 18 0v18Z" fill="#483225" stroke="#59331e" stroke-width="2"/>
      <path d="M0 -38V-62L29 -55L0 -46" fill="${color}" stroke="#59331e" stroke-width="1.5" stroke-linejoin="round"/>
      <circle cx="0" cy="-38" r="3" fill="#f8c259" stroke="#59331e" stroke-width="1"/>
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
    if (name === 'page') { tone(196, 0.1, 'triangle', 0.035); tone(262, 0.1, 'triangle', 0.028, 0.08); }
    if (name === 'select') tone(520, 0.05, 'triangle', 0.028);
    if (name === 'collect') { tone(587, 0.09, 'sine', 0.035); tone(880, 0.12, 'sine', 0.032, 0.08); }
    if (name === 'err') { tone(190, 0.14, 'sawtooth', 0.032); tone(135, 0.17, 'sawtooth', 0.026, 0.08); }
    if (name === 'ready') [523, 659, 784].forEach((f, i) => tone(f, 0.12, 'sine', 0.035, i * 0.08));
    if (name === 'win') [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.17, 'sine', 0.04, i * 0.09));
    if (name === 'late') { tone(330, 0.17, 'triangle', 0.036); tone(247, 0.23, 'triangle', 0.036, 0.14); }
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

  /* ---------- Брифинг ---------- */
  function renderBriefing() {
    clearTimeout(app.resultTimer);
    if (!app.scenarioOrder.length) app.scenarioOrder = shuffle([0, 1]);
    app.phase = 'briefing'; app.scenario = null; app.overlayShown = false;
    stage.innerHTML = `<section class="chronicle briefing">
      ${corners()}
      <div class="chron-head">
        <div><span class="kicker">Общий контекст · три отдела</span><h2>Три башни</h2></div>
        <p>В рукописной хронике стоят три башни: Продукт, Разработка и Поддержка. Внутри каждой — короткая переписка отдела. Найдите по одному уникальному факту, соедините их на карте выпуска и обоснуйте решение.</p>
      </div>
      <div class="briefing-grid">
        <div class="bcard"><b>1 · Найти факт</b><span>Нажмите на письмо, которое содержит уникальный факт для карты выпуска. Остальные письма — шум: они не отвечают на вопрос о готовности выпуска.</span></div>
        <div class="bcard"><b>2 · Соединить</b><span>Когда все три факта окажутся на карте, нажмите «Соединить факты». Любые два факта оставляют место для догадки.</span></div>
        <div class="bcard"><b>3 · Обосновать</b><span>Выберите решение о выпуске и назовите группу, которую оно затронет. Иногда выпуск опасен, а иногда — полностью безопасен.</span></div>
      </div>
      <ul class="brief-list">
        <li>Один отдел — один уникальный факт на карте.</li>
        <li>В разных партиях условия меняются: где-то часть клиентов на старой версии, а где-то все уже обновились.</li>
        <li>Ошибочное решение покажет последствие, его можно пересмотреть.</li>
        <li>Таймера нет: важнее общая картина, собранная из трёх источников.</li>
      </ul>
      <div class="brief-foot">
        <p>Управление: клик или касание по письму и по варианту решения. Звук отключается кнопкой вверху.</p>
        <div class="actions"><button class="btn btn-primary" type="button" data-action="start">Открыть хронику</button></div>
      </div>
    </section>`;
    setHint('Брифинг без таймера. Нажмите «Открыть хронику», когда будете готовы.');
  }

  /* ---------- Старт партии ---------- */
  function startScenario() {
    parent.postMessage('banquiz:game-started', '*');
    clearTimeout(app.resultTimer);
    const ov = stage.querySelector('.overlay'); if (ov) ov.remove();
    app.scenario = SCENARIOS[app.scenarioOrder[app.scenarioPtr % app.scenarioOrder.length]];
    app.scenarioPtr++;
    const sc = app.scenario;
    app.towerMessages = {};
    DEPTS.forEach(d => { app.towerMessages[d] = shuffle(sc.towers[d].messages); });
    app.extracted = { product: false, dev: false, support: false };
    app.found = { product: null, dev: null, support: null };
    app.noisePicked = new Set();
    app.notes = { product: null, dev: null, support: null };
    app.linked = false; app.stage = 'collect'; app.pending = null; app.badOpt = null;
    app.attemptedBad = false; app.lastBadEnding = null; app.mistakes = 0; app.note = null;
    app.finalKind = null; app.overlayShown = false;
    app.actions = shuffle(sc.actions);
    app.groups = shuffle(sc.groups);
    app.phase = 'play';
    renderBoard();
    updateTowers();
    updateMap();
    renderDecision();
    setHint('Найдите по одному уникальному факту в каждой башне: нажмите на подходящее письмо.');
    announce('Хроника открыта. Три башни: продукт, разработка, поддержка.');
    sfx('page');
  }

  function renderBoard() {
    stage.innerHTML = `<section class="chronicle" id="chronicle">
      ${corners()}
      <div class="chron-head">
        <div><span class="kicker">Общий контекст · три отдела</span><h2>Три башни</h2></div>
        <p>В каждой башне — переписка отдела. Найдите по одному уникальному факту, соедините их на карте выпуска и обоснуйте решение.</p>
      </div>
      <div class="towers" id="towers">
        ${DEPTS.map(dept => {
          const t = app.scenario.towers[dept];
          const letters = app.towerMessages[dept].map(m => `<button type="button" class="letter" data-dept="${dept}" data-mid="${m.id}">
              <span class="ldot" aria-hidden="true"></span><span class="ltx">${esc(m.text)}</span>
            </button>`).join('');
          return `<article class="tower" data-dept="${dept}">
            <div class="tower-chead">${towerSVG(t.flag)}<div><h3 class="tower-name">${esc(t.name)}</h3><span class="tower-sub">${esc(t.sub)}</span></div></div>
            <div class="letters">${letters}</div>
            <p class="tower-note" data-tnote="${dept}" role="status"></p>
          </article>`;
        }).join('')}
      </div>
      <div class="map" id="map">
        <div class="map-head"><b>Карта выпуска</b><span id="mapstatus">Фактов найдено: 0 из 3</span></div>
        <div class="map-nodes">
          ${DEPTS.map(dept => `<div class="node" data-node="${dept}">
            <span class="nk">${esc(app.scenario.towers[dept].name)}</span>
            <p data-ntext>Факт ещё не найден</p>
          </div>`).join('')}
          <i class="map-link l1" aria-hidden="true"></i><i class="map-link l2" aria-hidden="true"></i>
        </div>
        <div class="map-conclusion" id="conclusion" hidden></div>
        <div class="map-action">
          <button class="btn btn-primary" type="button" id="linkbtn" data-action="link" disabled>Соединить факты</button>
          <p class="map-hint" id="maphint">Нужно по одному факту из каждой башни.</p>
        </div>
      </div>
      <div class="decision" id="decision"></div>
    </section>`;
  }

  /* ---------- Обновление состояния ---------- */
  function foundCount() { return DEPTS.filter(d => app.extracted[d]).length; }

  function updateTowers() {
    DEPTS.forEach(dept => {
      const tower = document.querySelector(`.tower[data-dept="${dept}"]`);
      if (!tower) return;
      tower.classList.toggle('found', !!app.extracted[dept]);
      app.towerMessages[dept].forEach(m => {
        const el = tower.querySelector(`.letter[data-mid="${m.id}"]`);
        if (!el) return;
        const isFact = app.found[dept] === m.id;
        const isNoise = app.noisePicked.has(m.id);
        el.classList.toggle('fact', isFact);
        el.classList.toggle('noise', isNoise);
        el.classList.toggle('locked', !!app.extracted[dept] && !isFact);
        el.disabled = isFact || isNoise || !!app.extracted[dept];
        el.setAttribute('aria-pressed', isFact ? 'true' : 'false');
      });
      const note = tower.querySelector(`[data-tnote="${dept}"]`);
      const info = app.notes[dept];
      if (note) {
        note.className = 'tower-note' + (info ? ' ' + info.kind : '');
        note.textContent = info ? info.text : (app.extracted[dept] ? 'Факт взят на карту выпуска.' : 'Одно письмо здесь — уникальный факт, остальные — шум.');
      }
    });
  }

  function updateMap() {
    const sc = app.scenario;
    DEPTS.forEach(dept => {
      const node = document.querySelector(`.node[data-node="${dept}"]`);
      if (!node) return;
      const filled = !!app.extracted[dept];
      node.classList.toggle('filled', filled);
      const txt = node.querySelector('[data-ntext]');
      if (filled) {
        const msg = sc.towers[dept].messages.find(m => m.id === app.found[dept]);
        txt.textContent = msg ? msg.short : '';
      } else {
        txt.textContent = 'Факт ещё не найден';
      }
    });
    const n = foundCount();
    const map = document.getElementById('map');
    if (map) map.classList.toggle('linked', app.linked);
    const status = document.getElementById('mapstatus');
    if (status) status.textContent = `Фактов найдено: ${n} из 3`;
    const linkBtn = document.getElementById('linkbtn');
    if (linkBtn) {
      linkBtn.disabled = !(n === 3 && !app.linked && app.stage === 'collect');
      linkBtn.textContent = app.linked ? 'Факты соединены ✓' : 'Соединить факты';
    }
    const hintEl = document.getElementById('maphint');
    if (hintEl) {
      hintEl.textContent = app.linked
        ? 'Общая картина собрана из трёх источников.'
        : n === 3 ? 'Все три факта на карте — соедините их.' : 'Нужно по одному факту из каждой башни.';
    }
    const conclusion = document.getElementById('conclusion');
    if (conclusion) {
      conclusion.hidden = !app.linked;
      conclusion.innerHTML = app.linked ? `<b>Общая картина:</b> ${esc(sc.conclusion)}` : '';
    }
  }

  function renderDecision() {
    const box = document.getElementById('decision');
    if (!box) return;
    const sc = app.scenario;
    const noteHTML = app.note
      ? `<p class="dec-note ${app.note.kind === 'ok' ? '' : 'bad'}">${esc(app.note.text)}</p>` : '';
    if (app.stage === 'collect') {
      box.innerHTML = '<p class="dec-hint">Карта выпуска заполнится, когда в каждой башне найдётся по одному уникальному факту. Затем соедините факты и примите решение.</p>';
      return;
    }
    if (app.stage === 'decide') {
      box.innerHTML = `<div class="dec-card">
        <span class="dec-kicker">Обоснуйте решение</span>
        <h3>${esc(sc.decisionPrompt)}</h3>
        <div class="dec-opts">
          ${app.actions.map((a, i) => `<button type="button" class="decopt" data-action="choose-action" data-oid="${a.id}">
            <span class="ck">${String.fromCharCode(65 + i)}</span><span>${esc(a.text)}</span>
          </button>`).join('')}
        </div>
        ${noteHTML}
      </div>`;
      return;
    }
    if (app.stage === 'group') {
      box.innerHTML = `<div class="dec-card">
        <span class="dec-kicker">Назовите затронутую группу</span>
        <h3>${esc(sc.groupPrompt)}</h3>
        <div class="gopts">
          ${app.groups.map(g => `<button type="button" class="gopt" data-action="choose-group" data-gid="${g.id}">
            <span class="gdot" aria-hidden="true"></span><span>${esc(g.text)}</span>
          </button>`).join('')}
        </div>
        ${noteHTML}
      </div>`;
      return;
    }
    if (app.stage === 'consequence') {
      box.innerHTML = `<div class="dec-card">
        <div class="consequence"><b>Последствие ошибочного решения</b><p>${esc(app.badOpt ? app.badOpt.consequence : '')}</p></div>
        <div class="actions">
          <button class="btn btn-primary" type="button" data-action="retry-decision">Вернуться к карте и пересмотреть</button>
          <button class="btn btn-ghost" type="button" data-action="finish-bad">Принять последствия</button>
        </div>
      </div>`;
      return;
    }
    box.innerHTML = '<p class="dec-hint">Партия завершена — итоги на свитке.</p>';
  }

  /* ---------- Действия ---------- */
  function pickLetter(dept, mid) {
    if (app.phase !== 'play' || app.stage !== 'collect' || app.linked) return;
    if (!DEPTS.includes(dept) || app.extracted[dept] || app.noisePicked.has(mid)) return;
    const msg = app.towerMessages[dept].find(m => m.id === mid);
    if (!msg) return;
    ensureAudio();
    const towerName = app.scenario.towers[dept].name;
    if (msg.fact) {
      app.extracted[dept] = true;
      app.found[dept] = mid;
      app.notes[dept] = { kind: 'ok', text: 'Факт взят на карту выпуска.' };
      sfx('collect');
      updateTowers();
      updateMap();
      const n = foundCount();
      if (n === 3) {
        sfx('ready');
        setHint('Все три факта на карте. Соедините их, чтобы увидеть общую картину.');
        announce('Все три факта найдены. Соедините их.');
      } else {
        setHint(`Факт отдела «${towerName}» на карте. Ищите уникальный факт в следующей башне.`);
        announce(`Факт отдела ${towerName} на карте.`);
      }
    } else {
      app.mistakes++;
      app.noisePicked.add(mid);
      app.notes[dept] = { kind: 'bad', text: msg.noise };
      sfx('err');
      updateTowers();
      setHint(msg.noise);
      announce(msg.noise);
    }
  }

  function linkFacts() {
    if (app.phase !== 'play' || app.stage !== 'collect' || app.linked || foundCount() < 3) return;
    ensureAudio();
    app.linked = true;
    app.stage = 'decide';
    sfx('ready');
    updateMap();
    renderDecision();
    setHint('Факты соединены. Выберите решение о выпуске и обоснуйте его.');
    announce('Факты соединены. Примите решение о выпуске.');
    const decision = document.getElementById('decision');
    if (decision && decision.scrollIntoView) decision.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function chooseAction(oid) {
    if (app.phase !== 'play' || app.stage !== 'decide') return;
    const opt = app.actions.find(a => a.id === oid);
    if (!opt) return;
    ensureAudio();
    if (opt.kind === 'good') {
      app.pending = opt;
      app.stage = 'group';
      app.note = null;
      sfx('select');
      setHint('Назовите группу, которую затронет решение, — это обоснование выпуска.');
      announce('Решение выбрано. Укажите затронутую группу.');
      renderDecision();
      return;
    }
    app.mistakes++;
    app.attemptedBad = true;
    app.lastBadEnding = opt.ending;
    app.badOpt = opt;
    app.stage = 'consequence';
    sfx('err');
    setHint('Последствие: ' + opt.consequence + ' Можно вернуться к карте и пересмотреть решение.');
    announce('Ошибочное решение. ' + opt.consequence);
    renderDecision();
  }

  function chooseGroup(gid) {
    if (app.phase !== 'play' || app.stage !== 'group') return;
    const g = app.groups.find(x => x.id === gid);
    if (!g) return;
    ensureAudio();
    if (g.good) {
      app.note = null;
      finishRound('good');
      return;
    }
    app.mistakes++;
    app.note = { kind: 'bad', text: `Неточная группа: «${g.text}». ${app.scenario.groupWrong}` };
    sfx('err');
    setHint(app.note.text);
    announce(app.note.text);
    renderDecision();
  }

  function retryDecision() {
    if (app.phase !== 'play' || app.stage !== 'consequence') return;
    ensureAudio();
    app.stage = 'decide';
    app.badOpt = null;
    app.note = null;
    sfx('select');
    setHint('Вернитесь к решению: карта выпуска и три факта перед вами.');
    renderDecision();
  }

  function finishBad() {
    if (app.phase !== 'play' || app.stage !== 'consequence') return;
    ensureAudio();
    finishRound('bad');
  }

  function finishRound(kind) {
    if (app.phase !== 'play') return;
    app.finalKind = kind;
    if (kind === 'good') parent.postMessage('banquiz:game-completed', '*');
    app.phase = 'over';
    app.stage = 'done';
    const sc = app.scenario;
    sfx(kind === 'good' ? (app.mistakes === 0 ? 'win' : 'ready') : 'late');
    setHint(kind === 'good'
      ? (sc.id === 'unsafe' ? 'Выпуск остановлен вовремя: затронутая группа названа по фактам.' : 'Выпуск безопасен: все три факта сошлись.')
      : 'Решение принято без опоры на общую картину.');
    announce(kind === 'good' ? sc.goodTitle : 'Ошибочное решение о выпуске.');
    renderDecision();
    clearTimeout(app.resultTimer);
    app.resultTimer = setTimeout(() => showResult(kind), 380);
  }

  function showResult(kind) {
    if (app.phase !== 'over' || app.overlayShown) return;
    app.overlayShown = true;
    const sc = app.scenario;
    const good = kind === 'good';
    const clean = good && app.mistakes === 0;
    const title = good ? sc.goodTitle : 'Решение без общей картины';
    const cls = good ? (clean ? 'ok' : 'warn') : 'bad';
    let summary;
    if (good) {
      const extra = [];
      if (app.attemptedBad) extra.push('Сначала решение было ошибочным — вы вернулись к карте и исправились.');
      if (!extra.length && app.mistakes > 0) extra.push('По пути попадались лишние выписки, но карта помогла прийти к верному выводу.');
      summary = sc.goodSummary + (extra.length ? ' ' + extra.join(' ') : '');
    } else {
      summary = sc.badSummaries[app.lastBadEnding] || 'Решение принято без общей картины, и выпуск ушёл вслепую.';
    }
    const decisionLabel = good ? (sc.id === 'unsafe' ? 'Остановлен' : 'Запущен') : 'Ошибочное';
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.innerHTML = `<div class="result ${cls}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="res-shield ${good ? 'good' : 'bad'}" aria-hidden="true">${good ? '✓' : '×'}</div>
      <div><span class="kicker">${esc(sc.title)}</span><h2>${esc(title)}</h2></div>
      <div class="res-stats">
        <div class="res-stat"><b>3 / 3</b><span>Фактов</span></div>
        <div class="res-stat"><b>${app.linked ? 'да' : 'нет'}</b><span>Соединено</span></div>
        <div class="res-stat"><b>${app.mistakes}</b><span>Ошибок</span></div>
        <div class="res-stat"><b>${decisionLabel}</b><span>Решение</span></div>
      </div>
      <p class="res-summary">${esc(summary)}</p>
      <p class="lesson"><b>Вывод.</b> Умная команда ошибается не из-за глупости, а потому что правильный ответ разбит на осколки по разным головам.</p>
      <div class="actions">
        <button class="btn btn-primary" type="button" data-action="restart">Новая партия</button>
        <button class="btn btn-ghost" type="button" data-action="briefing">К правилам</button>
      </div>
    </div>`;
    stage.appendChild(overlay);
    const btn = overlay.querySelector('.btn-primary');
    if (btn) btn.focus({ preventScroll: true });
  }

  /* ---------- События ---------- */
  function handleAction(action) {
    if (action === 'start') { ensureAudio(); startScenario(); }
    else if (action === 'link') { linkFacts(); }
    else if (action === 'briefing') { playSfx('briefing.mp3'); renderBriefing(); }
    else if (action === 'retry-decision') { retryDecision(); }
    else if (action === 'finish-bad') { finishBad(); }
    else if (action === 'restart') {
      const ov = stage.querySelector('.overlay'); if (ov) ov.remove();
      app.overlayShown = false;
      ensureAudio(); startScenario();
    }
  }

  stage.addEventListener('click', e => {
    const actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      if (actionEl.disabled) return;
      const act = actionEl.dataset.action;
      if (act === 'choose-action') { chooseAction(actionEl.dataset.oid); return; }
      if (act === 'choose-group') { chooseGroup(actionEl.dataset.gid); return; }
      handleAction(act);
      return;
    }
    if (app.phase !== 'play') return;
    const letter = e.target.closest('.letter');
    if (letter) {
      if (letter.disabled) return;
      pickLetter(letter.dataset.dept, letter.dataset.mid);
    }
  });

  soundBtn.addEventListener('click', () => {
    app.sound = !app.sound;
    soundBtn.setAttribute('aria-pressed', String(app.sound));
    soundBtn.textContent = app.sound ? 'Звук: вкл' : 'Звук: выкл';
    if (app.sound) { ensureAudio(); sfx('select'); }
  });

  renderBriefing();
})();
