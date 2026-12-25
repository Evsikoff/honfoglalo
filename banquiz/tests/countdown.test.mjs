import test from 'node:test';
import assert from 'node:assert/strict';
import { countdownSounds } from '../web/sounds.js';

function setup(t, blocked = false) {
  const form = new EventTarget();
  const played = [];
  const beeps = [];
  globalThis.Audio = class {
    paused = true;
    constructor(url) { this.url = url; }
    async play() {
      if (blocked) {
        blocked = false;
        throw new Error('Autoplay blocked');
      }
      this.paused = false;
      played.push(this);
    }
    pause() { this.paused = true; }
  };
  globalThis.AudioContext = class {
    state = 'running';
    currentTime = 0;
    destination = {};
    createOscillator() {
      return {
        type: '',
        frequency: { value: 0 },
        connect() {},
        start() { beeps.push('warn'); },
        stop() {},
      };
    }
    createGain() {
      return {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
      };
    }
    resume() { return Promise.resolve(); }
  };
  t.after(() => {
    delete globalThis.Audio;
    delete globalThis.AudioContext;
  });
  return { form, played, beeps };
}

test('за пять секунд до конца один сигнал, на нуле один гонг', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { form, played, beeps } = setup(t);
  const sounds = countdownSounds(form, 10000);
  assert.equal(played.length, 0);
  assert.equal(beeps.length, 0);
  t.mock.timers.tick(4999);
  assert.equal(beeps.length, 0);
  t.mock.timers.tick(1);
  assert.equal(beeps.length, 1);
  t.mock.timers.tick(5000);
  assert.equal(beeps.length, 1);
  sounds.finish(true);
  sounds.finish(true);
  form.dispatchEvent(new Event('click'));
  assert.equal(played.length, 1);
  assert.equal(played[0].url, 'adhoc-gong.mp3');
  sounds.stop();
  assert.equal(played[0].paused, true);
});

test('если времени меньше пяти секунд, сигнал звучит сразу, досрочный ответ команды без гонга', t => {
  const { form, played, beeps } = setup(t, true);
  const sounds = countdownSounds(form, 4000);
  assert.equal(beeps.length, 1);
  sounds.finish(false);
  assert.equal(played.length, 0);
});
