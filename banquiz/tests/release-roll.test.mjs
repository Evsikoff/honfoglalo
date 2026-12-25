import test from 'node:test';
import assert from 'node:assert/strict';
import { easeInOut, releaseRollCourse, releaseRollState, rollDurationMs, shouldPlayReleaseRoll } from '../web/release-roll.js';
import { releaseRollSounds } from '../web/sounds.js';

const result = (gained) => ({ ad_hoc: true, round: 1, phase: 'result', result: { gained } });

test('анимация «Релиза» после ненулевой пристрелки первого раунда', () => {
  assert.equal(shouldPlayReleaseRoll(result(47.3)), true);
  assert.equal(shouldPlayReleaseRoll(result(0.1)), true);
  assert.equal(shouldPlayReleaseRoll(result(0)), false);
  assert.equal(shouldPlayReleaseRoll({ ...result(12), phase: 'calibration' }), false);
  assert.equal(shouldPlayReleaseRoll({ ...result(12), ad_hoc: false }), true);
  assert.equal(shouldPlayReleaseRoll(null), false);
});

test('после каждой следующей пристрелки шар стартует с прошлой метки и катится до новой суммы', () => {
  const second = { round: 2, phase: 'result', distance: 80.1, result: { gained: 30.2, calibrated: true } };
  assert.deepEqual(releaseRollCourse(second), { from: 49.9, to: 80.1 });
  assert.equal(shouldPlayReleaseRoll(second), true);
  assert.deepEqual(releaseRollCourse({ ...second, round: 4, distance: 210.5, result: { gained: 40, calibrated: true } }), { from: 170.5, to: 210.5 });
  assert.deepEqual(releaseRollCourse({ ...second, round: 6, distance: 500, result: { gained: 80, calibrated: true } }), { from: 420, to: 500 });
  assert.equal(releaseRollCourse({ ...second, result: { gained: 0, calibrated: true } }), null);
  assert.equal(releaseRollCourse({ ...second, result: { gained: 30.2 } }), null);
  assert.equal(releaseRollCourse({ ...second, phase: 'calibration' }), null);
  assert.deepEqual(releaseRollCourse(result(47.3)), { from: 0, to: 47.3 });
});

test('длительность проката растёт с расстоянием и остаётся в пределах показа', () => {
  assert.equal(rollDurationMs(0.1) >= 2800, true);
  assert.equal(rollDurationMs(100) <= 7500, true);
  assert.equal(rollDurationMs(80) > rollDurationMs(10), true);
});

test('шар сначала разгоняется, к финишу замедляется и проходит весь путь', () => {
  assert.equal(easeInOut(0), 0);
  assert.equal(easeInOut(1), 1);
  assert.equal(easeInOut(0.25) < 0.25, true);
  assert.equal(easeInOut(0.75) > 0.75, true);
});

test('после просмотра анимация в этой вкладке больше не открывается', () => {
  const saved = new Map();
  globalThis.sessionStorage = {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
  };
  try {
    const first = releaseRollState('game1');
    assert.equal(first.seen, false);
    first.dismiss();
    assert.equal(releaseRollState('game1').seen, true);
    assert.equal(releaseRollState('game2').seen, false);
    assert.equal(releaseRollState('game1', 2).seen, false);
    releaseRollState('game1', 2).dismiss();
    assert.equal(releaseRollState('game1').seen, true);
    assert.equal(releaseRollState('game1', 2).seen, true);
  } finally {
    delete globalThis.sessionStorage;
  }
});

function mockRollAudio(t, { state = 'running', blocked = false } = {}) {
  const started = [];
  const target = new EventTarget();
  let current;
  globalThis.AudioContext = class {
    state = state;
    gesture = !blocked;
    currentTime = 0;
    destination = {};
    constructor() { current = this; }
    createOscillator() {
      const osc = {
        type: '',
        frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
        start() { started.push(osc); },
        stop() {},
      };
      return osc;
    }
    createGain() {
      return {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
      };
    }
    resume() {
      if (!this.gesture) return Promise.reject(new Error('Autoplay blocked'));
      this.state = 'running';
      return Promise.resolve();
    }
    close() { return Promise.resolve(); }
  };
  t.after(() => { delete globalThis.AudioContext; });
  return { started, target, allow() { current.gesture = true; } };
}

test('качение даёт толчок в начале и удар в конце, каждый звук один раз', t => {
  const { started, target } = mockRollAudio(t);
  const sounds = releaseRollSounds(target);
  sounds.start();
  sounds.start();
  assert.deepEqual(started.map(osc => osc.type), ['square', 'triangle']);
  sounds.land();
  sounds.land();
  assert.deepEqual(started.map(osc => osc.type), ['square', 'triangle', 'sine']);
  sounds.stop();
});

test('пропуск без старта даёт только удар, остановка глушит оставшийся звук', t => {
  const { started, target } = mockRollAudio(t);
  const skipped = releaseRollSounds(target);
  skipped.land();
  assert.deepEqual(started.map(osc => osc.type), ['sine']);
  skipped.stop();

  started.length = 0;
  const stopped = releaseRollSounds(target);
  stopped.start();
  stopped.stop();
  stopped.land();
  assert.deepEqual(started.map(osc => osc.type), ['square', 'triangle']);
});

test('пока браузер не разрешил звук, толчок ждёт нажатия', async t => {
  const { started, target, allow } = mockRollAudio(t, { state: 'suspended', blocked: true });
  target.addEventListener('pointerdown', allow);
  const sounds = releaseRollSounds(target);
  sounds.start();
  await Promise.resolve();
  assert.equal(started.length, 0);
  target.dispatchEvent(new Event('pointerdown'));
  await Promise.resolve();
  assert.deepEqual(started.map(osc => osc.type), ['square', 'triangle']);
  sounds.stop();
});
