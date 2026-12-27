(() => {
  'use strict';

  // Порядок реплик соответствует dialogue.txt. Выбор не зависит от темпа озвучки.
  const lines = [
    "Даш, в триста пятнадцатом не работает проектор. Переносим мастер-класс в триста пятый.",
    "В триста пятый, на том же этаже?",
    "Да, всё верно. У старого зала уже кто-нибудь есть?",
    "Там Лёша. Слушай, к нему уже люди подходят.",
    "Попроси его до половины одиннадцатого встречать гостей у старого зала и направлять в новый.",
    "Угу, сейчас ему напишу.",
    "И ещё, Даш, разошли участникам новый номер зала. Начинаем в десять пятнадцать.",
    "Так, пишу… Зал триста пять, начало в десять пятьдесят.",
    "Отлично, отправляй. Я за спикером."
  ];
  const notes = {
    1: 'Даша повторила новый номер зала, и Антон подтвердил его. Здесь проверка состоялась.',
    3: 'Антон спросил, кто у зала. Даша ответила по существу. Поручение прозвучит дальше.',
  };
  const cases = {
    5: {
      title: 'Встреча гостей',
      outcome: 'Лёша остаётся у зала 315 до 10:30 и направляет гостей в зал 305.',
      steps: [
        {
          question: 'Что Антону стоит спросить, прежде чем перейти к рассылке?',
          choices: [
            ['Даш, что именно ты напишешь Лёше про место и время дежурства?'],
            ['Даш, ты ведь поняла, что Лёша нужен там до половины одиннадцатого?', 'На такой вопрос достаточно ответить «да». Вы ещё не знаете, куда Даша отправит Лёшу.'],
            ['Как напишешь, поставь плюс в чате, чтобы я видел, что всё ушло.', 'Плюс подтвердит отправку. Какое поручение получит Лёша?'],
            ['Даш, повтори, пожалуйста, какой у нас теперь зал.', 'Даша может помнить номер нового зала и ошибиться с местом встречи гостей.'],
          ],
        },
        {
          reply: 'Напишу, чтобы он до половины одиннадцатого встречал всех у триста пятого.',
          question: 'Как ответите Даше?',
          choices: [
            ['У нового зала гости уже на месте. Лёша нужен у старого, у 315-го. Как теперь звучит поручение?'],
            ['Со временем всё верно. Отправляй, пока люди не разошлись.', 'Время совпало. Если Лёша уйдёт к залу 305, у старого зала гостей никто не встретит.'],
            ['Пусть Лёша сам решит, где встать. Главное, чтобы люди нашли дорогу.', 'Теперь место встречи придётся угадывать Лёше. Он может уйти от старого зала.'],
            ['Стоп, пусть встречает у старого. Сразу пиши ему, я побежал.', 'Вы назвали нужное место, но пока не услышали поручение после исправления.'],
          ],
        },
        {
          reply: 'Лёша до десяти тридцати стоит у триста пятнадцатого и направляет гостей в триста пятый.',
          question: 'Что скажете перед отправкой?',
          choices: [
            ['Всё верно. У 315-го до 10:30, оттуда в 305-й. Передай Лёше и попроси подтвердить.'],
            ['Верно, пусть стоит у 315-го до начала мастер-класса.', 'Начало в 10:15. Опоздавшие гости останутся без помощи на четверть часа.'],
            ['Ты уверена, что теперь правильно поняла? Повтори ещё раз.', 'Даша уже назвала место, время и маршрут. Теперь ей нужно ваше подтверждение.'],
          ],
        },
      ],
    },
    7: {
      title: 'Рассылка участникам',
      outcome: 'В рассылке указаны зал 305 и начало в 10:15. Гости не опоздают на 35 минут.',
      steps: [
        {
          question: 'Что Антону нужно сказать вместо «Отлично, отправляй»?',
          choices: [
            ['Стоп, я услышал «десять пятьдесят». Начало в 10:15. Прочитай, пожалуйста, исправленный текст.'],
            ['Да, 305-й зал. Добавь «третий этаж» и сразу отправляй.', 'Зал совпал, но в сообщении осталось другое время начала.'],
            ['Проверь время по календарю и отправляй, если всё нормально.', 'Вы слышали конкретное расхождение. Назовите его и проверьте, что увидят гости.'],
            ['Даш, у тебя точно 10:15? Если да, рассылай.', 'Легко сказать «да» и оставить в черновике 10:50. Попросите прочитать текст после правки.'],
          ],
        },
        {
          reply: 'Исправила. Читаю с экрана. «Мастер-класс пройдёт в зале триста пять. Начало в десять пятнадцать».',
          question: 'Как завершить сверку?',
          choices: [
            ['Да, зал 305, начало в 10:15. Всё верно, отправляй участникам.'],
            ['Да, 10:15. Напомни ещё, что собираемся у 315-го.', 'У 315-го останется Лёша. Участники должны идти прямо в 305-й зал.'],
            ['На всякий случай перешли текст Лёше, он проверит ещё раз.', 'Оба значения уже совпали. Даша ждёт вашего решения об отправке.'],
          ],
        },
      ],
    },
  };

  const $ = id => document.getElementById(id);
  const completed = new Set();
  const attempted = new Set();
  const effect = name => window.callPlayer?.effect?.(name);
  let active, step, selected, lost, choices;
  const score = () => Math.max(0, 300 - lost);

  function message(text, error = false) {
    $('message').textContent = text;
    $('message').classList.toggle('error', error);
  }
  function status() {
    $('score').textContent = 'Баллы ' + score() + '/300';
    $('progress').innerHTML = `<div>Замкнуто <b>[${completed.size}/2]</b></div>
      <div>Потери <b>[${lost}]</b></div>`;
  }
  function select(index, focus = false) {
    const buttons = $('stage').querySelectorAll('button:not(:disabled)');
    if (!buttons.length) return;
    selected = (index + buttons.length) % buttons.length;
    buttons.forEach((b, i) => {
      b.classList.toggle('selected', selected === i);
      b.tabIndex = selected === i ? 0 : -1;
    });
    if (focus) buttons[selected].focus();
  }
  function menu(title, task, body) {
    $('caption').textContent = title;
    $('stage').innerHTML = body;
    $('task').innerHTML = task;
    $('record').setAttribute('aria-current', active == null ? 'page' : 'false');
    status();
    select(0);
    window.scrollTo(0, 0);
  }
  function transcript() {
    active = null;
    const review = completed.size === 2;
    const rows = lines.map((line, i) => {
      const tag = i % 2 ? 'button' : 'div';
      return `<${tag} class="row ${completed.has(i) ? 'done' : ''}" data-line="${i}" ${review || completed.has(i) ? 'disabled' : ''}>
        <span class="num">0${i+1}</span><span class="who">${i%2 ? 'Даша' : 'Антон'}</span><span>${line}</span>
      </${tag}>`;
    }).join('');
    menu('Смена зала  /  Zoom  09:57', review ? '<p class="yellow">Оба пропуска найдены. Зелёным отмечены ответы, которые требовали проверки.</p>' : `<p>Антон организует мастер-класс. Даша координирует гостей. До начала 18 минут.</p>
      <p class="yellow">После каких двух ответов Даши Антон пропустил проверку?</p>
      <p>Выберите одну из её реплик и продолжите разговор за Антона.</p>`, rows + (review ? '<button class="choice" data-result>К результату ►</button>' : ''));
    if (review) return message('Завершённый разговор. Можно переслушать запись или вернуться к результату.');
    message(completed.size ? 'Один контур замкнут. Найдите второе упущение.' : 'Прослушайте звонок или прочитайте запись. Выбирайте реплики Даши в любом порядке.');
  }
  function miss(key, reason, penalty) {
    const cost = attempted.has(key) ? 0 : penalty;
    attempted.add(key);
    lost += cost;
    status();
    if (!cost) effect('mistake-repeat.mp3');
    else if (penalty >= 20) effect('wrong-reply.mp3');
    else effect('wrong-line.mp3');
    message((cost ? '−' + cost + '  ' : '') + reason, true);
  }
  function showStep() {
    const item = cases[active];
    const current = item.steps[step];
    choices = current.choices.slice();
    for (let i = choices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [choices[i], choices[j]] = [choices[j], choices[i]];
    }
    const replies = choices.map(([text], i) => `<button class="choice" data-answer="${i}"><span>[${i+1}]</span>${text}</button>`).join('');
    menu(item.title + '  /  ' + (step + 1) + ' из ' + item.steps.length,
      `<p class="yellow">${current.question}</p><p>Выберите одну реплику Антона.</p>
       <button class="back" data-back>◄ К записи</button>`,
      `<div class="exchange"><p><b>Антон</b> ${lines[active-1]}</p><p><b>Даша</b> ${current.reply || lines[active]}</p></div>${replies}`);
    message(step ? 'Даша уточнила ответ. Сверьте его с исходным поручением.' : 'Разрыв найден. Продолжите разговор с этого места.');
  }
  function showResult() {
    const item = cases[active];
    active = 'result';
    const all = completed.size === 2;
    menu(all ? 'Оба контура замкнуты' : 'Контур замкнут',
      all ? '<p class="yellow">Итог сеанса</p><p>Перед отправкой Даша прочитала текст, а Антон сверил место и время.</p>' : '<p>Теперь найдите второе упущение в записи звонка.</p>',
      `<div class="summary">${(all ? Object.values(cases) : [item]).map(c => `<p><b>${c.title}</b><br>${c.outcome}</p>`).join('')}
       ${all ? '<p class="yellow">Сигнал → повтор → проверка</p><p>Попросите исполнителя назвать действие своими словами. Исправьте расхождения и подтвердите точный ответ.</p>' : ''}</div>
       <button class="choice" ${all ? 'data-again' : 'data-back'}>${all ? 'Начать заново' : 'Вернуться к записи'} ►</button>`);
    message(all ? 'Проверка завершена. Ваш результат — ' + score() + ' из 300.' : item.outcome);
  }
  function restart() {
    parent.postMessage('banquiz:game-started', '*');
    window.callPlayer.rewind();
    completed.clear();
    attempted.clear();
    lost = 0;
    transcript();
  }
  function back() {
    if (active != null) {
      effect('transcript.mp3');
      transcript();
    } else if (completed.size === 2) showResult();
  }
  $('stage').addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button || button.disabled) return;
    select([...$('stage').querySelectorAll('button:not(:disabled)')].indexOf(button));
    const data = button.dataset;
    if ('result' in data) return showResult();
    if ('again' in data) return restart();
    if ('back' in data) return back();
    if ('line' in data) {
      const index = Number(data.line);
      if (notes[index]) return miss('line'+index, notes[index], 10);
      window.callPlayer.pause();
      active = index;
      step = 0;
      effect('gap-found.mp3');
      showStep();
    } else if ('answer' in data) {
      const [text, reason] = choices[data.answer];
      if (reason) return miss(text, reason, 20);
      if (++step === cases[active].steps.length) {
        completed.add(active);
        if (completed.size === 2) {
          effect('loop-both.mp3');
          parent.postMessage('banquiz:game-completed', '*');
        } else effect('loop-one.mp3');
        showResult();
      } else {
        effect('step-ok.mp3');
        showStep();
      }
    }
  });
  $('task').onclick = e => { if (e.target.closest('[data-back]')) back(); };
  const popup = $('popup');
  function openDialog(reset) {
    window.callPlayer.pause();
    $('modalTitle').textContent = reset ? 'Сбросить результат?' : 'Справка';
    $('modalBody').innerHTML = reset ? '<p>Текущие баллы и ответы будут сброшены.</p>' :
      `<p>Прослушайте запись или прочитайте диалог. Выберите ответ Даши, после которого Антон поспешил перейти к следующему делу.</p>
      <p>За неверно выбранный момент снимается 10 баллов, за ошибочную реплику — 20. Одна и та же ошибка учитывается один раз.</p>
      <p>Кнопка «Связь» переключает обработку звука. К записи можно вернуться в любой момент. Завершённые задания сохранятся.</p>`;
    popup.querySelector('[value=again]').hidden = !reset;
    popup.returnValue = '';
    popup.showModal();
  }
  popup.querySelectorAll('button').forEach(button => {
    button.onclick = () => popup.close(button.value);
  });
  popup.onclose = () => {
    if (popup.returnValue === 'again') {
      effect('reset.mp3');
      restart();
    }
  };
  $('help').onclick = () => openDialog(false);
  $('reset').onclick = () => openDialog(true);
  $('record').onclick = () => {
    if (active != null) {
      effect('transcript.mp3');
      transcript();
    }
  };

  document.addEventListener('keydown', e => {
    if (popup.open || e.altKey || e.ctrlKey || e.metaKey || e.target.type === 'range') return;
    const key = e.key;
    if (key === 'ArrowDown' || key === 'ArrowUp') select(selected + (key === 'ArrowDown' ? 1 : -1), true);
    else if (key === 'ArrowLeft' || key === 'ArrowRight') window.callPlayer.seek(key === 'ArrowLeft' ? -5 : 5);
    else if (key === 'F1') openDialog(false);
    else if (key === 'Escape') back();
    else if (key === ' ' && !e.repeat) $('play').click();
    else if (key === 'Enter' && !e.repeat && !e.target.closest('button')) $('stage').querySelector('.selected')?.click();
    else return;
    e.preventDefault();
  });
  restart();
})();
