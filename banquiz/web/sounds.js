const WARN_MS = 5000;
const activeSfx = new Set();

// Короткие эффекты из mp3. Ошибка автовоспроизведения не должна мешать игре.
export function playSfx(file, volume = 1) {
  if (typeof Audio === 'undefined') return null;
  try {
    const audio = new Audio(file);
    audio.volume = volume;
    activeSfx.add(audio);
    const done = () => activeSfx.delete(audio);
    audio.onended = done;
    audio.onerror = done;
    audio.play().catch(done);
    return audio;
  } catch {
    return null;
  }
}

export function stopSfx() {
  for (const audio of activeSfx) audio.pause();
  activeSfx.clear();
}

function audioContext() {
  const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
  return Ctx ? new Ctx() : null;
}

function tone(ctx, { type, from, to, duration, peak }) {
  const t0 = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t0);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t0 + duration);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

// Два коротких звука для качения «Релиза»: толчок в начале и удар о метку.
// Фоновой дорожки нет, чтобы не перекрывать голосовой чат.
export function releaseRollSounds(target) {
  let ctx;
  let wantStart = false;
  let wantLand = false;
  let playedStart = false;
  let playedLand = false;
  let dead = false;

  function unlock() {
    if (dead) return;
    ctx ??= audioContext();
    if (!ctx) return;
    const flush = () => {
      if (dead || ctx.state !== 'running') return;
      if (wantStart && !playedStart && !wantLand) {
        playedStart = true;
        tone(ctx, { type: 'square', from: 380, to: 160, duration: 0.045, peak: 0.045 });
        tone(ctx, { type: 'triangle', from: 150, to: 68, duration: 0.11, peak: 0.07 });
      }
      if (wantLand && !playedLand) {
        playedLand = true;
        tone(ctx, { type: 'sine', from: 92, to: 40, duration: 0.2, peak: 0.09 });
      }
    };
    if (ctx.state === 'suspended') ctx.resume().then(flush).catch(() => {});
    else flush();
  }

  target?.addEventListener('pointerdown', unlock);
  target?.addEventListener('keydown', unlock);

  return {
    start() {
      wantStart = true;
      unlock();
    },
    land() {
      wantLand = true;
      unlock();
    },
    stop() {
      dead = true;
      target?.removeEventListener('pointerdown', unlock);
      target?.removeEventListener('keydown', unlock);
      ctx?.close?.().catch(() => {});
      ctx = null;
    },
  };
}

export function countdownSounds(form, remainingMs) {
  const gong = new Audio('adhoc-gong.mp3');
  let finished = false;
  let warned = false;
  let warnTimer;
  let audioCtx;

  function unlock() {
    beep(true);
  }

  function beep(silent) {
    if (finished) return;
    audioCtx ??= audioContext();
    if (!audioCtx) return;
    const start = () => {
      if (finished || silent) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'square';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.12, audioCtx.currentTime + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.18);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.2);
    };
    if (audioCtx.state === 'suspended') audioCtx.resume().then(start).catch(() => {});
    else start();
  }

  function warn() {
    if (finished || warned) return;
    warned = true;
    beep(false);
  }

  function finish(expired) {
    if (finished) return;
    finished = true;
    clearTimeout(warnTimer);
    form.removeEventListener('keydown', unlock);
    form.removeEventListener('click', unlock);
    if (expired) gong.play().catch(() => {});
  }

  if (remainingMs > 0) {
    form.addEventListener('keydown', unlock);
    form.addEventListener('click', unlock);
    if (remainingMs > WARN_MS) warnTimer = setTimeout(warn, remainingMs - WARN_MS);
    else warn();
  }
  return {
    finish,
    stop() {
      finish(false);
      gong.pause();
    },
  };
}

export function chooseLeastPlayed(counts, random = Math.random) {
  const min = Math.min(...counts);
  const candidates = counts.flatMap((count, i) => count === min ? [i] : []);
  return candidates[Math.floor(random() * candidates.length)];
}

// Сравниваем только присутствие. Обновления аватаров, готовности и раунда
// не считаются входом, удаление уже отключившегося игрока — вторым выходом.
export function doorEvents(previous, next) {
  if (!previous || next.me == null || next.phase === 'finished') return [];
  if (previous.me == null) return ['creak']; // сами вошли по приглашению
  const online = state => new Set(state.members.filter(m => m.online).map(m => m.id));
  const before = online(previous);
  const after = online(next);
  const events = [];
  for (const id of after) if (!before.has(id)) events.push('creak');
  for (const id of before) if (!after.has(id)) events.push('slam');
  return events;
}

export function doorSounds(gameId) {
  const active = new Set();
  const counts = {};
  const key = kind => `banquiz.door.${gameId}.${kind}`;
  for (const kind of ['creak', 'slam']) {
    counts[kind] = [0, 0, 0, 0];
    try {
      const saved = JSON.parse(sessionStorage.getItem(key(kind)));
      if (Array.isArray(saved) && saved.length === 4 && saved.every(Number.isSafeInteger)) counts[kind] = saved;
    } catch { /* Без хранилища считаем воспроизведения в памяти. */ }
  }

  function play(kind, volume) {
    const plays = counts[kind];
    const i = chooseLeastPlayed(plays);
    const audio = new Audio(`door-${kind}-${i + 1}.mp3`);
    audio.volume = volume;
    active.add(audio);
    audio.onended = () => active.delete(audio);
    // Учитываем и другие входы из того же обновления, пока play() запускается.
    plays[i]++;
    audio.play().catch(() => {
      plays[i]--;
      active.delete(audio);
    }).finally(() => {
      try { sessionStorage.setItem(key(kind), JSON.stringify(plays)); } catch { /* Хранилище недоступно. */ }
    });
  }

  return {
    update(previous, next) {
      const events = doorEvents(previous, next);
      for (const kind of events) play(kind, 1 / events.length);
    },
    stop() {
      for (const audio of active) audio.pause();
      active.clear();
    },
  };
}
