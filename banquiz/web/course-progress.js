import { api, deviceId, newUUID } from './api.js';

// Сначала прохождение, затем попытка, затем победа. Каждый запрос можно
// повторить с теми же UUID, даже если сервер записал его, а ответ потерялся.
const events = ['course_completed', 'game_started', 'game_completed'];
const pending = new Map();
let sending = false, retry, delay = 1000;
const prefix = () => 'banquiz.progress.' + deviceId() + '.';

async function flush() {
  if (sending) return;
  clearTimeout(retry);
  sending = true;
  try {
    for (const [key, {code, body}] of pending) {
      if (!key.startsWith(prefix())) continue;
      try {
        await api('POST', '/api/courses/' + encodeURIComponent(code) + '/events', body, { keepalive: true });
        delay = 1000;
        if (body.event === 'game_completed' && !body.practice) window.dispatchEvent(new Event('banquiz:course-win'));
      } catch (e) {
        // В режиме -web браузер может получить новый JS до перезапуска Go.
        const oldServer = e.status === 404 && e.message === 'Нет такого запроса';
        if (!e.status || e.status >= 500 || e.status === 429 || oldServer) {
          retry = setTimeout(flush, delay);
          delay = Math.min(delay * 2, 60000);
          return;
        }
        console.warn('Не удалось записать событие курса', code, body.event, e.message);
      }
      pending.delete(key);
      try { localStorage.removeItem(key); } catch { /* Хранилище отключено. */ }
    }
  } finally {
    sending = false;
  }
}

export function resumeCourseEvents() {
  // Отдельный ключ на событие, чтобы вкладки не затирали очередь друг друга.
  try {
    const saved = [];
    const start = prefix();
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(start)) continue;
      try {
        const row = JSON.parse(localStorage.getItem(key));
        if (/^T[1-9]\d*$/.test(row?.code) && events.includes(row.body?.event)) saved.push([key, row]);
      } catch { /* Повреждённая запись не мешает остальным. */ }
    }
    saved.sort((a, b) => events.indexOf(a[1].body.event) - events.indexOf(b[1].body.event));
    for (const [key, row] of saved) pending.set(key, row);
  } catch { /* В приватном режиме работаем из памяти. */ }
  window.addEventListener('online', flush);
  flush();
}

function enqueue(code, body) {
  const key = prefix() + body.event + '.' + (body.attempt_id || body.completion_id);
  const row = { code, body };
  pending.set(key, row);
  try { localStorage.setItem(key, JSON.stringify(row)); } catch { /* Остаётся очередь в памяти. */ }
  flush();
}

export function courseProgress(code, fromTheory, send = enqueue) {
  let completion, attempt;
  return {
    lastSlide() {
      if (completion) return;
      completion = { completion_id: newUUID(), source: fromTheory ? 'theory' : 'debrief' };
      send(code, { ...completion, event: 'course_completed' });
    },
    gameMessage(message) {
      if (!completion) return;
      if (message === 'banquiz:game-started' || message === 'banquiz:practice-started') {
        attempt = { ...completion, attempt_id: newUUID(), practice: message === 'banquiz:practice-started' };
        send(code, { ...attempt, event: 'game_started' });
      } else if (message === 'banquiz:game-completed' && attempt) {
        send(code, { ...attempt, event: 'game_completed' });
        attempt = null;
      }
    },
    leaveGame() { attempt = null; },
  };
}
