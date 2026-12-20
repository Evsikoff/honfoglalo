import { chooseLeastPlayed } from './sounds.js';

const sounds = ['bugle-1.mp3', 'bugle-2.mp3', 'bugle-3.mp3', 'bugle-4.mp3'];

// Состояние поздравления принадлежит тимлиду и конкретной партии в этой вкладке.
export function celebration(gameId) {
  const key = `banquiz.celebration.${gameId}`;
  let state = { pending: false, counts: sounds.map(() => 0) };
  let audio;
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    if (saved?.counts?.length === sounds.length && saved.counts.every(Number.isSafeInteger)) state = saved;
  } catch { /* При недоступном хранилище состояние останется в памяти. */ }

  function save() {
    try { sessionStorage.setItem(key, JSON.stringify(state)); } catch { /* Игра продолжится без сохранения. */ }
  }

  return {
    get pending() { return state.pending; },
    show() {
      if (state.pending) return;
      state.pending = true;
      save();
      const index = chooseLeastPlayed(state.counts);
      audio = new Audio(sounds[index]);
      audio.play().then(() => {
        state.counts[index]++;
        save();
      }).catch(() => {}); // Отказ в звуке не блокирует переход к сбору команды.
    },
    dismiss() {
      state.pending = false;
      save();
    },
    stop() { audio?.pause(); },
  };
}
