import { h, plural } from './dom.js';

export function miniGameRanks(leaders) {
  const winners = [], unfinished = [];
  for (const row of leaders) {
    if (!row.started) continue;
    const left = row.started - row.won;
    (left ? unfinished : winners).push({ ...row, score: left || row.won });
  }
  for (const group of [winners, unfinished]) {
    group.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'ru')
      || a.team_name.localeCompare(b.team_name, 'ru'));
    group.forEach((row, i) => {
      row.place = row.score === group[i - 1]?.score ? group[i - 1].place : i + 1;
    });
  }
  return { winners, unfinished };
}

export function miniGameBoard(leaders, icon) {
  const { winners, unfinished } = miniGameRanks(leaders);
  const mine = unfinished.find(row => row.me);
  const hint = winners.some(row => row.me) ? 'Вы среди победителей! Все начатые мини-игры пройдены.'
    : mine ? `Ещё ${mine.score} ${plural(mine.score, 'мини-игра', 'мини-игры', 'мини-игр')} — и вы среди победителей!`
    : 'В зачёте участвуют создатели командных игр. Тренировки не учитываются.';

  function section(rows, won) {
    const title = won ? 'Победители' : 'Отступники';
    return h('section', { class: won ? 'mg-winners' : 'mg-unfinished' },
      h('header', {}, icon(won ? 'cup' : 'retreat', won ? 46 : 32),
        h('div', {}, h('h2', {}, title), won ? 'Прошли всё, за что взялись.' : 'Оставили хотя бы одну мини-игру без победы.')),
      !rows.length ? h('p', {}, won ? 'Первое место пока свободно!' : 'Никто не отступил!')
        : h('table', { 'aria-label': title },
          h('thead', {}, h('tr', {}, h('th', {}, '№'), h('th', {}, 'Тимлид'),
            h('th', {}, won ? 'Пройдено' : 'Без победы'))),
          h('tbody', {}, rows.map(row => h('tr', { class: row.me ? 'mg-me' : '' },
            h('td', {}, row.place),
            h('td', {}, h('b', {}, row.name), row.me ? h('strong', {}, 'Вы') : null, h('small', {}, row.team_name)),
            h('td', {}, h('b', {}, row.score), ' из ', row.started))))));
  }
  if (!winners.length && !unfinished.length) {
    return h('p', { class: 'mg-empty' }, 'Недостаточно данных для формирования списка');
  }
  return [h('p', { class: 'mg-hint' }, hint), section(winners, true), section(unfinished, false),
    h('p', { class: 'mg-note' }, 'Каждая мини-игра считается один раз. Победа с любой попытки остаётся в зачёте.')];
}
