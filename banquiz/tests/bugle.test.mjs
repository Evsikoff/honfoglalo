import test from 'node:test';
import assert from 'node:assert/strict';
import { celebration } from '../web/bugle.js';
import { chooseLeastPlayed } from '../web/sounds.js';

test('при равенстве выбирается случайная запись только среди наименее звучавших', () => {
  assert.equal(chooseLeastPlayed([3, 0, 5, 1], () => 0.99), 1);
  assert.equal(chooseLeastPlayed([2, 1, 4, 1], () => 0), 1);
  assert.equal(chooseLeastPlayed([2, 1, 4, 1], () => 0.99), 3);
  assert.deepEqual([0, .25, .5, .75].map(x => chooseLeastPlayed([0, 0, 0, 0], () => x)), [0, 1, 2, 3]);
});

test('каждая запись звучит один раз за цикл, обновление экрана не повторяет звук', async t => {
  const saved = new Map(), played = [];
  globalThis.sessionStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
  globalThis.Audio = class {
    constructor(url) { this.url = url; }
    async play() { played.push(this.url); }
  };
  t.after(() => {
    delete globalThis.sessionStorage;
    delete globalThis.Audio;
  });
  for (let i = 0; i < 8; i++) {
    const win = celebration('game1');
    assert.equal(win.pending, false);
    win.show();
    win.show();
    await Promise.resolve();
    const restored = celebration('game1');
    assert.equal(restored.pending, true);
    assert.equal(celebration('game2').pending, false);
    restored.show();
    assert.equal(played.length, i + 1);
    restored.dismiss();
  }
  assert.equal(new Set(played.slice(0, 4)).size, 4);
  assert.equal(new Set(played.slice(4)).size, 4);
});
