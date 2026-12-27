const DEVICE_KEY = 'banquiz.device_id';
let memoryDeviceId = null;

// ID устройства: случайный UUID, создаётся при первом заходе и хранится в браузере.
// Он же — ключ входа, поэтому должен быть непредсказуемым.
export function deviceId() {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = newUUID();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    // браузер не даёт хранить данные (например, приватный режим): живём до перезагрузки
    memoryDeviceId ||= newUUID();
    return memoryDeviceId;
  }
}

export function newUUID() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const x = [...b].map((v) => v.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

export async function api(method, path, body, { keepalive = false, signal } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method, keepalive, signal,
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId() },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    if (signal?.aborted) throw signal.reason;
    throw new Error('Нет связи с сервером. Проверьте интернет и попробуйте ещё раз');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    if (signal?.aborted) throw signal.reason;
    // пустой или не JSON-ответ
  }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Ошибка сервера (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}
