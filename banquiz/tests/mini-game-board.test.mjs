import test from 'node:test';
import assert from 'node:assert/strict';
import { miniGameRanks } from '../web/mini-game-board.js';

const lead = (name, started, won) => ({ name, team_name: 'Север', started, won });
const places = rows => rows.map(({ name, place, score }) => [name, place, score]);

test('по числу побед у победителей, по числу игр без победы у отступников', () => {
  const { winners, unfinished } = miniGameRanks([
    lead('Ира', 3, 3), lead('Лев', 10, 9), lead('Оля', 0, 0), lead('Ян', 6, 6),
    lead('Маша', 4, 0), lead('Аня', 6, 6), lead('Вера', 6, 2),
  ]);
  assert.deepEqual(places(winners), [['Аня', 1, 6], ['Ян', 1, 6], ['Ира', 3, 3]]);
  assert.deepEqual(places(unfinished), [['Вера', 1, 4], ['Маша', 1, 4], ['Лев', 3, 1]]);
});

test('победа в последней незаконченной игре переводит тимлида в победители', () => {
  const player = lead('Лев', 2, 1);
  assert.equal(miniGameRanks([player]).winners.length, 0);
  player.won++;
  const { winners, unfinished } = miniGameRanks([player]);
  assert.deepEqual(places(winners), [['Лев', 1, 2]]);
  assert.deepEqual(unfinished, []);
});
