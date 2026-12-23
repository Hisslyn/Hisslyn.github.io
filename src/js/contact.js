(function () {
  var form = document.getElementById('contactForm');
  var envelope = document.getElementById('envelope');
  var fields = ['name', 'email', 'message'].map(function (id) { return document.getElementById(id); });

  function problem(field) {
    var empty = !field.value.trim();
    if (field.id === 'name') return empty ? 'Tell me your name.' : '';
    if (field.id === 'message') return empty ? 'The message is empty.' : '';
    if (empty) return 'I need an email address to reply to.';
    return field.validity.valid ? '' : 'That address looks incomplete. It should look like name@example.com.';
  }

  function showProblem(field) {
    var text = problem(field);
    var error = document.getElementById(field.id + '-error');
    error.textContent = text;
    error.hidden = !text;
    if (text) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
    return !text;
  }

  // The envelope repeats what is typed, and gets postmarked once everything is filled in.
  function put(id, text) { document.getElementById(id).textContent = text; }

  function updateEnvelope() {
    put('envelope-name', fields[0].value.trim() || 'Your name');
    put('envelope-email', fields[1].value.trim() || 'you@example.com');
    put('envelope-text', fields[2].value.slice(0, 400));
    envelope.dataset.ready = String(fields.every(function (f) { return !problem(f); }));
  }

  var today = new Date();
  put('postmark-day', today.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }).toUpperCase());
  put('postmark-year', today.getFullYear());

  form.noValidate = true; // the messages above replace the browser's own
  fields.forEach(function (field) {
    field.addEventListener('input', function () {
      if (field.hasAttribute('aria-invalid')) showProblem(field);
      updateEnvelope();
    });
    field.addEventListener('blur', function () {
      if (field.value.trim()) showProblem(field);
    });
  });
  form.addEventListener('submit', function (e) {
    var bad = fields.filter(function (f) { return !showProblem(f); });
    if (!bad.length) return;
    e.preventDefault();
    bad[0].focus();
  });
  updateEnvelope();

  var copy = document.getElementById('copy-email');
  if (navigator.clipboard) {
    copy.hidden = false;
    copy.setAttribute('aria-live', 'polite');
    copy.addEventListener('click', function () {
      navigator.clipboard.writeText('azatyer99@gmail.com').then(function () {
        copy.textContent = 'Copied';
      }, function () {
        copy.textContent = 'Could not copy';
      }).then(function () {
        setTimeout(function () { copy.textContent = 'Copy'; }, 2000);
      });
    });
  }
}());
