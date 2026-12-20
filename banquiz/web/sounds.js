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
