(() => {
  'use strict';

  const A = '#142344';

  const STAFF = {
    lena: { name: 'Лена', role: 'печатница · доступ к станку', ring: '#9f3023', shirt: '#9f3023', style: 0 },
    yan:  { name: 'Ян', role: 'верстальщик · числится ответственным', ring: '#b9852a', shirt: '#b9852a', style: 1 },
    anya: { name: 'Аня', role: 'корректор · видит, что происходит', ring: '#2f6b45', shirt: '#2f6b45', style: 2 },
    lead: { name: 'Вы', role: 'тимлид · постановка задачи', ring: '#20201c', shirt: '#20201c', style: 3 },
  };
  const STAFF_IDS = ['lena', 'yan', 'anya'];

  const CHECKS = [
    { key: 'owner', label: 'Один владелец' },
    { key: 'purpose', label: 'Цель' },
    { key: 'result', label: 'Результат и срок' },
    { key: 'autonomy', label: 'Право действовать' },
    { key: 'feedback', label: 'Обратная связь' },
  ];

  const NOTES = [
    {
      id: 'anyone', kind: 'bad',
      short: 'Кто-нибудь, в печать!',
      full: '«Кто-нибудь, в печать!»',
      checks: { owner: false, purpose: false, result: false, autonomy: false, feedback: false },
      duration: 4.6, endMinute: 18 * 60 + 15, finalSheets: 0, stampText: 'ПРОСТОЙ', stampClass: 'idle', badge: 'ПРОСТОЙ', finalClass: 'idle',
      steps: [
        { at: 0.2, who: 'lena', text: 'Я думала, печатью займётся кто-то другой: ко мне никто не обратился.' },
        { at: 1.2, who: 'yan', text: 'А я решил, что это к Лене — у неё же доступ к станку.' },
        { at: 2.3, who: 'anya', text: 'Полоса готова, но станок так и не запустился…' },
        { at: 3.5, who: 'lead', text: '[ Тишина в чате. 18:00 прошло, тираж 0 из 500. ]' },
      ],
      headline: 'Эффект свидетеля: «кто-нибудь» — значит никто',
      consequence: 'У просьбы нет владельца: каждый ждёт другого, станок стоит, а тираж не готов к 18:00. Ни цели, ни результата, ни срока, ни права действовать, ни сигнала готовности.',
    },
    {
      id: 'two', kind: 'bad',
      short: 'Лена и Ян, печатайте 500 к 18:00.',
      full: '«Лена и Ян, печатайте 500 к 18:00».',
      checks: { owner: false, purpose: false, result: true, autonomy: false, feedback: false },
      duration: 4.4, endMinute: 18 * 60 + 20, finalSheets: 40, stampText: 'ПОЛОМКА', stampClass: 'bad', badge: 'ПОЛОМКА', finalClass: 'jam',
      steps: [
        { at: 0.1, who: 'lena', text: 'Беру рычаг: 500 к 18:00 — понятно.' },
        { at: 0.85, who: 'yan', text: 'А я думал, это моя задача! Тоже тянусь к рычагу…' },
        { at: 1.6, who: 'lena', text: 'Стой! Дёрнул одновременно — станок зажевало лист!' },
        { at: 2.5, who: 'anya', text: 'Сколько всё-таки печатать и зачем? В записке только «500 к 18:00».' },
        { at: 3.5, who: 'lead', text: '[ Станок встал. 40 мятых листов, тираж не готов. ]' },
      ],
      headline: 'Два ответственных — ни одного владельца',
      consequence: 'Лена и Ян одновременно тянутся к рычагу: станок зажевало. В записке нет цели, права действовать и обратной связи, а ответственность размыта между двумя людьми.',
    },
    {
      id: 'control', kind: 'bad',
      short: 'Лена, выпусти 500 к 18:00. Жди моих команд по шагам.',
      full: '«Лена, выпусти 500 экземпляров к 18:00. Жди моих команд по шагам».',
      checks: { owner: true, purpose: false, result: true, autonomy: false, feedback: false },
      duration: 5.8, endMinute: 18 * 60 + 25, finalSheets: 500, stampText: 'ОПОЗДАЛИ', stampClass: 'warn', badge: 'ОПОЗДАЛИ', finalClass: 'late',
      steps: [
        { at: 0.1, who: 'lena', text: '500 к 18:00 — поняла. Жду вашей команды на каждый шаг.' },
        { at: 0.55, who: 'lead', text: 'Шаг 1: запустить станок.' },
        { at: 1.35, who: 'lena', text: 'Запустила. Жду следующую команду.' },
        { at: 2.05, who: 'lead', text: 'Шаг 2: проверить первые листы.' },
        { at: 2.75, who: 'lena', text: 'Проверила. Что дальше?' },
        { at: 3.35, who: 'lead', text: 'Шаг 3: печатать остаток тиража.' },
        { at: 4.85, who: 'lena', text: '500 готовы, но уже 18:25 — вечерняя доставка ушла без номера.' },
        { at: 5.3, who: 'lead', text: '[ Пошаговый контроль съел время. Тираж опоздал. ]' },
      ],
      headline: 'Пошаговый контроль: Лена ждёт команд',
      consequence: 'Лена послушно ждёт команды на каждом шаге, время уходит, тираж выходит в 18:25 — после срока. Не сказано, зачем нужен выпуск, и не дано право действовать самой; обратной связи тоже нет.',
    },
    {
      id: 'full', kind: 'good',
      short: 'Лена, выпусти 500 экземпляров к 18:00 для вечерней доставки. Запускай сама и сообщи, когда тираж готов.',
      full: '«Лена, выпусти 500 экземпляров к 18:00 для вечерней доставки. Запускай сама и сообщи, когда тираж готов».',
      checks: { owner: true, purpose: true, result: true, autonomy: true, feedback: true },
      duration: 4.8, endMinute: 17 * 60 + 35, finalSheets: 500, stampText: 'ГОТОВО', stampClass: 'good', badge: 'ГОТОВО', finalClass: 'good',
      steps: [
        { at: 0.1, who: 'lena', text: 'Поняла: 500 экземпляров к 18:00 для вечерней доставки. Запускаю сама, сообщу, когда тираж готов.' },
        { at: 1.2, who: 'yan', text: 'Отлично, полоса уже в машине — я не вмешиваюсь.' },
        { at: 2.5, who: 'lena', text: 'Печать идёт, листы ровные. Осталось 300 экземпляров.' },
        { at: 3.8, who: 'lena', text: 'Тираж готов: 500 экземпляров в 17:35. Успели к вечерней доставке!' },
        { at: 4.25, who: 'anya', text: 'Отмечу в плане: номер ушёл в доставку раньше срока.' },
      ],
      headline: 'Тираж готов к 18:00',
      consequence: 'Один владелец, цель, результат, право действовать и обратная связь: Лена сама запустила станок, сама проверила листы и сообщила о готовности — тираж готов в 17:35, раньше срока.',
    },
  ];

  // Каждый следующий шаг доступен только после успешного решения предыдущего.
  // В новых кейсах сотрудник отвечает на конкретную формулировку поручения.
  function note(id, short, missing, who, reply, headline, consequence, endMinute, finalSheets) {
    const good = missing.length === 0;
    return {
      id, short, full: '«' + short + '»', kind: good ? 'good' : 'bad',
      checks: Object.fromEntries(CHECKS.map(({key}) => [key, !missing.includes(key)])),
      headline, consequence, endMinute, finalSheets,
      badge: 'ПЕРЕСМОТРЕТЬ', stampText: good ? 'ПРИНЯТО' : 'СБОЙ',
      stampClass: good ? 'good' : 'warn', finalClass: good ? 'done' : 'idle',
      steps: [{at: 0.15, who, text: reply}], duration: 2.4,
    };
  }

  const CASES = [
    {
      title: 'Вечерний выпуск', job: 'Вестник тимлида', copies: 500, deadline: 18 * 60,
      summary: 'Запустите тираж для вечерней доставки. У станка один оператор.',
      roles: {lena: STAFF.lena.role, yan: STAFF.yan.role, anya: STAFF.anya.role},
      steps: [{
        title: 'Задача номера', start: 16 * 60 + 40, sheets: 0,
        task: 'Напечатать 500 экземпляров к 18:00 для вечерней доставки. Доступ к станку есть только у Лены.',
        notes: NOTES,
      }],
    },
    {
      title: 'Замена макета', job: 'Программа фестиваля', copies: 300, deadline: 15 * 60,
      summary: 'Замените устаревшую программу в очереди печати и передайте тираж оператору.',
      roles: {
        lena: 'Печатница · запускает станок, не меняет файлы',
        yan: 'Верстальщик · управляет очередью печати',
        anya: 'Корректор · утверждает текст, видит очередь',
      },
      steps: [
        {
          title: 'Номер зала изменился', start: 14 * 60, sheets: 0,
          task: 'В очереди версия 6 со старым залом. Аня утвердила версию 7. До 14:15 в очереди должна остаться только новая программа. В 15:00 курьер заберёт 300 экземпляров.',
          notes: [
            note('a','Аня, к 14:15 замени шестую версию с неверным залом на седьмую. Сама проверь очередь и пришли её снимок.',
              ['owner','autonomy'],'anya','Я вижу обе версии, но могу только утвердить текст. Очередь меняет Ян.',
              'Поручение получил человек без доступа','Аня отвечает за текст. Изменить задание на печать может только Ян.',14*60+15,0),
            note('b','Ян, чтобы гости нашли зал, к 14:15 оставь в очереди только утверждённую версию 7. Замени сам и пришли снимок очереди.',
              [],'yan','Снял шестую версию. Вот очередь на 14:10 — одно задание, версия 7, 300 экземпляров.',
              'В очереди осталась версия 7','Ян сам заменил файл. Снимок подтверждает, что задание со старым залом снято.',14*60+10,0),
            note('c','Ян, чтобы гости нашли зал, к 14:15 добавь утверждённую версию 7 в очередь. Загружай сам и пришли снимок нового задания.',
              ['result'],'yan','Версия 7 добавлена. Перед ней всё ещё стоит шестая. Какую из них запускать?',
              'Старая версия осталась первой','Новая программа загружена, но прежнее задание никто не снял. Снимок одной строки этого не покажет.',14*60+12,0),
            note('d','Ян, чтобы гости нашли зал, к 14:15 оставь только версию 7. Пришли снимок до замены, старое задание снимешь после моего ответа.',
              ['autonomy','feedback'],'yan','Снимок отправил. Пока ждал вашего ответа, наступило 14:15. В очереди ещё версия 6.',
              'Замена зависла на согласовании','Текст уже утверждён. Вы оставили за собой разрешение на замену и запросили отчёт до выполнения.',14*60+15,0),
          ],
        },
        {
          title: 'На станке старая копия', start: 14*60+10, sheets: 0,
          task: 'Ян подтвердил, что в очереди только версия 7. Лена видит на пульте сохранённую версию 6. Она может обновить данные и сверить пробный лист с новой программой. Курьер ждёт 300 верных экземпляров к 15:00.',
          notes: [
            note('a','Лена, к 15:00 выдай курьеру 300 программ версии 7. Ян уже проверил очередь, так что запускай с пульта как есть и сообщи о готовности.',
              ['result'],'lena','Отпечатала 300. На бумаге старый зал — на пульте осталась шестая версия.',
              'Тираж напечатан со старым залом','Очередь и память станка разошлись. Запуск без проверки дал 300 непригодных программ.',14*60+48,300),
            note('b','Лена, нужны 300 программ версии 7 к 15:00 для курьера. Обнови данные, пришли пробу и жди моего разрешения. В конце сообщи о готовности.',
              ['autonomy'],'lena','На пробе правильный зал. Разрешение пришло в 14:42, и курьер уехал до конца печати.',
              'Сверка превратилась в ожидание','Лена могла проверить пробный лист по утверждённому макету. Из-за лишнего согласования тираж опоздал.',15*60+12,300),
            note('c','Лена, к 15:00 нужны 300 программ версии 7 для курьера. После сверки пробы запускай сама. Как только станок заработает, напиши «готово».',
              ['feedback'],'lena','Написала «готово» на первом листе. Курьер пришёл за пачкой, а печать ещё идёт.',
              'Старт приняли за готовность','Сигнал должен означать, что все 300 верных экземпляров можно забирать. Запуск станка этого не подтверждает.',14*60+18,1),
            note('d','Лена, к 15:00 подготовь курьеру 300 программ версии 7. Если зал на пробе совпал с макетом, запускай сама. Напиши, когда вся пачка готова.',
              [],'lena','Обновила данные на пульте, сверила зал на пробе. Все 300 программ версии 7 готовы, курьер забирает.',
              'Курьер получил исправленную программу','Лена получила критерий для самостоятельного запуска и подтвердила готовность всего тиража.',14*60+52,300),
          ],
        },
      ],
    },
    {
      title: 'Два рейса и пересменка', job: 'Карты выставки', copies: 800, deadline: 12*60+30,
      summary: 'Разделите заказ между рейсами, разберитесь с нехваткой бумаги и передайте остаток новой смене.',
      roles: {
        lena: 'Печатница · у станка до 11:55',
        yan: 'Сменный оператор · принимает станок в 11:55',
        anya: 'Экспедитор · сдаёт пачки водителям, выдаёт бумагу',
      },
      steps: [
        {
          title: 'Первый водитель не ждёт', start: 11*60, sheets: 0,
          task: 'Нужны 800 карт. Первый рейс забирает ровно 300 в 11:40, второй — 500 в 12:30. Ане нужно 10 минут на упаковку каждой партии. Как поручить Лене печать для первого рейса?',
          notes: [
            note('a','Лена, для первого рейса сама отпечатай 300 карт к 11:40. Отдели пачку для Ани и сразу сообщи ей, когда можно забирать.',
              ['result'],'anya','Получила 300 карт в 11:40. На упаковку нужно десять минут, а водитель уже уезжает.',
              'Срок печати совпал с отъездом','Чтобы Аня успела упаковать карты, пачка должна быть готова не позже 11:30.',11*60+40,300),
            note('b','Лена и Аня, отвечаете вместе за первые 300 карт для первого рейса. К 11:30 сами подготовьте их к упаковке и сообщите мне о готовности.',
              ['owner'],'lena','Я ждала от Ани команды начать, а она ждала от меня пачку. К 11:30 готовы только 200.',
              'Две роли получили одну задачу','У печати и передачи водителю разные владельцы. За выпуск первых 300 карт должна отвечать Лена.',11*60+30,200),
            note('c','Лена, для первого рейса отпечатай и отдели 300 карт к 11:30. Порядок печати выбери сама. Как пачка будет готова, позови Аню на упаковку.',
              [],'anya','Лена передала 300 карт в 11:25. Упакую за десять минут. На второй рейс осталось 500.',
              'Первая пачка передана вовремя','У Лены есть свой результат и срок. Сигнал получает Аня, которой пора начать упаковку.',11*60+25,300),
            note('d','Лена, для первого рейса сама подготовь отдельную пачку из 300 карт к 11:30. Дай Ане один общий сигнал, когда закончишь все 800.',
              ['feedback'],'anya','Первые 300 уже лежали отдельно, а я ждала сообщения. До отъезда пять минут.',
              'Общий сигнал задержал первую отправку','Аня начинает упаковку по сигналу о конкретной партии. Ждать готовности всех 800 слишком долго.',11*60+35,300),
          ],
        },
        {
          title: 'Не хватает бумаги', start: 11*60+25, sheets: 300,
          task: 'Первая пачка у Ани. Из оставшихся 500 карт на обычной бумаге можно сделать 300. Заказчик разрешил до 200 на матовой. Аня выдаёт запас по запросу оператора. До 11:55 Лена успеет напечатать 300. Ян должен получить точный остаток и материал.',
          notes: [
            note('a','Лена, для второго рейса до 11:55 сама напечатай 300 на обычной бумаге и запроси у Ани матовую на 200. Сообщи Яну, сколько готово и на чём допечатать остаток.',
              [],'lena','Для второго рейса напечатала 300 на обычной. Ян, остаются 200 на матовой, бумага уже у станка.',
              'Новая смена знает точный остаток','Лена отвечает до конца смены. Замена укладывается в разрешённый объём, а Ян получил числа и материал.',11*60+55,600),
            note('b','Лена, для второго рейса до 11:55 сама отпечатай 300 на матовой, чтобы не менять бумагу в середине смены. Сообщи Яну, что ещё 200 пойдут на обычной.',
              ['result'],'anya','Заявка на 300 матовых. Заказчик разрешил только 200. Останавливаю выдачу до уточнения.',
              'Превышен лимит замены','Самостоятельность оператора ограничена условиями заказа. На матовой бумаге допустимо напечатать не более 200 карт.',11*60+35,300),
            note('c','Лена, для второго рейса до 11:55 сама напечатай 300 на обычной и запроси матовую на 200. Отметь заказ как «в работе», Ян подхватит по статусу.',
              ['feedback'],'yan','Вижу «в работе». Сколько из 500 уже напечатано и на какой бумаге продолжать?',
              'Статус скрыл остаток','Яну нужны фактический тираж и разбивка по бумаге. Общая отметка не позволяет начать без пересчёта.',11*60+55,600),
            note('d','Лена, до 11:55 напечатай 300 на обычной для второго рейса. Прежде чем брать матовую на 200, дождись моего подтверждения. Передай Яну остаток и материал.',
              ['autonomy'],'lena','Триста готовы. Подтверждения на матовую к пересменке нет, поэтому запас ещё на складе.',
              'Бумага осталась на складе','Заказчик уже дал разрешение на 200 карт. Лишнее согласование оставило следующую смену без материала.',11*60+55,600),
          ],
        },
        {
          title: 'Смена принята', start: 11*60+55, sheets: 600,
          task: 'Первый рейс увёз 300. Во второй пачке готовы 300 из 500. Лена передала станок Яну и ушла. Остаток печатаем на матовой. Водитель уедет в 12:30, Ане нужны 10 минут на упаковку. Она ждёт сигнал о полной второй партии.',
          notes: [
            note('a','Ян, сам допечатай 200 на матовой для второго рейса. К 12:20 собери пачку из 500. Вместо сообщения Ане сразу отметь в системе, что весь заказ отгружен.',
              ['feedback'],'anya','В системе заказ уже уехал. Я ещё жду сигнала, что все 500 можно упаковывать.',
              'Готовность перепутали с отгрузкой','Ян может подтвердить готовность к упаковке. Отгрузку подтвердит Аня после передачи водителю.',12*60+18,800),
            note('b','Ян, для второго рейса допечатай 200 на матовой. Сам сверь их с 300 готовыми. К 12:20 сообщи Ане, что все 500 можно забирать на упаковку.',
              [],'anya','Ян передал все 500 в 12:16. Упаковала и отдала водителю в 12:26. Оба рейса ушли вовремя.',
              'Оба рейса получили свои партии','Ян отвечает за остаток и сверку второй партии. У Ани осталось достаточно времени на упаковку и передачу водителю.',12*60+26,800),
            note('c','Ян, для второго рейса допечатай 200 на матовой. Сам проверь пачку из 500 и к 12:30 сообщи Ане, что она готова к упаковке.',
              ['result'],'anya','Получила полную пачку в 12:28. Водитель уедет раньше, чем я её упакую.',
              'На упаковку осталось две минуты','Печать и сверку нужно закончить к 12:20. В 12:30 пачка уже должна быть у водителя.',12*60+28,800),
            note('d','Ян, к 12:20 допечатай 200 на матовой для второго рейса. Сверь все 500 и после подтверждения Лены сообщи Ане, что пачка готова к упаковке.',
              ['autonomy'],'yan','Все 500 на месте. Лена уже ушла и на звонок не отвечает. Передачу пока не подтвердил.',
              'Право завершить осталось у прошлой смены','Ян принял станок и знает точный остаток. Условие дождаться Лены мешает ему передать готовую пачку.',12*60+21,800),
          ],
        },
      ],
    },
  ];

  const stage = document.getElementById('stage');
  const hintbar = document.getElementById('hintbar');
  const sr = document.getElementById('sr');
  const soundBtn = document.getElementById('sound');

  const app = {
    phase: 'briefing', sound: true, caseIndex: 0, stepIndex: 0, attempts: [],
    noteOrder: [], selected: null, tried: {}, sim: null, shownSteps: 0, raf: 0,
    stampText: '', stampClass: '', lastTick: 0,
    pressRunning: false, pressJamPlayed: false, deadlineWarned: false, stackLanded: false,
  };
  const currentCase = () => CASES[app.caseIndex];
  const currentStep = () => currentCase().steps[app.stepIndex];
  const lastStep = () => app.stepIndex === currentCase().steps.length - 1;
  const lastCase = () => app.caseIndex === CASES.length - 1;
  const role = id => currentCase().roles[id] || STAFF[id].role;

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
  const fmtClock = min => `${Math.floor(min / 60)}:${String(Math.round(min) % 60).padStart(2, '0')}`;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function avatar(who) {
    const p = STAFF[who];
    const style = p.style;
    const hair = [A, '#8e3b2d', '#39263c', '#353238'][style];
    const skin = ['#ffc095', '#ffc99c', '#c17a4c', '#f3ab7e'][style];
    const hairPath = [
      'M-17 1Q-25-30 2-29Q23-28 17 2L10-16Q2-9-13-9Z',
      'M-16-3L-22-20L-13-18L-16-28Q19-33 17-11L14-4L11-15L-12-13Z',
      'M-17-1Q-21-26 4-24L18-8L6-12L0-9L-8-15Z',
      'M-17 0Q-25-25-6-27Q17-33 18-3L9-17Q-1-10-12-12Z',
    ][style];
    return `<svg class="ava" viewBox="-46 -46 92 92" aria-hidden="true">
      <circle cx="0" cy="0" r="42" fill="#faf3e2" stroke="${p.ring}" stroke-width="4"/>
      <g transform="scale(.84)">
        ${style === 0 ? `<circle cx="13" cy="-22" r="11" fill="${hair}"/>` : ''}
        ${style === 2 ? `<circle cx="0" cy="-6" r="25" fill="${hair}"/>` : ''}
        <path d="M-25 26Q-24 13 0 11Q24 13 25 26Q0 47 -25 26Z" fill="${p.shirt}"/>
        <rect x="-6" y="4" width="12" height="16" rx="6" fill="${skin}"/>
        <rect x="-16" y="-23" width="32" height="36" rx="14" fill="${skin}"/>
        <path d="${hairPath}" fill="${hair}"/>
        <circle cx="-6" cy="-4" r="1.8" fill="${A}"/><circle cx="6" cy="-4" r="1.8" fill="${A}"/>
        <path d="M-4 4q4 4 8 0" fill="none" stroke="${A}" stroke-width="1.6" stroke-linecap="round"/>
        ${style === 3 ? `<circle cx="-7" cy="-4" r="6" fill="none" stroke="${A}" stroke-width="1.6"/><circle cx="7" cy="-4" r="6" fill="none" stroke="${A}" stroke-width="1.6"/>` : ''}
      </g>
    </svg>`;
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
    if (name === 'page') { tone(240, 0.09, 'triangle', 0.032); tone(300, 0.08, 'triangle', 0.026, 0.07); }
    if (name === 'select') tone(520, 0.05, 'triangle', 0.028);
    if (name === 'start') { tone(196, 0.1, 'triangle', 0.04); tone(294, 0.14, 'triangle', 0.035, 0.1); }
    if (name === 'clack') tone(170 + Math.random() * 40, 0.04, 'square', 0.018);
    if (name === 'thud') { tone(120, 0.16, 'sine', 0.055); tone(80, 0.2, 'sine', 0.045, 0.03); }
    if (name === 'pop') tone(540, 0.05, 'sine', 0.024);
    if (name === 'win') { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.17, 'sine', 0.04, i * 0.09)); tone(1319, 0.25, 'sine', 0.035, 0.38); }
    if (name === 'late') { tone(300, 0.18, 'triangle', 0.036); tone(230, 0.24, 'triangle', 0.036, 0.15); }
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

  /* ---------- SVG станка ---------- */
  function gearShape(r, teeth) {
    let html = '';
    const tw = r * 0.28, th = r * 0.27;
    for (let i = 0; i < teeth; i++) {
      html += `<rect x="${(-tw / 2).toFixed(1)}" y="${(-r * 1.14).toFixed(1)}" width="${tw.toFixed(1)}" height="${(r * 0.3).toFixed(1)}" rx="1.5" fill="#faf3e2" stroke="#20201c" stroke-width="2" transform="rotate(${i * 360 / teeth})"/>`;
    }
    html += `<circle r="${r}" fill="#faf3e2" stroke="#20201c" stroke-width="3"/><circle r="${(r * 0.78).toFixed(1)}" fill="none" stroke="#20201c" stroke-width="2"/>`;
    for (let i = 0; i < 5; i++) html += `<circle cx="0" cy="${(-r * 0.5).toFixed(1)}" r="${(r * 0.16).toFixed(1)}" fill="#20201c" transform="rotate(${i * 72})"/>`;
    html += `<circle r="${(r * 0.24).toFixed(1)}" fill="#20201c"/><circle r="${(r * 0.1).toFixed(1)}" fill="#faf3e2"/>`;
    return html;
  }

  function pressSVG() {
    return `<svg class="press-svg" viewBox="0 0 460 300" aria-hidden="true">
      <rect x="14" y="234" width="432" height="48" fill="#b4ac96" stroke="#20201c" stroke-width="3"/>
      <rect x="14" y="234" width="432" height="10" fill="#8f8874" stroke="#20201c" stroke-width="2"/>
      <rect x="52" y="62" width="276" height="172" fill="#ddd4bd" stroke="#20201c" stroke-width="3"/>
      <rect x="66" y="76" width="248" height="42" fill="#c9c0a7" stroke="#20201c" stroke-width="2"/>
      <path d="M66 76L96 62M122 76L152 62M178 76L208 62M234 76L264 62M290 76L314 62" stroke="#20201c" stroke-width="2" fill="none"/>
      <rect x="76" y="92" width="228" height="12" rx="6" fill="#6c6657" stroke="#20201c" stroke-width="2"/>
      <rect x="76" y="124" width="228" height="14" rx="7" fill="#6c6657" stroke="#20201c" stroke-width="2"/>
      <rect x="76" y="152" width="228" height="64" fill="#20201c"/>
      <text x="190" y="170" text-anchor="middle" font-family="Georgia,serif" font-size="20" font-weight="700" fill="#f2e8ce">ТИРАЖ ${currentCase().copies}</text>
      <text x="190" y="186" text-anchor="middle" font-family="Consolas,monospace" font-size="9.5" fill="#b9852a">${esc(currentCase().job.toUpperCase())}</text>
      <g transform="translate(192 222)"><g class="gear" id="gearBig">${gearShape(31, 12)}</g></g>
      <g transform="translate(256 230)"><g class="gear" id="gearSmall">${gearShape(21, 10)}</g></g>
      <rect x="52" y="280" width="276" height="6" fill="#20201c"/>
      <g class="sheet-out">
        <rect x="344" y="110" width="88" height="102" fill="#faf3e2" stroke="#20201c" stroke-width="2"/>
        <path d="M356 128H420M356 140H420M356 152H404M356 164H420M356 176H396" stroke="#6b665a" stroke-width="2"/>
        <rect x="356" y="188" width="46" height="10" fill="#9f3023"/>
      </g>
      <rect class="stack" id="stackRect" x="348" y="234" width="82" height="0" fill="#f2e8ce" stroke="#20201c" stroke-width="2"/>
      <g transform="translate(392 158)">
        <g class="lever-arm">
          <line x1="0" y1="0" x2="0" y2="-84" stroke="#20201c" stroke-width="8" stroke-linecap="round"/>
          <circle cx="0" cy="-88" r="13" fill="#9f3023" stroke="#20201c" stroke-width="3"/>
        </g>
        <circle r="9" fill="#20201c"/>
      </g>
      <g class="hands">
        <path d="M318 238Q340 206 366 178" fill="none" stroke="#9f3023" stroke-width="12" stroke-linecap="round"/>
        <circle cx="370" cy="174" r="11" fill="#f0c9a4" stroke="#20201c" stroke-width="2"/>
        <path d="M458 128Q432 140 408 152" fill="none" stroke="#b9852a" stroke-width="12" stroke-linecap="round"/>
        <circle cx="404" cy="154" r="11" fill="#f0c9a4" stroke="#20201c" stroke-width="2"/>
      </g>
    </svg>`;
  }

  /* ---------- Разметка ---------- */
  function mastheadHTML() {
    const job = currentCase();
    return `<header class="masthead">
      <div class="mrule"></div>
      <h2>${esc(job.job)}</h2>
      <div class="subhead"><span>Кейс ${app.caseIndex + 1} из ${CASES.length} · ${esc(job.title)}</span>
        <span><b>${job.copies} экз. к ${fmtClock(job.deadline)}</b></span>
        <span>Сейчас <b id="paperclock">${fmtClock(currentStep().start)}</b></span></div>
      <div class="mrule"></div>
    </header>`;
  }

  function renderBriefing() {
    cancelAnimationFrame(app.raf);
    app.phase = 'briefing';
    const resume = app.attempts.length > 0;
    stage.innerHTML = `<section class="paper">
      <header class="masthead"><div class="mrule"></div><h2>Вестник тимлида</h2><div class="mrule"></div></header>
      <div class="briefing-body">
        <span class="kicker">Типография · три заказа</span>
        <h2>В печать!</h2>
        <p class="brief-lead">Вы руководите типографией. Пройдите три кейса по порядку. На каждом шаге выберите одну из четырёх записок в рабочий чат и посмотрите, как команда выполнит поручение.</p>
        <div class="briefing-grid">${CASES.map((job, i) => `<div class="bcard">
          <b>${i+1} · ${esc(job.title)}</b><span>${esc(job.summary)}</span>
          <small>${i < app.caseIndex ? 'Пройдено ✓' : i > app.caseIndex ? 'После кейса '+i : 'Шаг '+(app.stepIndex+1)+' из '+job.steps.length}</small>
        </div>`).join('')}</div>
        <div class="elements" aria-label="Пять элементов поручения">
          ${CHECKS.map((c,i) => `<span class="elchip"><b>${i+1}.</b> ${esc(c.label)}</span>`).join('')}
        </div>
        <div class="brief-foot">
          <p>Если поручение не сработает, повторите этот шаг. Пройденные этапы сохраняются до закрытия игры. Таймера нет.</p>
          <button class="btn btn-primary" type="button" data-action="start">${resume ? 'Продолжить кейс '+(app.caseIndex+1) : 'Начать первый кейс'}</button>
        </div>
      </div>
    </section>`;
    setHint('Для завершения игры выполните все три заказа.');
    window.scrollTo(0,0);
  }

  function renderChoosing() {
    cancelAnimationFrame(app.raf);
    app.phase = 'choosing';
    app.sim = null;
    app.selected = null;
    const step = currentStep();
    const staff = STAFF_IDS.map(id => `<div class="staffcard">${avatar(id)}<div><b>${STAFF[id].name}</b><span>${esc(role(id))}</span></div></div>`).join('');
    const notes = app.noteOrder.map((n,i) => `<button type="button" class="note" data-nid="${n.id}" aria-pressed="false">
        <span class="nmark" aria-hidden="true"></span>
        <span class="ntext"><span class="nwho">Записка ${i+1}</span>${esc(n.short)}</span>
        ${app.tried[n.id] ? `<span class="triedmark">${esc(n.badge)}</span>` : ''}
      </button>`).join('');
    stage.innerHTML = `<section class="paper">
      ${mastheadHTML()}
      <div class="paper-grid" id="choosing">
        <div class="col-left">
          <h3 class="col-title">Команда <small>Шаг ${app.stepIndex+1} из ${currentCase().steps.length}</small></h3>
          <div class="staff">${staff}</div>
          <div class="briefbox"><b>${esc(step.title)}</b><p>${esc(step.task)}</p></div>
        </div>
        <div class="col-main">
          <h3 class="col-title">Записки в типографию <small>выберите одну из четырёх</small></h3>
          <div class="notes" id="notes">${notes}</div>
          <div class="sendrow">
            <button class="btn btn-primary" type="button" id="printbtn" data-action="print" disabled>Отправить в типографию</button>
            <span id="notehint" role="status">Сначала выберите записку.</span>
          </div>
        </div>
      </div>
    </section>`;
    setHint('Кейс '+(app.caseIndex+1)+' из '+CASES.length+' · '+step.title+'. До отправки можно изменить выбор.');
    announce(currentCase().title+'. '+step.title);
    window.scrollTo(0,0);
  }

  function beginStep() {
    app.tried = {};
    app.noteOrder = shuffle(currentStep().notes);
    if (!app.stepIndex) app.attempts[app.caseIndex] = 0;
    if (app.caseIndex === 0 && app.stepIndex === 0) parent.postMessage('banquiz:game-started', '*');
    renderChoosing();
  }

  function updateSelection() {
    document.querySelectorAll('.note').forEach(el => {
      const on = el.dataset.nid === app.selected;
      el.classList.toggle('sel', on);
      el.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const btn = document.getElementById('printbtn');
    const hint = document.getElementById('notehint');
    if (btn) btn.disabled = !app.selected;
    const index = app.noteOrder.findIndex(x => x.id === app.selected);
    if (hint) hint.textContent = index >= 0 ? `Выбрана записка ${index+1}.` : 'Сначала выберите записку.';
  }

  /* ---------- Симуляция печати ---------- */
  function renderSim() {
    stage.innerHTML = `<section class="paper">
      ${mastheadHTML()}
      <div class="sim" id="sim">
        <div class="sim-grid">
          <div class="pressbox" id="pressbox">
            <div class="press-head"><b>Печатный станок</b><span class="stamp idle" id="stamp">ОЖИДАНИЕ</span></div>
            <div class="press-wrap">${pressSVG()}</div>
            <div class="press-stats">
              <span>Отпечатано: <b id="sheets">${currentStep().sheets}</b> / ${currentCase().copies}</span>
              <span>Время: <b id="simclock">${fmtClock(currentStep().start)}</b></span>
            </div>
          </div>
          <div class="feedbox">
            <div class="feed-head"><b>Реакция сотрудников</b><span id="feednote"></span></div>
            <div class="feed" id="feed" aria-live="polite"><span class="empty">В редакции тихо…</span></div>
          </div>
        </div>
        <div class="sim-foot"><span id="simhint">Поручение отправлено в типографию…</span></div>
        <div class="breakdown hidden" id="breakdown"></div>
      </div>
    </section>`;
  }

  function startSim() {
    if (app.phase !== 'choosing') return;
    const note = app.noteOrder.find(n => n.id === app.selected);
    if (!note) return;
    ensureAudio();
    cancelAnimationFrame(app.raf);
    app.sim = { note, start: performance.now(), duration: note.duration };
    app.attempts[app.caseIndex]++;
    app.shownSteps = 0; app.stampText = ''; app.stampClass = '';
    app.lastTick = 0;
    app.pressRunning = false; app.pressJamPlayed = false; app.deadlineWarned = false; app.stackLanded = false;
    app.phase = 'sim';
    renderSim();
    window.scrollTo(0,0);
    applyPress(note, 0);
    setHint(`Поручение отправлено: ${note.short}`);
    announce('Поручение отправлено в типографию. Смотрите на станок и сотрудников.');
    sfx('start');
    app.raf = requestAnimationFrame(simFrame);
  }

  function feedAppend(step) {
    const feed = document.getElementById('feed');
    if (!feed) return;
    const first = feed.querySelector('.empty');
    if (first) first.remove();
    const p = STAFF[step.who];
    const div = document.createElement('div');
    div.className = 'fmsg ' + step.who;
    div.innerHTML = `${avatar(step.who)}<div class="fbody"><b>${esc(p.name)} · ${esc(role(step.who))}</b><p>${esc(step.text)}</p></div>`;
    feed.appendChild(div);
    feed.scrollTop = feed.scrollHeight;
    sfx('pop');
  }

  function setStamp(text, cls) {
    if (text === app.stampText && cls === app.stampClass) return;
    app.stampText = text; app.stampClass = cls;
    const el = document.getElementById('stamp');
    if (!el) return;
    el.textContent = text;
    el.className = 'stamp ' + cls;
    void el.offsetWidth;
    el.classList.add('pop');
  }

  function applyPress(note, t) {
    const press = document.getElementById('pressbox');
    if (!press) return;
    let cls = '', sheets = 0, stampText = note.stampText, stampCls = note.stampClass, running = false;
    const step = currentStep();
    const progress = clamp(t / note.duration, 0, 1);
    if (app.caseIndex > 0) {
      sheets = step.sheets + Math.round((note.finalSheets - step.sheets) * progress);
      running = progress < 1 && note.finalSheets > step.sheets;
      cls = progress === 1 ? note.finalClass : running ? 'run' : 'idle';
      if (progress < 1) {
        stampText = running ? 'ПЕЧАТЬ' : 'ПРОВЕРКА';
        stampCls = 'idle';
      }
    } else if (note.id === 'anyone') {
      cls = 'idle';
      sheets = 0;
      stampText = 'ПРОСТОЙ'; stampCls = 'idle';
    } else if (note.id === 'two') {
      if (t < 0.85) { cls = 'run'; sheets = Math.round(t / 0.85 * 40); stampText = 'ПЕЧАТЬ'; stampCls = 'warn'; running = true; }
      else if (t < 2.0) { cls = 'tug jam pull'; sheets = 40; stampText = 'ПОЛОМКА'; stampCls = 'bad'; }
      else { cls = 'jam pull'; sheets = 40; stampText = 'ПОЛОМКА'; stampCls = 'bad'; }
    } else if (note.id === 'control') {
      if (t < 0.75) { cls = 'wait'; sheets = 0; stampText = 'ЖДЁТ КОМАНДЫ'; stampCls = 'warn'; }
      else if (t < 1.35) { cls = 'run'; sheets = Math.round((t - 0.75) / 0.6 * 70); stampText = 'ПЕЧАТЬ'; stampCls = 'warn'; running = true; }
      else if (t < 2.15) { cls = 'wait'; sheets = 70; stampText = 'ЖДЁТ КОМАНДЫ'; stampCls = 'warn'; }
      else if (t < 2.75) { cls = 'run'; sheets = 70 + Math.round((t - 2.15) / 0.6 * 80); stampText = 'ПЕЧАТЬ'; stampCls = 'warn'; running = true; }
      else if (t < 3.45) { cls = 'wait'; sheets = 150; stampText = 'ЖДЁТ КОМАНДЫ'; stampCls = 'warn'; }
      else if (t < 4.8) { cls = 'run'; sheets = 150 + Math.round((t - 3.45) / 1.35 * 350); stampText = 'ПЕЧАТЬ'; stampCls = 'warn'; running = true; }
      else { cls = 'done late'; sheets = 500; stampText = 'ОПОЗДАЛИ'; stampCls = 'warn'; }
    } else if (note.id === 'full') {
      if (t < 0.25) { cls = 'run'; sheets = 0; stampText = 'СТАРТ'; stampCls = 'warn'; running = true; }
      else if (t < 3.9) {
        const p = (t - 0.25) / 3.65;
        const e = 1 - Math.pow(1 - p, 1.6);
        cls = 'run'; sheets = Math.round(500 * e); stampText = 'ПЕЧАТЬ'; stampCls = 'warn'; running = true;
      } else { cls = 'done'; sheets = 500; stampText = 'ГОТОВО'; stampCls = 'good'; }
    }
    const wasRunning = app.pressRunning;
    app.pressRunning = running;
    if (cls.includes('jam') && !app.pressJamPlayed) {
      app.pressJamPlayed = true;
      playSfx('press-jam.mp3');
    }
    if (wasRunning && !running && cls.includes('wait')) playSfx('press-wait.mp3');
    if (!app.stackLanded && cls === 'done') {
      app.stackLanded = true;
      playSfx('stack-land.mp3');
    }
    press.className = 'pressbox ' + cls;
    setStamp(stampText, stampCls);
    const sheetsEl = document.getElementById('sheets');
    if (sheetsEl) sheetsEl.textContent = String(sheets);
    const stack = document.getElementById('stackRect');
    if (stack) {
      const h = Math.round(clamp(sheets / currentCase().copies, 0, 1) * 112);
      stack.setAttribute('height', String(h));
      stack.setAttribute('y', String(234 - h));
      stack.style.display = h > 0 ? '' : 'none';
    }
    const cur = Math.round(step.start + (note.endMinute - step.start) * progress);
    if (!app.deadlineWarned && cur > currentCase().deadline) {
      app.deadlineWarned = true;
      playSfx('deadline.mp3');
    }
    const clockTxt = fmtClock(cur);
    const sc = document.getElementById('simclock');
    const pc = document.getElementById('paperclock');
    if (sc) { sc.textContent = clockTxt; sc.classList.toggle('late', cur > currentCase().deadline); }
    if (pc) { pc.textContent = clockTxt; }
    if (running && app.sound) {
      const tick = Math.floor(t / 0.16);
      if (tick !== app.lastTick) { app.lastTick = tick; sfx('clack'); }
    }
  }

  function simFrame() {
    if (app.phase !== 'sim' || !app.sim) return;
    const note = app.sim.note;
    const t = (performance.now() - app.sim.start) / 1000;
    while (app.shownSteps < note.steps.length && t >= note.steps[app.shownSteps].at) {
      feedAppend(note.steps[app.shownSteps]);
      app.shownSteps++;
    }
    applyPress(note, t);
    if (t >= app.sim.duration) {
      finishSim(note);
      return;
    }
    app.raf = requestAnimationFrame(simFrame);
  }

  function finishSim(note) {
    const good = note.kind === 'good';
    app.phase = good && lastStep() && lastCase() ? 'complete' : 'review';
    if (app.phase === 'complete') parent.postMessage('banquiz:game-completed', '*');
    app.tried[note.id] = true;
    document.getElementById('pressbox').className = 'pressbox ' + note.finalClass;
    document.getElementById('simhint').textContent = good
      ? lastStep() ? 'Кейс пройден' : 'Шаг выполнен'
      : 'Поручение требует правки';
    const bd = document.getElementById('breakdown');
    bd.className = 'breakdown ' + (good ? 'good' : 'bad');
    bd.innerHTML = breakdownHTML(note);
    document.getElementById('sim').classList.add('finished');
    const feed = document.getElementById('feed');
    feed.scrollTop = feed.scrollHeight;
    sfx(good ? 'win' : 'late');
    setHint(app.phase === 'complete' ? 'Мини-игра пройдена. Все три заказа выполнены.' : note.headline + '.');
    announce(bd.querySelector('h3').textContent + '. ' + note.consequence);
    bd.scrollIntoView({block:'nearest'});
  }

  function breakdownHTML(note) {
    const good = note.kind === 'good';
    const complete = app.phase === 'complete';
    const checks = CHECKS.map(c => {
      const ok = note.checks[c.key];
      return `<div class="chk ${ok ? 'yes' : 'no'}"><span class="mk" aria-label="${ok ? 'Есть' : 'Нет'}"></span><span>${esc(c.label)}</span></div>`;
    }).join('');
    const summary = complete ? `<div class="briefing-grid" id="results">${CASES.map((job,i)=>`<div class="bcard">
      <b>✓ ${esc(job.title)}</b><span>Шаги ${job.steps.length}/${job.steps.length} · Попытки ${app.attempts[i]}</span></div>`).join('')}</div>` : '';
    const action = complete ? 'restart' : good ? 'next' : 'retry';
    const caption = complete ? 'Сыграть все три кейса ещё раз' : !good ? 'Попробовать другое поручение' :
      lastStep() ? 'Перейти к кейсу '+(app.caseIndex+2)+' →' : 'Следующий шаг →';
    return `<div class="bd-head ${good ? 'good' : 'bad'}">
        <div><span class="kicker">${complete ? 'Пройдено 3 из 3' : 'Разбор поручения'}</span>
          <h3>${complete ? 'Все три заказа выполнены!' : esc(note.headline)}</h3></div>
      </div>
      <div class="checks" aria-label="Пять элементов поручения">${checks}</div>
      <blockquote class="bd-quote"><b>Текст поручения</b>${esc(note.full)}</blockquote>
      <p class="bd-consequence">${esc(note.consequence)}</p>
      ${summary}
      <div class="actions">
        <button class="btn btn-primary" type="button" data-action="${action}">${caption}</button>
        ${good ? '' : '<button class="btn btn-ghost" type="button" data-action="briefing">К правилам</button>'}
      </div>`;
  }

  /* ---------- События ---------- */
  function handleAction(action) {
    if (action === 'print') return startSim();
    if (action === 'start' && app.phase === 'briefing') {
      if (app.attempts.length) renderChoosing();
      else beginStep();
    } else if (action === 'restart' && app.phase === 'complete') {
      app.caseIndex = app.stepIndex = 0;
      app.attempts = [];
      beginStep();
    } else if (app.phase === 'review') {
      const passed = app.sim.note.kind === 'good';
      if (action === 'next' && passed) {
        if (lastStep()) {
          app.caseIndex++;
          app.stepIndex = 0;
        } else app.stepIndex++;
        beginStep();
      } else if (action === 'retry' && !passed) {
        renderChoosing();
      } else if (action === 'briefing' && !passed) {
        renderBriefing();
      } else return;
    } else return;
    sfx('page');
  }

  stage.addEventListener('click', e => {
    const actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      if (actionEl.disabled) return;
      handleAction(actionEl.dataset.action);
      return;
    }
    if (app.phase !== 'choosing' || app.sim) return;
    const noteEl = e.target.closest('.note');
    if (noteEl) {
      ensureAudio();
      app.selected = noteEl.dataset.nid;
      updateSelection();
      sfx('select');
      setHint('Записка выбрана. Нажмите «Отправить в типографию», чтобы увидеть последствия.');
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
