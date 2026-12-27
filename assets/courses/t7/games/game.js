(() => {
  'use strict';

  const people = {
    olia: ['Оля','Оргкомитет','Координатор'],
    lev: ['Лев','Склад','Начальник смены'],
    yan: ['Ян','Склад','Комплектовщик'],
    anya: ['Аня','Транспорт','Диспетчер'],
    sasha: ['Саша','Транспорт','Логист'],
  };
  const names = Object.keys(people);
  const partner = {lev:'yan', yan:'lev', anya:'sasha', sasha:'anya'};
  const lines = {
    "olia": "К девяти утра у северных ворот нужны четыреста стартовых пакетов. Ещё двести ждём там же до половины десятого. Потом трассу перекроют.",
    "lev": "На рампе уже четыреста пакетов, их можно грузить. Вторую партию, ещё двести штук, соберём к половине девятого.",
    "yan": "По складу у нас так. Четыреста пакетов уже готовы к погрузке. Остальные двести будут на рампе в восемь тридцать.",
    "anya": "В большой фургон входят четыреста пакетов, он свободен с восьми двадцати. В малый — двести, он свободен с восьми сорока. До северных ворот ехать полчаса.",
    "sasha": "До северных ворот полчаса езды. Машина на четыреста пакетов свободна с восьми двадцати, на двести — с восьми сорока.",
    "lev-update": "Только что звонили с упаковки. Вторая партия задерживается. Последние двести пакетов можно будет забрать только в восемь пятьдесят пять.",
    "yan-update": "Поправка по второй партии! Ждём браслеты. Раньше восьми пятидесяти пяти последние двести пакетов не отдадут.",
    "anya-update": "Водитель прислал новую схему. С девяти северные ворота закроют для машин. После девяти разгружаемся у западных. Туда ехать на десять минут дольше.",
    "sasha-update": "Сейчас уточнил у охраны. В девять северный въезд закрывают. Кто не успеет, едет к западным воротам. На этот маршрут нужно на десять минут больше."
  };
  const openings = [
    ['Стоп, по одному. Оля, сначала условия приёмки. Затем по одному от склада и транспорта. Остальные — только с поправками.'],
    ['Оля, расскажи, что ждут на месте. Лев и Ян, потом каждый доложите по своей ведомости. Аня, Саша, вы следом.',
      'У склада одна ведомость на двоих, у транспорта один график. Два отчёта от каждой пары продублируют данные.'],
    ['Сначала Оля, потом один от склада и один от транспорта. Все остальные до конца созвона отключают звук и чат.',
      'Порядок задан, но у напарников нет способа предупредить об изменениях. Оставьте им возможность вмешаться через чат.'],
    ['Склад и транспорт, выберите по одному представителю. У кого сведения срочнее, начинайте, Оля потом сверит.',
      'Оба отдела считают свои данные срочными. Нужен первый спикер и понятный порядок передачи слова.'],
  ];
  const $ = id => document.getElementById(id);
  const stage = $('stage');
  const name = id => people[id][0];
  const team = id => people[id][1];
  const shuffle = values => {
    const list = [...values];
    for (let i=list.length-1;i>0;i--) {
      const j = Math.floor(Math.random()*(i+1));
      [list[i],list[j]]=[list[j],list[i]];
    }
    return list;
  };
  const label = (act, text, primary=false, disabled=false) =>
    `<button data-act="${act}" class="${primary?'primary':''}" ${disabled?'disabled':''}>${text}</button>`;
  const actions = (...buttons) => `<div class="actions">${buttons.join('')}</div>`;
  const meters = Array.from({length:13},()=>'<i></i>').join('');
  let state, previous;
  let muted = false;
  const effectAudios = new Set();
  function playSfx(file) {
    if (muted) return;
    try {
      const audio = new Audio('audio/' + file);
      effectAudios.add(audio);
      const done = () => effectAudios.delete(audio);
      audio.onended = done;
      audio.onerror = done;
      audio.play().catch(done);
    } catch {}
  }
  function notice(text, bad=false) {
    $('notice').textContent = text;
    $('notice').classList.toggle('bad',bad);
  }
  function brief(playBriefing = false) {
    mixer.stop();
    if (playBriefing) playSfx('briefing.mp3');
    state = {phase:'brief'};
    $('steps').textContent='Практикум  /  фасилитация';
    $('restart').hidden=true;
    stage.innerHTML = `<div class="intro">
      <div class="intro-copy">
        <span class="tag">Городской забег &nbsp; / &nbsp; 08:10</span>
        <h1>Один микрофон</h1>
        <p class="lead">Участники уже едут на старт. На складе ещё собирают пакеты, а через 80 минут перекроют трассу.</p>
        <p>Вы ведёте созвон. Пять коллег говорят одновременно. Выясните, как доставить 600 пакетов двумя машинами, и не пропустите срочную поправку.</p>
        ${label('start','Начать созвон &nbsp; →',true)}
      </div>
      ${mixerDrawing}
    </div>
    <div class="spec">
      <div><small>01 &nbsp; Оргкомитет</small>Оля<span>Условия приёмки</span></div>
      <div><small>02 &nbsp; Склад</small>Лев и Ян<span>Одна ведомость сборки</span></div>
      <div><small>03 &nbsp; Транспорт</small>Аня и Саша<span>Один график машин</span></div>
    </div>`;
    notice('В начале созвона голоса звучат одновременно. Можно пройти игру без звука.');
  }
  function start() {
    parent.postMessage('banquiz:game-started', '*');
    const update = previous ? (previous==='Склад'?'Транспорт':'Склад') : (Math.random()<.5?'Склад':'Транспорт');
    previous=update;
    state = {
      phase:'chaos', update, order:shuffle(names), openings:shuffle(openings),
      queue:[], index:0, history:[], deductions:[], penalties:new Set(), choice:[], failedPlans:0, current:null,
    };
    $('restart').hidden=false;
    render();
    mixer.overlap(names);
  }
  const planPenalty = 15;
  function callScore() { return Math.max(0,100-state.deductions.reduce((sum,d)=>sum+d.cost,0)); }
  function score() { return Math.max(0,callScore()-state.failedPlans*planPenalty); }
  function penalty(key,cost,title,message,sound='protocol-error.mp3') {
    const fresh=!state.penalties.has(key);
    if(fresh){
      state.penalties.add(key);
      state.deductions.push({title,cost});
      if (sound) playSfx(sound);
    }
    render();
    notice((fresh?'−'+cost+'  ·  ':'')+message,true);
  }
  function strip(id,n) {
    const s=state;
    const pos=s.queue.indexOf(id);
    const live=s.phase==='chaos'||(s.phase==='talk'&&s.current===id&&!s.ended);
    const next=s.phase==='ready'&&s.queue[s.index]===id;
    const queued=pos>=0;
    const heard=s.history.some(entry=>entry.id===id);
    const can=['queue','ready'].includes(s.phase)||(s.phase==='talk'&&!s.ended);
    const status=live?'В эфире':heard?'Завершено':queued?'№ '+(pos+1):s.phase==='queue'?'+ В очередь':'Резерв';
    return `<button class="strip ${live?'live':''} ${next?'next':''} ${queued?'queued':''}" data-channel="${id}"
        aria-label="${name(id)}, ${team(id)}, ${status}" ${can?'':'disabled'}>
        <span class="channel-no">CH &nbsp; 0${n+1}</span><strong>${name(id)}</strong>
        <span class="team">${team(id)}</span>
        <span class="rack">
          <span class="scale"><i>0</i><i>10</i><i>20</i><i>∞</i></span>
          <span class="fader"><span class="cap"></span></span>
          <span class="meter" style="--delay:-${(n+1)*.19}s">${meters}</span>
        </span>
        <span class="chip">${status}</span>
      </button>`;
  }
  function board() {
    const s=state;
    const order=s.queue.map((id,i)=>`<span class="${i===s.index?'now':''}">${i+1}. ${name(id)}</span>`);
    return `<div class="console">
      <div class="panel-top"><span>Пульт ведущего</span><span class="${s.phase==='chaos'?'bad':''}">${s.phase==='chaos'?'● Перегрузка':s.phase==='talk'&&!s.ended?'● В эфире':'○ Ожидание'}</span></div>
      <div class="channels">${s.order.map(strip).join('')}</div>
      <div class="order"><small>Очередь</small>${order.length?order.join(' → '):'Не задана'}</div>
    </div>`;
  }
  function optionList(list,action) {
    return `<div class="options">${list.map((item,i)=>`<button data-act="${action}" data-i="${i}">${item[0]}</button>`).join('')}</div>`;
  }
  function miniLog() {
    return `<div class="log">${state.history.map(h=>`<p><b>${name(h.id)}</b> ${h.short}</p>`).join('')}</div>`;
  }
  function instructions() {
    const s=state;
    switch(s.phase) {
      case 'chaos':
        return `<h2>Пять голосов сразу</h2><p>Как остановите перебивания и зададите порядок?</p>${optionList(s.openings,'opening')}`;
      case 'queue':
        return `<h2>Назначьте спикеров</h2><p>Сначала условия приёмки. Затем склад и транспорт в любом порядке. В каждом отделе коллеги видят одни и те же данные.</p>
          <p>Нажмите на канал или поднимите его фейдер. Повторное нажатие убирает человека из очереди.</p>
          ${actions(label('lock','Утвердить очередь',true,s.queue.length!==3),label('clear','Очистить'))}`;
      case 'ready':
        return `<h2>Передайте слово</h2>${miniLog()}<p>Откройте канал следующего спикера по имени.</p>${actions(label('next','Открыть микрофон · '+name(s.queue[s.index]),true))}`;
      case 'talk': {
        const id=s.current;
        const key=id+(s.correction?'-update':'');
        const prompt=s.correction?'Поправка из резерва':people[id][2];
        return `<small>${prompt}</small><h2>${name(id)} · ${team(id)}</h2>
          <p class="quote">«${lines[key]}»</p>
          ${s.chat?chatBlock():''}
          ${actions(label('heard',s.ended?'Продолжить':'Прочитано · дальше',true),label('replay','Повторить'))}`;
      }
      case 'chat':
        return `<h2>Запрос на включение</h2>${chatBlock()}
          <p>Во время доклада ${name(s.chat.id)} просит микрофон. Как отреагируете?</p>
          ${optionList(s.chat.actions,'moderate')}`;
    }
  }
  function chatBlock() {
    const chat=state.chat;
    return `<div class="chat"><small>Чат · ${name(chat.id)}</small><p>${chat.text}</p></div>`;
  }
  function prepChat(id) {
    const mate=partner[id];
    if(!mate) return null;
    const important=team(id)===state.update;
    const text=team(id)==='Склад'
      ? important?'С рампы прислали свежую отметку по браслетам. По второй партии нужно уточнить время.':'Есть сверка с рампой. Сейчас там две трети заказа, остальное к половине девятого. Сказать всем?'
      : important?'Охрана прислала схему въезда на время забега. У малой машины меняется маршрут.':'По графику до северных ворот полчаса. Для выездов в 08:20 и 08:40 получается 08:50 и 09:10. Озвучить расчёт?';
    const focus=team(id)==='Склад'?'срок второй партии':'маршрут малой машины';
    const actions=shuffle([
      [`${name(mate)}, секунду, пусть ${name(id)} закончит. Потом уточни только ${focus}.`,'invite'],
      [`${name(mate)}, спасибо. Оставь расчёт в чате, если изменятся условия — подними руку. Продолжаем по очереди.`,'hold'],
      [`${name(id)}, на секунду прерву. ${name(mate)}, говори сразу, пока мы на этой теме.`,'cut'],
      [`Коллеги, сверьтесь между собой прямо сейчас в эфире. Кто первый разберётся, тот и доложит.`,'both'],
    ]);
    return {id:mate,important,text,actions};
  }
  function speak(id,correction=false) {
    const s=state;
    s.phase='talk';s.current=id;s.correction=correction;s.ended=false;
    s.chat=correction?null:prepChat(id);
    if (s.chat) playSfx('chat-request.mp3');
    render();
    mixer.solo(id+(correction?'-update':''),ok=>{
      s.ended=true;
      render();
      notice(ok?'Реплика завершена. Продолжайте созвон.':'Текстовый режим · вся реплика на экране. Можно продолжать без записи.');
    });
  }
  function heard() {
    const s=state;
    mixer.stop();
    playSfx('logged.mp3');
    const id=s.current;
    const short=team(id)==='Оргкомитет'?'Северные ворота. 400 к 09:00, ещё 200 к 09:30.':
      team(id)==='Склад'?(s.correction?'Новый срок для второй партии — 08:55.':'400 готовы, ещё 200 к 08:30.'):
      (s.correction?'С 09:00 въезд только с запада. Путь на 10 минут дольше.':'Большой фургон с 08:20, малый с 08:40. До северных ворот 30 минут.');
    s.history.push({id,short});
    if(s.chat) {s.phase='chat';render();}
    else advance();
  }
  function advance() {
    const s=state;
    s.chat=null;
    if(++s.index===3) {
      s.phase='dispatch';
      s.routes=routes();
      playSfx('dispatch-open.mp3');
    } else s.phase='ready';
    render();
  }
  function routes() {
    // Для западного въезда нужна подтверждённая схема от охраны.
    const late=state.update==='Склад';
    return [
      shuffle([
        ['08:20 · Северные ворота','08:50',''],
        ['08:15 · Северные ворота','08:45','В 08:15 большой фургон ещё занят. Он освободится только в 08:20.'],
        ['08:35 · Северные ворота','09:05','Первые 400 пакетов опоздают на пять минут.'],
        ['08:25 · Западные ворота','09:05',late?'Встреча на западе не согласована. Оргкомитет ждёт первую партию на севере.':'На запад нужно 40 минут. Машина приедет после начала выдачи.'],
      ]),
      shuffle([
        ['08:40 · Северные ворота','09:10',late?'В 08:40 вторую партию ещё упаковывают.':'В 09:10 северный въезд уже закрыт. Важно время прибытия.'],
        ['08:55 · Северные ворота','09:25',late?'':'В 09:25 северные ворота закрыты.'],
        ['08:40 · Западные ворота','09:20',late?'Вторую партию выдадут только в 08:55. Западный въезд не согласован.':''],
        ['08:55 · Западные ворота','09:35',late?'Западный въезд не согласован. У северных ворот ждут до 09:30.':'Машина приедет в 09:35. К этому моменту трассу перекроют.'],
      ]),
    ];
  }
  function dispatch() {
    const s=state;
    return `<section class="dispatch">
      <div><small>Протокол созвона</small><h2>Составьте план доставки</h2>${miniLog()}
        <p>Выберите выезд и согласованные ворота. Машина может выехать сразу после сборки партии.</p>
      </div>
      ${s.routes.map((items,n)=>`<div><small>Рейс 0${n+1}</small><h3>${n?'Малый · 200':'Большой · 400'}</h3>
        <div class="options">${items.map(([text],i)=>`<button data-act="route" data-trip="${n}" data-i="${i}" aria-pressed="${s.choice[n]===i}">${text}</button>`).join('')}</div>
      </div>`).join('')}
      ${actions(label('send','Отправить машины →',true,!s.routes.every((_,i)=>s.choice[i]!=null)))} 
    </section>`;
  }
  function result() {
    const s=state;
    const good=score()>=80;
    const lostOnPlans=callScore()-score();
    const errors=s.deductions.map(d=>`<li>${d.title} <b>−${d.cost}</b></li>`).join('')
      + (s.failedPlans ? `<li>Неудачные попытки доставки × ${s.failedPlans} <b>${lostOnPlans?'−'+lostOnPlans:'0'}</b></li>` : '');
    return `<section class="result">
      <div><small>Проверка маршрута</small><h2>Пакеты приехали вовремя</h2>
      ${s.routes.map((items,n)=>{
        const [text,time]=items[s.choice[n]];
        return `<div class="trip"><b>${n?200:400} шт.</b> ${text} <strong>→ ${time}</strong></div>`;
      }).join('')}
      <p>${s.update==='Склад'?'Задержка сборки оставила пять минут запаса до перекрытия трассы.':'Благодаря поправке от охраны малый фургон миновал закрытый въезд.'}</p>
      <p>Передавайте слово по имени. Если у напарника те же данные, достаточно одного доклада. Если изменились условия, дайте ему дополнить коллегу.</p></div>
      <div><small>Качество эфира</small><div class="points">${score()} <span>/ 100</span></div>
      <h3>${good?'Чёткая координация':callScore()>=80?'Проверьте расчёт рейсов':'Потренируйте передачу слова'}</h3>
      ${errors?`<ul>${errors}</ul>`:'<p>Один голос от каждой группы, одна важная поправка. Без лишних включений.</p>'}
      ${actions(label('start','Новый созвон',true),label('brief','К правилам'))}</div>
    </section>`;
  }
  function render() {
    const s=state;
    const isEnd=s.phase==='result';
    const stageNum=s.phase==='chaos'?1:s.phase==='queue'?2:s.phase==='dispatch'?4:isEnd?5:3;
    $('steps').innerHTML=`<span>Этап 0${stageNum} / 05</span><b>${score()} баллов</b>`;
    stage.innerHTML=isEnd?result():s.phase==='dispatch'?dispatch():
      `<div class="workspace">${board()}<section class="decision">${instructions()}</section></div>`;
    notice({
      chaos:'Выберите первую реплику ведущего. За промах снимается 10 баллов.',
      queue:'Три выступления в основной очереди. Напарники остаются на связи в чате.',
      ready:'Передавайте слово по очереди. За перебивание снимается 10 баллов.',
      talk:'Дождитесь конца реплики или прочитайте её. Сообщения в чате можно разобрать следом.',
      chat:'Решите, нужно ли ещё одно включение. Пропущенная поправка стоит 20 баллов.',
      dispatch:`За каждую отправку неверного плана снимается ${planPenalty} баллов. До отправки выбор можно менять.`,
      result:'В следующем созвоне изменится источник срочной поправки.',
    }[s.phase]);
  }
  function channel(id) {
    const s=state;
    if(s.phase==='talk'&&!s.ended&&id!==s.current){
      penalty('interrupt'+s.current,10,'Перебивание','Секунду, дайте договорить. Слово остаётся у текущего спикера.','interrupt.mp3');
    } else if(s.phase==='queue'){
      const i=s.queue.indexOf(id);
      if(i>=0){s.queue.splice(i,1);playSfx('queue-remove.mp3');}
      else if(s.queue.length===3){playSfx('queue-full.mp3');return notice('Очередь заполнена. Снимите один канал, чтобы назначить другого спикера.',true);}
      else {s.queue.push(id);playSfx('queue-add.mp3');}
      render();
    } else if(s.phase==='ready'){
      if(s.queue[s.index]===id)speak(id);
      else penalty('order'+s.index,10,'Нарушена очередь','Сверьтесь с очередью. У этого участника сейчас нет слова.');
    }
  }
  function act(action,i,trip) {
    const s=state;
    switch(action) {
      case 'start': return start();
      case 'brief': return brief(true);
      case 'opening': {
        mixer.stop();
        const reason=s.openings[i][1];
        if(reason) return penalty('open'+i,10,'Неясные правила эфира',reason);
        playSfx('floor-clear.mp3');
        s.phase='queue'; break;
      }
      case 'clear':
        if(s.queue.length) playSfx('queue-remove.mp3');
        s.queue=[];break;
      case 'lock':
        if(s.queue[0]!=='olia')return penalty('first',10,'Не задана цель','Сначала дайте слово организатору. Без условий приёмки отделы не знают, какие сроки проверить.');
        if(new Set(s.queue.map(team)).size!==3)return penalty('pair',10,'Два спикера от отдела','Одна из групп осталась без слова. Уберите дубль и добавьте представителя другой группы.');
        playSfx('queue-lock.mp3');
        s.phase='ready';break;
      case 'next':return speak(s.queue[s.index]);
      case 'heard':return heard();
      case 'replay':return speak(s.current,s.correction);
      case 'moderate': {
        const response=s.chat.actions[i][1];
        if(response==='cut')return penalty('cut'+s.current,10,'Прерван доклад','Остановите перебивание и дайте спикеру закончить. Запрос уже виден в чате.');
        if(response==='both')return penalty('both'+s.current,10,'Спор в эфире','Очередь снова потеряна. Назовите того, кому передаёте слово.');
        if(response==='invite'){
          if(s.chat.important)return speak(s.chat.id,true);
          return penalty('echo',10,'Повтор общего отчёта','Эти цифры уже следуют из доклада. Достаточно оставить расчёт в чате.');
        }
        if(s.chat.important)return penalty('miss',20,'Пропущена поправка','Условия уже изменились. Старый план может сорваться. Выслушайте напарника.','update-missed.mp3');
        playSfx('chat-hold.mp3');
        return advance();
      }
      case 'route':s.choice[trip]=i;playSfx('route-pick.mp3');break;
      case 'send':
        for(const [n,list] of s.routes.entries()){
          const reason=list[s.choice[n]][2];
          if(reason){
            const before=score();
            s.failedPlans++;
            playSfx('route-fail.mp3');
            render();
            notice((before ? '−'+(before-score()) : '0 баллов')+'  ·  '+reason,true);
            return;
          }
        }
        parent.postMessage('banquiz:game-completed', '*');
        playSfx('delivered.mp3');
        s.phase='result';break;
    }
    render();
  }
  stage.addEventListener('click',e=>{
    const button=e.target.closest('button');
    if(!button||button.disabled)return;
    const {channel:id,act:action,i,trip}=button.dataset;
    if(id)channel(id);
    else act(action,Number(i),Number(trip));
    if (e.detail===0 && !button.isConnected) {
      const match = id ? '[data-channel="' + id + '"]' : '[data-act="' + action + '"]';
      const target = stage.querySelector(match + ':enabled') || stage.querySelector('button:enabled');
      target?.focus({preventScroll:true});
    }
  });
  // Перетаскивание и нажатие управляют одним и тем же переключателем.
  let drag;
  stage.addEventListener('pointerdown',e=>{
    const b=e.target.closest('.strip:enabled');
    if(!b||e.button!==0)return;
    drag={b,y:e.clientY};
    b.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointercancel',()=>{drag=null;});
  stage.addEventListener('pointerup',e=>{
    if(!drag)return;
    const {b,y}=drag;
    drag=null;
    if(Math.abs(y-e.clientY)<10)return;
    const id=b.dataset.channel;
    if(state.phase==='queue'&&state.queue.includes(id)===(e.clientY>y))channel(id);
    else if(state.phase!=='queue'&&e.clientY<y)channel(id);
    else render();
  });
  $('sound').onclick=()=>soundButton(mixer.toggle());
  function soundButton(isMuted){
    muted=isMuted;
    effectAudios.forEach(audio=>{audio.muted=isMuted;});
    $('sound').textContent=muted?'Звук выкл.':'Звук вкл.';
    $('sound').setAttribute('aria-pressed',String(!muted));
  }
  $('restart').onclick=()=>$('reset').showModal();
  $('cancel').onclick=()=>$('reset').close();
  $('confirm').onclick=()=>{$('reset').close();brief(true);};
  window.addEventListener('pagehide',mixer.stop);
  soundButton(false);
  brief();
})();
