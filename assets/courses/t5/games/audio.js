(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const play = $('play'), fx = $('fx'), file = $('file'), timeline = $('timeline'), soundBtn = $('sound');
  const range = timeline.querySelector('input'), canvas = timeline.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  let audio, clean, remote, source, startTime, position = 0, animation;
  let poor = true;
  let effectsSound = true;
  function playEffect(name) {
    if (!effectsSound) return;
    try {
      const sound = new Audio('audio/' + name);
      sound.play().catch(() => {});
    } catch {}
  }

  // Имитируем узкую полосу речи, пропуски пакетов и повтор последнего пакета.
  // Все изменения в копии, длина записи и положение курсора сохраняются.
  function connectionEffect(buffer) {
    const rate = buffer.sampleRate;
    const result = audio.createBuffer(1, buffer.length, rate);
    const signal = result.getChannelData(0);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const samples = buffer.getChannelData(c);
      for (let i = 0; i < samples.length; i++) signal[i] += samples[i] / buffer.numberOfChannels;
    }
    const coeff = hz => 1 - Math.exp(-2 * Math.PI * hz / rate);
    const bass = coeff(240), treble = coeff(2850);
    let low = 0, mid = 0, band = 0;
    for (let i = 0; i < signal.length; i++) {
      low += bass * (signal[i] - low);
      mid += treble * (signal[i] - low - mid);
      band += treble * (mid - band);
      signal[i] = Math.round(Math.tanh(band * 1.65) * 384) / 512;
    }
    // Короткое затухание по краям каждого сбоя убирает щелчки.
    const packet = Math.round(rate * .022);
    const fade = Math.round(rate * .004);
    const gaps = [1.73, 2.96, 1.28, 3.13, 2.24, 1.46, 3.78];
    for (let n = 0, t = 1.15; t < buffer.duration; t += gaps[n++ % gaps.length]) {
      const start = Math.floor(t * rate);
      const repeat = n % 3 === 1;
      const length = Math.min(packet * (repeat ? 4 : 2), signal.length - start);
      for (let j = 0; j < length; j++) {
        const mix = Math.min(1, j / fade, (length - j) / fade);
        const replacement = repeat ? signal[start - packet + j % packet] * .68 : signal[start+j] * .06;
        signal[start+j] += mix * (replacement - signal[start+j]);
      }
    }
    return result;
  }

  const clock = t => String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  function elapsed() {
    return source ? Math.min(clean.duration, audio.currentTime - startTime) : position;
  }
  function update() {
    const t = elapsed();
    range.value = t;
    $('clock').textContent = clock(t) + ' / ' + clock(clean.duration);
    range.setAttribute('aria-valuetext', $('clock').textContent);
    if (source) animation = requestAnimationFrame(update);
  }
  function wave() {
    if (!clean) return;
    const samples = clean.getChannelData(0);
    canvas.width = timeline.clientWidth;
    canvas.height = timeline.clientHeight;
    ctx.fillStyle = '#55ffff';
    const stride = Math.max(1, Math.floor(samples.length * 4 / Math.max(1, canvas.width)));
    for (let x = 0, i = 0; x < canvas.width; x += 4, i += stride) {
      let peak = 0;
      for (let j = i; j < Math.min(i + stride, samples.length); j++) peak = Math.max(peak, Math.abs(samples[j]));
      const h = Math.round(Math.sqrt(peak) * (canvas.height - 2)) || 1;
      ctx.fillRect(x, Math.floor((canvas.height - h) / 2), 3, h);
    }
  }
  function pause() {
    if (!source) return;
    position = elapsed();
    source.onended = null;
    source.stop();
    source.disconnect();
    source = null;
    cancelAnimationFrame(animation);
    play.textContent = position >= clean.duration ? '► Повтор' : '► Слушать';
    update();
  }
  function start() {
    if (source || !clean) return;
    if (position >= clean.duration) position = 0;
    audio.resume().catch(() => {
      pause();
      $('audioInfo').hidden = false;
      $('audioInfo').textContent = 'Браузер заблокировал звук';
    });
    source = audio.createBufferSource();
    source.buffer = poor ? remote : clean;
    source.connect(audio.destination);
    source.onended = () => {
      pause();
      position = clean.duration;
      play.textContent = '► Повтор';
      update();
    };
    startTime = audio.currentTime - position;
    source.start(0, position);
    play.textContent = '║ Пауза';
    update();
  }
  function jump(t, withSound = true) {
    if (!clean) return;
    const resume = !!source;
    pause();
    position = Math.min(clean.duration, Math.max(0, t));
    if (resume && position < clean.duration) start();
    else update();
    if (withSound) playEffect('seek.mp3');
  }
  window.callPlayer = {
    pause,
    seek: delta => jump(elapsed() + delta),
    rewind() { pause(); jump(0, false); },
    effect: playEffect,
  };

  function fallback(msg) {
    play.disabled = false;
    play.textContent = '► Открыть WAV';
    $('audioInfo').textContent = msg;
  }
  async function load(data) {
    play.disabled = true;
    try {
      audio = new AudioContext();
      const buffer = await audio.decodeAudioData(data);
      remote = connectionEffect(buffer);
      clean = buffer;
      range.max = clean.duration;
      play.textContent = '► Слушать';
      play.disabled = fx.disabled = timeline.hidden = $('clock').hidden = false;
      $('audioInfo').hidden = true;
      wave();
      update();
    } catch {
      audio?.close();
      fallback('Запись не читается. Выберите WAV PCM.');
    }
  }
  play.onclick = () => {
    if (!clean) file.click();
    else if (source) { pause(); playEffect('pause.mp3'); }
    else start();
  };
  fx.onclick = () => {
    const resume = !!source;
    pause();
    poor = !poor;
    fx.setAttribute('aria-pressed', String(poor));
    fx.textContent = poor ? 'Связь [Плохая]' : 'Связь [Чистая]';
    if (resume) start();
  };
  range.oninput = () => jump(Number(range.value), false);
  range.onchange = () => playEffect('seek.mp3');
  if (soundBtn) {
    soundBtn.onclick = () => {
      effectsSound = !effectsSound;
      soundBtn.setAttribute('aria-pressed', String(effectsSound));
      soundBtn.textContent = effectsSound ? 'Звук: вкл' : 'Звук: выкл';
      if (effectsSound) playEffect('seek.mp3');
    };
  }
  file.onchange = async () => {
    const chosen = file.files[0];
    if (!chosen) return;
    file.value = '';
    try { await load(await chosen.arrayBuffer()); }
    catch { fallback('Не удалось открыть файл'); }
  };
  window.addEventListener('resize', wave);
  window.addEventListener('pagehide', pause);
  if (location.protocol === 'file:') {
    fallback('Выберите zoom.wav или читайте диалог');
  } else {
    fetch('zoom.wav', {cache: 'no-cache'}).then(response => {
      if (!response.ok) throw new Error('WAV unavailable');
      return response.arrayBuffer();
    }).then(load).catch(() => fallback('Нет zoom.wav · доступна расшифровка'));
  }
})();
