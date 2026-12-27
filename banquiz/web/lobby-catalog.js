// Холодная загрузка читает десятки страниц вопросов и историю партий.
// Ограничение относится только к каталогу, не к ожиданию хода или созданию игры.
const timeoutMs = 40000;
const delays = [1000, 2000];

function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener('abort', cancel, { once: true });
  });
}

export async function loadLobbyCatalog(api, signal, status) {
  for (let i = 0; ; i++) {
    signal.throwIfAborted();
    const attempt = `Попытка ${i + 1} из ${delays.length + 1}.`;
    status(i ? `Загружаем состав команды… ${attempt}` : 'Загружаем состав команды…');
    const request = new AbortController();
    const cancel = () => request.abort(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    const slow = setTimeout(() => status(`Сервер отвечает дольше обычного. ${attempt}`), 10000);
    const deadline = setTimeout(() => request.abort(new Error('Сервер не ответил за 40 секунд.')), timeoutMs);
    try {
      const cat = await api('GET', '/api/team/catalog', undefined, { signal: request.signal });
      if (!cat) throw new Error('Не удалось прочитать ответ сервера.');
      return cat;
    } catch (e) {
      signal.throwIfAborted();
      const temporary = !e.status || e.status === 408 || e.status === 429 || e.status >= 500;
      if (!temporary || i === delays.length) throw e;
      status(`Не удалось загрузить состав. Повторим через ${delays[i] / 1000} с…`);
    } finally {
      clearTimeout(deadline);
      clearTimeout(slow);
      signal.removeEventListener('abort', cancel);
    }
    await pause(delays[i], signal);
  }
}
