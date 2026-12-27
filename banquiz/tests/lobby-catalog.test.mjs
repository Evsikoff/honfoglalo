import test from 'node:test';
import assert from 'node:assert/strict';
import { api } from '../web/api.js';
import { loadLobbyCatalog } from '../web/lobby-catalog.js';

const settle = () => new Promise(setImmediate);
const catalog = { specialties: [{ id: 1 }] };

function setup(t, fetch) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = t.mock.method(globalThis, 'fetch', fetch);
  const controller = new AbortController();
  const messages = [];
  const result = loadLobbyCatalog(api, controller.signal, text => messages.push(text));
  return { calls: calls.mock, result, controller, messages };
}

test('после обрыва связи и 502 каталог загружается с третьей попытки', async t => {
  let n = 0;
  const { calls, messages, result } = setup(t, async () => {
    if (++n === 1) throw new TypeError('offline');
    return n === 2 ? new Response('Bad Gateway', { status: 502 }) : Response.json(catalog);
  });
  await settle();
  assert.equal(calls.callCount(), 1);
  t.mock.timers.tick(1000);
  await settle();
  assert.equal(calls.callCount(), 2);
  t.mock.timers.tick(2000);
  assert.deepEqual(await result, catalog);
  assert.equal(calls.callCount(), 3);
  assert.match(messages.at(-1), /3 из 3/);
  assert.ok(calls.calls.every(({ arguments: [path, options] }) => path === '/api/team/catalog' && options.method === 'GET'));
});

test('тайм-аут ограничивает и ожидание заголовков, и чтение ответа', async t => {
  let n = 0;
  const { calls, messages, result } = setup(t, async (_, { signal }) => {
    const hang = () => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    return ++n === 1 ? hang() : { ok: true, json: hang };
  });
  const done = assert.rejects(result, /40 секунд/);
  for (const delay of [1000, 2000, 0]) {
    await settle();
    t.mock.timers.tick(10000);
    assert.match(messages.at(-1), /дольше обычного/);
    t.mock.timers.tick(30000);
    await settle();
    t.mock.timers.tick(delay);
  }
  await done;
  t.mock.timers.tick(100000);
  assert.equal(calls.callCount(), 3);
  assert.ok(calls.calls.every(call => call.arguments[1].signal.aborted));
});

test('отказ в доступе сразу показывается пользователю', async t => {
  const { calls, result } = setup(t, async () => Response.json({ error: 'Нет права' }, { status: 403 }));
  await assert.rejects(result, /Нет права/);
  assert.equal(calls.callCount(), 1);
});

test('выход из лобби прерывает запрос и паузу перед повтором', async t => {
  for (const pending of [true, false]) {
    await t.test(pending ? 'ожидание ответа' : 'пауза', async t => {
      const { calls, controller, result } = setup(t, async (_, { signal }) => {
        if (!pending) return new Response(null, { status: 503 });
        return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
      });
      await settle();
      controller.abort();
      await assert.rejects(result, { name: 'AbortError' });
      t.mock.timers.tick(100000);
      assert.equal(calls.callCount(), 1);
    });
  }
});
