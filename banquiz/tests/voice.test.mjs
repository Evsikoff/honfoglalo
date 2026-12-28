import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { teamVoice } from '../web/voice.js';

function setup(t, denied = false) {
  class Element extends EventTarget {
    classList = { toggle() {} };
    children = [];
    setAttribute(key, value) { this[key] = value; }
    append(...nodes) {
      for (const n of nodes) {
        n.remove();
        this.children.push(n);
        n.parentElement = this;
      }
    }
    remove() {
      const parent = this.parentElement;
      if (parent) parent.children = parent.children.filter(n => n !== this);
      this.parentElement = null;
    }
    querySelectorAll() { return []; }
    click() { this.dispatchEvent(new Event('click')); }
  }
  const events = {};
  const calls = [];
  const client = {
    on(event, fn) { events[event] = fn; },
    enableAudioVolumeIndicator() { calls.push('volume'); },
    async join() { calls.push('join'); return 2; },
    async leave() { calls.push('leave'); },
    async publish() { calls.push('publish'); },
    async subscribe() { calls.push('subscribe'); },
    remoteUsers: [],
  };
  const micTrack = {
    enabled: false,
    async setEnabled(on) { this.enabled = on; calls.push(on); },
    close() { calls.push('mic-close'); },
  };
  const rtc = {
    createClient() { return client; },
    async createMicrophoneAudioTrack() { calls.push('mic'); return micTrack; },
  };
  globalThis.Node = Element;
  globalThis.document = { createElement: () => new Element(), createTextNode: () => new Element(), body: new Element() };
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: {
    async getUserMedia() {
      calls.push('permission');
      if (denied) throw new DOMException('Denied', 'NotAllowedError');
      return { getTracks: () => [{ stop: () => calls.push('release') }] };
    },
  } } });
  t.after(() => {
    delete globalThis.Node;
    delete globalThis.document;
    if (nav) Object.defineProperty(globalThis, 'navigator', nav);
    else delete globalThis.navigator;
  });
  const voice = teamVoice(
    async () => ({ enabled: true, app_id: 'app', channel: 'chan', uid: 2, members: { 2: 'Игрок' }, token: 'tok' }),
    'game',
    async () => rtc,
  );
  const frame = new Element();
  voice.show(frame);
  const [status, , mic, listen] = frame.children[0].children;
  return { voice, calls, events, frame, mic, listen, status, Element, client, micTrack };
}

test('говорящий выделяется на карточке своего игрока и после обновления ответов', async t => {
  const { voice, frame, events } = setup(t);
  await tick();
  const seat = id => ({
    dataset: { voiceId: String(id) }, classes: new Set(),
    get classList() {
      return { toggle: (name, active) => active ? this.classes.add(name) : this.classes.delete(name) };
    },
  });
  let seats = [seat(1), seat(2)];
  frame.querySelectorAll = () => seats;
  events['volume-indicator']([{ uid: 2, level: 80 }, { uid: 1, level: 5 }]);
  assert.deepEqual(seats.map(s => s.classes.has('speaking')), [false, true]);
  seats = [seat(2), seat(1)];
  voice.show(frame);
  assert.deepEqual(seats.map(s => s.classes.has('speaking')), [true, false]);
  events['volume-indicator']([]);
  assert.equal(seats[0].classes.has('speaking'), false);
});

test('запрос доступа не передаёт голос, переключение экранов сохраняет микрофон и звук', async t => {
  const { voice, calls, events, frame, mic, listen, Element } = setup(t);
  await tick();
  assert.ok(calls.includes('permission') && calls.includes('release'), 'доступ запрошен и освобождён');
  assert.ok(calls.includes('join'), 'канал открыт');
  assert.equal(mic['aria-pressed'], 'false');
  mic.click();
  await tick();
  assert.ok(calls.includes('mic') && calls.includes('publish'), 'микрофон создан и опубликован');
  assert.equal(mic['aria-pressed'], 'true');
  listen.click();
  assert.equal(listen['aria-pressed'], 'false');
  listen.click();
  assert.equal(listen['aria-pressed'], 'true');
  events['user-published']({ audioTrack: { setVolume() {}, play: async () => {}, stop() {} } }, 'audio');
  voice.show(new Element());
  assert.equal(mic['aria-pressed'], 'true');
  mic.click();
  await tick();
  assert.equal(mic['aria-pressed'], 'false');
  voice.stop();
  assert.ok(calls.includes('leave'), 'клиент покидает канал');
});

test('без доступа к микрофону можно слушать', async t => {
  const { status, listen, calls } = setup(t, true);
  await tick();
  assert.ok(calls.includes('permission') && !calls.includes('release'), 'нет доступа — нет освобождения');
  assert.match(status.textContent, /Разрешите микрофон/);
  assert.equal(listen['aria-pressed'], 'true');
});

test('при выходе до получения токена микрофон и канал не открываются', async t => {
  const { voice, calls } = setup(t);
  voice.stop();
  await tick();
  assert.ok(!calls.includes('join') && !calls.includes('permission'), 'ничего не открыто');
});
