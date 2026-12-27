(() => {
  'use strict';

  // В каждом разговоре показываем одну из двух удачных формулировок и пять ловушек.
  const good = (text, feedback) => ({ text, feedback, ok: true });
  const trap = (text, feedback, reply) => ({ text, feedback, reply, ok: false });

  const SETS = [
    {
      id: 'sales', title: 'Протокол встречи № 12', date: 'Вторник · 14:00 · разбор отчёта',
      first: { name: 'Костя', role: 'аналитик', initials: 'К', line: '«Кажется, я ошибся в недельном отчёте. Итог не сходится…»' },
      pressure: '«И как ты это проглядел?»',
      supportOptions: [
        good('Костя, спасибо, что поднял вопрос. Где ты заметил разницу?', 'Вы поблагодарили Костю и дали ему возможность объяснить наблюдение.'),
        good('Я тоже мог это пропустить. Расскажи, что тебя насторожило.', 'Вы признали, что тоже можете ошибиться. Косте проще показать спорное место.'),
        trap('Спасибо, что сам заметил. Я ведь за тебя поручился.', 'Напоминание о поручительстве превращает ошибку в личный долг перед вами.', '«Я помню. Не хочу тебя подвести».'),
        trap('Хорошо, что сказал. Обычно я твои цифры даже не проверяю.', 'Слово «обычно» намекает, что прежнее доверие теперь под вопросом.', '«Я тогда сначала сам всё перепроверю».'),
        trap('Давай спокойно. Что мне теперь сказать тем, кто ждёт отчёт?', 'Просьба успокоиться переходит в упрёк за чужое ожидание, пока причина ещё неизвестна.', '«Извините, что всех задержал».'),
        trap('У остальных всё сошлось. Покажешь, где именно у тебя разница?', 'Сравнение с коллегами выделяет Костю как единственного, кто не справился.', '«Тогда, наверное, дело во мне».'),
        trap('Спасибо за честность. В следующий раз приходи уже с решением.', 'Вы сделали готовое решение условием для раннего сигнала о проблеме.', '«Понял. В следующий раз сначала разберусь сам».'),
      ],
      planOptions: [
        good('Сверим суммы по дням с выгрузкой и пересчитаем итог до отправки.', 'Есть источник, способ найти пропуск и проверка результата до отправки.'),
        good('Ты сравни даты с выгрузкой, я проверю итог по исходным продажам.', 'Каждый знает свою часть сверки. Ответственность за результат остаётся общей.'),
        trap('Сверим суммы по дням. Покажешь, где ты потерял контроль?', 'Вы уже приписали Косте потерю контроля. Сверку придётся начинать с оправданий.', '«Сейчас попробую объяснить, что я делал».'),
        trap('Проверь выгрузку до трёх. Хочется обойтись без второго напоминания.', 'Срок полезен, но замечание о напоминании заранее обвиняет коллегу в ненадёжности.', '«К трём пришлю, напоминать не придётся».'),
        trap('Давай я сверю итог, а тебе пока оставим только сбор данных.', 'Под видом помощи вы отстранили аналитика от проверки до выяснения причин.', '«Хорошо, тогда просто пришлю файл».'),
        trap('Сверь итог с прошлой неделей. Если разница мала, отправляем.', 'Похожие итоги за разные недели не доказывают, что в отчёт вошли все дни.', '«А если суммы похожи просто случайно?»'),
        trap('Пришли в общий чат сверку по дням, чтобы вернуть доверие к тебе.', 'Публичная сверка стала экзаменом на доверие к человеку вместо проверки данных.', '«А можно я сначала покажу только тебе?»'),
      ],
      successReply: '«Нашёл! При выгрузке пропустили вторник. Добавлю его и проверю итог».',
      second: {
        name: 'Лена', role: 'финансы', initials: 'Л',
        earlyLine: '«Готовлю отчёт за новую неделю. Кажется, выпал один день. Сверим до отправки?»',
        lateLine: '«Клиент уже получил отчёт за новую неделю. В нём нет воскресенья…»',
        earlyPressure: '«Сколько можно ошибаться?»',
        latePressure: '«Почему ты молчала до последнего?»',
        earlyOptions: {
          supportOptions: [
            good('Лена, хорошо, что ты сказала до отправки. Что заметила?', 'Вы поддержали ранний сигнал, хотя ошибка ещё не доказана.'),
            good('Можно и не быть уверенной. Покажи, что вызвало сомнение.', 'Вы разрешили обсуждать неполные данные без требования доказать ошибку заранее.'),
            trap('Спасибо, что подняла вопрос. Надеюсь, мы не зря тормозим отправку.', 'Лене придётся оправдать задержку, если её опасения не подтвердятся.', '«Может, тогда не стоит всех задерживать?»'),
            trap('Хорошо, что ты учишься на ошибках Кости. Показывай.', 'Публичный укол в адрес Кости показывает Лене, как потом могут говорить о ней.', '«Давай лучше после созвона».'),
            trap('Я ценю твою внимательность. Давай только без лишней тревоги.', 'Сомнение уже названо лишней тревогой, хотя фактов пока нет.', '«Возможно, я просто перестраховываюсь».'),
            trap('Конечно, посмотрим. Ты ведь уже проверила это сама, правда?', 'Вопрос с ожидаемым ответом «да» затрудняет честное признание неуверенности.', '«Ну… я ещё не всё успела».'),
            trap('Спасибо. Давай в личке, чтобы у людей не было вопросов к финансам.', 'Вы связываете открытый вопрос с риском для репутации отдела.', '«Поняла, здесь больше не буду».'),
          ],
          planOptions: [
            good('До отправки сверим даты с календарём и итог с выгрузкой.', 'Проверка покажет и отсутствующую дату, и влияние пропуска на сумму.'),
            good('Я придержу письмо. Ты проверь семь дат, я сверю сумму с исходником.', 'Вы остановили отправку и распределили две независимые проверки.'),
            trap('Сверим даты. Если всё верно, ты объяснишь клиенту нашу задержку.', 'Объяснение задержки стало наказанием за сомнение, которое может не подтвердиться.', '«Тогда, может, отправим вовремя?»'),
            trap('Давай проверим итог. Если он в пределах нормы, письмо можно слать.', 'Допустимая сумма не исключает пропуск дня. Нужно проверить сами даты.', '«А как убедиться, что есть все дни?»'),
            trap('Сверь даты ещё раз и подтверди в чате, что ошибок точно нет.', 'Доказательство проверки подменено публичной гарантией безошибочности.', '«За весь отчёт я поручиться не могу».'),
            trap('Проверим вместе. Заодно покажешь новичкам, как делать не стоит.', 'Проблему ещё не подтвердили, а Лене уже отвели роль плохого примера.', '«Давайте хотя бы без новичков».'),
            trap('Пусть Костя проверит все даты. Он теперь знает цену пропуска.', 'Задача для Кости сопровождается публичным напоминанием о его промахе.', '«Не хотелось бы снова подставлять Костю».'),
          ],
          successReply: '«Воскресенья и правда нет. Хорошо, что письмо ещё не ушло».',
        },
        lateOptions: {
          supportOptions: [
            good('Лена, спасибо, что сообщила. Давай разберём, что получил клиент.', 'Вы приняли неприятную новость и оставили место для уточнений.'),
            good('Сейчас важно понять последствия. Расскажи, что уже известно.', 'Вы обозначили приоритет и пригласили Лену продолжить разговор.'),
            trap('Спасибо, что всё-таки сказала. Лучше поздно, чем никогда.', '«Всё-таки» звучит как обвинение в намеренном молчании.', '«Я правда только сейчас увидела».'),
            trap('Лена, я тебя прикрою. Надеюсь, ты запомнишь этот разговор.', 'Обещание защиты превращено в личное одолжение с намёком на последствия.', '«Я поняла. Больше не подведу».'),
            trap('Ничего, клиент привык к правкам. Не будем его беспокоить.', 'Успокоение скрывает риск, что клиент уже принимает решения по неверным данным.', '«А если он уже взял эти цифры в работу?»'),
            trap('Давай без самобичевания. Мне за нас двоих и так неловко.', 'Вы просите не винить себя и тут же сообщаете, что вам за неё стыдно.', '«Прости, что поставила тебя в такое положение».'),
            trap('Лена, хорошо, что призналась сама. Как долго ты об этом знала?', 'Вопрос предполагает, что Лена знала о пропуске и какое-то время молчала.', '«Я не пыталась это скрыть».'),
          ],
          planOptions: [
            good('Сверим отправленный файл и пришлём клиенту замену с перечнем правок.', 'Вы проверяете именно полученную версию и явно сообщаете клиенту об изменении.'),
            good('Я предупрежу клиента. Ты сверь итог с выгрузкой, вместе вышлем замену.', 'У клиента будет предупреждение и проверенная версия вместо ошибочной.'),
            trap('Обновим файл по той же ссылке, чтобы не плодить письма клиенту.', 'Клиент мог скачать первую версию. Без уведомления он не узнает о замене.', '«А если он уже скачал файл?»'),
            trap('Сверим файл и вышлем замену. В письме уточню, за кем был этот раздел.', 'Для исправления цифр не нужно публично указывать, кто за них отвечал.', '«Мне теперь ждать вопросов от всей рассылки?»'),
            trap('Исправь итог. Я проверю, можно ли снова доверить тебе отправку.', 'Проверка документа превращается в испытание профессиональной пригодности Лены.', '«Значит, отправку у меня заберут?»'),
            trap('Перешли новый отчёт с пометкой „финальный“. Детали дадим по запросу.', 'Получатель не знает, что прежние цифры неверны и какие расчёты надо обновить.', '«Как он поймёт, что старый итог использовать нельзя?»'),
            trap('Сверим отчёт вместе, когда ты объяснишь, почему не заметила раньше.', 'Срочное исправление поставлено в зависимость от личного оправдания.', '«Мне сначала восстановить, как я его проверяла?»'),
          ],
          successReply: '«Я сверю воскресенье и итог. В письме отмечу, какие цифры изменились».',
        },
      },
    },
    {
      id: 'estimate', title: 'Протокол встречи № 27', date: 'Четверг · 11:30 · сверка сметы',
      first: { name: 'Марина', role: 'сметчица', initials: 'М', line: '«Кажется, я ошиблась в смете. Сумма меньше, чем в заявках…»' },
      pressure: '«Как можно было не заметить такую сумму?»',
      supportOptions: [
        good('Марина, хорошо, что сказала. Где впервые разошлись суммы?', 'Вы отметили ценность сигнала и попросили показать наблюдение.'),
        good('Я тоже пока не вижу причины. Давай разберёмся, что мы упустили.', 'Вы разделили неопределённость с Мариной и пригласили её к разбору.'),
        trap('Спасибо за честность. От тебя я такого совсем не ожидал.', 'Вторая фраза выражает разочарование в человеке, хотя причина ещё неизвестна.', '«Мне самой очень неловко».'),
        trap('Понимаю, у всех бывает. Давай считать, что я этого не слышал.', 'Вы предлагаете скрыть расхождение. Марина остаётся с проблемой одна.', '«Тогда я попробую разобраться одна».'),
        trap('Хорошо, что сказала сейчас. Ты же помнишь, кому я тебя рекомендовал?', 'Упоминание рекомендации заставляет Марину думать о репутации вместо фактов.', '«Помню. Не хочу тебя подвести».'),
        trap('Марина, я на твоей стороне. Просто поставь себя на моё место.', 'В ответ на сомнение вы просите Марину позаботиться о ваших переживаниях.', '«Прости, что добавила тебе проблем».'),
        trap('Спасибо, что сказала. Как с твоим опытом это вышло?', 'Ссылка на опыт превращает благодарность в оценку компетентности Марины.', '«Я вообще-то такую смету не первый раз делаю».'),
      ],
      planOptions: [
        good('Сверим статьи с заявками и пересчитаем итог перед согласованием.', 'Проверка состава сметы выявит пропуск, а пересчёт покажет его влияние на итог.'),
        good('Ты сопоставь статьи с заявками, я проверю формулы и общую сумму.', 'Вы распределили проверку источников и расчёта, сохранив за Мариной её роль.'),
        trap('Сверим статьи вместе. На этот раз я лично прослежу за каждой строкой.', '«На этот раз» даёт понять, что вы больше не доверяете Марине самостоятельную работу.', '«Тогда буду ждать твоего разрешения по каждой статье».'),
        trap('Пересчитай смету. Хочется верить, что третьей версии не понадобится.', 'За пожеланием скрыт запрет принести ещё одно расхождение.', '«Поняла, следующая версия должна быть последней».'),
        trap('Сверь итог с лимитом. Если укладываемся, передаём на согласование.', 'Даже смета в пределах лимита может не включать обязательную статью.', '«Но в заявках всё равно выходит больше».'),
        trap('Проверим формулы вдвоём. Если они верны, смету можно согласовать.', 'Верные формулы не гарантируют, что в смету попали все заявки.', '«А если я пропустила статью целиком?»'),
        trap('Сверь статьи и разошли команде список своих недочётов для обучения.', 'Обучение начинается с публичного признания личных промахов ещё до сверки.', '«Я сначала проверю, точно ли это моя ошибка».'),
      ],
      successReply: '«Нашла пропущенную логистику. В заявках она есть, а в смету не попала».',
      second: {
        name: 'Олег', role: 'закупки', initials: 'О',
        earlyLine: '«График закупок ещё не согласован. Кажется, я пропустил одну из дат. Сверим?»',
        lateLine: '«График закупок уже согласовали. В нём нет поставки на понедельник…»',
        earlyPressure: '«Опять ошибки? Сколько можно?»',
        latePressure: '«Где ты был раньше?»',
        earlyOptions: {
          supportOptions: [
            good('Олег, спасибо, что предупредил до согласования. Что смущает?', 'Вы отметили своевременность вопроса и дали Олегу слово.'),
            good('Пока можем поправить график. Покажи, какая дата вызывает сомнения.', 'Олег может показать сомнительное место, даже если точной причины пока нет.'),
            trap('Давай посмотрим. Есть веская причина откладывать согласование?', 'Слово «веская» задаёт условие для обращения до того, как Олег изложил факты.', '«Тогда я сначала убежусь, что это серьёзно».'),
            trap('Спасибо, что спросил. Марина, возьмёшь на заметку?', 'Похвала Олегу оборачивается публичным упрёком Марине.', '«Я вообще не хотел никого сравнивать».'),
            trap('Конечно, посмотрим. Лишь бы это не стало нашей новой традицией.', 'Шутка даёт понять, что повторные обращения будут раздражать руководителя.', '«Я постараюсь больше не отвлекать».'),
            trap('Не переживай. Оставим это между нами, у закупок и так репутация.', 'Вы представляете само обсуждение риска как угрозу репутации отдела.', '«Понял, на встречах об этом не буду».'),
            trap('Рад, что ты наконец стал спрашивать, пока ещё можно исправить.', '«Наконец» приписывает Олегу прежние промахи в момент, когда он поступил правильно.', '«Вообще-то я и раньше предупреждал».'),
          ],
          planOptions: [
            good('Сопоставим даты и номера заявок с графиком до согласования.', 'Вы предложили сравнить записи с источником до того, как график утвердят.'),
            good('Я отложу согласование. Ты отметь в графике каждую заявку, я сверю даты.', 'Проверка охватывает и наличие заявок, и правильность дат.'),
            trap('Сравним число строк с числом заявок. Если совпало, согласуем.', 'Две одинаковые строки могут скрыть пропуск. Одного подсчёта недостаточно.', '«А если одна заявка попала в график дважды?»'),
            trap('Сверь даты до встречи. Давай не будем снова занимать время отдела.', 'Олегу дают понять, что вопрос всей команде сочтут пустой тратой времени.', '«Хорошо, обойдусь без коллег».'),
            trap('Проверим даты вместе, а на встрече объяснишь, почему нас задержал.', 'Вы заранее назначили Олега виновником задержки за своевременный вопрос.', '«Может, тогда пока не сдвигать встречу?»'),
            trap('Сверь всё с заявками. Приму график под твою личную гарантию.', 'Личная гарантия вынуждает Олега отвечать даже за ошибки в чужих заявках.', '«Я не могу поручиться за все отделы».'),
            trap('Попрошу Марину перепроверить за тебя. У неё таких вопросов меньше.', 'Вы отстраняете Олега и ставите ему в пример коллегу, которая реже спрашивает.', '«Я понял, лучше лишний раз не уточнять».'),
          ],
          successReply: '«В заявке стоит понедельник, а в графике его нет. Успеваем добавить».',
        },
        lateOptions: {
          supportOptions: [
            good('Хорошо, что сообщил. Давай выясним, кого затронул пропуск.', 'Вы приняли сообщение и помогли Олегу перейти к последствиям для поставки.'),
            good('Олег, расскажи, что уже известно о поставке. Я помогу с координацией.', 'Вы оставили Олегу роль эксперта и предложили помощь с другими участниками.'),
            trap('Спасибо, что сказал. Теперь хоть понятно, с кого спросят в пятницу.', 'Упоминание будущего взыскания превращает признание в угрозу для Олега.', '«А кто ещё об этом знает?»'),
            trap('Я понимаю. Просто у склада, в отличие от нас, второго шанса нет.', 'Сравнение перекладывает на Олега вину за ещё не выясненные последствия.', '«Я не хотел подводить склад».'),
            trap('Давай спокойно. Я пока не буду говорить, кто составлял график.', 'Слово «пока» оставляет угрозу публично назвать виноватого.', '«А при каких условиях ты скажешь?»'),
            trap('Спасибо за прямоту. Надеюсь, это последнее открытие на сегодня.', 'Олег слышит просьбу не сообщать о других проблемах, если найдёт их.', '«Тогда про вторую дату поговорим позже».'),
            trap('Олег, спасибо, что сам заметил. Где ты недосмотрел?', 'Вопрос «где ты недосмотрел» заранее возлагает вину за пропуск на Олега.', '«Я ещё не знаю, на каком этапе исчезла дата».'),
          ],
          planOptions: [
            good('Проверим заявку, пересогласуем график и сообщим складу о замене.', 'Проверка опирается на заявку, а участники получают обновлённый график.'),
            good('Я предупрежу склад. Сверь дату с поставщиком, затем заново утвердим график.', 'Вы защитили ближайшую поставку и договорились повторно утвердить дату.'),
            trap('Впиши понедельник в общую таблицу. Остальные увидят при открытии.', 'Склад и поставщик могут продолжить работать по ранее согласованной версии.', '«А если склад уже распечатал старый график?»'),
            trap('Пересогласуем дату, когда ты пояснишь всем, где был сбой с твоей стороны.', 'Исправление зависит от публичного оправдания, хотя причина ещё неизвестна.', '«Мне сначала написать объяснение?»'),
            trap('Сверим заявку и предупредим склад. От тебя жду гарантий на весь квартал.', 'Разумный первый шаг дополнен требованием гарантировать будущие события вне контроля Олега.', '«Я могу подтвердить только эту поставку».'),
            trap('Договоримся со складом устно, чтобы не согласовывать график заново.', 'У склада и закупок останутся разные договорённости о дате поставки.', '«А закупки тогда по какой дате работают?»'),
            trap('Уточни дату и отправь правку. Заодно напомни всем, из-за кого меняем план.', 'Сотрудникам нужны новые сроки. Публичное указание виновника мешает сообщать о рисках.', '«Придётся начать письмо с извинений».'),
          ],
          successReply: '«Уточню понедельник у поставщика и разошлю согласованный график складу и закупкам».',
        },
      },
    },
  ];



  const stage = document.getElementById('stage');
  const hintbar = document.getElementById('hintbar');
  const sr = document.getElementById('sr');
  const soundBtn = document.getElementById('sound');

  const app = {
    phase: 'briefing', sound: true, setOrder: [], setPtr: 0, set: null,
    scene: 1, variant: null,
    crossed: false, support: null, plan: null, answered: false, verdict: null,
    v1: null, v2: null, sceneOpts: { support: [], plan: [] },
    overlayShown: false,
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
      <path d="M0 63Q0 22 22 22Q39 22 30 35Q23 40 22 31M0 0Q35 8 65 0M0 0Q8 35 0 65M0 0Q17 15 43 12Q18 25 0 0Z" fill="none" stroke="#a67133" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="12" cy="12" r="4" fill="#a67133"/>
    </svg>`;
  }
  const corners = () => ['tl', 'tr', 'bl', 'br'].map(cornerSVG).join('');
  function cameo(initial) {
    return `<svg class="cameo" viewBox="-24 -24 48 48" aria-hidden="true">
      <circle r="22" fill="#ead5a8" stroke="#41281a" stroke-width="2"/>
      <circle r="17" fill="none" stroke="#a67133" stroke-width="1"/>
      <text x="0" y="7" text-anchor="middle" font-family="Georgia,serif" font-size="21" font-weight="700" fill="#41281a">${esc(initial)}</text>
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
    if (name === 'page') { tone(230, 0.09, 'triangle', 0.035); tone(300, 0.08, 'triangle', 0.028, 0.07); }
    if (name === 'select') tone(520, 0.05, 'triangle', 0.028);
    if (name === 'pen') { tone(900, 0.04, 'sawtooth', 0.018); tone(740, 0.05, 'sawtooth', 0.016, 0.05); }
    if (name === 'stamp') { tone(150, 0.14, 'sine', 0.07); tone(95, 0.16, 'sine', 0.05, 0.02); }
    if (name === 'ok') { tone(587, 0.09, 'sine', 0.035); tone(880, 0.13, 'sine', 0.032, 0.08); }
    if (name === 'bad') { tone(220, 0.14, 'triangle', 0.035); tone(165, 0.18, 'triangle', 0.035, 0.1); }
    if (name === 'win') [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.17, 'sine', 0.04, i * 0.09));
    if (name === 'late') { tone(330, 0.17, 'triangle', 0.035); tone(247, 0.23, 'triangle', 0.035, 0.14); }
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


  // Меняем и порядок, и саму подходящую реплику при повторной встрече с тем же сюжетом.
  const lastGood = new Map();
  function drawOptions(options, prefix) {
    const acceptable = options.filter(o => o.ok && o !== lastGood.get(options));
    const selected = shuffle(acceptable)[0];
    lastGood.set(options, selected);
    return shuffle([selected, ...options.filter(o => !o.ok)])
      .map((option, i) => ({ ...option, id: prefix + (i + 1) }));
  }

  function prepareScene() {
    const opts = currentOptions();
    app.sceneOpts = {
      support: drawOptions(opts.supportOptions, 's'),
      plan: drawOptions(opts.planOptions, 'p'),
    };
    app.crossed = false;
    app.support = app.plan = app.verdict = null;
    app.answered = false;
    renderScene();
    window.scrollTo(0, 0);
  }

  function renderBriefing() {
    if (!app.setOrder.length) app.setOrder = shuffle(SETS);
    app.phase = 'briefing'; app.set = null; app.overlayShown = false;
    stage.innerHTML = `<section class="label briefing">
      ${corners()}
      <header class="label-head">
        <span class="kicker">Конфиденциально · разбор созвона</span>
        <h2>Право на сомнение</h2>
        <div class="rule">Два разговора с командой</div>
      </header>
      <div class="briefing-grid">
        <div class="bcard"><b>1 · Перечеркните упрёк</b><span>Коллега сообщает о возможной ошибке. Нажмите на резкую фразу, которую хочется произнести первой.</span></div>
        <div class="bcard"><b>2 · Подберите ответ</b><span>Выберите одну реакцию на признание и одно действие. Сможет ли коллега рассказать больше? Поможет ли план устранить ошибку?</span></div>
        <div class="bcard"><b>3 · Проследите за последствиями</b><span>Команда слышит весь разговор. От обеих частей ответа зависит, как скоро следующий сотрудник решится сказать о проблеме.</span></div>
      </div>
      <div class="brief-foot">
        <p>В каждой части шесть вариантов. До отправки выбор можно менять. Таймера нет.</p>
        <button class="btn btn-primary" type="button" data-action="start">Открыть протокол</button>
      </div>
    </section>`;
    setHint('После каждой сцены вы увидите разбор обеих частей ответа.');
  }

  function startRound() {
    parent.postMessage('banquiz:game-started', '*');
    app.set = app.setOrder[app.setPtr++ % app.setOrder.length];
    app.scene = 1; app.variant = null; app.v1 = null; app.v2 = null;
    app.phase = 'play'; app.overlayShown = false;
    prepareScene();
    setHint('Перечеркните упрёк и выберите по одной фразе в каждой части ответа.');
    announce('Протокол открыт. Сцена первая.');
    sfx('page');
  }

  function currentOptions() {
    if (app.scene === 1) return app.set;
    const sec = app.set.second;
    return app.variant === 'early' ? sec.earlyOptions : sec.lateOptions;
  }

  function partHTML(part, title) {
    const cards = app.sceneOpts[part].map(opt =>
      `<button type="button" class="optcard" data-part="${part}" data-oid="${opt.id}" aria-pressed="false">
        <span class="mark" aria-hidden="true"></span><span>${esc(opt.text)}</span>
      </button>`).join('');
    return `<section class="part" data-section="${part}">
      <h3>${title}</h3>
      <div class="opts">${cards}</div>
    </section>`;
  }

  function renderScene() {
    const set = app.set;
    const person = app.scene === 1 ? set.first : set.second;
    const early = app.variant === 'early';
    const line = app.scene === 1 ? person.line : early ? person.earlyLine : person.lateLine;
    const pressure = app.scene === 1 ? set.pressure : early ? person.earlyPressure : person.latePressure;
    const v = app.verdict;
    const complete = v && v.supportOk && v.planOk;
    const stamp = !v ? '?' : complete ? '✓' : '×';
    const sealText = !v ? 'Протокол не заполнен' : complete ? 'Ответ принят' : 'Нужна правка';

    stage.innerHTML = `<section class="label" id="label">
      ${corners()}
      <header class="label-head">
        <h2>${esc(set.title)}</h2>
        <div class="rule">${esc(set.date)} · сцена ${app.scene} из 2</div>
      </header>
      <div class="label-body">
        <div class="col-main">
          <div class="exchange">
            <div class="dialogblock">
              <div class="speaker">${cameo(person.initials)}<b>${esc(person.name)}</b><span>${esc(person.role)}</span>
                ${app.scene === 2 ? `<span class="marginstamp ${early ? 'early' : 'late'}">${early ? 'Раннее предупреждение' : 'Поздняя правка'}</span>` : ''}
              </div>
              <p class="quote">${esc(line)}</p>
            </div>
            ${!v ? `<div class="pressure" id="pressurebox">
              <span class="plabel">Перечеркните упрёк</span>
              <button class="pstrip" type="button" data-action="cross" aria-pressed="false">
                ${esc(pressure)}<span class="pstrike" aria-hidden="true"></span>
              </button>
              <span class="pstamp" aria-hidden="true">Зачёркнуто</span>
            </div>` : ''}
          </div>
          ${v ? verdictHTML(v, person) : `<div class="answer-grid" data-active="support">
            <div class="part-tabs" role="group" aria-label="Части ответа">
              <button type="button" data-tab="support" aria-pressed="true">1. Реакция</button>
              <button type="button" data-tab="plan" aria-pressed="false">2. Действие</button>
            </div>
            ${partHTML('support', 'Реакция на признание')}
            ${partHTML('plan', 'Действие для устранения проблемы')}
          </div>
          <div class="sendline">
            <button type="button" class="btn btn-primary next-part" data-tab="plan">К действию →</button>
            <button class="btn btn-primary" type="button" data-action="answer">Ответить и сверить</button>
            <span class="warnmsg" id="warnmsg" role="status"></span>
          </div>`}
        </div>
        <aside class="label-side">
          <div class="seal ${v ? 'stamped' : ''} ${complete ? 'good' : ''}" aria-hidden="true"><b>${stamp}</b><span>${sealText}</span></div>
          <div class="sidebox">
            ${app.scene === 2 ? `<b>После первой сцены</b><div>${early
              ? 'Коллеги увидели, как можно обсудить ошибку и исправить её вместе.'
              : 'В этот раз о пропуске заговорили, когда документ уже ушёл в работу.'}</div><div class="sep"></div>` : ''}
            ${v ? `<b>По итогам ответа</b>Поддержка ${v.supportOk ? '✓' : '✗'}<br>Действие ${v.planOk ? '✓' : '✗'}` :
            `<b>Готовность ответа</b><ul>
              <li data-chk="crossed">Зачеркнуть упрёк</li>
              <li data-chk="support">Выбрать реакцию</li>
              <li data-chk="plan">Выбрать действие</li>
            </ul>`}
          </div>
        </aside>
      </div>
    </section>`;
  }

  function reviewPart(title, part, choice) {
    const example = app.sceneOpts[part].find(o => o.ok);
    return `<div class="review">
      <span class="vstamp ${choice.ok ? 'ok' : 'fail'}">${title} ${choice.ok ? '✓' : '✗'}</span>
      <p class="chosen">«${esc(choice.text)}»</p>
      <p class="vfeedback">${esc(choice.feedback)}</p>
      ${choice.ok ? '' : `<p class="alternative"><b>Можно сказать так</b><br>«${esc(example.text)}»</p>`}
    </div>`;
  }

  function verdictHTML(v, person) {
    const allGood = v.supportOk && v.planOk;
    const first = app.scene === 1;
    return `<div class="verdict">
      <div class="review-grid">
        ${reviewPart('Реакция', 'support', v.support)}
        ${reviewPart('Действие', 'plan', v.plan)}
      </div>
      <blockquote class="reply"><b>${esc(person.name)} · ${esc(person.role)}</b>${esc(v.reply)}</blockquote>
      <p class="outcome-note ${allGood ? 'safe' : 'risk'}">${esc(v.outcome)}</p>
      <div class="actions">
        <button class="btn btn-primary" type="button" data-action="continue-scene">${first ? 'Ко второй сцене →' : 'Показать итог'}</button>
      </div>
    </div>`;
  }



  /* ---------- Взаимодействие ---------- */
  function selectPart(part, manual = true) {
    const grid = stage.querySelector('.answer-grid');
    if (manual) playSfx('part-tab.mp3');
    grid.dataset.active = part;
    grid.querySelectorAll('.part-tabs button').forEach(tab => {
      tab.setAttribute('aria-pressed', String(tab.dataset.tab === part));
    });
    grid.querySelector('.part-tabs [data-tab="' + part + '"]').focus({ preventScroll: true });
    if (grid.getBoundingClientRect().top < 0) grid.scrollIntoView();
  }

  function syncSelection() {
    stage.querySelectorAll('.optcard').forEach(card => {
      const on = app[card.dataset.part] === card.dataset.oid;
      card.classList.toggle('sel', on);
      card.setAttribute('aria-pressed', String(on));
    });
    stage.querySelectorAll('[data-chk], .part-tabs button').forEach(el => {
      el.classList.toggle('done', !!app[el.dataset.chk || el.dataset.tab]);
    });
    document.getElementById('warnmsg').textContent = '';
    if (!app.crossed) setHint('Перечеркните упрёк перед отправкой ответа.');
    else if (!app.support || !app.plan) setHint('Выберите одну реакцию и одно действие.');
    else setHint('Ответ готов. До отправки вы можете изменить любую часть.');
  }

  function crossPressure() {
    if (app.phase !== 'play' || app.answered || app.crossed) return;
    app.crossed = true;
    const box = document.getElementById('pressurebox');
    box.classList.add('crossed');
    box.querySelector('.pstrip').setAttribute('aria-pressed', 'true');
    syncSelection();
    sfx('pen');
    setTimeout(() => { if (app.sound) sfx('stamp'); }, 260);
  }

  function chooseOption(part, oid) {
    if (app.phase !== 'play' || app.answered) return;
    if (part !== 'support' && part !== 'plan') return;
    if (!app.sceneOpts[part].some(o => o.id === oid)) return;
    app[part] = oid;
    sfx('select');
    syncSelection();
  }

  function evaluate() {
    const support = app.sceneOpts.support.find(o => o.id === app.support);
    const plan = app.sceneOpts.plan.find(o => o.id === app.plan);
    const reply = support.reply || plan.reply || currentOptions().successReply;
    let outcome;
    if (support.ok && plan.ok) {
      outcome = app.scene === 1
        ? 'Коллеги увидели, как можно обсудить ошибку и вместе её исправить.'
        : app.variant === 'early'
          ? 'Команда успела проверить и исправить документ до того, как он ушёл в работу.'
          : 'Теперь у команды есть план, как исправить документ и предупредить тех, кто им пользуется.';
    } else if (plan.ok) {
      outcome = 'План поможет исправить документ. После такой реакции коллеге будет труднее сообщить о следующей ошибке.';
    } else if (support.ok) {
      outcome = 'Вы поддержали коллегу. Осталось договориться, как надёжно исправить ошибку и сохранить доверие.';
    } else {
      outcome = 'Коллеге стало труднее говорить о проблеме. Пересмотрите и первую реакцию, и способ исправить ошибку.';
    }
    return { support, plan, supportOk: support.ok, planOk: plan.ok, reply, outcome };
  }

  function submitAnswer() {
    if (app.phase !== 'play' || app.answered) return;
    const fail = msg => {
      document.getElementById('warnmsg').textContent = msg;
      setHint(msg);
      sfx('bad');
    };
    if (!app.crossed) {
      stage.querySelector('.pstrip').focus();
      return fail('Сначала перечеркните упрёк.');
    }
    if (!app.support || !app.plan) {
      selectPart(app.support ? 'plan' : 'support', false);
      return fail(app.support ? 'Выберите действие.' : 'Выберите реакцию на признание.');
    }
    app.verdict = evaluate();
    app.answered = true;
    if (app.scene === 1) app.v1 = app.verdict;
    else app.v2 = app.verdict;
    if (app.v2 && app.v1.supportOk && app.v1.planOk && app.v2.supportOk && app.v2.planOk) parent.postMessage('banquiz:game-completed', '*');
    const both = app.verdict.supportOk && app.verdict.planOk;
    sfx(both ? 'ok' : 'bad');
    setHint(both ? 'Обе части ответа сработали.' : 'Сравните свой ответ с предложенной формулировкой.');
    announce(app.verdict.outcome);
    renderScene();
    window.scrollTo(0, 0);
  }

  function continueScene() {
    if (app.phase !== 'play' || !app.answered) return;
    if (app.scene === 2) return showResult();
    app.scene = 2;
    app.variant = app.v1.supportOk && app.v1.planOk ? 'early' : 'late';
    prepareScene();
    sfx('page');
    setHint('Перечеркните упрёк и выберите по одной фразе в каждой части ответа.');
    announce('Сцена вторая. ' + (app.variant === 'early' ? 'Раннее предупреждение.' : 'Поздняя правка.'));
  }

  /* ---------- Итог ---------- */
  function showResult() {
    if (app.overlayShown) return;
    const ov = stage.querySelector('.overlay'); if (ov) return;
    app.overlayShown = true;
    const set = app.set;
    const v1 = app.v1, v2 = app.v2;
    const good1 = v1.supportOk && v1.planOk;
    const good2 = v2.supportOk && v2.planOk;
    let title, cls, seal;
    if (good1 && good2) {
      title = 'Команда вовремя сообщила о проблеме'; cls = 'ok'; seal = '✓';
    } else if (good1 && !good2) {
      title = 'Второй ответ требует правки'; cls = 'warn'; seal = '×';
    } else if (!good1 && good2) {
      title = 'Удалось договориться о поздней правке'; cls = 'warn'; seal = '×';
    } else {
      title = 'Коллегам трудно говорить об ошибках'; cls = 'bad'; seal = '×';
    }
    const summary = (good1
      ? 'На этот раз в команде успели обсудить возможную ошибку заранее. '
      : 'Во второй сцене о пропуске заговорили, когда документ уже ушёл в работу. ')
      + v2.outcome;
    const stat = (label, ok) => `<div class="res-stat"><span>${label}</span><b class="${ok ? 'yes' : 'no'}">${ok ? '✓ да' : '— нет'}</b></div>`;
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.innerHTML = `<div class="result ${cls}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="res-seal ${cls === 'ok' ? 'good' : 'bad'}" aria-hidden="true">${seal}</div>
      <div><span class="kicker">${esc(set.title)} · две сцены</span><h2>${esc(title)}</h2></div>
      <div class="res-stats">
        ${stat('Сцена 1 · поддержка', v1.supportOk)}
        ${stat('Сцена 1 · план', v1.planOk)}
        ${stat('Сцена 2 · поддержка', v2.supportOk)}
        ${stat('Сцена 2 · план', v2.planOk)}
      </div>
      <p class="res-summary">${esc(summary)}</p>
      <p class="lesson"><b>Вывод.</b> Даже вежливая просьба может звучать как упрёк. Дайте коллеге высказаться и договоритесь, что проверите вместе.</p>
      <div class="actions">
        <button class="btn btn-primary" type="button" data-action="restart">Новый разговор</button>
        <button class="btn btn-ghost" type="button" data-action="briefing">К правилам</button>
      </div>
    </div>`;
    stage.querySelector('.label').inert = true;
    stage.appendChild(overlay);
    sfx(good1 && good2 ? 'win' : 'late');
    setHint(good1 && good2
      ? 'Итог: поддержка и конкретный план проверки сохранили психологическую безопасность.'
      : 'Итог: посмотрите, какая из двух частей ответа подвела и как это отразилось на второй сцене.');
    announce('Итог разговора: ' + title + '.');
    const btn = overlay.querySelector('.btn-primary');
    if (btn) btn.focus({ preventScroll: true });
  }

  /* ---------- События ---------- */
  function handleAction(action) {
    if (action === 'start') { ensureAudio(); startRound(); }
    else if (action === 'cross') { crossPressure(); }
    else if (action === 'answer') { submitAnswer(); }
    else if (action === 'continue-scene') { continueScene(); }
    else if (action === 'restart') {
      const ov = stage.querySelector('.overlay'); if (ov) ov.remove();
      app.overlayShown = false;
      ensureAudio(); startRound();
    } else if (action === 'briefing') { playSfx('briefing.mp3'); renderBriefing(); }
  }

  stage.addEventListener('click', e => {
    const actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      if (actionEl.disabled) return;
      handleAction(actionEl.dataset.action);
      return;
    }
    if (app.phase !== 'play' || app.answered || app.overlayShown) return;
    const tab = e.target.closest('[data-tab]');
    if (tab) return selectPart(tab.dataset.tab);
    const card = e.target.closest('.optcard');
    if (card) chooseOption(card.dataset.part, card.dataset.oid);
  });

  soundBtn.addEventListener('click', () => {
    app.sound = !app.sound;
    soundBtn.setAttribute('aria-pressed', String(app.sound));
    soundBtn.textContent = app.sound ? 'Звук: вкл' : 'Звук: выкл';
    if (app.sound) { ensureAudio(); sfx('select'); }
  });

  renderBriefing();
})();
