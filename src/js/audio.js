(function () {
  var audio = document.getElementById('bg-audio');
  var muteBtn = document.getElementById('audio-toggle');
  var nextBtn = document.getElementById('audio-next');
  var volBtn = document.getElementById('audio-volume');
  if (!audio || !muteBtn) return;

  var MUTED_ICON = '🔇';
  var UNMUTED_ICON = '🔊';
  var AUDIO_BASE = '../../assets/audio/';
  var tracks = null;
  var VOLUME_STEPS = [0.1, 0.25, 0.5, 1.0];

  var FADE_IN_MS = 400;
  var FADE_OUT_MS = 350;

  var targetVolume = getVolume();
  var fadeRaf = null;

  // Muted playback is inaudible, so nothing is downloaded for it. Instead we remember when it
  // would have started, and the first unmute joins the playlist where it would have got to.
  var silentSince = null; // performance.now() when silent playback began; null once really playing
  var joinAt = null;      // seconds still to skip once the track's length is known
  var lengths = [];       // track lengths learned while skipping

  function cancelFade() {
    if (fadeRaf !== null) {
      cancelAnimationFrame(fadeRaf);
      fadeRaf = null;
    }
  }

  function fadeIn(onDone) {
    cancelFade();
    var start = null;
    var startVol = audio.volume;
    function step(ts) {
      if (start === null) start = ts;
      var t = Math.min((ts - start) / FADE_IN_MS, 1);
      audio.volume = startVol + (targetVolume - startVol) * t;
      if (t < 1) {
        fadeRaf = requestAnimationFrame(step);
      } else {
        audio.volume = targetVolume;
        fadeRaf = null;
        if (onDone) onDone();
      }
    }
    fadeRaf = requestAnimationFrame(step);
  }

  function fadeOut(onDone) {
    cancelFade();
    var start = null;
    var startVol = audio.volume;
    function step(ts) {
      if (audio.paused && !audio.ended) {
        audio.volume = 0;
        fadeRaf = null;
        if (onDone) onDone();
        return;
      }
      if (start === null) start = ts;
      var t = Math.min((ts - start) / FADE_OUT_MS, 1);
      audio.volume = startVol * (1 - t);
      if (t < 1) {
        fadeRaf = requestAnimationFrame(step);
      } else {
        audio.volume = 0;
        fadeRaf = null;
        if (onDone) onDone();
      }
    }
    fadeRaf = requestAnimationFrame(step);
  }

  function play() {
    try {
      var p = audio.play();
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }

  function startPlay() {
    audio.volume = 0;
    play();
    if (!audio.muted) fadeIn();
    else audio.volume = targetVolume;
  }

  function isMuted() {
    return localStorage.getItem('bgAudioMuted') !== 'false';
  }

  function applyMuteState(muted) {
    audio.muted = muted;
    muteBtn.setAttribute('aria-pressed', String(!muted));
    muteBtn.setAttribute('aria-label', muted ? 'Unmute background music' : 'Mute background music');
    muteBtn.textContent = muted ? MUTED_ICON : UNMUTED_ICON;
  }

  function getVolume() {
    var stored = parseFloat(localStorage.getItem('bgAudioVolume'));
    if (VOLUME_STEPS.indexOf(stored) !== -1) return stored;
    return 0.1;
  }

  function applyVolumeUI(vol) {
    if (volBtn) {
      var pct = Math.round(vol * 100) + '%';
      volBtn.textContent = pct;
      volBtn.setAttribute('aria-label', 'Volume ' + Math.round(vol * 100) + ' percent, click to change');
    }
  }

  function cycleVolume() {
    var current = targetVolume;
    var idx = VOLUME_STEPS.indexOf(current);
    var next = VOLUME_STEPS[(idx + 1) % VOLUME_STEPS.length];
    targetVolume = next;
    localStorage.setItem('bgAudioVolume', String(next));
    applyVolumeUI(next);
    // If a fade ramp is running, it already reads targetVolume each frame — just let it converge.
    // If no fade is running and audio is playing, apply immediately so the change is audible now.
    if (fadeRaf === null && !audio.paused && !audio.muted) {
      audio.volume = Math.max(0, Math.min(1, next));
    }
  }

  function getIndex() {
    var idx = parseInt(localStorage.getItem('bgAudioTrack'), 10);
    if (isNaN(idx) || idx < 0) return 0;
    if (tracks && idx >= tracks.length) return 0;
    return idx;
  }

  function setIndex(idx) {
    localStorage.setItem('bgAudioTrack', String(idx));
  }

  function loadTrack(idx) {
    if (!tracks || !tracks.length) return;
    idx = ((idx % tracks.length) + tracks.length) % tracks.length;
    setIndex(idx);
    var source = audio.querySelector('source');
    if (source) {
      source.src = AUDIO_BASE + tracks[idx];
    } else {
      audio.src = AUDIO_BASE + tracks[idx];
    }
    audio.load();
  }

  function begin() {
    applyMuteState(isMuted());
    if (audio.muted) {
      // Not loadTrack(): calling load() makes browsers fetch metadata despite preload="none".
      if (tracks) setIndex(getIndex());
      silentSince = performance.now();
      return;
    }
    loadTrack(getIndex());
    startPlay();
  }

  function fadeInOncePlaying() {
    audio.removeEventListener('playing', fadeInOncePlaying);
    fadeIn();
  }

  function joinSilentPlayback() {
    joinAt = (performance.now() - silentSince) / 1000;
    silentSince = null;
    audio.addEventListener('playing', fadeInOncePlaying);
    loadTrack(getIndex());
    play();
  }

  audio.addEventListener('loadedmetadata', function () {
    if (joinAt === null) return;
    var from = getIndex();
    var idx = from;
    lengths[idx] = audio.duration;
    while (tracks && joinAt >= lengths[idx]) {
      joinAt -= lengths[idx];
      idx = (idx + 1) % tracks.length;
    }
    if (idx !== from) {
      loadTrack(idx);
      play();
      return;
    }
    audio.currentTime = joinAt;
    joinAt = null;
  });

  function nextTrack() {
    if (!tracks || !tracks.length) return;
    var next = (getIndex() + 1) % tracks.length;
    if (silentSince !== null) {
      setIndex(next);
      silentSince = performance.now();
      return;
    }
    audio.removeEventListener('playing', fadeInOncePlaying); // it would cancel the fade-out
    cancelFade();
    fadeOut(function () {
      joinAt = null;
      loadTrack(next);
      startPlay();
    });
  }

  function autoAdvance() {
    if (!tracks || !tracks.length) return;
    var next = (getIndex() + 1) % tracks.length;
    loadTrack(next);
    startPlay();
  }

  audio.addEventListener('ended', autoAdvance);

  if (nextBtn) {
    nextBtn.addEventListener('click', nextTrack);
  }

  if (volBtn) {
    volBtn.addEventListener('click', cycleVolume);
  }

  muteBtn.addEventListener('click', function () {
    var nowMuted = !audio.muted;
    localStorage.setItem('bgAudioMuted', String(nowMuted));
    applyMuteState(nowMuted);
    if (!nowMuted) {
      audio.volume = 0;
      if (silentSince !== null) {
        joinSilentPlayback();
      } else {
        play();
        fadeIn();
      }
    } else {
      cancelFade();
    }
  });

  targetVolume = getVolume();
  applyVolumeUI(targetVolume);
  applyMuteState(isMuted());

  fetch('../../data/tracks.json')
    .then(function (r) { return r.json(); })
    .then(function (data) {
      tracks = Array.isArray(data) && data.length ? data : null;
      begin();
    })
    .catch(function () {
      tracks = null;
      begin();
    });
}());
