// Чертёж пульта и органы управления. Координаты ручек заданы в плоскости панели.
const mixerDrawing = (() => {
  const times = (count, draw) => Array.from({length:count}, (_,i) => draw(i)).join('');
  const head = (x,y) => `<g transform="translate(${x} ${y})" fill="#12558e">
    <path d="M-9 -4h18v8l-3 3h-18v-8z"/><path d="M-12 -1H6l3 -3M6 -1v8M-10 3H4"/>
    <path d="M-7 -3H7" stroke-width="2"/></g>`;
  const knob = (x,y) => `<g transform="translate(${x} ${y})">
    <circle r="8" fill="#104783"/><path d="M-6 0v-6a6 6 0 0 1 12 0v6q-6 7 -12 0Z" fill="#0b4985"/>
    <circle cy="-6" r="6"/><path d="M0 -6l3 -5M-4 -1v2m2 -1v3m2 -3v3m2 -3v2"/></g>`;
  const channel = i => `<g transform="translate(${23+i*34} 0)" ${i===4?'stroke="#ffd26a" color="#ffd26a"':''}>
    <path d="M-16 5v233M15 5v233" opacity=".35"/>
    <circle cy="17" r="6"/><circle cy="17" r="3"/>
    ${times(3,k=>knob(0,44+21*k))}
    <rect x="-7" y="101" width="14" height="7"/><path d="M-7 104h14"/>
    <rect x="-2" y="120" width="4" height="91" rx="2" fill="#0c3f78"/>
    ${times(17,k=>`<path d="M-6 ${125+k*5}h-${k%4 ? 3:6}"/>`)}
    ${head(0,[188,165,146,176,132,158,186][i])}
    <rect x="-10" y="218" width="20" height="12"/><path d="M-6 223h12m-12 3h8"/>
  </g>`;
  return `<svg class="blueprint" viewBox="0 0 530 395" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="Аксонометрический чертёж микшерного пульта" role="img">
    <g stroke="#c3e6ff" stroke-width="1" opacity=".75">
      <path d="M25 168L247 37 495 164v53L267 352 25 218Z" stroke-dasharray="4 5"/>
      <path d="M43 198 30 190V76H92M240 65V30h102M421 220l36 21h49M173 277l-62 38H22M294 323v42h136"/>
      ${[[43,198],[240,65],[421,220],[173,277],[294,323]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="3" fill="#cff6ff"/>`).join('')}
      <path d="M25 184v65m224 94v35M14 237l241 134m-237 -141v14m228 114v15M493 182v-65M255 49V5M247 14l255 118m-247 -128v20m239 96v20"/>
    </g>
    <g fill="#c6efff" font-family="Consolas,monospace" font-size="12">
      <text x="35" y="69">ВХОД</text><text x="251" y="24">УСИЛЕНИЕ</text><text x="452" y="235">МАСТЕР</text>
      <text x="22" y="308">КАНАЛЫ</text><text x="305" y="358">ВЫХОД</text>
    </g>
    <g stroke="#bce9ff" stroke-linejoin="round" fill="#0b437b" stroke-width="1.4">
      <path d="M45 191l211 110v28l-211 -111z"/><path d="M256 301l218 -132v34L256 329z" fill="#083565"/>
      <path d="M45 199l211 111 218 -133M256 323l218 -127" fill="none"/>
      ${times(20,i=>`<path d="M${290+i*6} ${296-i*3.5}v-11" stroke-width="2.5"/>`)}
      ${times(5,i=>`<ellipse cx="${63+i*44}" cy="${217+i*23}" rx="3" ry="4" fill="none"/>`)}
    </g>
    <g transform="matrix(.724 .377 -.9 .545 265 59)" fill="none" stroke="#bae6ff" stroke-width="1.15">
      <rect x="-6" y="-6" width="304" height="252" rx="5" fill="#0e4b85" stroke-width="2"/>
      <rect width="292" height="240"/>
      ${times(7,channel)}
      <g transform="translate(268)">
        <rect x="-17" y="10" width="34" height="82"/>
        ${times(13,k=>`<rect x="-11" y="${16+5*k}" width="8" height="3" fill="${k>4?'#72f6df':'none'}"/>
          <rect x="3" y="${16+5*k}" width="8" height="3" fill="${k>6?'#72f6df':'none'}"/>`)}
        ${knob(0,114)}${knob(0,139)}
        <path d="M0 158v68M-3 158v68"/>${head(0,169)}
      </g>
    </g>
    <path d="M192 236l70 38h91" stroke="#ffce69"/>
    <circle cx="192" cy="236" r="3" fill="#ffce69"/>
    <text x="359" y="278" font-family="Consolas,monospace" font-size="13" fill="#ffd26a">ФЕЙДЕР</text>
  </svg>`;
})();

// Вводные реплики звучат одновременно. Дальше ведущий открывает по одному каналу.
const mixer = (() => {
  const playing = new Set();
  let muted = false, finish;
  function stop() {
    finish = null;
    playing.forEach(a => {
      a.onended = a.onerror = null;
      a.pause();
    });
    playing.clear();
  }
  function play(key, volume, done) {
    const audio = new Audio('audio/' + key + '.wav');
    playing.add(audio);
    audio.volume = volume;
    audio.muted = muted;
    function end(ok) {
      if (!playing.delete(audio)) return;
      audio.onended = audio.onerror = null;
      done?.(ok);
    }
    audio.onended = () => end(true);
    audio.onerror = () => end(false);
    audio.play().catch(() => end(false));
  }
  return {
    stop,
    toggle() {
      muted = !muted;
      playing.forEach(a => { a.muted = muted; });
      return muted;
    },
    overlap(keys) {
      stop();
      keys.forEach(key => play(key, .22));
    },
    solo(key, done) {
      stop();
      finish = done;
      play(key, 1, ok => {
        if (finish !== done) return;
        finish = null;
        done(ok);
      });
    },
  };
})();
