import { h } from './dom.js';
import { playSfx } from './sounds.js';

async function loadLiveKit() {
  await import('./livekit/livekit-client.umd.js');
  return window.LivekitClient;
}

// Один сеанс на партию. Перерисовка задания и смена раунда не пересоздают Room.
export function teamVoice(api, id, loadClient = loadLiveKit) {
  const status = h('span', { class: 'voice-status', role: 'status' });
  const mic = h('button', { type: 'button', 'aria-label': 'Микрофон', onclick: toggleMic });
  const listen = h('button', { type: 'button', 'aria-label': 'Слушать команду', onclick: toggleListen });
  const retry = h('button', { type: 'button', onclick: connect }, 'Подключиться');
  const panel = h('div', { class: 'voice', role: 'group', 'aria-label': 'Голосовой чат' }, status, retry, mic, listen);
  const tracks = new Map();
  let session, room, ready, listening = true, pending, micError, message;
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

  function update() {
    const speaking = room?.activeSpeakers || [];
    const audible = ready && listening && room.canPlaybackAudio;
    const on = room?.localParticipant.isMicrophoneEnabled;
    mic.disabled = !ready || pending || !navigator.mediaDevices?.getUserMedia;
    listen.disabled = !ready;
    mic.setAttribute('aria-pressed', String(!!on));
    listen.setAttribute('aria-pressed', String(!!audible));
    mic.title = on ? 'Выключить микрофон' : 'Включить микрофон';
    listen.title = audible ? 'Выключить голоса команды' : 'Включить голоса команды';
    mic.textContent = on ? '🎙 Микрофон вкл.' : '🎙 Микрофон выкл.';
    listen.textContent = audible ? '🔊 Слушаю' : '🔇 Не слушаю';
    panel.classList.toggle('connected', !!ready);
    const names = speaking.map(p => p === room.localParticipant ? 'Вы' : p.name || p.identity);
    const chat = names.length ? 'В эфире · ' + names.join(', ') : 'В голосовом чате · ' + (1 + (room?.remoteParticipants.size || 0));
    const text = message || (listening && !audible ? 'Нажмите «Включить звук»' : micError || chat);
    if (ready && listening && !audible) listen.textContent = '🔇 Включить звук';
    if (status.textContent !== text) status.textContent = text;
    status.title = text;
    const ids = new Set(speaking.map(p => p.identity));
    for (const seat of panel.parentElement?.querySelectorAll('[data-voice-id]') || []) {
      seat.classList.toggle('speaking', ids.has(seat.dataset.voiceId));
    }
  }

  function detach(track) {
    const el = tracks.get(track);
    if (el) {
      track.detach(el);
      el.remove();
    }
  }

  function attach(track) {
    const el = track.attach();
    tracks.set(track, el);
    el.hidden = true;
    document.body.append(el);
  }

  function toggleListen() {
    if (!ready) return;
    if (listening && room.canPlaybackAudio) {
      listening = false;
      playSfx('voice-off.mp3');
      for (const track of tracks.keys()) {
        detach(track);
        tracks.set(track, null);
      }
    } else {
      listening = true;
      playSfx('voice-on.mp3');
      for (const [track, el] of tracks) if (!el) attach(track);
      room.startAudio().catch(() => {});
    }
    update();
  }

  function micFailure(error) {
    return error.name === 'NotAllowedError' ? 'Разрешите микрофон в настройках сайта' : 'Микрофон недоступен';
  }

  async function toggleMic() {
    if (!ready || pending) return;
    const current = room;
    pending = true;
    micError = '';
    update();
    try {
      const me = current.localParticipant;
      const enabling = !me.isMicrophoneEnabled;
      const publication = await me.setMicrophoneEnabled(enabling);
      if (current !== room) publication?.track?.stop();
      else playSfx(enabling ? 'voice-on.mp3' : 'voice-off.mp3');
    } catch (e) {
      if (current === room) micError = micFailure(e);
    } finally {
      if (current === room) {
        pending = false;
        update();
      }
    }
  }

  async function requestMic(key) {
    // Только проверяем доступ. До нажатия кнопки в комнату не уходит ни одного трека.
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
    const previous = room;
    room = null;
    ready = false;
    for (const track of tracks.keys()) detach(track);
    tracks.clear();
    previous?.disconnect().catch(() => {});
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
      const { Room, RoomEvent: E } = await loadClient();
      if (session !== key) return;
      const current = room = new Room({
        audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        publishDefaults: { stopMicTrackOnMute: true },
      });
      const on = (event, fn) => current.on(event, (...args) => {
        if (room === current) fn(...args);
      });
      on(E.TrackSubscribed, track => {
        if (track.kind !== 'audio') return;
        if (listening) attach(track);
        else tracks.set(track, null);
      });
      on(E.TrackUnsubscribed, track => {
        detach(track);
        tracks.delete(track);
      });
      for (const event of [E.ParticipantConnected, E.ParticipantDisconnected, E.ActiveSpeakersChanged,
        E.AudioPlaybackStatusChanged, E.TrackMuted, E.TrackUnmuted, E.LocalTrackUnpublished]) on(event, update);
      on(E.Reconnecting, () => {
        message = 'Восстанавливаем голосовую связь…';
        markLost();
        update();
      });
      on(E.Reconnected, () => {
        message = '';
        markBack();
        update();
      });
      on(E.Disconnected, () => failed(key));
      await current.connect(config.url, config.token);
      if (current !== room) return await current.disconnect();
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
