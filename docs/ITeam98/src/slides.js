const icon=(name,size=24)=>files[name]?`<img width="${size}" height="${size}" src="icons/${files[name]}">`:`<svg width="${size}" height="${size}" shape-rendering="crispEdges"><use href="#${name}" width="100%" height="100%"/></svg>`;
const list=(items,fn)=>items.map(fn).join('');
const programs=[['Computer','iTeam Lead'],['Iexplore32528','Internet Explorer'],['Network2','Свойства команды'],['MsDos','Сеанс MS-DOS'],['Mspaint','Paint'],['Sol1','Косынка'],['Addrbook','Адресная книга']];
function slide(n,html){
const el=document.createElement('section');el.id='s'+n;
el.innerHTML=html+`<div class="bar"><div class="up start">${icon('Logo',24)} Пуск</div><i class="divider"></i>${icon('Iexplore32528',22)}${icon('Mail',22)}<i class="divider"></i>${list(programs.slice(0,n-1).filter((x,i)=>i===0||i>n-6),(a)=>`<div class="tab up ${a==programs[n-2]?'active':''}">${icon(a[0],20)}${a[1]}</div>`)}<div class="tray"><span class="lang">Ru</span>${icon('MediaAudio',20)} 12:3${n}</div></div>`;
document.body.appendChild(el)}
const menu=(s='Файл Правка Вид Сервис Справка')=>`<div class="menu">${list(s.split(' '),x=>`<span><u>${x[0]}</u>${x.slice(1)}</span>`)}</div>`;
const head=(ic,title,dlg=false)=>`<header>${icon(ic,23)}${title}<aside>${dlg?'<b>?</b>':'<b>_</b><b>□</b>'}<b>×</b></aside></header>`;
const scroll='<div class="scroll"><div class="up">▲</div><div class="up thumb"></div><div class="up">▼</div></div>';
const buttons=(...btn)=>`<div class="buttons row">${list(btn,(s,i)=>`<div class="btn ${i==0?'focus':''}">${s}</div>`)}</div>`;
const tools=items=>`<div class="tools"><i class="divider"></i>${list(items,([ic,t])=>`<span>${icon(ic,26)}${t}</span>`)}</div>`;
const stat=(...s)=>`<div class="stat">${list(s,x=>`<div>${x}</div>`)}</div>`;
const tabs=(ss,j)=>`<div class="tabs">${list(ss,(s,i)=>`<div class="${i==j?'chosen':''}">${s}</div>`)}</div>`;
const apps=(a)=>`<div class="appcol">${list(a,([ic,t])=>`<div class="shortcut">${icon(ic,64)}<div>${t}</div></div>`)}</div>`;
slide(2,`<div class="apps">${apps([['Computer','<span class="select">6 раундов</span>'],['Network2','От 4 до 50<br>участников'],['Mic','Голосовой<br>чат'],['Mail','Приглашение<br>по ссылке']])}${apps([['theory','11 курсов'],['Joy102','11 мини-игр'],['cup','Рейтинг<br>команд'],['awards','Мои награды']])}</div>
<div class="wp"><img class="logo" src="iTeam_Lead-clean.png"><h1>Тренажёр для тимлидов<br>и тимбилдинг для IT-команд</h1>
<p>Докатите «Релиз» как можно дальше. Чтобы продвинуться,<br>команде нужно договориться и правильно ответить на вопросы.</p><img class="release" src="release.png"></div>`)
slide(3,`<div class="win">${head('Iexplore32528','Кто знает ответ? - Microsoft Internet Explorer')}


${menu('Файл Правка Вид Переход Избранное Справка')}
${tools([['back','Назад'],['next','Вперёд'],['User4','Остановить'],['Iexplore32542','Обновить'],['Iexplore32548','Поиск'],['FolderOpen','Избранное'],['Printer','Печать']])}
<div class="addr row">Адрес <div class="down">${icon('Iexplore32529',20)} C:&#92;ITeam&#92;Учебный портал&#92;index.htm <span class="up">▼</span></div> Переход</div>
<div class="viewport down row"><div class="site">
<div class="mast">${icon('Globe',53)}<h1>Кто в вашей команде знает ответ?</h1><img src="iTeam_Lead-clean.png" width=170></div>
<div class="nav"><u>Главная</u><u>Правила игры</u><u>Курсы</u><u>Рейтинг команд</u><u>Гостевая книга</u></div>
<div class="articles"><article><h2>${icon('Mic',38)}Раунд 1. Ad-hoc</h2>
<h3>Кого позвать на помощь?</h3>
<p>Тимлид получает вопрос из чужой области. Нужно найти коллегу, который разбирается в теме, и с его помощью выбрать ответ.</p>
<p>Тимлид собирает команду по секретной ссылке. Теперь каждый отвечает числом на новый вопрос, пока идёт отсчёт.</p>
<div class="learn">${icon('HelpBook',32)}<u>Как быстро собрать команду</u></div></article>
<article><h2>${icon('team',39)}Раунд 2. Трансактивная память</h2>
<h3>Все услышали эксперта?</h3>
<p>У всех один профильный вопрос. Для победы каждый участник должен выбрать правильный вариант.</p>
<p>Тимлид даёт слово специалисту и уточняет, почему тот уверен в ответе. Осталось проверить, что все поняли решение одинаково.</p>
<div class="learn">${icon('HelpBook',32)}<u>Как узнать, кто в чём силён</u></div></article></div>
<div class="ticker">★ &nbsp; Команда может проиграть раунд, даже если эксперт ответил верно! &nbsp; ★</div>
<div class="foot">Лучше всего смотреть в разрешении 800 × 600 <span>Посещений &nbsp; <b>0 0 0 1 9 9 8</b></span></div></div>${scroll}</div>${stat('Готово',icon('Iexplore32542',19)+' &nbsp; Мой компьютер')}</div>`)
const users=[['system_analyst','Аналитик','Текст вопроса'],['backend_developer','Разработчик','Вариант А'],['tester','Тестировщик','Вариант Б'],['frontend_developer','Дизайнер','Вариант В'],['scrum_master','Тимлид','Вариант Г']];
slide(4,`<div class="win">${head('Network2','Свойства команды',true)}<div class="form">${tabs(['Общие','Взаимодействие','Ресурсы','Быстродействие'],1)}
<div class="panel"><fieldset><legend>Раунд 3. Информационные колодцы</legend>
<p>Одни видят вопрос, другие видят варианты. Кто нажмёт кнопку ответа?</p>
<div class="table down"><div class="tr"><div>Участник</div><div>Что на экране</div></div>${list(users,([ic,u,t],i)=>`<div class="tr ${i==2?'select':''}"><div>${icon(ic,24)}${u}</div><div>${t}</div></div>`)}</div>
<div class="row attn">${icon('Warning',46)}<div>Обменяйтесь информацией. Ответить должен тот, у кого на экране верный вариант.</div></div>
</fieldset><fieldset><legend>Раунд 4. Эффект роя</legend>
<p>Три вопроса простые, один сложный. Каждому нужно верно ответить на все четыре.</p>
${list([100,100,100,20],(v,i)=>`<div class="progress">Задача №${i+1}<div class="down"><b style="width:${v}%"></b></div><span>${v}%</span></div>`)}
<div style="margin-top:22px;font-weight:bold">Что делать тимлиду?</div>
${list(['Найти задачу, которая всех задерживает','Узнать, в чём трудность','Подключить к решению свободных коллег'],t=>`<div class="check"><b class="down">✓</b>${t}</div>`)}
</fieldset></div>${buttons('ОК','Отмена','Применить')}</div></div>`)
slide(5,`<div class="win">${head('MsDos','Сеанс MS-DOS - ITEAM')}<div class="cmd"><span class="prompt">C:&#92;ITEAM&gt; ROUND5.EXE</span>
<strong>РАУНД 5. ОРКЕСТРАЦИЯ</strong>
Вопросов ..................... 4
Наборов ответов .............. 4
Связи вопросов с наборами .... <em>НЕИЗВЕСТНЫ</em>

Одни игроки видят вопросы, другие видят наборы ответов.
<b>Задача тимлида</b>   Распределите вопросы между участниками.
                 Сопоставьте наборы с вопросами и сверьте ответы.

<span class="prompt">C:&#92;ITEAM&gt; ROUND6.EXE</span>
<strong>РАУНД 6. ПОРЯДОК ИЗ ХАОСА</strong>
У первой группы .............. 4 ВОПРОСА
У второй группы .............. 16 ВАРИАНТОВ
Порядок вариантов ............ <em>СЛУЧАЙНЫЙ</em>

<b>Задача тимлида</b>   Договоритесь, кто говорит первым и как сверять ответы.
                 Каждый во второй группе выбирает 4 верных ответа из 16.
<span class="prompt">C:&#92;ITEAM&gt; _</span></div></div>`)
const painttools=['⛶','⬚','eraser','▰','⚗','⚲','╱','Brush','⁙','A','╱','∿','▭','⏢','◯','▢'];
const swatches='000000 808080 800000 808000 008000 008080 000080 800080 808040 004040 0080ff 004080 4000ff 804000 ffffff c0c0c0 ff0000 ffff00 00ff00 00ffff 0000ff ff00ff ffff80 00ff80 80ffff 8080ff ff0080 ff8040'.split(' ');
const mis=[['Раунд 2','Мы же договорились!<br>Почему ответы разные?'],['Раунд 4','Один застрял. Остальные<br>решили, что всё готово.'],['Раунд 6','Все говорят сразу.<br>Кто что услышал?']];
slide(6,`<div class="win">${head('Mspaint','Разбор полётов.bmp - Paint')}${menu('Файл Правка Вид Рисунок Палитра Справка')}
<div class="studio"><div class="toolbox"><div class="toolgrid">${list(painttools,(x,i)=>`<div class="${i==6?'down':'up'}">${x=='Brush'?icon(x,24):x=='eraser'?'<i class="eraser"></i>':i==6?'<i class="pencil"></i>':x}</div>`)}</div>
<div class="toolchoice">${list([2,4,6,9,12],x=>`<i style="height:${x}px"></i>`)}</div></div>
<div class="canvas down">
<div class="board"><div class="sheet">
<h1><span>11 курсов</span> и <em>11 мини-игр</em></h1>
<p class="intro">Тренажёр подбирает курсы по проигранным раундам основной игры. У каждого курса своя мини-игра.</p>
${list(mis,([title,caption],i)=>`<div class="drawing"><div class="sketch" style="background-position:${i*50}% center"></div><div><b>${title}</b><br>${caption}</div></div>`)}
<svg class="marks" viewBox="0 0 1160 507" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
<path stroke="#e03013" d="M317 59 Q555 50 843 57 L672 61"/>
<path stroke="#1657c5" d="M392 162 Q461 166 480 252 L459 234 M480 252l5 -29 M410 296l53 -2 -19 -11 M463 294l-19 12 M392 428Q454 425 479 342l-20 12 M479 342l3 23"/>
<path stroke="#008023" d="M633 226C448 217 422 355 625 355C817 356 831 220 614 224"/>
<path stroke="#1657c5" d="M784 293Q815 290 842 292l-15 -12 M842 292l-18 10"/>
</svg>
<div class="topic">${icon('theory',82)}<div>Один из курсов</div><h2>Замкнутый<br>контур</h2><p>Озвучь решение.<br>Попроси повторить.<br>Сверь ответ.</p></div>
<div class="practice">${icon('Joy102',82)}<div>Мини-игра курса</div>
<h3>«Разрыв связи»</h3>
<p>«Выбираем Б».<br>«Понял, ставлю В!»</p>
<b>Где потерялся смысл?</b>
<p>Найди ошибку в диалоге<br>и помоги команде<br>исправить её.</p></div>
</div></div>${scroll}</div></div><div class="paints row"><div class="current down"><b></b><i></i></div><div class="swatches">${list(swatches,c=>`<span style="background:#${c}"></span>`)}</div></div>
${stat('В «Разборе полётов» выберите раунд, чтобы увидеть связанные с ним курсы.','Разбор полётов','100 %')}</div>`)
const ranks=['К','Д','В','10','9','8','7'], suits=['♠','♥','♣','♦'];
const rewards=[['contact','Есть<br>контакт!','Первый переход<br>по вашей ссылке'],['quorum','Кворум<br>собран','Три коллеги<br>в одной партии'],['first-round','Первый<br>пошёл!','Первая победа<br>в раунде'],['practice','Сразу<br>в дело','Пройти курс<br>и выиграть<br>в мини-игре'],['clean-release','Чистый<br>релиз','6 побед из 6<br>в одной партии'],['five-courses','Пять<br>с плюсом','5 курсов<br>и 5 побед<br>в мини-играх'],['master','Магистр<br>iTeam Lead','11 курсов<br>и 11 побед<br>в мини-играх']];
function cardtop(r,i){return `<span class="rank">${r}<br>${suits[i%4]}</span>`}
slide(7,`<div class="win">${head('Sol1','Косынка - Награды iTeam Lead')}${menu('Игра Карты Справка')}
<div class="felt">
<div class="topcards"><div class="stock back"></div>
<div class="scores"><div>${icon('cup',50)} Рейтинг команд</div>Сравните команды по рекорду<br>или сумме метров за все игры.<p>Чем точнее числовые ответы,<br>тем дальше катится «Релиз».</p></div>
${list(['Командная<br>игра','Приглашения','Обучение','Достижения'],(x,i)=>`<div class="ace face">${cardtop('Т',i)}<div>${suits[i]}</div><b>${x}</b></div>`)}</div>
<div class="lower">${list(rewards,([ic,t,sub],i)=>`<div class="stack">${list(Array.from({length:i}),(_,j)=>`<div class="back" style="top:${j*13}px"></div>`)}<div class="face" style="top:${i*13}px">${cardtop(ranks[i],[1,1,0,2,3,2,3][i])}${icon(ic,88)}<h3>${t}</h3><div class="sub">${sub}</div></div></div>`)}</div>
</div>${stat('Вымпелы за игру и обучение','Пример партии','Счёт за игру  845 м','Место в рейтинге  3')}</div>`)
const folders=[['Addrbook','Адресная книга'],['FolderOpen','Мои контакты'],['Folder','Моя команда'],['Folder','Участники встречи'],['User','Автор iTeam Lead']];
slide(8,`<div class="win outer">${head('Addrbook','Адресная книга')}


${menu('Файл Правка Вид Сервис Справка')}
${tools([['Addrbook','Создать'],['FilePen','Свойства'],['User4','Удалить'],['Mail','Написать'],['Phone','Позвонить'],['FileFind','Найти'],['Printer','Печать']])}
<div class="folders"><div class="lefttree down">${list(folders,([ic,t],i)=>`<div style="padding-left:${i==0?0:i==1?20:42}px">${icon(ic,26)}<span class="${i==4?'select':''}">${t}</span></div>`)}</div>
<div class="righttree down"><div class="titles">${list(['Имя','Организация','Телефон','Примечание'],t=>`<div class="up">${t}</div>`)}</div></div></div>
${stat('Выбран один контакт','iTeam Lead')}</div>
<div class="win contact">${head('Addrbook','Свойства контакта',true)}
<div class="form">${tabs(['Имя','Домашние','Служебные','Заметки'],0)}
<div class="panel"><div class="bio"><div class="author row">${icon('User',61)}<div><h1>Евсиков Андрей</h1><p>Автор iTeam Lead</p></div></div>
<div class="fields">${list([['Проект','iTeam Lead'],['Телефон','+7-916-920-81-50'],['Telegram','<u>@evsikoff</u>']],([k,v])=>`<label>${k}</label><div class="down">${v}</div>`)}</div></div>
<div class="qrcode down"></div>
<fieldset><legend>Заметки</legend>Как быстро ваша команда найдёт общий ответ?<br>Давайте сыграем! Напишите мне в Telegram.</fieldset></div>
${buttons('Написать в Telegram','Закрыть')}</div></div>`)
