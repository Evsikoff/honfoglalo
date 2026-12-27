(() => {
  'use strict';

  const PEOPLE = {
    anya: { name: 'Аня',  role: 'платежи' },
    max:  { name: 'Макс', role: 'дизайн' },
    lev:  { name: 'Лев',  role: 'касса' },
    ira:  { name: 'Ира',  role: 'поиск' },
  };
  const PEOPLE_IDS = ['anya', 'max', 'lev', 'ira'];

  const SCENARIOS = [
    {
      id: 'pay', title: 'Сбой оплаты', urgentShort: 'сбой оплаты', link: 'meet.team/pay',
      otherLink: 'meet.team/demo', needed: ['anya', 'lev'], asker: 'anya', partner: 'lev',
      requests: {
        ordinary: {
          from: 'max', text: 'Когда показываем демо в четверг? Подскажи точное время, чтобы предупредить команду.',
          msgReply: 'Демо в четверг в 12:00 — написал в чат.',
          okText: 'Закрыто сообщением: «Демо в четверг, 12:00». Никого не отвлекли.',
          badText: 'Вы подняли всех на созвон ради даты демо. −1 доверия.',
          wrongAsk: 'При чём тут дата демо? У нас горит сбой оплаты.',
        },
        urgent: {
          from: 'anya', text: 'Оплата не проходит у клиентов! Касса и платежи встали — нужно срочно собрать тех, кто разберёт сбой.',
          okText: 'Хаддл объявлен: осталось позвать нужных людей и собрать приглашение.',
          badText: 'Сообщением сбой оплаты не починить. Клиенты ждут: −3 с.',
        },
      },
      purposeOptions: ['Сбой оплаты', 'Уточнить дату демо', 'Просто синхронизироваться'],
      correctPurpose: 'Сбой оплаты',
      meeting: {
        title: 'Хаддл по сбою оплаты', resolutionAt: 150,
        chat: [
          { at: 30, who: 'anya', text: 'Платёж не уходит: банк сменил ключ подписи, старые запросы отклоняются.' },
          { at: 80, who: 'lev', text: 'Касса подтверждает: чек не печатается, ошибка возникает до отправки.' },
          { at: 150, who: 'anya', text: 'Понятно: обновляем ключ. Хватит пяти минут.' },
        ],
        resolveLine: 'Договорённость достигнута: причину нашли и договорились о правке.',
      },
    },
    {
      id: 'search', title: 'Пропал поиск', urgentShort: 'пропавший поиск', link: 'meet.team/search',
      otherLink: 'meet.team/design', needed: ['ira', 'max'], asker: 'ira', partner: 'max',
      requests: {
        ordinary: {
          from: 'lev', text: 'Давай созвонимся и согласуем график отпусков на следующей неделе?',
          msgReply: 'Скинь в чат — отвечу письменно, это не срочно.',
          okText: 'Закрыто сообщением: график отпусков обсудите письменно. Никого не отвлекли.',
          badText: 'Вы собрали созвон ради графика отпусков. −1 доверия.',
          wrongAsk: 'При чём тут график отпусков? У нас пропал поиск.',
        },
        urgent: {
          from: 'ira', text: 'После обновления пропал поиск: товары не находятся, а на странице выдачи сломались фильтры. Нужно срочно разобраться.',
          okText: 'Хаддл объявлен: осталось позвать нужных людей и собрать приглашение.',
          badText: 'Сообщением пропавший поиск не починить. Клиенты не могут найти товары: −3 с.',
        },
      },
      purposeOptions: ['Обсудить палитру баннера', 'Пропал поиск товаров', 'Просто синхронизироваться'],
      correctPurpose: 'Пропал поиск товаров',
      meeting: {
        title: 'Хаддл по пропавшему поиску', resolutionAt: 150,
        chat: [
          { at: 30, who: 'ira', text: 'Поиск не находит товары: ночной пересчёт оставил индекс пустым.' },
          { at: 80, who: 'max', text: 'Вёрстка выдачи тоже сломана: фильтры не отображаются на странице.' },
          { at: 150, who: 'ira', text: 'Пересоберём индекс и поправим фильтры. Уложимся в пять минут.' },
        ],
        resolveLine: 'Договорённость достигнута: причину нашли и договорились о правке.',
      },
    },
  ];

  const MEETING_LIMIT = 300;
  const MEETING_SPEED = 15; // 1 реальная секунда = 15 секунд встречи
  const MEETING_AUTO_END = 420;

  const stage = document.getElementById('stage');
  const hintbar = document.getElementById('hintbar');
  const sr = document.getElementById('sr');
  const soundBtn = document.getElementById('sound');
  const battery = document.getElementById('battery');
  const batteryVal = document.getElementById('batteryval');

  const app = {
    phase: 'briefing', sound: true, scenarioOrder: [], scenarioPtr: 0, scenario: null,
    roundTime: 30, reduced: false, slowNext: false,
    trust: 5, penalties: {}, invited: new Set(), choices: {}, reqState: { ordinary: null, urgent: null },
    reqOrder: ['ordinary', 'urgent'], opts: {}, mistakes: 0,
    left: 30, elapsed: 0, inviteStartAt: 0, inviteLeft: 0, inviteElapsed: 0,
    raf: 0, lastTickSec: 0, finished: false, resultTimer: null,
    meetElapsed: 0, meetResolved: false, meetOvertime: false, meetFinished: false,
    chatShown: 0, meetingStartAt: 0, minuteWarned: false,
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
  const pairNames = ids => ids.map(id => PEOPLE[id].name).join(' и ');
  const fmtSec = s => {
    const v = Math.max(0, Math.floor(s + 0.0001));
    return Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0');
  };
  const fmtCountdown = s => {
    const v = Math.max(0, Math.ceil(s - 0.0001));
    return String(Math.floor(v / 60)).padStart(2, '0') + ':' + String(v % 60).padStart(2, '0');
  };
  const neededNames = sc => pairNames(sc.needed);

  const avatarFor = id => `<span class="ava ${id}" aria-hidden="true"></span>`;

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
    if (name === 'start') { tone(523, 0.09, 'sine', 0.035); tone(784, 0.13, 'sine', 0.032, 0.09); }
    if (name === 'select') tone(540, 0.05, 'triangle', 0.03);
    if (name === 'detach') tone(320, 0.06, 'triangle', 0.028);
    if (name === 'ok') { tone(660, 0.08, 'sine', 0.035); tone(990, 0.11, 'sine', 0.032, 0.07); }
    if (name === 'err') { tone(190, 0.14, 'sawtooth', 0.035); tone(130, 0.17, 'sawtooth', 0.028, 0.08); }
    if (name === 'warn') tone(300, 0.14, 'triangle', 0.032);
    if (name === 'tick') tone(820, 0.04, 'square', 0.018);
    if (name === 'pop') tone(520, 0.06, 'sine', 0.028);
    if (name === 'send') [523, 659, 784].forEach((f, i) => tone(f, 0.12, 'sine', 0.035, i * 0.08));
    if (name === 'win') [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.17, 'sine', 0.04, i * 0.09));
    if (name === 'late') { tone(392, 0.16, 'triangle', 0.038); tone(294, 0.22, 'triangle', 0.038, 0.14); }
    if (name === 'timeout') { tone(320, 0.18, 'triangle', 0.035); tone(230, 0.25, 'triangle', 0.035, 0.15); }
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

  /* ---------- Доверие ---------- */
  function updateBattery() {
    const cells = battery.querySelectorAll('.bwrap i');
    cells.forEach((cell, i) => {
      const on = i < app.trust;
      cell.classList.toggle('on', on);
      cell.classList.toggle('warn', on && app.trust <= 3 && app.trust > 1);
      cell.classList.toggle('low', on && app.trust <= 1);
    });
    batteryVal.textContent = app.trust + ' / 5';
    battery.classList.toggle('danger', app.trust <= 2);
    battery.setAttribute('aria-label', 'Доверие команды: ' + app.trust + ' из 5');
  }
  function changeTrust(delta, key) {
    if (key && app.penalties[key]) return false;
    if (key) app.penalties[key] = true;
    app.trust = Math.max(0, Math.min(5, app.trust + delta));
    updateBattery();
    return true;
  }

  /* ---------- Брифинг ---------- */
  function renderBriefing() {
    window.scrollTo(0, 0);
    cancelAnimationFrame(app.raf);
    clearTimeout(app.resultTimer);
    if (!app.scenarioOrder.length) app.scenarioOrder = shuffle([0, 1]);
    app.phase = 'briefing'; app.finished = false; app.scenario = null; app.trust = 5;
    app.invited = new Set(); app.penalties = {}; app.reqState = { ordinary: null, urgent: null };
    updateBattery();
    const people = PEOPLE_IDS.map(id => `<span class="bp">${avatarFor(id)}<b>${PEOPLE[id].name}</b><span>${PEOPLE[id].role}</span></span>`).join('');
    stage.innerHTML = `<section class="briefing">
      <div class="rules">
        <h2>Хаддл</h2>
        <p class="goal">Соберите команду за&nbsp;<strong>30 секунд</strong> и&nbsp;сохраните её доверие</p>
        <div class="brief-people" aria-label="Команда">${people}</div>
        <ul class="brief-list">
          <li>Из двух просьб выберите срочную. На вторую ответьте сообщением.</li>
          <li>Позовите только нужных коллег. Укажите цель, время, имена и ссылку.</li>
          <li>Как только договоритесь, поблагодарите команду. Уложитесь в <b>5 минут</b>.</li>
        </ul>
        <button class="btn btn-primary" type="button" data-action="start">Начать разбор</button>
      </div>
      <div class="scene" aria-hidden="true"></div>
    </section>`;
    setHint('Таймер начнётся после нажатия кнопки. Ошибки можно исправить, но они стоят времени или доверия.');
  }

  /* ---------- Старт вызова ---------- */
  function startRound() {
    parent.postMessage('banquiz:game-started', '*');
    cancelAnimationFrame(app.raf);
    clearTimeout(app.resultTimer);
    app.scenario = SCENARIOS[app.scenarioOrder[app.scenarioPtr % app.scenarioOrder.length]];
    app.scenarioPtr++;
    const sc = app.scenario;
    app.reduced = app.slowNext;
    app.slowNext = false;
    app.roundTime = app.reduced ? 25 : 30;
    app.trust = 5; app.penalties = {}; app.invited = new Set(); app.mistakes = 0;
    app.choices = { purpose: null, time: null, names: null, link: null };
    app.reqState = { ordinary: null, urgent: null };
    app.reqOrder = shuffle(['ordinary', 'urgent']);
    const wrongPair = PEOPLE_IDS.filter(id => !sc.needed.includes(id));
    app.opts = {
      purpose: shuffle(sc.purposeOptions),
      time: shuffle(['5 минут', '30 минут', 'Пока не разберёмся']),
      names: shuffle([neededNames(sc), pairNames(wrongPair), 'Все ребята']),
      link: shuffle([sc.link, sc.otherLink, 'Пришлю позже']),
    };
    app.finished = false; app.left = app.roundTime; app.elapsed = 0; app.lastTickSec = 0;
    app.inviteStartAt = performance.now();
    app.phase = 'invite';
    renderInvite();
    updateRequests(); updatePeople(); renderSlots(); updatePreview(); updateBattery(); updateInviteClock();
    setHint('В чате две просьбы. Решите, какую закрыть сообщением, а для какой собрать хаддл.');
    announce('Новый вызов. ' + (app.reduced ? 'Команда отвечает медленнее: двадцать пять секунд. ' : 'Тридцать секунд. ') + 'В чате две просьбы.');
    sfx('start');
    app.raf = requestAnimationFrame(frame);
  }

  function renderInvite() {
    window.scrollTo(0, 0);
    const sc = app.scenario;
    const reqCard = kind => {
      const r = sc.requests[kind];
      const from = PEOPLE[r.from];
      return `<article class="req" data-req="${kind}">
        <div class="req-head">${avatarFor(r.from)}<b>${from.name}</b><span>${from.role}</span></div>
        <p>${esc(r.text)}</p>
        <div class="req-actions">
          <button class="req-opt" type="button" data-reqact="msg">Ответить сообщением</button>
          <button class="req-opt" type="button" data-reqact="huddle">Собрать хаддл</button>
        </div>
        <div class="req-res" data-reqres></div>
      </article>`;
    };
    stage.innerHTML = `<section class="huddle" id="huddle">
      <div class="hud-row">
        <div><span class="kicker">Входящие просьбы</span><h2>Две просьбы — одна срочная</h2>
          <p>Одну можно закрыть сообщением, для второй нужен короткий хаддл.${app.reduced ? '<span class="slowchip">Прошлый созвон затянулся: команда отвечает медленнее — 25 с</span>' : ''}</p></div>
        <div class="clockbox" id="clockbox">
          <b class="num" id="timer">00:${app.roundTime}</b>
          <span class="clabel" id="tlabel">до старта хаддла</span>
          <i class="tfill"><b id="timerfill"></b></i>
        </div>
      </div>
      <div class="reqs" id="reqs">${app.reqOrder.map(reqCard).join('')}</div>
      <div class="cols">
        <div class="teambox">
          <h3 class="sec">Кого позвать в хаддл? <small>нажмите на коллег</small></h3>
          <div class="people" id="people"></div>
        </div>
        <div class="invitebox">
          <h3 class="sec">Приглашение <small>цель · время · имена · ссылка</small></h3>
          <div class="slots" id="slots"></div>
          <div class="preview" id="preview" aria-live="polite"><span class="plabel">Черновик приглашения</span><span id="previewtext"></span></div>
          <div class="send-row">
            <button class="btn btn-primary" type="button" data-action="send">Отправить приглашение</button>
            <span class="warnline" id="warnline" role="status"></span>
          </div>
        </div>
      </div>
    </section>`;
  }

  /* ---------- Состояние интерфейса приглашения ---------- */
  function updateRequests() {
    const sc = app.scenario;
    document.querySelectorAll('.req').forEach(card => {
      const kind = card.dataset.req;
      const r = sc.requests[kind];
      const state = app.reqState[kind];
      const msgBtn = card.querySelector('[data-reqact="msg"]');
      const huddleBtn = card.querySelector('[data-reqact="huddle"]');
      const res = card.querySelector('[data-reqres]');
      card.classList.remove('ok', 'warn', 'off');
      msgBtn.classList.remove('chosen', 'bad', 'half');
      huddleBtn.classList.remove('chosen', 'bad', 'half');
      if (kind === 'ordinary') {
        if (state === 'msg') {
          card.classList.add('ok');
          msgBtn.classList.add('chosen');
          res.textContent = r.okText;
        } else if (state === 'huddle') {
          card.classList.add('off');
          huddleBtn.classList.add('chosen', 'bad');
          res.textContent = r.badText;
        } else {
          res.textContent = 'Решите, как ответить на просьбу.';
        }
        msgBtn.disabled = false; huddleBtn.disabled = false;
      } else {
        if (state === 'huddle') {
          card.classList.add('ok');
          huddleBtn.classList.add('chosen');
          res.textContent = r.okText;
          msgBtn.disabled = true; huddleBtn.disabled = true;
        } else if (state === 'msg') {
          card.classList.add('warn');
          msgBtn.classList.add('chosen', 'half');
          res.textContent = r.badText;
          msgBtn.disabled = true; huddleBtn.disabled = false;
        } else {
          res.textContent = 'Решите, какой повод действительно срочный.';
          msgBtn.disabled = false; huddleBtn.disabled = false;
        }
      }
    });
  }

  function setRequest(kind, action) {
    if (app.phase !== 'invite' || app.finished) return;
    ensureAudio();
    const sc = app.scenario;
    if (kind === 'ordinary') {
      if (action === 'huddle') {
        if (app.reqState.ordinary !== 'huddle') {
          app.reqState.ordinary = 'huddle';
          if (changeTrust(-1, 'ordinaryHuddle')) sfx('err');
          else playSfx('repeat-warning.mp3');
          setHint(sc.requests.ordinary.from ? `${PEOPLE[sc.requests.ordinary.from].name}: «${sc.requests.ordinary.wrongAsk}» Обычный вопрос закройте сообщением.` : 'Обычный вопрос закройте сообщением.');
        } else if (app.penalties.ordinaryHuddle) {
          playSfx('repeat-warning.mp3');
        }
      } else if (action === 'msg') {
        if (app.reqState.ordinary !== 'msg') {
          app.reqState.ordinary = 'msg';
          sfx('ok');
          setHint(`${sc.requests.ordinary.msgReply} Обычная просьба закрыта без созвона.`);
        }
      }
    } else {
      if (action === 'msg') {
        if (app.reqState.urgent === null) {
          app.reqState.urgent = 'msg';
          app.inviteStartAt -= 3000;
          sfx('err');
          setHint(`${sc.requests.urgent.badText} Нажмите «Собрать хаддл».`);
          updateInviteClock();
        }
      } else if (action === 'huddle') {
        if (app.reqState.urgent !== 'huddle') {
          app.reqState.urgent = 'huddle';
          sfx('ok');
          setHint('Хаддл объявлен. Теперь позовите нужных коллег и соберите четыре детали приглашения.');
        }
      }
    }
    updateRequests();
    updatePeople();
  }

  function updatePeople() {
    const box = document.getElementById('people');
    if (!box) return;
    box.innerHTML = PEOPLE_IDS.map(id => {
      const p = PEOPLE[id];
      const invited = app.invited.has(id);
      const extra = invited && !app.scenario.needed.includes(id);
      const cls = 'person' + (invited ? ' invited' : '') + (extra ? ' extra' : '');
      const state = invited ? (extra ? 'лишний' : 'в хаддле') : 'работает';
      return `<button type="button" class="${cls}" data-pid="${id}" aria-pressed="${invited}" title="${esc(p.name + ' · ' + p.role)}">
        ${avatarFor(id)}
        <span class="pinfo"><b>${p.name}</b><span>${p.role}</span></span>
        <span class="pstate">${state}</span>
      </button>`;
    }).join('');
  }

  function toggleInvite(pid) {
    if (app.phase !== 'invite' || app.finished || !PEOPLE[pid]) return;
    ensureAudio();
    const p = PEOPLE[pid];
    if (app.invited.has(pid)) {
      app.invited.delete(pid);
      sfx('detach');
      setHint(`${p.name} больше не участвует в хаддле.`);
    } else {
      app.invited.add(pid);
      if (!app.scenario.needed.includes(pid)) {
        if (changeTrust(-1, 'extra:' + pid)) sfx('err');
        else playSfx('repeat-warning.mp3');
        setHint(`${p.name}: звать коллегу из «${p.role}» на этот разбор не нужно — работа прервётся. −1 доверия.`);
      } else {
        sfx('select');
        setHint(`${p.name} участвует в хаддле. Зона ответственности — ${p.role}.`);
      }
    }
    updatePeople();
    updatePreview();
  }

  function renderSlots() {
    const box = document.getElementById('slots');
    if (!box) return;
    const defs = [
      { key: 'purpose', label: 'Цель', options: app.opts.purpose },
      { key: 'time', label: 'Время', options: app.opts.time },
      { key: 'names', label: 'Имена', options: app.opts.names },
      { key: 'link', label: 'Ссылка', options: app.opts.link },
    ];
    box.innerHTML = defs.map(def => `<div class="slot">
      <span class="slabel">${def.label}</span>
      <div class="chips" role="group" aria-label="${def.label}">
        ${def.options.map(opt => `<button type="button" class="chip${app.choices[def.key] === opt ? ' sel' : ''}" data-slot="${def.key}" data-val="${esc(opt)}" aria-pressed="${app.choices[def.key] === opt}">${esc(opt)}</button>`).join('')}
      </div>
    </div>`).join('');
  }

  function chooseSlot(slot, val) {
    if (app.phase !== 'invite' || app.finished) return;
    ensureAudio();
    app.choices[slot] = val;
    sfx('select');
    renderSlots();
    updatePreview();
    const warn = document.getElementById('warnline');
    if (warn) { warn.textContent = ''; warn.classList.remove('ok'); }
    setHint('Черновик приглашения обновлён. Проверьте цель, время, имена и ссылку.');
  }

  function updatePreview() {
    const box = document.getElementById('previewtext');
    const prev = document.getElementById('preview');
    if (!box) return;
    const c = app.choices;
    const miss = t => `<span class="missing">[${t}]</span>`;
    const names = c.names ? `<b>${esc(c.names)}</b>` : miss('имена');
    const purpose = c.purpose ? esc(c.purpose[0].toLowerCase() + c.purpose.slice(1)) : miss('цель');
    const time = c.time ? esc(c.time) : miss('время');
    const link = c.link ? esc(c.link) : miss('ссылка');
    box.innerHTML = `«${names}, разберём: ${purpose} · ${time} · ${link}»`;
    if (prev) { prev.classList.remove('shake'); void prev.offsetWidth; }
  }

  function shakePreview() {
    const prev = document.getElementById('preview');
    if (!prev) return;
    prev.classList.remove('shake'); void prev.offsetWidth; prev.classList.add('shake');
    setTimeout(() => prev.classList.remove('shake'), 420);
  }

  /* ---------- Отправка приглашения ---------- */
  function sendInvite() {
    if (app.phase !== 'invite' || app.finished) return;
    ensureAudio();
    const sc = app.scenario;
    const warn = document.getElementById('warnline');
    const fail = msg => {
      app.mistakes++;
      sfx('err');
      warn.textContent = msg;
      warn.classList.remove('ok');
      shakePreview();
      setHint('Приглашение не отправлено: ' + msg);
      announce(msg);
    };
    if (app.reqState.urgent !== 'huddle') {
      fail('Сначала решите, какой повод срочный: переписка не заменит хаддл — объявите его.');
      return;
    }
    if (app.reqState.ordinary === null) {
      fail('Ответьте на обычную просьбу сообщением — она не требует созвона.');
      return;
    }
    if (app.reqState.ordinary === 'huddle') {
      fail(`${PEOPLE[sc.requests.ordinary.from].name}: «${sc.requests.ordinary.wrongAsk}» Закройте обычную просьбу сообщением.`);
      return;
    }
    const missing = sc.needed.filter(id => !app.invited.has(id));
    const extras = [...app.invited].filter(id => !sc.needed.includes(id));
    if (missing.length) {
      fail(`${missing.map(id => PEOPLE[id].name).join(' и ')}: «Нас нет в приглашении — без ${missing.map(id => PEOPLE[id].role).join(' и ')} сбой не разобрать».`);
      return;
    }
    if (extras.length) {
      fail(`${extras.map(id => PEOPLE[id].name).join(' и ')}: «Нас не стоит отвлекать — уберите лишних из приглашения».`);
      return;
    }
    if (app.choices.purpose !== sc.correctPurpose) {
      fail(app.choices.purpose
        ? `${PEOPLE[sc.asker].name}: «Цель не та: «${app.choices.purpose}» не решает ${sc.urgentShort}. В приглашении нужна настоящая цель разбора».`
        : `${PEOPLE[sc.asker].name}: «А зачем мы собираемся? В приглашении не указана цель».`);
      return;
    }
    if (app.choices.time !== '5 минут') {
      fail(app.choices.time
        ? `${PEOPLE[sc.partner].name}: «${app.choices.time}? У меня всего пять минут на разбор — так и напишите».`
        : `${PEOPLE[sc.partner].name}: «Сколько это займёт? Без времени я не смогу отойти от работы».`);
      return;
    }
    if (app.choices.names !== neededNames(sc)) {
      fail(`${PEOPLE[sc.asker].name}: «А кого зовём? В приглашении не сходятся имена — нужны те, кто разбирает ${sc.urgentShort}».`);
      return;
    }
    if (app.choices.link !== sc.link) {
      fail(app.choices.link
        ? `${PEOPLE[sc.partner].name}: «Ссылка не на тот созвон. Нужна ${sc.link}».`
        : `${PEOPLE[sc.partner].name}: «Где ссылка на созвон? Без неё никто не подключится».`);
      return;
    }
    // Успех: приглашение отправлено.
    app.inviteLeft = Math.max(0, app.left);
    app.inviteElapsed = Math.max(0, app.roundTime - app.inviteLeft);
    warn.textContent = 'Приглашение отправлено. Начинаем встречу…';
    warn.classList.add('ok');
    sfx('send');
    app.phase = 'transition';
    cancelAnimationFrame(app.raf);
    const sendBtn = stage.querySelector('[data-action="send"]');
    if (sendBtn) sendBtn.disabled = true;
    setHint('Приглашение отправлено. На встречу отведено пять минут.');
    app.resultTimer = setTimeout(startMeeting, 420);
  }

  /* ---------- Встреча ---------- */
  function startMeeting() {
    clearTimeout(app.resultTimer);
    app.phase = 'meeting';
    app.meetElapsed = 0; app.meetResolved = false; app.meetOvertime = false; app.meetFinished = false;
    app.chatShown = 0; app.minuteWarned = false;
    app.meetingStartAt = performance.now();
    renderMeeting();
    updateBattery();
    setHint('Встреча началась. Выслушайте команду и закончите созвон, как только договорённость достигнута и до 00:00.');
    announce('Встреча началась. Пять минут пошли.');
    sfx('start');
    app.raf = requestAnimationFrame(frame);
  }

  function renderMeeting() {
    window.scrollTo(0, 0);
    const sc = app.scenario;
    const seats = [`<div class="seat">${avatarFor('leader')}<b>Вы</b><span>ведущий</span></div>`]
      .concat(sc.needed.map(id => `<div class="seat">${avatarFor(id)}<b>${PEOPLE[id].name}</b><span>${PEOPLE[id].role}</span></div>`)).join('');
    stage.innerHTML = `<section class="meeting" id="meeting">
      <div class="meet-head">
        <div><span class="kicker">Хаддл · ${esc(neededNames(sc))} · приглашение отправлено за ${app.inviteElapsed.toFixed(1)} с</span>
          <h2>${esc(sc.meeting.title)}</h2>
          <p>Вы — ведущий. Выслушайте команду и закончите встречу, когда договорённость достигнута и до 00:00 на часах.</p></div>
        <div class="meet-clock" id="meetclock">
          <span id="meetlabel">Время встречи · лимит 05:00</span>
          <b class="num" id="meettimer">05:00</b>
          <i class="tfill"><b id="meetfill"></b></i>
        </div>
      </div>
      <div class="meetboard">
        <div class="chat" id="chat" aria-live="polite"></div>
        <div class="meet-side">
          <div class="table" aria-hidden="true">${seats}</div>
          <div class="agree" id="agree">Слушайте команду: договорённость ещё не достигнута.</div>
          <div class="actions"><button class="btn btn-primary" type="button" data-action="end-meeting" id="endbtn" disabled>Закончить и поблагодарить</button></div>
          <p class="meet-note" id="meetnote">Кнопка станет активной, когда команда договорится о решении. Не затягивайте: лимит — пять минут.</p>
        </div>
      </div>
    </section>`;
    const chat = document.getElementById('chat');
    chat.innerHTML = `<div class="msg sys"><div class="mbody">Встреча началась. Лимит — 05:00. Участники: ${esc(neededNames(sc))}.</div></div>`;
  }

  function appendChat(html) {
    const chat = document.getElementById('chat');
    if (!chat) return;
    chat.insertAdjacentHTML('beforeend', html);
    chat.scrollTop = chat.scrollHeight;
  }

  function updateMeetingView(now) {
    const sc = app.scenario;
    const elapsed = (now - app.meetingStartAt) / 1000;
    const meet = elapsed * MEETING_SPEED;
    app.meetElapsed = meet;
    kindLines: {
      while (app.chatShown < sc.meeting.chat.length && meet >= sc.meeting.chat[app.chatShown].at) {
        const line = sc.meeting.chat[app.chatShown++];
        const p = PEOPLE[line.who];
        appendChat(`<div class="msg ${line.at >= sc.meeting.resolutionAt ? 'good' : ''}">${avatarFor(line.who)}<div class="mbody"><b>${p.name} · ${p.role}</b>${esc(line.text)}</div></div>`);
        sfx('pop');
      }
    }
    if (!app.meetResolved && meet >= sc.meeting.resolutionAt) {
      app.meetResolved = true;
      const btn = document.getElementById('endbtn');
      if (btn) btn.disabled = false;
      const agree = document.getElementById('agree');
      if (agree) { agree.classList.add('done'); agree.textContent = sc.meeting.resolveLine; }
      appendChat('<div class="msg sys"><div class="mbody">Договорённость достигнута. Можно заканчивать встречу — до 00:00 ещё есть время.</div></div>');
      const note = document.getElementById('meetnote');
      if (note) note.textContent = 'Договорённость есть. Поблагодарите коллег и завершите встречу, пока пять минут не вышли.';
      setHint('Договорённость достигнута. Закончите встречу и поблагодарите коллег, пока часы не ушли в минус.');
      sfx('ok');
      announce('Договорённость достигнута. Можно заканчивать встречу.');
    }
    const clock = document.getElementById('meetclock');
    const timerEl = document.getElementById('meettimer');
    const fill = document.getElementById('meetfill');
    const label = document.getElementById('meetlabel');
    const agree = document.getElementById('agree');
    if (meet <= MEETING_LIMIT) {
      const left = MEETING_LIMIT - meet;
      if (timerEl) timerEl.textContent = fmtCountdown(left);
      if (fill) fill.style.width = Math.max(0, Math.min(100, left / MEETING_LIMIT * 100)) + '%';
      if (clock) {
        clock.classList.toggle('warn', left <= 60 && left > 0);
        clock.classList.add('ok');
      }
      if (left <= 60 && left > 0 && !app.minuteWarned) { app.minuteWarned = true; playSfx('minute-left.mp3'); }
      if (left <= 5 && left > 0 && app.lastTickSec !== 99) { app.lastTickSec = 99; sfx('tick'); }
    } else {
      if (!app.meetOvertime) {
        app.meetOvertime = true;
        if (changeTrust(-1, 'late')) sfx('warn');
        if (clock) { clock.classList.remove('warn'); clock.classList.add('over'); }
        if (label) label.textContent = 'Время вышло · сверх лимита';
        if (agree && app.meetResolved) { agree.classList.remove('done'); agree.classList.add('late'); agree.textContent = 'Пять минут вышли! Команда ждёт окончания встречи.'; }
        appendChat('<div class="msg sys"><div class="mbody">Пять минут вышли. Встреча затягивается — команда ждёт окончания.</div></div>');
        const note = document.getElementById('meetnote');
        if (note) note.textContent = 'Встреча затянулась. Завершите её: на следующий вызов команда откликнется медленнее — таймер стартует с 25 секунд.';
        setHint('Встреча затянулась! Завершите её — на следующий вызов команда откликнется медленнее.');
        announce('Пять минут вышли. Встреча затянулась.');
      }
      const over = meet - MEETING_LIMIT;
      if (timerEl) timerEl.textContent = '+' + fmtSec(over);
      if (fill) fill.style.width = '100%';
    }
    if (meet >= MEETING_AUTO_END && !app.meetFinished) finishMeeting(true);
  }

  function finishMeeting(auto) {
    if (app.phase !== 'meeting' || app.meetFinished || !app.meetResolved) return;
    app.meetFinished = true;
    cancelAnimationFrame(app.raf);
    const fresh = (performance.now() - app.meetingStartAt) / 1000 * MEETING_SPEED;
    const timely = fresh <= MEETING_LIMIT;
    app.meetElapsed = fresh;
    if (timely) {
      parent.postMessage('banquiz:game-completed', '*');
      // успеть можно только до первой секунды сверх лимита
    } else {
      if (changeTrust(-1, 'late')) sfx('warn');
    }
    app.slowNext = !timely;
    app.phase = 'over';
    sfx(timely ? 'win' : 'late');
    setHint(timely ? 'Встреча закончена вовремя. Коллеги поблагодарили за чёткие пять минут.' : 'Встреча затянулась. Команда запомнит это до следующего вызова.');
    announce(timely ? 'Встреча закончена вовремя.' : 'Встреча затянулась.');
    clearTimeout(app.resultTimer);
    app.resultTimer = setTimeout(() => showMeetingResult(timely), 320);
  }

  /* ---------- Таймер приглашения ---------- */
  function updateInviteClock() {
    const timerEl = document.getElementById('timer');
    const box = document.getElementById('clockbox');
    const fill = document.getElementById('timerfill');
    if (!timerEl) return;
    timerEl.textContent = fmtCountdown(app.left);
    if (fill) fill.style.width = Math.max(0, Math.min(100, app.left / app.roundTime * 100)) + '%';
    if (box) box.classList.toggle('danger', app.left <= 10);
  }

  function finishInviteTimeout() {
    if (app.phase !== 'invite' || app.finished) return;
    app.finished = true;
    app.phase = 'over';
    cancelAnimationFrame(app.raf);
    app.left = 0;
    sfx('timeout');
    setHint('Время на сбор вышло. Срочный сбой остался без чёткого приглашения.');
    announce('Время на сбор приглашения вышло.');
    clearTimeout(app.resultTimer);
    app.resultTimer = setTimeout(showInviteFail, 280);
  }

  /* ---------- Основной цикл ---------- */
  function frame() {
    if (app.phase === 'invite') {
      const now = performance.now();
      app.elapsed = (now - app.inviteStartAt) / 1000;
      app.left = Math.max(0, app.roundTime - app.elapsed);
      updateInviteClock();
      const sec = Math.ceil(app.left);
      if (app.left <= 5.05 && sec > 0 && sec !== app.lastTickSec) { app.lastTickSec = sec; sfx('tick'); }
      if (app.left <= 0) { finishInviteTimeout(); return; }
    } else if (app.phase === 'meeting') {
      updateMeetingView(performance.now());
    } else {
      return;
    }
    app.raf = requestAnimationFrame(frame);
  }

  /* ---------- Итоги ---------- */
  function showInviteFail() {
    if (app.phase !== 'over') return;
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.innerHTML = `<div class="result bad" role="dialog" aria-modal="true" aria-label="Время на сбор вышло">
      <div><span class="kicker">Вызов не стартовал · ${app.roundTime} секунд</span><h2>Время на сбор вышло</h2></div>
      <div class="res-stats">
        <div class="res-stat"><b>${app.trust} / 5</b><span>Доверие</span></div>
        <div class="res-stat"><b>${app.mistakes}</b><span>Ошибок</span></div>
        <div class="res-stat"><b>0</b><span>Приглашений</span></div>
        <div class="res-stat"><b>${app.roundTime} с</b><span>Израсходовано</span></div>
      </div>
      <p class="res-summary">За ${app.roundTime} секунд срочный повод не получил чёткого приглашения: коллеги так и не узнали, зачем, на сколько и куда идти.</p>
      <p class="lesson"><b>Вывод.</b> Харизма открывает дверь, но только уважение к чужому времени держит её открытой.</p>
      <div class="actions">
        <button class="btn btn-primary" type="button" data-action="next-call">Попробовать снова</button>
        <button class="btn btn-ghost" type="button" data-action="briefing">К правилам</button>
      </div>
    </div>`;
    stage.appendChild(overlay);
    const btn = overlay.querySelector('.btn-primary');
    if (btn) btn.focus({ preventScroll: true });
  }

  function showMeetingResult(timely) {
    if (app.phase !== 'over') return;
    const meet = app.meetElapsed;
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    const title = timely ? 'Встреча закончена вовремя' : 'Встреча затянулась';
    const stats = `<div class="res-stats">
      <div class="res-stat"><b>${app.trust} / 5</b><span>Доверие</span></div>
      <div class="res-stat"><b>${app.inviteLeft.toFixed(1)} с</b><span>Запас на сбор</span></div>
      <div class="res-stat"><b>${app.mistakes}</b><span>Ошибок</span></div>
      <div class="res-stat"><b>${fmtSec(meet)}</b><span>Длилась встреча</span></div>
    </div>`;
    const summary = timely
      ? `Приглашение собрано за ${app.inviteElapsed.toFixed(1)} с из ${app.roundTime} с. Встреча заняла ${fmtSec(meet)} из 5:00. ${app.trust === 5 ? 'Батарейка доверия цела: никто не отвлекался зря.' : 'Доверие команды: ' + app.trust + ' из 5 — часть доверия ушла на лишние действия.'}`
      : `Встреча вышла за пять минут (${fmtSec(meet)}). Команда задержалась: на следующий вызов коллеги откликнутся медленнее — таймер стартует с 25 секунд.`;
    overlay.innerHTML = `<div class="result ${timely ? 'ok' : 'warn'}" role="dialog" aria-modal="true" aria-label="${title}">
      <div><span class="kicker">Хаддл · ${esc(app.scenario.title)} · ${fmtSec(meet)}</span><h2>${title}</h2></div>
      ${stats}
      <p class="res-summary">${esc(summary)}</p>
      <p class="lesson"><b>Вывод.</b> Харизма открывает дверь, но только уважение к чужому времени держит её открытой.</p>
      <div class="actions">
        <button class="btn btn-primary" type="button" data-action="next-call">${timely ? 'Новый вызов' : 'Новый вызов — команда ответит медленнее'}</button>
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
    else if (action === 'send') { sendInvite(); }
    else if (action === 'next-call') {
      const ov = stage.querySelector('.overlay');
      if (ov) ov.remove();
      ensureAudio();
      startRound();
    } else if (action === 'briefing') { playSfx('briefing.mp3'); renderBriefing(); }
    else if (action === 'end-meeting') { ensureAudio(); finishMeeting(false); }
  }

  stage.addEventListener('click', e => {
    const actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      if (actionEl.disabled) return;
      handleAction(actionEl.dataset.action);
      return;
    }
    if (app.phase !== 'invite' || app.finished) return;
    const reqOpt = e.target.closest('.req-opt');
    if (reqOpt) {
      const card = reqOpt.closest('.req');
      setRequest(card.dataset.req, reqOpt.dataset.reqact);
      return;
    }
    const person = e.target.closest('.person');
    if (person) { toggleInvite(person.dataset.pid); return; }
    const chip = e.target.closest('.chip');
    if (chip) { chooseSlot(chip.dataset.slot, chip.dataset.val); return; }
  });

  soundBtn.addEventListener('click', () => {
    app.sound = !app.sound;
    soundBtn.setAttribute('aria-pressed', String(app.sound));
    soundBtn.querySelector('span').textContent = app.sound ? 'Звук: вкл' : 'Звук: выкл';
    if (app.sound) { ensureAudio(); sfx('select'); }
  });

  renderBriefing();
})();
