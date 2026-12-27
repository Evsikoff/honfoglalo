import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { awards, awardCollection } from '../web/awards.js';

test('десять вымпелов соответствуют кодам наград в базе', () => {
  const sprite = readFileSync(new URL('../web/awards.svg', import.meta.url), 'utf8');
  const sql = readFileSync(new URL('../sql/014_awards.sql', import.meta.url), 'utf8');
  const ids = awards.map(a => a.code);
  assert.equal(new Set(ids).size, 10);
  assert.deepEqual([...sprite.matchAll(/<symbol id="([^"]+)"/g)].map(m => m[1]), ids);
  assert.deepEqual([...sql.matchAll(/\('([-a-z]+)',\s+s\.[a-z]+,\s+\d+\)/g)].map(m => m[1]), ids);
});

test('новыми помечаются только выданные и ещё не показанные награды', () => {
  const rows = awards.map(({ code }, i) => ({
    code, progress: i < 2 ? 1 : 0, target: 1, awarded_at: i < 2 ? '2026-12-27T00:00:00Z' : null,
    from_history: i < 2,
  })).reverse();
  const items = awardCollection(rows, new Set(['contact']));
  assert.deepEqual(items.filter(a => a.fresh).map(a => a.code), ['quorum']);
  assert.equal(items[0].name, 'Есть контакт!');
  assert.ok(items[0].from_history);
  assert.throws(() => awardCollection(rows.slice(1), new Set()), /данные о наградах/);
});
