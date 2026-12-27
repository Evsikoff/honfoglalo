import test from 'node:test';
import assert from 'node:assert/strict';
import { courseProgress } from '../web/course-progress.js';

test('последний слайд один раз за открытие, источник и повторное прохождение', () => {
  const rows = [];
  for (const theory of [false, true, true]) {
    const player = courseProgress('T8', theory, (code, data) => rows.push({ code, ...data }));
    player.gameMessage('banquiz:game-started');
    player.lastSlide();
    player.lastSlide();
  }
  assert.deepEqual(rows.map(r => r.source), ['debrief', 'theory', 'theory']);
  assert.ok(rows.every(r => r.code === 'T8' && r.event === 'course_completed'));
  assert.equal(new Set(rows.map(r => r.completion_id)).size, 3);
});

test('повторные попытки, выход без победы и дубли результата', () => {
  const rows = [];
  const player = courseProgress('T3', true, (_, data) => rows.push(data));
  player.lastSlide();
  player.gameMessage('banquiz:game-completed');
  player.gameMessage('banquiz:game-started');
  player.leaveGame();
  player.gameMessage('banquiz:game-completed');
  player.gameMessage('banquiz:practice-started');
  player.gameMessage('banquiz:game-completed');
  player.gameMessage('banquiz:game-completed');
  player.gameMessage('banquiz:game-started');
  player.gameMessage('banquiz:game-started');
  player.gameMessage('banquiz:game-completed');
  assert.deepEqual(rows.map(r => r.event), ['course_completed', 'game_started',
    'game_started', 'game_completed', 'game_started', 'game_started', 'game_completed']);
  assert.ok(rows.every(r => r.completion_id === rows[0].completion_id));
  assert.ok(rows[2].practice && rows[3].practice && !rows[4].practice);
  assert.equal(rows[2].attempt_id, rows[3].attempt_id);
  assert.equal(rows[5].attempt_id, rows[6].attempt_id);
  assert.equal(new Set(rows.slice(1).map(r => r.attempt_id)).size, 4);
});

test('после обновления сервера очередь переживает перезагрузку и сохраняет порядок событий', async t => {
  const saved = new Map();
  const requests = [];
  let ready = false;
  const globals = {
    window: new EventTarget(),
    localStorage: {
      getItem: key => saved.get(key),
      setItem(key, value) { saved.set(key, value); this[key] = value; },
      removeItem(key) { saved.delete(key); delete this[key]; },
    },
    fetch: async (url, opts) => {
      requests.push({ url, ...JSON.parse(opts.body) });
      return ready ? new Response(null, { status: 204 }) :
        Response.json({ error: 'Нет такого запроса' }, { status: 404 });
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
  }
  t.mock.method(globalThis, 'setTimeout', () => {});
  const player = courseProgress('T8', true);
  player.lastSlide();
  player.gameMessage('banquiz:game-started');
  player.gameMessage('banquiz:game-completed');
  await new Promise(setImmediate);
  assert.equal(requests.length, 1);
  assert.equal(saved.size, 4); // ID устройства и три события
  ready = true;
  const reloaded = await import('../web/course-progress.js?reloaded');
  reloaded.resumeCourseEvents();
  await new Promise(setImmediate);
  assert.deepEqual(requests[0], requests[1]);
  assert.ok(requests.every(r => r.url === '/api/courses/T8/events'));
  assert.deepEqual(requests.slice(1).map(r => r.event), ['course_completed', 'game_started', 'game_completed']);
  assert.deepEqual([...saved.keys()], ['banquiz.device_id']);
});
