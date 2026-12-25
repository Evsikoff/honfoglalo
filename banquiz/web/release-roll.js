// Процедурная анимация в духе Windows 98: шар «Релиз» катится по деревянному полу
// с разметкой на расстояние, которое команда выиграла во втором этапе первого раунда.

import { h } from './dom.js';
import { releaseRollSounds } from './sounds.js';

const W = 480;
const H = 270;
const HORIZON = 86;
const BALL_R = 24;
const BALL_Y = 196;
const START_X = 40;
const VIEW_METERS = 14;
const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

// Палитра ближе к 256 цветам Windows 98: дерево, снег, системные серые и синие.
const PALETTE = [
  [0, 0, 0], [32, 16, 8], [64, 32, 16], [96, 48, 24], [128, 64, 32],
  [160, 96, 48], [176, 112, 56], [192, 144, 80], [208, 168, 104], [224, 192, 136],
  [80, 40, 16], [112, 56, 24], [144, 80, 40], [48, 24, 12],
  [0, 0, 128], [0, 0, 168], [16, 132, 208], [0, 128, 128], [0, 80, 80],
  [192, 192, 192], [128, 128, 128], [223, 223, 223], [255, 255, 255],
  [240, 244, 252], [200, 216, 236], [168, 192, 220], [0, 0, 80],
  [255, 234, 101], [128, 0, 0], [0, 100, 0], [255, 255, 215],
];

function round1(n) {
  return Math.round(Number(n) * 10) / 10;
}

// Отрезок качения: после первой пристрелки от нуля, дальше — от метки, где шар остановился.
export function releaseRollCourse(v) {
  if (v?.phase !== 'result' || !(v.result?.gained > 0)) return null;
  if (v.round === 1) return { from: 0, to: round1(v.result.gained) };
  if (v.round >= 2 && v.round <= 6 && v.result.calibrated && Number.isFinite(Number(v.distance))) {
    const to = round1(v.distance);
    return { from: Math.max(0, round1(to - v.result.gained)), to };
  }
  return null;
}

export function shouldPlayReleaseRoll(v) {
  return releaseRollCourse(v) != null;
}

export function rollDurationMs(distance) {
  return Math.round(Math.min(7500, Math.max(2800, 2400 + Number(distance) * 45)));
}

export function easeInOut(t) {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 2 * x * x : 1 - ((-2 * x + 2) ** 2) / 2;
}

export function releaseRollState(gameId, round = 1) {
  const key = Number(round) > 1 ? `banquiz.release_roll.${gameId}.${round}` : `banquiz.release_roll.${gameId}`;
  let seen = false;
  try { seen = sessionStorage.getItem(key) === '1'; } catch { /* без хранилища покажем анимацию ещё раз */ }
  return {
    get seen() { return seen; },
    dismiss() {
      seen = true;
      try { sessionStorage.setItem(key, '1'); } catch { /* игра продолжится без сохранения */ }
    },
  };
}

function hash(x, y) {
  let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function noise(x, y) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(x0, y0), b = hash(x0 + 1, y0), c = hash(x0, y0 + 1), d = hash(x0 + 1, y0 + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function nearest(r, g, b) {
  let best = PALETTE[0], dist = Infinity;
  for (const c of PALETTE) {
    const d = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2;
    if (d < dist) { dist = d; best = c; }
  }
  return best;
}

function put(data, x, y, r, g, b) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const t = (BAYER[y & 3][x & 3] / 16 - 0.5) * 28;
  const [qr, qg, qb] = nearest(r + t, g + t, b + t);
  const i = (y * W + x) * 4;
  data[i] = qr; data[i + 1] = qg; data[i + 2] = qb; data[i + 3] = 255;
}

function woodColor(worldX, y) {
  const depth = (y - HORIZON) / (H - HORIZON);
  const v = Math.pow(Math.max(0, depth), 0.82) * 13;
  const plank = Math.floor(v);
  const local = v - plank;
  const grain = noise(worldX * 0.055, plank * 2.8 + 1.4);
  const fine = noise(worldX * 0.31, plank * 6.2);
  const seam = local < 0.07 || local > 0.93;
  let r = 132 + grain * 68 + fine * 16;
  let g = 78 + grain * 46 + fine * 10;
  let b = 34 + grain * 20;
  const shade = 0.62 + depth * 0.48;
  r *= shade; g *= shade; b *= shade;
  if (seam) { r *= 0.48; g *= 0.44; b *= 0.4; }
  if (plank % 3 === 0) { r *= 0.94; g *= 0.92; }
  return [r, g, b];
}

function drawScene(data, { camera, ballAt, spin, distance, origin = 0 }) {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (y < HORIZON - 12) {
        const n = noise(x * 0.04, y * 0.05);
        put(data, x, y, 0 + n * 8, 96 + n * 18, 96 + n * 18);
      } else if (y < HORIZON) {
        const n = noise(x * 0.08, 2);
        const lip = y > HORIZON - 3;
        put(data, x, y, (lip ? 72 : 118) + n * 24, (lip ? 40 : 68) + n * 12, (lip ? 16 : 28) + n * 8);
      } else {
        const worldX = camera + x;
        let [r, g, b] = woodColor(worldX, y);
        const ppm = metersToPx();
        const markX = worldX - START_X;
        const meter = markX / ppm;
        const nearestMeter = Math.round(meter);
        const distPx = Math.abs(markX - nearestMeter * ppm);
        const finishPx = Math.abs(markX - distance * ppm);
        const originPx = origin > 0 ? Math.abs(markX - origin * ppm) : Infinity;
        const major = nearestMeter % 5 === 0;
        const onLane = y > HORIZON + 10 && y < H - 22;
        if (distance > 0 && finishPx < 2.1 && onLane) {
          r = 255; g = 234; b = 101;
        } else if (originPx < 2.1 && onLane) {
          r = 240; g = 244; b = 252;
        } else if (nearestMeter >= 0 && nearestMeter <= Math.ceil(distance) + 1 && distPx < (major ? 1.7 : 0.85) && onLane) {
          if (major) { r = 255; g = 255; b = 215; }
          else { r = 214; g = 176; b = 112; }
        }
        if (y >= H - 14) {
          r = 78 + (x % 17); g = 44; b = 18;
        }
        put(data, x, y, r, g, b);
      }
    }
  }

  const ballX = Math.round(ballAt - camera);
  drawShadow(data, ballX, BALL_Y + BALL_R - 2);
  drawBall(data, ballX, BALL_Y, spin);
}

function metersToPx() {
  return W / VIEW_METERS;
}

function ballPx(meters) {
  return START_X + meters * metersToPx();
}

function drawShadow(data, cx, cy) {
  for (let y = -6; y <= 6; y++) {
    for (let x = -BALL_R; x <= BALL_R; x++) {
      if ((x * x) / (BALL_R * BALL_R) + (y * y) / 18 > 1) continue;
      const i = ((cy + y) * W + (cx + x)) * 4;
      if (cx + x < 0 || cy + y < 0 || cx + x >= W || cy + y >= H) continue;
      data[i] = data[i] * 0.55;
      data[i + 1] = data[i + 1] * 0.5;
      data[i + 2] = data[i + 2] * 0.45;
    }
  }
}

function drawBall(data, cx, cy, spin) {
  const rad = spin * Math.PI / 180;
  const cs = Math.cos(rad), sn = Math.sin(rad);
  for (let y = -BALL_R; y <= BALL_R; y++) {
    for (let x = -BALL_R; x <= BALL_R; x++) {
      const d = Math.hypot(x, y);
      if (d > BALL_R) continue;
      const nx = x / BALL_R, ny = y / BALL_R;
      const light = Math.max(0, -0.45 * nx - 0.7 * ny + 0.35);
      const rx = x * cs + y * sn, ry = -x * sn + y * cs;
      const speck = noise(rx * 0.35 + 8, ry * 0.35 + 3);
      let r = 232 + light * 23 - speck * 18;
      let g = 238 + light * 16 - speck * 14;
      let b = 246 + light * 9 - speck * 8;
      if (d > BALL_R - 1.4) { r = 120; g = 148; b = 184; }
      put(data, cx + x, cy + y, r, g, b);
    }
  }
}

function drawMarks(ctx, camera, distance, fmt) {
  ctx.font = '16px "IBM VGA", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const ppm = metersToPx();
  const from = Math.max(0, Math.floor(camera / ppm) - 1);
  const to = Math.ceil((camera + W) / ppm) + 1;
  for (let m = from; m <= to; m++) {
    if (m % 5 !== 0) continue;
    const x = Math.round(START_X + m * ppm - camera);
    ctx.fillStyle = '#ffffd7';
    ctx.fillText(`${m} м`, x, HORIZON + 4);
  }
  const finishX = Math.round(START_X + distance * ppm - camera);
  ctx.fillStyle = '#ffea65';
  ctx.fillText(`${fmt(distance)} м`, finishX, HORIZON + 22);
}

function drawLabel(ctx, x, y) {
  ctx.font = '13px "IBM VGA", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#000050';
  ctx.fillText('Релиз', x, y + 1);
}

export function mountReleaseRoll(root, { distance, from = 0, fmt, reducedMotion = false, onDone }) {
  const canvas = h('canvas', {
    class: 'ah-roll-canvas', width: W, height: H, role: 'img',
    'aria-label': `Шар «Релиз» катится на ${fmt(distance)} м`,
  });
  const status = h('span', { class: 'ah-roll-status' });
  const skip = h('button', { type: 'button', class: 'ah-roll-skip' }, reducedMotion ? 'Продолжить' : 'Пропустить');
  const dialogText = h('p', { id: 'ah-roll-done-text' });
  const ok = h('button', { type: 'button', class: 'ah-roll-ok' }, 'OK');
  const dialog = h('div', { class: 'win-frame ah-roll-dialog', hidden: true, role: 'dialog', 'aria-labelledby': 'ah-roll-done-text' },
    h('header', { class: 'win-bar' }, h('b', {}, 'Релиз'), h('span', { class: 'win-button win-close', 'aria-hidden': 'true' }, '×')),
    h('div', { class: 'ah-roll-dialog-body' }, dialogText, ok));
  const win = h('div', { class: 'win-frame ah-roll-window' },
    h('header', { class: 'win-bar' }, h('b', {}, 'Релиз.exe')),
    h('div', { class: 'ah-roll-screen' }, canvas),
    h('div', { class: 'ah-roll-bar' }, status, skip));
  const el = h('div', { class: 'ah-roll' }, win, dialog);
  root.replaceChildren(el);

  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.imageSmoothingEnabled = false;
  const image = ctx.createImageData(W, H);
  const origin = Math.max(0, Math.min(Number(from) || 0, distance));
  const span = distance - origin;
  const duration = rollDurationMs(span);
  const ppm = metersToPx();
  const sounds = releaseRollSounds(el);
  let start = 0;
  let raf = 0;
  let finished = false;
  let alive = true;

  function cameraFor(meters) {
    return Math.max(0, ballPx(meters) - W * 0.32);
  }

  function paint(meters, spin) {
    drawScene(image.data, { camera: cameraFor(meters), ballAt: ballPx(meters), spin, distance, origin });
    ctx.putImageData(image, 0, 0);
    drawMarks(ctx, cameraFor(meters), distance, fmt);
    const ballX = Math.round(ballPx(meters) - cameraFor(meters));
    drawLabel(ctx, ballX, BALL_Y);
    status.textContent = `Пройдено: ${fmt(meters)} м    Цель: ${fmt(distance)} м`;
  }

  function showDone() {
    finished = true;
    paint(distance, (ballPx(distance) / BALL_R) * (180 / Math.PI));
    skip.textContent = 'Продолжить';
    dialogText.textContent = `Релиз докатился до ${fmt(distance)} м`;
    dialog.hidden = false;
    sounds.land();
    ok.focus();
  }

  function frame(now) {
    if (!alive) return;
    if (!start) start = now;
    const t = Math.min(1, (now - start) / duration);
    const meters = origin + span * easeInOut(t);
    paint(meters, (ballPx(meters) / BALL_R) * (180 / Math.PI));
    if (t < 1) raf = requestAnimationFrame(frame);
    else showDone();
  }

  function finishNow() {
    if (finished) {
      onDone();
      return;
    }
    cancelAnimationFrame(raf);
    showDone();
  }

  skip.addEventListener('click', finishNow);
  ok.addEventListener('click', () => onDone());
  dialog.querySelector('.win-close').addEventListener('click', () => onDone());
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      finishNow();
    }
  });
  el.tabIndex = 0;

  if (reducedMotion) showDone();
  else {
    paint(origin, (ballPx(origin) / BALL_R) * (180 / Math.PI));
    sounds.start();
    raf = requestAnimationFrame(frame);
    skip.focus();
  }

  return {
    el,
    destroy() {
      alive = false;
      cancelAnimationFrame(raf);
      sounds.stop();
    },
  };
}
