// Снежный ком с надписью «Релиз» и размеченная плоскость, по которой он катится.
// Ком рисуется тремя слоями: неподвижная заливка (свет всегда сверху слева), вращающаяся
// «фактура» (слои снега и комочки) и неподвижная надпись.

import { h } from './dom.js';

const NS = 'http://www.w3.org/2000/svg';
let uid = 0;

function s(tag, attrs, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  el.append(...children.flat());
  return el;
}

// Комочки снега на коме: одни и те же при каждой отрисовке, чтобы ком не «мигал».
const SPECKS = (() => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out = [];
  for (let i = 0; i < 22; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 8 + rnd() * 36;
    out.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, r: 1.2 + rnd() * 2.6 });
  }
  return out;
})();

// ballRadius — радиус кома в пикселях: больше вопросов в выборке и больше людей — больше ком.
export function ballRadius(pool, total, members = 0, { min = 24, max = 64, base = 24, poolPart = 22, perMember = 3 } = {}) {
  const share = total > 0 ? Math.min(1, pool / total) : 0;
  return Math.round(Math.max(min, Math.min(max, base + poolPart * Math.sqrt(share) + perMember * members)));
}

// createBall — элемент кома. update({radius, layers, spin}) меняет размер, число слоёв
// (каждый участник — слой снега) и угол поворота; всё меняется плавно (см. team.css).
export function createBall({ label = 'Релиз' } = {}) {
  const id = `ball${++uid}`;
  const shade = s('svg', { viewBox: '-50 -50 100 100', class: 'ball-shade', 'aria-hidden': 'true' },
    s('defs', {},
      s('radialGradient', { id: `${id}-g`, cx: '35%', cy: '30%', r: '75%' },
        s('stop', { offset: '0%', 'stop-color': '#ffffff' }),
        s('stop', { offset: '55%', 'stop-color': '#eef4fb' }),
        s('stop', { offset: '100%', 'stop-color': '#c9d9ee' }))),
    s('circle', { r: 48, fill: `url(#${id}-g)`, stroke: '#a9c0dd', 'stroke-width': 1.5 }));
  const layers = s('g', {});
  const texture = s('svg', { viewBox: '-50 -50 100 100', class: 'ball-spin', 'aria-hidden': 'true' },
    layers,
    SPECKS.map((p) => s('circle', { cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: p.r.toFixed(1), fill: '#ffffff', stroke: '#c3d4ea', 'stroke-width': 0.6 })));
  const text = h('span', { class: 'ball-label' }, label);
  const el = h('div', { class: 'ball', role: 'img', 'aria-label': `Снежный ком «${label}»` }, shade, texture, text);

  let shownLayers = -1;
  function update({ radius, layers: n = 0, spin = 0 }) {
    el.style.width = el.style.height = `${radius * 2}px`;
    el.style.setProperty('--ball-font', `${Math.max(11, Math.round(radius * 0.36))}px`);
    texture.style.transform = `rotate(${spin}deg)`;
    if (n !== shownLayers) {
      shownLayers = n;
      layers.replaceChildren();
      // слои снега: кольца от ядра к краю, внешнее — последний пришедший
      for (let i = 1; i <= n; i++) {
        const r = 14 + (34 * i) / Math.max(n, 1);
        layers.append(s('circle', {
          r: r.toFixed(1), fill: 'none', stroke: '#9fb8d8', 'stroke-opacity': 0.45,
          'stroke-width': 1.1, 'stroke-dasharray': i % 2 ? '5 3' : '9 4',
        }));
      }
    }
  }
  return { el, update };
}

// niceStep — шаг разметки: не больше 10 делений на всю длину.
function niceStep(max) {
  for (const step of [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000]) {
    if (max / step <= 10) return step;
  }
  return 20000;
}

function fmt(v) {
  return Number(v).toLocaleString('ru-RU', { maximumFractionDigits: 1 });
}

// createTrack — плоскость с разметкой в метрах. update({distance, radius, layers, flags, marks})
// катит ком к distance. flags — чужие рекорды [{name, distance}], marks — где ком остановился
// после каждого раунда [{label, distance}].
export function createTrack() {
  const ball = createBall();
  const ruler = h('div', { class: 'track-ruler' });
  const flagsBox = h('div', { class: 'track-flags' });
  const marksBox = h('div', { class: 'track-marks' });
  const holder = h('div', { class: 'track-ball' }, ball.el);
  const inner = h('div', { class: 'track-inner' }, flagsBox, h('div', { class: 'track-plane' }), ruler, marksBox, holder);
  const el = h('div', { class: 'track' }, inner);

  let scale = 0;
  let last = null;
  function update({ distance, radius, layers, flags = [], marks = [] }) {
    const top = Math.max(1000, distance, ...flags.map((f) => f.distance)) * 1.1;
    const step = niceStep(top);
    const max = Math.ceil(top / step) * step;
    const pct = (v) => `${(Math.min(v, max) / max) * 100}%`;
    if (max !== scale) {
      scale = max;
      ruler.replaceChildren();
      for (let v = 0; v <= max; v += step) {
        ruler.append(h('div', { class: 'tick', style: `left:${pct(v)}` }, h('span', {}, `${fmt(v)} м`)));
      }
    }
    const flagsKey = JSON.stringify(flags);
    if (flagsKey !== el.dataset.flags) {
      el.dataset.flags = flagsKey;
      flagsBox.replaceChildren(...flags.map((f, i) =>
        h('div', { class: `flag${i % 2 ? ' low' : ''}`, style: `left:${pct(f.distance)}`, title: `${f.name}: ${fmt(f.distance)} м` },
          h('span', {}, `${f.name} · ${fmt(f.distance)} м`))));
    }
    const marksKey = JSON.stringify(marks);
    if (marksKey !== el.dataset.marks) {
      el.dataset.marks = marksKey;
      marksBox.replaceChildren(...marks.map((m) =>
        h('div', { class: 'mark', style: `left:${pct(m.distance)}`, title: `${m.label}: ${fmt(m.distance)} м` }, h('span', {}, m.label))));
    }
    holder.style.left = pct(distance);
    // ком катится без проскальзывания: угол = путь / радиус
    const width = inner.clientWidth || 800;
    const path = (Math.min(distance, max) / max) * width;
    ball.update({ radius, layers, spin: (path / radius) * (180 / Math.PI) });
    if (last !== null && distance > last) {
      holder.classList.remove('rolled');
      void holder.offsetWidth; // перезапуск анимации
      holder.classList.add('rolled');
    }
    last = distance;
  }
  return { el, update };
}
