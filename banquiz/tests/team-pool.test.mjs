import test from 'node:test';
import assert from 'node:assert/strict';
import { teamPoolCounts } from '../web/team.js';

const need = { choice: 15, number: 6 };
const selected = new Set([7, 8]);

test('лобби добавляет общие вопросы только по исходным темам, без дублей', () => {
  const cat = { need, questions: [
    { kind: 'choice', specialty_ids: [7, 8], links: [{ topic: 1, subtopics: [11] }, { topic: 2 }] },
    { kind: 'choice', specialty_ids: [9], links: [{ topic: 1, subtopics: [12] }] },
    { kind: 'number', links: [{ topic: 2 }, { topic: 3 }] },
    { kind: 'number', links: [{ topic: 3 }] },
    { kind: 'choice', links: [{ topic: 1 }, { topic: 2 }] },
    { kind: 'choice', links: [{ topic: 1 }, { topic: 3, subtopics: [31] }] },
    { kind: 'number', links: [] },
  ] };
  assert.deepEqual(teamPoolCounts(cat, new Set()), { total: 0, choice: 0, number: 0 });
  assert.deepEqual(teamPoolCounts(cat, selected), { total: 3, choice: 2, number: 1 });
});

test('лобби отменяет исключение целиком при нехватке любого типа', () => {
  const questions = Array.from({ length: 23 }, (_, i) => ({
    kind: i < 16 ? 'choice' : 'number', links: [{ topic: 1 }], asked: i === 0 || i === 16,
  }));
  questions[0].specialty_ids = [7];
  const cat = { need, questions };
  assert.deepEqual(teamPoolCounts(cat, selected), { total: 21, choice: 15, number: 6 });
  for (const i of [1, 17]) {
    questions[i].asked = true;
    assert.deepEqual(teamPoolCounts(cat, selected), { total: 23, choice: 16, number: 7 });
    questions[i].asked = false;
  }
});
