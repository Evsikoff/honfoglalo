import test from 'node:test';
import assert from 'node:assert/strict';
import { courseCatalog, debriefGraph, fullDebriefGraph } from '../web/debrief.js';

test('полная схема совпадает с разбором всех ошибок, включая оба этапа Ad-hoc', () => {
  const history = [1, 2, 3, 4, 5, 6].map(round => ({ round, success: false, gather_failed: round === 1 }));
  const graph = fullDebriefGraph();
  assert.deepEqual(debriefGraph(history), graph);
  assert.deepEqual(graph.sources.map(r => r.id), ['R1.1', 'R1.2', 'R2', 'R3', 'R4', 'R5', 'R6']);
  const ids = graph.groups.flatMap(g => g.topics.map(([id]) => id));
  const links = graph.sources.flatMap(r => r.topics);
  assert.equal(links.length, 27);
  assert.equal(ids.length, 11);
  assert.deepEqual(new Set(links), new Set(ids));
});

test('теория показывает все доступные курсы по номеру, включая темы вне графа', () => {
  const slides = [{ number: 1, image: '/api/courses/t2/1.png' }];
  const courses = courseCatalog({ T12: [{}], T10: [{}], T2: slides });
  assert.deepEqual(courses.map(c => c.code), ['T2', 'T10', 'T12']);
  const [id, name] = debriefGraph([{ round: 1, success: false }]).groups[0].topics[1];
  assert.deepEqual(courses[0], { code: `T${id}`, name, slides });
  assert.deepEqual(courseCatalog({}), []);
});

test('ошибка в Ad-hoc — только R1.1, без пропущенного хаддла и несыгранных раундов', () => {
  const { sources, groups } = debriefGraph([{ round: 1, success: false, gained: 0 }]);
  assert.deepEqual(sources.map(r => r.id), ['R1.1']);
  assert.deepEqual(groups.map(g => g.topics.map(([id]) => id)), [[1, 2, 3]]);
});

test('просроченный сбор даёт R1.2 даже при правильном ответе, T1 не дублируется', () => {
  for (const success of [true, false]) {
    const graph = debriefGraph([{ round: 1, success, gather_failed: true }]);
    assert.deepEqual(graph.sources.map(r => r.id), success ? ['R1.2'] : ['R1.1', 'R1.2']);
    assert.deepEqual(graph.groups.map(g => g.topics.map(([id]) => id)), success ? [[1], [7]] : [[1, 2, 3], [7]]);
  }
});

test('пройденный раунд с нулевой дистанцией не считается ошибкой', () => {
  const history = [{ round: 1, success: true, gained: 0 }, { round: 2, success: true, gained: 0 }];
  assert.deepEqual(debriefGraph(history), { sources: [], groups: [] });
});

test('связи раундов сохраняются, общие темы появляются в своей группе один раз', () => {
  const history = [6, 3, 5, 2, 4].map(round => ({ round, success: false }));
  const { sources, groups } = debriefGraph(history);
  assert.deepEqual(sources.map(r => [r.id, r.topics]), [
    ['R2', [2, 3, 4, 5]],
    ['R3', [6, 7, 8, 11]],
    ['R4', [2, 4, 5, 9, 10]],
    ['R5', [5, 6, 8, 9, 10]],
    ['R6', [5, 6, 7, 11]],
  ]);
  assert.deepEqual(groups.map(g => g.topics.map(([id]) => id)), [[2, 3, 4], [5, 6, 7, 11], [8, 9, 10]]);
});

test('при смешанном результате остаются только нужные темы и группы', () => {
  const { sources, groups } = debriefGraph([{ round: 2, success: true }, { round: 6, success: false }]);
  assert.deepEqual(sources.map(r => r.id), ['R6']);
  assert.deepEqual(groups.map(g => g.topics.map(([id]) => id)), [[5, 6, 7, 11]]);
});
