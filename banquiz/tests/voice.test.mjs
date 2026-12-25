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
  const room = {
    on(event, fn) { events[event] = fn; },
    async connect() { calls.push('connect'); },
    async disconnect() { calls.push('disconnect'); },
    async startAudio() {},
    activeSpeakers: [],
    remoteParticipants: new Map(),
    canPlaybackAudio: true,
    localParticipant: {
      isMicrophoneEnabled: false,
      async setMicrophoneEnabled(on) { this.isMicrophoneEnabled = on; calls.push(on); },
    },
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
  const client = {
    Room: class { constructor() { return room; } },
    RoomEvent: new Proxy({}, { get: (_, event) => event }),
  };
  const voice = teamVoice(async () => ({ enabled: true }), 'game', async () => client);
  const frame = new Element();
  voice.show(frame);
  const [status, , mic, listen] = frame.children[0].children;
  return { voice, calls, events, frame, mic, listen, status, Element, room };
}

test('говорящий выделяется на карточке своего игрока и после обновления ответов', async t => {
  const { voice, frame, room, events } = setup(t);
  await tick();
  const seat = id => ({
    dataset: { voiceId: String(id) }, classes: new Set(),
    get classList() {
      return { toggle: (name, active) => active ? this.classes.add(name) : this.classes.delete(name) };
    },
  });
  let seats = [seat(1), seat(2)];
  frame.querySelectorAll = () => seats;
  room.activeSpeakers = [{ identity: '2', name: 'Ирина' }];
  events.ActiveSpeakersChanged();
  assert.deepEqual(seats.map(s => s.classes.has('speaking')), [false, true]);
  seats = [seat(2), seat(1)];
  voice.show(frame);
  assert.deepEqual(seats.map(s => s.classes.has('speaking')), [true, false]);
  room.activeSpeakers = [];
  events.ActiveSpeakersChanged();
  assert.equal(seats[0].classes.has('speaking'), false);
});

test('запрос доступа не передаёт голос, переключение экранов сохраняет микрофон и звук команды', async t => {
  const { voice, calls, events, frame, mic, listen, Element } = setup(t);
  await tick();
  assert.deepEqual(calls, ['permission', 'release', 'connect']);
  assert.equal(mic['aria-pressed'], 'false');
  mic.click();
  await tick();
  listen.click();
  events.TrackSubscribed({ kind: 'audio', attach: () => new Element(), detach() {} });
  voice.show(frame);
  voice.show(new Element());
  assert.equal(mic['aria-pressed'], 'true');
  assert.equal(document.body.children.length, 0);
  listen.click();
  assert.equal(document.body.children.length, 1);
  mic.click();
  await tick();
  voice.stop();
  assert.equal(document.body.children.length, 0);
  assert.deepEqual(calls, ['permission', 'release', 'connect', true, false, 'disconnect']);
});

test('без доступа к микрофону можно слушать', async t => {
  const { status, listen, calls } = setup(t, true);
  await tick();
  assert.deepEqual(calls, ['permission', 'connect']);
  assert.match(status.textContent, /Разрешите микрофон/);
  assert.equal(listen['aria-pressed'], 'true');
});

test('при выходе до получения токена микрофон и комната не открываются', async t => {
  const { voice, calls } = setup(t);
  voice.stop();
  await tick();
  assert.deepEqual(calls, []);
});
