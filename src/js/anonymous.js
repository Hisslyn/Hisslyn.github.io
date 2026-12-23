// The black bars start to decrypt when you point at them, then change their mind.
(function () {
  var GLYPHS = 'abcdefghijklmnopqrstuvwxyz0123456789#%&?$@';
  var LINES = ['Access denied.', 'Still denied.', 'That one was close.', 'It was not close.', 'This is being logged.', 'You have been reported to nobody.'];
  var status = document.getElementById('anon-status');
  var calm = matchMedia('(prefers-reduced-motion: reduce)');
  var tries = 0;

  function noise(n) {
    var s = '';
    while (s.length < n) s += GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
    return s;
  }

  function deny() {
    status.textContent = LINES[Math.min(tries, LINES.length - 1)] + ' Attempts: ' + (++tries);
  }

  document.querySelectorAll('.redacted').forEach(function (bar) {
    var size = +bar.dataset.size;
    var timer = null;

    // The scrambled letters sit in an aria-hidden span; the button keeps its real name.
    var name = document.createElement('span');
    name.className = 'visually-hidden';
    name.textContent = bar.textContent;
    var text = document.createElement('span');
    text.className = 'redacted__text';
    text.setAttribute('aria-hidden', 'true');
    text.textContent = noise(size);
    bar.textContent = '';
    bar.append(name, text);

    function tease() {
      if (timer) return;
      if (calm.matches) { deny(); return; }
      var fixed = noise(size);
      var frame = 0;
      var stopAt = size + 6;
      bar.dataset.open = 'true';
      timer = setInterval(function () {
        frame++;
        var settled = Math.max(0, frame - 6);
        text.textContent = fixed.slice(0, settled) + noise(Math.max(0, size - settled));
        if (frame < stopAt - 1) return; // one letter short
        clearInterval(timer);
        bar.dataset.open = 'false';
        deny();
        setTimeout(function () { timer = null; }, 500);
      }, 70);
    }

    bar.addEventListener('pointerenter', tease);
    bar.addEventListener('focus', tease);
    bar.addEventListener('click', tease);
  });
}());
