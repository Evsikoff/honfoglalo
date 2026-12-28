import { h } from './dom.js';
import { playSfx } from './sounds.js';

async function loadAgora() {
  await import('./agora/AgoraRTC_N-production.js');
  return window.AgoraRTC;
}

// Один сеанс на партию. Перерисовка задания и смена раунда не пересоздают канал.
export function teamVoice(api, id, loadClient = loadAgora) {
  const status = h('span', { class: 'voice-status', role: 'status' });
  const mic = h('button', { type: 'button', 'aria-label': 'Микрофон', onclick: toggleMic });
  const listen = h('button', { type: 'button', 'aria-label': 'Слушать команду', onclick: toggleListen });
  const retry = h('button', { type: 'button', onclick: connect }, 'Подключиться');
  const panel = h('div', { class: 'voice', role: 'group', 'aria-label': 'Голосовой чат' }, status, retry, mic, listen);

  let session, client, ready;
  let rtc = null;          // пространство имён Agora (создаётся при подключении)
  let listening = true;
  let pending, micError, message;
  let micTrack = null;     // IMicrophoneAudioTrack
  let micEnabled = false;
  let names = {};          // uid → имя участника (из ответа сервера)
  let myUid = 0;           // uid локального участника
  let autoplayFailed = false;
  let speakingUids = new Set(); // uid говорящих, из volume-indicator
  let lost = false;

  function markLost() {
    if (lost) return;
    lost = true;
    playSfx('connection-lost.mp3');
  }
  function markBack() {
    if (!lost) return;
    lost = false;
    playSfx('connection-back.mp3');
  }

  function remoteTracks() {
    const out = [];
    for (const user of client?.remoteUsers || []) {
      if (user.audioTrack) out.push(user.audioTrack);
    }
    return out;
  }

  function applyVolume(track) {
    track.setVolume(listening ? 100 : 0);
  }

  function update() {
    const on = !!micEnabled;
    mic.disabled = !ready || pending || !navigator.mediaDevices?.getUserMedia;
    listen.disabled = !ready;
    mic.setAttribute('aria-pressed', String(on));
    listen.setAttribute('aria-pressed', String(listening));
    mic.title = on ? 'Выключить микрофон' : 'Включить микрофон';
    listen.title = listening ? 'Выключить голоса команды' : 'Включить голоса команды';
    mic.textContent = on ? '🎙 Микрофон вкл.' : '🎙 Микрофон выкл.';
    listen.textContent = listening && !autoplayFailed ? '🔊 Слушаю' : '🔇 Не слушаю';
    panel.classList.toggle('connected', !!ready);
    const list = [...speakingUids].map(u => u === myUid ? 'Вы' : names[String(u)] || String(u));
    const count = 1 + (client?.remoteUsers.length || 0);
    const chat = list.length ? 'В эфире · ' + list.join(', ') : 'В голосовом чате · ' + count;
    const text = message || (ready && listening && autoplayFailed ? 'Нажмите «Включить звук»' : micError || chat);
    if (ready && listening && autoplayFailed) listen.textContent = '🔇 Включить звук';
    if (status.textContent !== text) status.textContent = text;
    status.title = text;
    for (const seat of panel.parentElement?.querySelectorAll('[data-voice-id]') || []) {
      seat.classList.toggle('speaking', speakingUids.has(Number(seat.dataset.voiceId)));
    }
  }

  function onVolume(volumes) {
    speakingUids = new Set();
    for (const v of volumes || []) {
      if (v.level > 60) speakingUids.add(v.uid);
    }
    update();
  }

  async function toggleListen() {
    if (!ready) return;
    if (listening && autoplayFailed) {
      // Клик — разрешение на воспроизведение (нужен жест пользователя).
      autoplayFailed = false;
      for (const track of remoteTracks()) {
        track.play().catch(() => { autoplayFailed = true; });
      }
      update();
      return;
    }
    listening = !listening;
    playSfx(listening ? 'voice-on.mp3' : 'voice-off.mp3');
    for (const track of remoteTracks()) {
      applyVolume(track);
      if (listening) track.play().catch(() => { autoplayFailed = true; });
    }
    update();
  }

  function micFailure(error) {
    if (error?.name === 'NotAllowedError' || error?.code === 'PERMISSION_DENIED') {
      return 'Разрешите микрофон в настройках сайта';
    }
    return 'Микрофон недоступен';
  }

  async function toggleMic() {
    if (!ready || pending) return;
    const current = client;
    pending = true;
    micError = '';
    update();
    try {
      if (!micTrack) {
        const track = await rtc.createMicrophoneAudioTrack({ AEC: true, ANS: true, AGC: true });
        if (current !== client) {
          track.close();
          return;
        }
        micTrack = track;
        await current.publish(track);
        micEnabled = true;
      } else {
        micEnabled = !micEnabled;
        await micTrack.setEnabled(micEnabled);
      }
      if (current === client) playSfx(micEnabled ? 'voice-on.mp3' : 'voice-off.mp3');
    } catch (e) {
      if (current === client) micError = micFailure(e);
    } finally {
      if (current === client) {
        pending = false;
        update();
      }
    }
  }

  async function requestMic(key) {
    // Только проверяем доступ. До нажатия кнопки в канал не уходит ни одного трека.
    if (!navigator.mediaDevices?.getUserMedia) {
      micError = window.isSecureContext ? 'Микрофон недоступен' : 'Для микрофона нужен HTTPS';
      return;
    }
    pending = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const track of stream.getTracks()) track.stop();
    } catch (e) {
      if (session === key) micError = micFailure(e);
    } finally {
      if (session === key) {
        pending = false;
        update();
      }
    }
  }

  function leave() {
    const previous = client;
    client = null;
    ready = false;
    micEnabled = false;
    autoplayFailed = false;
    speakingUids = new Set();
    if (micTrack) {
      micTrack.close?.();
      micTrack = null;
    }
    previous?.leave().catch(() => {});
  }

  function failed(key) {
    if (session !== key) return;
    leave();
    message = 'Нет связи с голосовым чатом';
    retry.hidden = false;
    markLost();
    update();
  }

  async function connect() {
    const key = session = {};
    retry.hidden = true;
    pending = false;
    micError = '';
    message = 'Подключаем голосовой чат…';
    update();
    try {
      const config = await api('POST', `/api/team/games/${id}/voice`);
      if (session !== key) return;
      if (!config.enabled) {
        message = 'Голосовой чат не настроен';
        update();
        return;
      }
      requestMic(key);
      rtc = await loadClient();
      if (session !== key) return;
      names = config.members || {};
      const current = client = rtc.createClient({ mode: 'rtc', codec: 'vp8' });
      current.enableAudioVolumeIndicator();
      current.on('user-published', async (user, mediaType) => {
        if (client !== current || mediaType !== 'audio') return;
        try {
          await current.subscribe(user, mediaType);
        } catch {
          return;
        }
        const track = user.audioTrack;
        if (!track) return;
        applyVolume(track);
        track.play().catch(() => {
          autoplayFailed = true;
          update();
        });
        update();
      });
      current.on('user-unpublished', (user, mediaType) => {
        if (client !== current || mediaType !== 'audio') return;
        user.audioTrack?.stop();
        update();
      });
      current.on('user-joined', () => update());
      current.on('user-left', () => update());
      current.on('user-info-updated', () => update());
      current.on('volume-indicator', onVolume);
      current.on('connection-state-change', curState => {
        if (client !== current) return;
        if (curState === 'RECONNECTING') {
          message = 'Восстанавливаем голосовую связь…';
          markLost();
          update();
        } else if (curState === 'CONNECTED') {
          message = '';
          markBack();
          update();
        } else if (curState === 'DISCONNECTED') {
          failed(key);
        }
      });
      // Токен действует час; незадолго до истечения берём новый, чтобы длинная
      // партия не теряла голос. При сбое продления голос просто завершится.
      current.on('token-privilege-will-expire', async () => {
        if (client !== current) return;
        try {
          const cfg = await api('POST', `/api/team/games/${id}/voice`);
          if (client === current && cfg.enabled) await current.renewToken(cfg.token);
        } catch {
          /* повторять не будем: по истечении токена клиент сам отключится */
        }
      });
      myUid = await current.join(config.app_id, config.channel, config.token, config.uid);
      if (client !== current) return await current.leave();
      ready = true;
      message = '';
      markBack();
      update();
    } catch {
      failed(key);
    }
  }

  function stop() {
    session = null;
    leave();
    panel.remove();
  }

  return {
    show(container) {
      if (!container) return stop();
      if (panel.parentElement !== container) container.append(panel);
      if (!session) connect();
      else update();
    },
    stop,
  };
}
