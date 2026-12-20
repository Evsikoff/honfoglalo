import test from 'node:test';
import assert from 'node:assert/strict';
import { doorEvents, doorSounds } from '../web/sounds.js';

const lead = { id: 1, online: true };
const guest = { id: 2, online: true };
const alone = { phase: 'gather', me: 1, members: [lead] };
const together = { ...alone, members: [lead, guest] };
const offline = { ...alone, members: [lead, { ...guest, online: false }] };

test('вход, выход и возвращение слышны по одному разу', () => {
  assert.deepEqual(doorEvents(null, together), []);
  assert.deepEqual(doorEvents(alone, together), ['creak']);
  assert.deepEqual(doorEvents(together, together), []);
  assert.deepEqual(doorEvents(together, offline), ['slam']);
  assert.deepEqual(doorEvents(offline, alone), []);
  assert.deepEqual(doorEvents(offline, together), ['creak']);
  assert.deepEqual(doorEvents(together, alone), ['slam']);
  assert.deepEqual(doorEvents(together, { ...together, members: [{ ...guest, ready: true, avatar: 44 }, lead] }), []);
  assert.deepEqual(doorEvents(together, { ...alone, phase: 'finished' }), []);
});

test('ожидание по ссылке проходит тихо, присоединение самого игрока слышно', () => {
  const waiting = { ...alone, me: null };
  assert.deepEqual(doorEvents(waiting, { ...together, me: null }), []);
  assert.deepEqual(doorEvents(waiting, { ...together, me: 2 }), ['creak']);
  assert.deepEqual(doorEvents(together, { ...alone, me: null }), []);
});

test('отдельные циклы из четырёх звуков сохраняются после перезагрузки', async t => {
  const saved = new Map(), played = [];
  globalThis.sessionStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
  globalThis.Audio = class {
    constructor(url) { this.url = url; }
    async play() { played.push(this.url); }
    pause() { this.paused = true; }
  };
  t.after(() => {
    delete globalThis.sessionStorage;
    delete globalThis.Audio;
  });
  const four = { ...together, members: [lead, guest, { id: 3, online: true }, { id: 4, online: true }] };
  const doors = doorSounds('test');
  doors.update(alone, four);
  doors.update(four, alone);
  await new Promise(resolve => setImmediate(resolve));
  doors.stop();
  const restored = doorSounds('test');
  restored.update(alone, together);
  restored.update(together, offline);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(played.length, 8);
  assert.equal(new Set(played).size, 8);
  assert.ok(played.slice(0, 3).every(url => url.startsWith('door-creak-')));
  assert.ok(played.slice(3, 6).every(url => url.startsWith('door-slam-')));
  restored.stop();
});
