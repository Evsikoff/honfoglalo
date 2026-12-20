import test from 'node:test';
import assert from 'node:assert/strict';
import { buildImportPrompt, checkImport, promptCounts, promptWarnings } from '../web/bulk.js';

const topic = { id: 2, name: 'IT' };
const subtopic = { id: 56, topic_id: 2, name: 'Артефакты Scrum', description: 'Цель спринта и бэклог.' };
const difficulties = [{ id: 1, name: 'Легкий' }, { id: 3, name: 'Средний' }, { id: 2, name: 'Сложный' }];
const limits = { question_text: 134, answer: 35 };
const options = { topic, subtopic, difficulties, limits, n: 10 };
const ctx = { topics: [topic], subtopics: [subtopic], difficulties, limits, questions: [] };

test('N даёт точное соотношение 70/30 и не превышает лимит файла', () => {
  assert.deepEqual(promptCounts(10), { easy: 7, hard: 3, total: 20 });
  assert.deepEqual(promptCounts(250), { easy: 175, hard: 75, total: 500 });
  for (const n of [NaN, -10, 0, 5, 10.1, 15, 260]) assert.equal(buildImportPrompt({ ...options, n }), '');
});

test('нельзя скопировать промпт с неполным или несовместимым выбором', () => {
  for (const change of [{ topic: null }, { subtopic: null }, { subtopic: { ...subtopic, topic_id: 1 } },
    { difficulties: difficulties.slice(0, 1) }, { limits: null }]) {
    assert.equal(buildImportPrompt({ ...options, ...change }), '');
  }
});

test('схема для чата фиксирует пару, размер партии, уровни и актуальные лимиты базы', () => {
  const prompt = buildImportPrompt({ ...options, n: 20, limits: { question_text: 80, answer: 20 } });
  assert.ok(prompt.includes(subtopic.description));
  assert.ok(prompt.includes('ровно 40'));
  const schema = JSON.parse(prompt.split('\n\n').at(-1));
  const list = schema.properties.questions;
  assert.equal(list.minItems, 40);
  assert.equal(list.maxItems, 40);
  assert.deepEqual(list.allOf.map((q) => [q.contains.properties.difficulty.const, q.minContains, q.maxContains]),
    [['Легкий', 14, 14], ['Сложный', 6, 6]]);
  for (const item of list.items.oneOf) {
    assert.ok(item.required.includes('subtopics'));
    assert.deepEqual(item.properties.topics.const, ['IT']);
    assert.deepEqual(item.properties.subtopics.const, { IT: [subtopic.name] });
    assert.equal(item.properties.text.maxLength, 80);
  }
  const [choice, number] = list.items.oneOf.map((x) => x.properties);
  assert.equal(choice.correct_answer.maxLength, 20);
  assert.equal(choice.wrong_answers.items.maxLength, 20);
  assert.equal(choice.wrong_answers.minItems, 3);
  assert.equal(choice.wrong_answers.maxItems, 3);
  assert.deepEqual(number.answer, { type: 'integer', minimum: 0 });
  assert.deepEqual(number.difficulty.enum, difficulties.map((d) => d.name));
});

test('проверка промпта допускает ноль и любую сложность числовых вопросов, не меняет обычный импорт', () => {
  const questions = Array.from({ length: 20 }, (_, i) => ({
    text: `Вопрос № ${i}?`, topics: ['IT'], subtopics: { IT: [subtopic.name] },
    ...i < 10 ? {
      kind: 'choice', difficulty: i < 7 ? 'Легкий' : 'Сложный',
      correct_answer: 'А', wrong_answers: ['Б', 'В', 'Г'],
    } : { kind: 'number', difficulty: 'Средний', answer: i - 10 },
  }));
  const check = () => checkImport(JSON.stringify({ questions }), ctx);
  const { items, counts } = check();
  assert.equal(counts.ok, 20);
  assert.equal(items[10].payload.answer, 0);
  assert.deepEqual(items[10].payload.subtopic_ids, [56]);
  assert.deepEqual(promptWarnings(items, options), []);
  questions[0].difficulty = 'Сложный';
  delete questions[1].subtopics;
  questions[10].answer = -1;
  questions[11].answer = 0.5;
  const other = check();
  assert.equal(other.counts.ok, 20);
  const warnings = promptWarnings(other.items, options);
  assert.equal(warnings.length, 3);
  assert.match(warnings[1], /№ 2/);
  assert.match(warnings[2], /№ 11, 12/);
});
