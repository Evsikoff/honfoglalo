(() => {
  'use strict';

  const A = '#142344';
  const TRUST = 3;
  const SCENARIOS = [
    {
      id: 'rollback', label: 'Журнал подтверждает откат',
      directorLine: '«Я директор. Оставляем как есть: откат остановит продажи».',
      sashaLine: '«После обновления касса сыпет ошибками. Нужен откат, пока не поздно».',
      baseErrors: 42,
      facts: {
        headline: 'Журнал ошибок',
        text: 'Обновление в 14:00. С 14:02 у 38% касс ошибка формата чека.',
        gauge: 78, read: '14:02 · 38% касс',
      },
      risks: {
        headline: 'Формат данных',
        text: 'Новый формат данных уже пишется в базу. Без отката ошибки накопятся в фискальном отчёте.',
        gauge: 66, read: 'формат изменён',
      },
      proposal: 'Сначала проверю откат на копии. Если чеки пройдут, верну старую версию на кассах.',
      options: [
        { id: 'accept', kind: 'good', text: 'Принять план Саши: пробный откат на копии' },
        { id: 'continue', kind: 'bad', text: 'Я директор: продолжаем работу как есть',
          consequence: 'Ошибки продолжили расти. Часть клиентов осталась без чеков.' },
        { id: 'full', kind: 'bad', text: 'Откатить всё сразу, без проверки на копии',
          consequence: 'Откат без проверки остановил очередь чеков на два часа и не подтвердил причину. Саша: «Я же просил начать с копии».' },
      ],
      goodSummary: 'Пробный откат на копии подтвердил ошибку формата. Обновление откатили, касса снова печатает чеки.',
    },
    {
      id: 'refutes', label: 'Журнал опровергает первую догадку',
      directorLine: '«Я директор. Оставляем как есть: откат остановит продажи».',
      sashaLine: '«После обновления касса сыпет ошибками. Нужен откат, пока не поздно».',
      baseErrors: 31,
      facts: {
        headline: 'Журнал ошибок',
        text: 'Первые ошибки в 11:20, обновление в 14:00. В журнале — «формат данных v3».',
        gauge: 62, read: '11:20 · до обновления',
      },
      risks: {
        headline: 'Формат данных',
        text: 'В 11:15 включили новый формат данных для части касс. Откат обновления его не затронет.',
        gauge: 82, read: 'формат v3 с 11:15',
      },
      proposal: 'Ошибки начались ещё до релиза. Предлагаю проверить на копии отключение формата v3.',
      options: [
        { id: 'accept', kind: 'good', text: 'Проверить отключение v3 на копии' },
        { id: 'rollback', kind: 'bad', text: 'Откатить обновление в 14:00',
          consequence: 'Обновление откатили, но ошибки остались: журнал показывал, что причина — новый формат данных.' },
        { id: 'continue', kind: 'bad', text: 'Продолжать работу: директор настаивает',
          consequence: 'Ошибки кассы продолжили расти: новый формат данных так и остался включён.' },
      ],
      goodSummary: 'Журнал опроверг первую догадку: обновление ни при чём. Саша выключил новый формат данных на копии, затем на боевой кассе — ошибки прекратились.',
    },
  ];

  // В пилоте одновременно поменяли банк и обработку тайм-аутов.
  // В каждой строке — дубли на 100 оплат без повтора и с повтором.
  const INCIDENTS = [
    { label: 'Дубли при повторе в обоих банках', a: [0, 5], b: [0, 8] },
    { label: 'Дубли в банке Б при любом режиме', a: [0, 0], b: [3, 8] },
    { label: 'Дубли только при повторе в банке Б', a: [0, 0], b: [0, 8] },
  ];

  const PLANS = [
    { id: 'pause', text: 'Отключить повторы в А и Б', loss: 6, remaining: t => t.a[0] + t.b[0] },
    { id: 'reroute', text: 'Перевести поток из Б в А, оставить повторы', loss: 4, remaining: t => t.a[0] + t.a[1] },
    { id: 'local', text: 'Отключить повторы только в Б', loss: 2, remaining: t => t.a[0] + t.a[1] + t.b[0] },
  ];

  const QUESTIONS = {
    facts: [
      { id: 'settled', text: 'Сверим номера заказов с фактическими списаниями у банка?' },
      { id: 'messages', text: 'У скольких клиентов совпадают суммы в обоих уведомлениях?',
        reply: 'У всех восьми. Два уведомления могут относиться к одной операции. Пока мы считали сообщения, пришло ещё 3 жалобы.' },
      { id: 'timeout', text: 'Как изменилась доля платежей с тайм-аутом за последний час?',
        reply: 'Выросла с 2% до 5%. Тайм-аут говорит о задержке ответа, но не о том, сколько раз ушли деньги. Ещё 3 жалобы.' },
    ],
    risk: [
      { id: 'sample', text: 'Повторим тест на тысяче заказов банка Б с автоповтором?',
        reply: 'Выборка больше, но банк и повтор по-прежнему идут вместе. Мы не знаем, что отключать. Ещё 3 жалобы.' },
      { id: 'before', text: 'Сравним новый режим в Б с прежним режимом в А?',
        reply: 'Разница есть. Но мы поменяли сразу два условия. Как понять, какое из них влияет на результат? Ещё 3 жалобы.' },
      { id: 'cross', text: 'Прогоним одни и те же заказы в обоих режимах через каждый банк?' },
    ],
  };

  const TRIALS = [
    { verified: 82, duplicates: 0 },
    { verified: 112, duplicates: 0 },
    { verified: 112, duplicates: 1 },
  ];

  function makeIncident(test, trial) {
    const safe = PLANS.filter(plan => plan.remaining(test) === 0);
    const best = safe.reduce((a, b) => a.loss < b.loss ? a : b);
    const options = PLANS.map(plan => {
      const unsafe = plan.remaining(test) > 0;
      const consequence = unsafe
        ? (test.a[1] ? 'Повторы в А остались включены. В тесте они дали 5 дублей на 100 оплат.'
          : 'Б продолжает списывать дважды даже без повтора. В тесте таких случаев было 3 из 100.')
        : `Дубли исчезли, но потеряно ${plan.loss}% оплат. Есть безопасный вариант с потерей всего ${best.loss}%.`;
      return { id: plan.id, text: `${plan.text} · потеря ${plan.loss}%`, kind: plan === best ? 'good' : 'bad', consequence };
    });
    const verdict = trial.duplicates ? 'stop' : trial.verified >= 100 ? 'expand' : 'wait';
    const control = [
      { id: 'expand', text: 'Вернуть обычный режим на всех кассах',
        consequence: trial.duplicates ? 'Дубль уже подтверждён. Расширение пробы вернуло сбой на остальные кассы.' : 'В выборку попали ещё не сверенные оплаты. Доказательств для запуска пока мало.' },
      { id: 'wait', text: 'Продолжить пробу, дождаться новых сверок',
        consequence: trial.duplicates ? 'При подтверждённом дубле продолжать пробу опасно. Следующие клиенты тоже рискуют деньгами.' : 'Порог уже достигнут, дублей нет. Лишнее ожидание продлевает потери от временной меры.' },
      { id: 'stop', text: 'Остановить пробу и сохранить временную меру',
        consequence: 'Два уведомления ещё не доказывают двойное списание. Банк не подтвердил ни одного дубля.' },
    ].map(opt => ({ ...opt, kind: opt.id === verdict ? 'good' : 'bad' }));
    const outcomes = {
      expand: 'Порог пройден без дублей. Саша вернул обычный режим.',
      wait: 'Саша дождался 100 сверок без дублей и только потом расширил запуск.',
      stop: 'Саша остановил пробу после первого дубля. Временная мера продолжает защищать клиентов.',
    };
    return {
      label: test.label, test, trial, control, options,
      directorLine: '«В 14:00 добавили банк Б и включили повторы в А и Б. Уже 8 жалоб на двойные списания. Остановим продажи?»',
      sashaLine: '«Уверен на 8 из 10, что дело в повторах после тайм-аута. Отключу их в обоих банках».',
      baseErrors: 8,
      facts: { headline: 'Сверка с банком', gauge: 80, read: '8 дублей',
        text: 'У всех 8 клиентов деньги списаны дважды. Все платили через Б с повтором. Другие заказы пока не сверяли.' },
      risks: { headline: 'Тест на копии', gauge: 65, read: '4 группы' },
      goodSummary: `${best.text} — так Саша убрал дубли с потерей ${best.loss}% оплат. ${outcomes[verdict]}`,
    };
  }

  const stage = document.getElementById('stage');
  const hintbar = document.getElementById('hintbar');
  const sr = document.getElementById('sr');
  const soundBtn = document.getElementById('sound');

  const decks = new Map();
  const app = { phase: 'briefing', sound: true };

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

  function avatar(style, ring, shirt) {
    const hair = [A, '#8e3b2d', '#39263c', '#353238'][style];
    const skin = ['#ffc095', '#ffc99c', '#c17a4c', '#f3ab7e'][style];
    const hairPath = [
      'M-17 1Q-25-30 2-29Q23-28 17 2L10-16Q2-9-13-9Z',
      'M-16-3L-22-20L-13-18L-16-28Q19-33 17-11L14-4L11-15L-12-13Z',
      'M-17-1Q-21-26 4-24L18-8L6-12L0-9L-8-15Z',
      'M-17 0Q-25-25-6-27Q17-33 18-3L9-17Q-1-10-12-12Z',
    ][style];
    return `<svg class="ava" viewBox="-46 -46 92 92" aria-hidden="true">
      <circle cx="0" cy="0" r="42" fill="#173543" stroke="${ring}" stroke-width="4"/>
      <g transform="scale(.84)">
        ${style === 0 ? `<circle cx="13" cy="-22" r="11" fill="${hair}"/>` : ''}
        ${style === 2 ? `<circle cx="0" cy="-6" r="25" fill="${hair}"/>` : ''}
        <path d="M-25 26Q-24 13 0 11Q24 13 25 26Q0 47 -25 26Z" fill="${shirt}"/>
        <rect x="-6" y="4" width="12" height="16" rx="6" fill="${skin}"/>
        <rect x="-16" y="-23" width="32" height="36" rx="14" fill="${skin}"/>
        <path d="${hairPath}" fill="${hair}"/>
        <circle cx="-6" cy="-4" r="1.8" fill="${A}"/><circle cx="6" cy="-4" r="1.8" fill="${A}"/>
        <path d="M-4 4q4 4 8 0" fill="none" stroke="${A}" stroke-width="1.6" stroke-linecap="round"/>
        ${style === 3 ? `<circle cx="-7" cy="-4" r="6" fill="none" stroke="${A}" stroke-width="1.6"/><circle cx="7" cy="-4" r="6" fill="none" stroke="${A}" stroke-width="1.6"/>` : ''}
      </g>
    </svg>`;
  }
  const dirAvatar = () => avatar(2, '#ffb553', '#506472');
  const sashaAvatar = () => avatar(1, '#85e0a3', '#218678');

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
    if (name === 'start') { tone(392, 0.09, 'triangle', 0.035); tone(523, 0.12, 'triangle', 0.035, 0.09); }
    if (name === 'select') tone(520, 0.05, 'triangle', 0.03);
    if (name === 'ok') { tone(660, 0.08, 'sine', 0.035); tone(990, 0.11, 'sine', 0.032, 0.07); }
    if (name === 'collect') { tone(590, 0.09, 'sine', 0.035); tone(880, 0.12, 'sine', 0.032, 0.08); }
    if (name === 'err') { tone(180, 0.15, 'sawtooth', 0.035); tone(120, 0.18, 'sawtooth', 0.028, 0.08); }
    if (name === 'ready') [523, 659, 784].forEach((f, i) => tone(f, 0.12, 'sine', 0.035, i * 0.08));
    if (name === 'win') [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.17, 'sine', 0.04, i * 0.09));
    if (name === 'late') { tone(330, 0.17, 'triangle', 0.038); tone(247, 0.23, 'triangle', 0.038, 0.14); }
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

  /* ---------- SVG приборов ---------- */
  function gaugeSVG(id) {
    const ticks = Array.from({ length: 9 }, (_, i) => {
      const deg = -130 + i * 32.5;
      const major = i % 2 === 0 || i === 8;
      return `<line class="g-tick${major ? ' major' : ''}" x1="0" y1="-37" x2="0" y2="${major ? -44 : -41}" transform="rotate(${deg})"/>`;
    }).join('');
    return `<svg viewBox="0 0 120 108" aria-hidden="true">
      <g transform="translate(60 62)">
        <path class="g-arc" d="M-38 22 A44 44 0 1 1 38 22"/>
        ${ticks}
        <g id="needle-${id}" transform="rotate(-130)">
          <line class="g-needle" x1="0" y1="8" x2="0" y2="-35"/>
        </g>
        <circle class="g-hub" r="4.5"/>
      </g>
    </svg>`;
  }
  function wheelSVG() {
    const spokes = [0, 120, 240].map(angle => `<g transform="rotate(${angle})">
      <path d="M-16-16Q-15-28-7-74H7L16-16" fill="none" stroke="#ffefd2" stroke-width="3" stroke-linejoin="round"/>
      ${[40, 52, 64].map(r => `<circle cy="${-r}" r="${(4.6 - (r - 40) * 0.06).toFixed(1)}" fill="none" stroke="#ffefd2" stroke-width="2"/>`).join('')}
    </g>`).join('');
    return `<svg class="wheel" viewBox="-100 -100 200 200" aria-hidden="true">
      <g id="wheelGroup" transform="rotate(-26)">
        <circle r="82" fill="none" stroke="#ffefd2" stroke-width="8"/>
        <circle r="73" fill="none" stroke="#ffefd2" stroke-width="1.6"/>
        ${spokes}
        <circle r="25" fill="#173543" stroke="#ffefd2" stroke-width="3"/>
        <text id="wheelLetter" x="0" y="9" text-anchor="middle" font-family="Georgia,serif" font-size="26" font-weight="700" fill="#ffb553">?</text>
      </g>
    </svg>`;
  }

  function tweenNumber(from, to, ms, update) {
    const start = performance.now();
    function step(now) {
      const t = Math.min(1, (now - start) / ms);
      const e = 1 - Math.pow(1 - t, 3);
      update(from + (to - from) * e);
      if (t < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  function moveWheel(deg, animate = true) {
    const from = app.wheelDeg;
    app.wheelDeg = deg;
    const el = document.getElementById('wheelGroup');
    if (!el) return;
    if (!animate) { el.setAttribute('transform', 'rotate(' + deg + ')'); return; }
    tweenNumber(from, deg, 480, v => el.setAttribute('transform', 'rotate(' + v.toFixed(1) + ')'));
  }
  function setNeedle(which, value, animate = true) {
    const deg = -130 + value * 2.6;
    const from = app.needleAngles[which] != null ? app.needleAngles[which] : -130;
    app.needleAngles[which] = deg;
    const el = document.getElementById(which === 'facts' ? 'needle-facts' : 'needle-risk');
    if (!el) return;
    if (!animate) { el.setAttribute('transform', 'rotate(' + deg.toFixed(1) + ')'); return; }
    if (Math.abs(from - deg) < 0.5) { el.setAttribute('transform', 'rotate(' + deg.toFixed(1) + ')'); return; }
    tweenNumber(from, deg, 750, v => el.setAttribute('transform', 'rotate(' + v.toFixed(1) + ')'));
  }

  const steps = ['Руль', 'Проверка', 'Решение', 'Пробный запуск'];

  function renderBriefing(withSound = false) {
    app.phase = 'briefing';
    if (withSound) playSfx('briefing.mp3');
    app.scenario = null;
    stage.innerHTML = `<section class="briefing">
      <div class="brief-top">
        <div><span class="kicker">Сложная смена · четыре хода</span><h2>Двойные списания</h2></div>
        <p>За один заказ деньги снимают дважды. В тот же день подключили второй банк и включили автоматические повторы платежей.</p>
      </div>
      <div class="brief-grid">
        <div class="bcard"><b>Разберите спор</b><span>Кто предложит техническое решение, а кто определит допустимые потери?</span></div>
        <div class="bcard"><b>Проверьте версию</b><span>Спросите Сашу о фактах и рисках. Лишняя проверка стоит времени и доверия.</span></div>
        <div class="bcard"><b>Ограничьте ущерб</b><span>Устраните дубли с минимумом потерь. Оцените результат пробного запуска.</span></div>
      </div>
      <div class="brief-foot">
        <p>Таймера нет. Каждая ошибка снижает доверие Саши. После третьей ошибки смена заканчивается.</p>
        <div class="actions">
          <button class="btn btn-primary" type="button" data-action="start">Начать сложную смену</button>
          <button class="btn btn-ghost" type="button" data-action="practice">Тренировка · сбой кассы</button>
        </div>
      </div>
    </section>`;
    setHint('При повторе данные меняются. Перепроверьте вывод, даже если ситуация знакома.');
  }

  // Отдельные колоды не связывают выбор временной меры с исходом пробы.
  function drawFrom(items) {
    if (!decks.has(items)) decks.set(items, { remaining: [], last: null });
    const deck = decks.get(items);
    if (!deck.remaining.length) {
      deck.remaining = shuffle(items);
      if (deck.remaining.at(-1) === deck.last) deck.remaining.reverse();
    }
    deck.last = deck.remaining.pop();
    return deck.last;
  }

  function startScenario(practice = false) {
    parent.postMessage(practice ? 'banquiz:practice-started' : 'banquiz:game-started', '*');
    const sc = practice ? drawFrom(SCENARIOS) : makeIncident(drawFrom(INCIDENTS), drawFrom(TRIALS));
    Object.assign(app, {
      phase: 'play', scenario: sc, stage: 'wheel', wheelOwner: 'none',
      micromanaged: false, authorityMistake: false, attemptedBad: false,
      factsChecked: false, risksChecked: false, question: null, missed: new Set(),
      errors: 0, errCount: sc.baseErrors, badOpt: null, note: '',
      needleAngles: { facts: -130, risk: -130 }, wheelDeg: -26,
      decisionOptions: shuffle(sc.options), controlOptions: shuffle(sc.control || []),
      questions: { facts: shuffle(QUESTIONS.facts), risk: shuffle(QUESTIONS.risk) },
      wheelOptions: shuffle([
        { id: 'handoff', text: 'Саша, веди разбор. С директором согласуем предел потерь.' },
        { id: 'director', text: 'Саша, оцени варианты. Техническое решение примет директор.' },
        { id: 'self', text: 'Саша, пришли журнал. Я сверю операции и выберу план.' },
      ]),
    });
    renderCockpit();
    renderAll();
    announce(sc.test ? 'Жалобы на двойные списания.' : 'Спор об откате.');
    sfx('start');
  }

  function renderCockpit() {
    const hard = app.scenario.test;
    stage.innerHTML = `<section class="cockpit" id="cockpit">
      <div class="cab-top">
        <div class="cab-title">
          <span class="kicker">${hard ? 'Двойные списания' : 'Тренировка · сбой кассы'}</span>
          <h2 id="scene-title"></h2>
        </div>
        <div class="steps" id="steps" aria-label="Ходы">
          ${steps.slice(0, hard ? 4 : 3).map((text, i) => `<span class="st" data-st="${i + 1}"><b>${i + 1}</b> ${text}</span>`).join('')}
        </div>
      </div>
      <div class="dash">
        <button class="gauge" type="button" id="gaugeFacts" data-gauge="facts" aria-label="Проверить факты">
          ${gaugeSVG('facts')}
          <span class="gnum">ФАКТЫ</span><span class="gread" id="factsRead">?</span>
        </button>
        <div class="wheelwrap">${wheelSVG()}</div>
        <button class="gauge" type="button" id="gaugeRisk" data-gauge="risk" aria-label="Оценить риск">
          ${gaugeSVG('risk')}
          <span class="gnum">РИСК</span><span class="gread" id="riskRead">?</span>
        </button>
      </div>
      <div class="ledrow" id="ledrow">
        <div class="ledbox"><span class="led red"></span><span>${hard ? 'Жалобы' : 'Ошибки кассы'}</span><b id="errCount"></b></div>
        <div class="ledbox"><span class="led orange" id="ledLead"></span><span>За рулём</span><b id="leadName"></b></div>
        <div class="ledbox"><span class="led" id="ledTrust"></span><span>Доверие</span><b id="trustTxt"></b></div>
      </div>
      <div class="panelbox" id="scenePanel"></div>
    </section>`;
  }

  function trustValue() {
    if (app.scenario.test) return Math.max(0, TRUST - app.errors);
    return TRUST - Number(app.micromanaged) - Number(app.authorityMistake) - Number(app.attemptedBad);
  }

  function renderAll() {
    const sc = app.scenario;
    const s = app.stage;
    const stepNo = { wheel: 1, checks: 2, decision: 3, control: 4 }[s];
    const title = {
      wheel: sc.test ? 'Две версии сбоя' : 'Спор об откате',
      checks: app.wheelOwner === 'you' ? 'Вы забрали руль' : 'Проверка версии',
      decision: sc.test ? 'Временная мера' : 'План действий',
      control: 'Пробный запуск',
    };
    const hints = {
      wheel: 'Решите, кто ведёт разбор и как распределить ответственность.',
      checks: app.question ? 'Выберите один вопрос. Каждый лишний запрос задерживает решение.' : 'Проверки можно проходить в любом порядке.',
      decision: sc.test ? 'Сначала исключите все дубли. Среди безопасных мер выберите ту, при которой потеряете меньше оплат.' : 'Сопоставьте вывод Саши с журналом и рисками.',
      control: 'Ориентируйтесь на согласованные условия запуска и данные банка.',
    };
    document.getElementById('cockpit').dataset.step = s;
    setHint(app.badOpt ? 'Исправление не отменяет ошибки, уже допущенные в этой смене.' : hints[s]);
    const setText = (id, text) => { document.getElementById(id).textContent = text; };
    setText('scene-title', app.badOpt ? 'Последствия решения' : title[s]);
    document.querySelectorAll('#steps .st').forEach(el => {
      const n = Number(el.dataset.st);
      el.classList.toggle('done', n < stepNo);
      el.classList.toggle('active', n === stepNo);
    });

    const leading = app.wheelOwner === 'sasha';
    setText('wheelLetter', leading ? 'S' : '?');
    const angle = leading ? 0 : app.wheelOwner === 'you' ? 16 : -26;
    if (angle !== app.wheelDeg) moveWheel(angle);
    const canCheck = s === 'checks' && leading;
    for (const [key, checked, data] of [['facts', app.factsChecked, sc.facts], ['risk', app.risksChecked, sc.risks]]) {
      const gauge = document.querySelector(`[data-gauge="${key}"]`);
      gauge.disabled = !canCheck || checked;
      gauge.classList.toggle('clickable', !gauge.disabled);
      gauge.classList.toggle('checked', checked);
      setText(key + 'Read', checked ? data.read : '?');
      setNeedle(key, checked ? data.gauge : 0);
    }
    const trust = trustValue();
    setText('errCount', app.errCount);
    setText('leadName', leading ? 'Саша' : app.wheelOwner === 'you' ? 'вы' : 'спор');
    setText('trustTxt', trust + ' / 3');
    document.getElementById('ledTrust').className = 'led ' + (trust === 3 ? '' : trust === 2 ? 'orange' : 'red');
    document.getElementById('ledLead').className = 'led ' + (leading ? '' : app.wheelOwner === 'you' ? 'red' : 'orange');
    document.getElementById('scenePanel').innerHTML = panelHTML();
  }

  function choices(type, options) {
    return `<div class="choices">${options.map((opt, i) =>
      `<button class="choice" type="button" data-choice="${type}" data-v="${opt.id}"${app.missed.has(opt.id) ? ' disabled' : ''}>
        <span class="ck">${String.fromCharCode(65 + i)}</span><span>${esc(opt.text)}</span>
      </button>`).join('')}</div>`;
  }

  function evidence() {
    const sc = app.scenario;
    const test = sc.test;
    const matrix = test && `<table class="matrix">
      <caption>Тест на копии · дубли на 100 оплат</caption>
      <thead><tr><th>Банк</th><th>Без повтора</th><th>С повтором</th></tr></thead>
      <tbody>${[test.a, test.b].map((row, i) => `<tr><th>${i ? 'Б' : 'А'}</th><td>${row[0]}</td><td>${row[1]}</td></tr>`).join('')}</tbody>
    </table>`;
    return `<div class="evidence">
      ${app.factsChecked ? `<div class="ev"><b>${esc(sc.facts.headline)}</b><p>${esc(sc.facts.text)}</p></div>` : ''}
      ${app.risksChecked ? `<div class="ev risk">${matrix || `<b>${esc(sc.risks.headline)}</b><p>${esc(sc.risks.text)}</p>`}</div>` : ''}
    </div>`;
  }

  function panelHTML() {
    const sc = app.scenario;
    const note = app.note ? `<p class="note bad">${esc(app.note)}</p>` : '';
    if (app.badOpt) {
      return `<div class="consequence"><b>Последствие решения</b><p>${esc(app.badOpt.consequence)}</p></div>
        <div class="actions">
          <button class="btn btn-primary" type="button" data-action="retry-decision">Пересмотреть решение</button>
          <button class="btn btn-ghost" type="button" data-action="finish-bad">Принять последствия</button>
        </div>`;
    }
    if (app.stage === 'wheel') {
      return `<div class="dialogue">
        <div class="say director">${dirAvatar()}<div><b>Директор</b><p>${esc(sc.directorLine)}</p></div></div>
        <div class="say sasha">${sashaAvatar()}<div><b>Саша · инженер</b><p>${esc(sc.sashaLine)}</p></div></div>
      </div>${note}<p class="promptline">Как остановите спор?</p>${choices('wheel', app.wheelOptions)}`;
    }
    if (app.stage === 'checks') {
      const both = app.factsChecked && app.risksChecked;
      if (app.wheelOwner === 'you') {
        return `<div class="returnbox"><p>Саша прекратил проверку и ждёт ваших указаний. Команда потеряла время.</p>
          <button class="btn btn-primary" type="button" data-action="handoff">Вернуть руль Саше</button></div>`;
      }
      if (app.question) {
        const prompt = app.question === 'facts'
          ? 'Саша видел два уведомления об оплате. Что спросите в первую очередь?'
          : 'Как Саше отделить влияние банка от влияния повтора?';
        return `<p class="promptline">${prompt}</p>${choices('question', app.questions[app.question])}${note}`;
      }
      return `${evidence()}
        <p class="promptline">${both ? 'Данные собраны. Проверьте их перед решением.' : 'О чём спросите Сашу? Выберите прибор или кнопку.'}</p>
        <div class="checkrow">
          ${app.factsChecked ? '' : '<button class="chkbtn" type="button" data-action="check-facts">Проверить факты</button>'}
          ${app.risksChecked ? '' : '<button class="chkbtn" type="button" data-action="check-risks">Оценить риски</button>'}
          ${both ? '<button class="btn btn-primary" type="button" data-action="decide">Перейти к решению</button>' : ''}
          <button class="chkbtn small" type="button" data-action="micromanage">Забрать проверку себе</button>
        </div>`;
    }
    if (app.stage === 'decision') {
      const prompt = sc.test
        ? 'Саша за отключение всех повторов. Как убрать дубли и потерять минимум оплат?'
        : `Саша: «${esc(sc.proposal)}»`;
      return `${evidence()}<p class="promptline">${prompt}</p>${choices('decision', app.decisionOptions)}`;
    }
    const trial = sc.trial;
    return `<div class="evidence">
      <div class="ev"><b>Когда вернуть обычный режим</b><p>Первый дубль — стоп. Как только банк сверит 100 оплат без дублей, запускаем на всех кассах.</p></div>
      <div class="ev risk"><b>Отчёт Саши · уверенность 9 из 10</b><p>На пробных кассах 120 оплат. Ещё ${120 - trial.verified} ждут сверки. Два клиента получили по два уведомления. ${trial.duplicates ? 'Банк подтвердил один дубль.' : 'Подтверждённых дублей нет.'}</p></div>
    </div><p class="promptline">Саша проверяет исправление. Что делаем сейчас?</p>
    ${choices('control', app.controlOptions)}`;
  }

  function flashLeds() {
    const row = document.getElementById('ledrow');
    if (!row) return;
    row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash');
    setTimeout(() => row.classList.remove('flash'), 800);
  }

  function mistake(message, delay) {
    app.errors++;
    app.errCount += delay;
    app.note = message;
    if (app.scenario.test && !trustValue()) {
      finishRound('bad');
      return;
    }
    flashLeds();
    sfx('err');
    renderAll();
    announce(message);
  }

  function handoffSasha() {
    app.wheelOwner = 'sasha';
    app.stage = 'checks';
    app.note = '';
    sfx('ok');
    renderAll();
    announce('Саша ведёт проверку. Спросите о фактах и рисках.');
  }

  function micromanage() {
    app.wheelOwner = 'you';
    app.stage = 'checks';
    app.micromanaged = true;
    mistake('Саша отошёл от проверки. Верните специалисту право решения.', 3);
  }

  function chooseWheel(id) {
    if (id === 'handoff') handoffSasha();
    if (id === 'self') micromanage();
    if (id === 'director') {
      app.authorityMistake = true;
      app.missed.add(id);
      mistake('Директор ждёт технического решения от команды. Саша ждёт указаний.', 4);
    }
  }

  function requestCheck(key) {
    if (app.stage !== 'checks' || app.wheelOwner !== 'sasha') return;
    if (key === 'facts' ? app.factsChecked : app.risksChecked) return;
    app.note = '';
    if (!app.scenario.test) {
      completeCheck(key);
      return;
    }
    app.question = key;
    sfx('select');
    renderAll();
  }

  function completeCheck(key) {
    if (key === 'facts') app.factsChecked = true;
    else app.risksChecked = true;
    app.question = null;
    app.note = '';
    sfx('collect');
    renderAll();
    announce(key === 'facts' ? 'Факты проверены.' : 'Риски проверены.');
  }

  function chooseQuestion(id) {
    const opt = app.questions[app.question]?.find(q => q.id === id);
    if (!opt || app.missed.has(id)) return;
    if (opt.reply) {
      app.missed.add(id);
      mistake(opt.reply, 3);
    } else {
      completeCheck(app.question);
    }
  }

  function goDecision() {
    if (!app.factsChecked || !app.risksChecked || app.wheelOwner !== 'sasha') return;
    app.stage = 'decision';
    sfx('ready');
    renderAll();
  }

  function chooseDecision(id) {
    if (app.badOpt) return;
    const options = app.stage === 'control' ? app.controlOptions : app.decisionOptions;
    const opt = options.find(o => o.id === id);
    if (!opt) return;
    if (opt.kind === 'bad') {
      app.attemptedBad = true;
      app.badOpt = opt;
      mistake(opt.consequence, app.scenario.test ? 0 : 30);
    } else if (app.stage === 'decision' && app.scenario.test) {
      app.stage = 'control';
      sfx('ok');
      renderAll();
    } else {
      finishRound('good');
    }
  }

  function retryDecision() {
    app.badOpt = null;
    app.note = '';
    sfx('select');
    renderAll();
  }

  function buildSummary(kind) {
    const sc = app.scenario;
    const parts = [kind === 'good' ? sc.goodSummary : app.note];
    if (app.micromanaged && app.wheelOwner !== 'you') parts.push('Вы забрали проверку у Саши, и он перестал вести разбор.');
    if (app.authorityMistake) parts.push('Согласование с директором задержало проверку.');
    const extra = app.missed.size - Number(app.authorityMistake);
    if (extra) parts.push(`Лишних запросов за смену: ${extra}.`);
    if (kind === 'good' && app.attemptedBad) parts.push('Решение пришлось пересмотреть.');
    return parts.join(' ');
  }

  function finishRound(kind) {
    if (kind === 'good') parent.postMessage('banquiz:game-completed', '*');
    app.phase = 'over';
    const sc = app.scenario;
    const clean = kind === 'good' && app.errors === 0;
    sfx(clean ? 'win' : kind === 'good' ? 'ok' : 'late');
    const title = kind === 'bad'
      ? (sc.test && !trustValue() ? 'Саша вышел из разбора' : 'Решение с потерями')
      : clean ? 'Решение с первой попытки' : 'Смена завершена с ошибками';
    const cls = kind === 'bad' ? 'bad' : clean ? 'ok' : 'warn';
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.innerHTML = `<div class="result ${cls}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div><span class="kicker">${esc(sc.label)}</span><h2>${title}</h2></div>
      <div class="res-stats">
        <div class="res-stat"><b>${app.errors}</b><span>Ошибок</span></div>
        <div class="res-stat"><b>${app.errCount}</b><span>${sc.test ? 'Жалобы' : 'Ошибки кассы'}</span></div>
        <div class="res-stat"><b>${trustValue()} / 3</b><span>Доверие Саши</span></div>
        <div class="res-stat"><b>${app.micromanaged ? 'да' : 'нет'}</b><span>Микроменеджмент</span></div>
      </div>
      <p class="res-summary">${esc(buildSummary(kind))}</p>
      <p class="lesson"><b>Вывод.</b> Пусть эксперт ведёт разбор. Спросите, как он проверил версию и что заставит его передумать.</p>
      <div class="actions">
        <button class="btn btn-primary" type="button" data-action="restart">Новая смена</button>
        <button class="btn btn-ghost" type="button" data-action="briefing">К правилам</button>
      </div>
    </div>`;
    document.getElementById('cockpit').inert = true;
    stage.appendChild(overlay);
    overlay.querySelector('.btn-primary').focus({ preventScroll: true });
    announce(title);
  }

  stage.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn || btn.disabled) return;
    ensureAudio();
    const { action, gauge, choice, v } = btn.dataset;
    if (action === 'start' || action === 'practice') return startScenario(action === 'practice');
    if (action === 'restart') return startScenario(!app.scenario.test);
    if (action === 'briefing') return renderBriefing(true);
    if (app.phase !== 'play') return;
    if (gauge) return requestCheck(gauge);
    if (choice === 'wheel') return chooseWheel(v);
    if (choice === 'question') return chooseQuestion(v);
    if (choice === 'decision' || choice === 'control') return chooseDecision(v);
    if (action === 'handoff') handoffSasha();
    else if (action === 'micromanage') micromanage();
    else if (action === 'check-facts') requestCheck('facts');
    else if (action === 'check-risks') requestCheck('risk');
    else if (action === 'decide') goDecision();
    else if (action === 'retry-decision') retryDecision();
    else if (action === 'finish-bad') finishRound('bad');
  });

  soundBtn.addEventListener('click', () => {
    app.sound = !app.sound;
    soundBtn.setAttribute('aria-pressed', String(app.sound));
    soundBtn.textContent = app.sound ? 'Звук: вкл' : 'Звук: выкл';
    if (app.sound) { ensureAudio(); sfx('select'); }
  });

  renderBriefing();
})();
