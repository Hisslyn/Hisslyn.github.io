(function () {
  // The chart's "now" line. The stylesheet has a fixed fallback for visitors without JavaScript.
  var today = new Date();
  var year = today.getFullYear();
  var yearStart = new Date(year, 0, 1);
  var now = year + (today - yearStart) / (new Date(year + 1, 0, 1) - yearStart);
  document.documentElement.style.setProperty('--now', Math.min(now, 2027).toFixed(3));

  var button = document.getElementById('cv-print');
  button.hidden = false;
  button.addEventListener('click', function () { window.print(); });
}());
