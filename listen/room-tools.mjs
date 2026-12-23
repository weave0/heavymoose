// Only count forward progress during playback. Scrubbing and waiting break the interval.
export function meter(audio, current, send) {
  let id, seconds, last, counted;
  function reset() {
    id = null;
    seconds = 0;
    last = null;
    counted = false;
  }
  reset();
  function playing() {
    if (audio.paused || audio.seeking || !current()) return;
    if (id !== current()) {
      reset();
      id = current();
      send('start', id);
    }
    last = audio.currentTime;
  }
  function tick() {
    if (last === null || audio.seeking || id !== current()) return;
    seconds += Math.max(0, audio.currentTime - last);
    last = audio.currentTime;
    if (!counted && seconds >= Math.min(30, audio.duration * 0.9)) {
      counted = true;
      send('listen', id);
    }
  }
  audio.addEventListener('playing', playing);
  audio.addEventListener('timeupdate', tick);
  for (const name of ['pause','waiting','seeking','emptied','error']) {
    audio.addEventListener(name, () => { last = null; });
  }
  audio.addEventListener('seeked', () => {
    if (!audio.paused && id === current()) last = audio.currentTime;
  });
  return reset;
}

export function setupRoom({audio, current, library, play, skip, toggle, release}) {
  const key = 'hm-counts-disabled';
  const protectedMode = navigator.globalPrivacyControl || navigator.doNotTrack === '1';
  let enabled = false;
  try { enabled = !protectedMode && localStorage.getItem(key) !== '1'; } catch {}
  function send(kind, track = '') {
    if (!enabled || location.origin !== 'https://listen.heavymoose.com') return;
    try {
      fetch('/api/room-event', {
        method:'POST', credentials:'omit', referrerPolicy:'no-referrer', keepalive:true,
        headers:{'Content-Type':'application/json'}, redirect:'error',
        body:JSON.stringify({kind, track, event:crypto.randomUUID()})
      }).catch(() => {});
    } catch {} // Playback always takes priority.
  }
  const reset = meter(audio, current, send);
  audio.addEventListener('error', () => {
    if (current() && audio.error?.code > 1) send(document.hidden ? 'background_error' : 'error', current());
  });
  send('open');
  document.addEventListener('change', e => {
    if (!e.target.matches('[data-counts]')) return;
    enabled = e.target.checked && !protectedMode;
    try { localStorage.setItem(key, enabled ? '0' : '1'); } catch {}
  });
  const panel = () => '<section class="collection-panel"><h2>Listening stats</h2>' +
    '<label class="setting-row"><input type="checkbox" data-counts ' +
    (enabled ? 'checked ' : '') + (protectedMode ? 'disabled ' : '') +
    '><span>Share app opens, song starts, listens and playback errors<small>Heavy Moose counts plays by song and day. No account or listener ID. Change this setting on each device.' +
    (protectedMode ? ' Disabled by browser privacy settings.' : '') +
    '</small></span></label><button class="secondary" data-tv>TV mode</button></section>';

  const tv = document.createElement('dialog');
  tv.id = 'room-tv';
  tv.setAttribute('aria-label','Listening Room TV');
  tv.innerHTML = '<span class="eyebrow">HEAVY MOOSE / TV</span><h2>Choose a song</h2>' +
    '<div class="tv-buttons"><button>Previous</button><button>Play</button><button>Next</button><button>Exit TV</button></div>' +
    '<div class="tv-list"></div>';
  document.body.append(tv);
  const controls = [...tv.querySelectorAll('button')];
  const list = tv.querySelector('.tv-list');
  let selected = 0;
  function sync() {
    if (!tv.open) return;
    const song = library().get(current());
    tv.querySelector('h2').textContent = song?.title || 'Choose a song';
    controls[1].textContent = audio.paused ? 'Play' : 'Pause';
    for (const b of list.children) b.setAttribute('aria-current',String(b.dataset.song === current()));
  }
  function show() {
    release();
    const songs = library();
    const ids = [...songs.keys()];
    selected = Math.max(0, ids.indexOf(current()));
    list.replaceChildren(...ids.map((id, i) => {
      const b = document.createElement('button');
      b.textContent = (i + 1) + '   ' + songs.get(id).title;
      b.dataset.song = id;
      b.onclick = () => { selected = i; play(id, ids); };
      return b;
    }));
    tv.showModal();
    sync();
    list.children[selected]?.focus();
  }
  controls[0].onclick = () => skip(-1);
  controls[1].onclick = toggle;
  controls[2].onclick = () => skip(1);
  controls[3].onclick = () => tv.close();
  for (const name of ['play','pause','playing']) audio.addEventListener(name, sync);
  document.addEventListener('click', e => { if (e.target.closest('[data-tv]')) show(); });
  tv.addEventListener('keydown', e => {
    const key = e.key || ({19:'MediaPlayPause',37:'ArrowLeft',38:'ArrowUp',39:'ArrowRight',40:'ArrowDown',179:'MediaPlayPause'})[e.keyCode];
    const col = controls.indexOf(document.activeElement);
    if (list.contains(document.activeElement)) selected = [...list.children].indexOf(document.activeElement);
    let target;
    switch (key) {
      case 'ArrowUp': target = col < 0 && selected > 0 ? list.children[selected-1] : controls[Math.max(0,col < 0 ? 1 : col)]; break;
      case 'ArrowDown': target = list.children[Math.min(list.childElementCount-1, selected + (col < 0 ? 1 : 0))]; break;
      case 'ArrowLeft': target = controls[col < 0 ? 1 : Math.max(0,col-1)]; break;
      case 'ArrowRight': target = controls[col < 0 ? 2 : Math.min(3,col+1)]; break;
      case 'MediaPlayPause': if (!e.repeat) toggle(); break;
      case 'MediaTrackNext': skip(1); break;
      case 'MediaTrackPrevious': skip(-1); break;
      case 'GoBack': case 'BrowserBack': case 'Backspace': tv.close(); break;
      default: return; // Native button activation handles Enter.
    }
    e.preventDefault();
    target?.focus();
    target?.scrollIntoView({block:'nearest'});
  });
  if (new URLSearchParams(location.search).get('tv') === '1') show();
  return {panel, reset};
}
