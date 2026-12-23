// Names the missing address and suggests the page with the most similar name.
(function () {
  var path = location.pathname;
  try { path = decodeURIComponent(path); } catch (e) { /* malformed address: show it as it is */ }
  document.getElementById('lost-path').textContent = path.length > 80 ? path.slice(0, 80) + '…' : path;

  // Edit distance: how many letters must change to turn a into b.
  function distance(a, b) {
    var row = [];
    for (var j = 0; j <= b.length; j++) row[j] = j;
    for (var i = 1; i <= a.length; i++) {
      var diagonal = row[0];
      row[0] = i;
      for (j = 1; j <= b.length; j++) {
        var above = row[j];
        row[j] = Math.min(above + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
        diagonal = above;
      }
    }
    return row[b.length];
  }

  var asked = path.replace(/\/+$/, '').split('/').pop().replace(/\.\w*$/, '').toLowerCase().slice(0, 40);
  if (!asked) return;

  var best = null;
  document.querySelectorAll('.lost nav a').forEach(function (link) {
    var file = link.pathname.split('/').pop().replace('.html', '');
    var names = [file, link.textContent.toLowerCase()];
    if (file === 'cv') names.push('resume');
    names.forEach(function (name) {
      var contained = asked.length > 2 && (name.indexOf(asked) !== -1 || asked.indexOf(name) !== -1);
      var score = contained ? 0 : distance(asked, name) / Math.max(asked.length, name.length);
      if (!best || score < best.score) best = { score: score, link: link };
    });
  });
  if (best.score > 0.5) return;

  var guess = document.getElementById('lost-link');
  guess.href = best.link.href;
  guess.textContent = best.link.textContent;
  document.getElementById('lost-guess').hidden = false;
}());
