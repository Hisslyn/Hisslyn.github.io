// Yerevan stripes: read out a year by pointer, touch or arrow keys, and unfold the stripes into a chart.
(function () {
  const figure = document.getElementById('stripes');
  const table = document.getElementById('yearly');
  if (!figure || !table) return;

  // The table on the page is the only copy of the numbers. It shows two decimals and carries four.
  const FIRST = 1950;
  const temps = Array.from(table.querySelectorAll('[data-c]'), td => Number(td.dataset.c));
  const mean = temps.reduce((a, b) => a + b, 0) / temps.length;
  const SPAN = 2.8; // chart mode shows the average plus and minus this many degrees

  const field = figure.querySelector('.stripes__field');
  const svg = field.querySelector('svg');
  const bars = field.querySelectorAll('.stripes__bars rect');
  const make = (tag, className, parent) => {
    const el = document.createElement(tag);
    el.className = className;
    parent.append(el);
    return el;
  };

  const range = document.createElement('input');
  range.type = 'range';
  range.id = 'stripes-year';
  range.min = FIRST;
  range.max = FIRST + temps.length - 1;
  range.setAttribute('aria-label', 'Year');
  field.prepend(range);

  const grid = make('div', 'stripes__grid', field);
  grid.setAttribute('aria-hidden', 'true');
  [2, 1, 0, -1, -2].forEach(d => {
    const line = document.createElement('span');
    line.style.top = 50 - d / SPAN * 50 + '%';
    const label = document.createElement('b');
    label.textContent = d ? (d > 0 ? '+' : '\u2212') + Math.abs(d) + ' °C' : mean.toFixed(1) + ' °C, average';
    line.append(label);
    grid.append(line);
  });

  const marker = make('div', 'stripes__marker', field);
  const tag = make('div', 'stripes__tag', field);
  tag.setAttribute('aria-hidden', 'true'); // the slider says the same thing
  const tagTemp = document.createElement('b');
  const tagYear = document.createElement('span');
  tag.append(tagTemp, tagYear);

  function show(i) {
    const year = FIRST + i;
    const diff = temps[i] - mean;
    const size = Math.abs(diff).toFixed(1);
    const width = field.clientWidth;
    const words = size === '0.0' ? 'on the average' : size + (diff > 0 ? ' warmer' : ' colder') + (width < 600 ? '' : ' than average');
    const step = width / temps.length;
    range.value = year;
    range.setAttribute('aria-valuetext', year + ', ' + temps[i].toFixed(1) + ' degrees, ' + words);
    tagTemp.textContent = temps[i].toFixed(1) + ' °C';
    tagYear.textContent = year + ', ' + words;
    marker.style.width = Math.min(step, width - 2 - i * step) + 'px'; // keep the outline of 2025 on screen
    marker.style.transform = 'translateX(' + i * step + 'px)';
    tag.classList.toggle('stripes__tag--low', year > 1996); // clear of the tall recent bars in the chart
    // Beside the marker, on whichever side has room.
    const room = tag.offsetWidth + 12;
    const right = (i + 1) * step + 12;
    const x = right + room < width ? right : i * step - room;
    tag.style.transform = 'translateX(' + Math.max(8, Math.min(width - room, x)) + 'px)';
  }

  const at = e => {
    const box = field.getBoundingClientRect();
    return Math.max(0, Math.min(temps.length - 1, Math.floor((e.clientX - box.left) / box.width * temps.length)));
  };
  let scan = 0;
  function pick(e) {
    endScan();
    show(at(e));
  }
  field.addEventListener('pointermove', pick);
  field.addEventListener('pointerdown', pick);
  range.addEventListener('input', () => { endScan(); show(range.value - FIRST); });
  addEventListener('resize', () => show(range.value - FIRST));

  const toggle = make('button', 'button button--quiet', figure.querySelector('.stripes__caption'));
  toggle.type = 'button';
  function setView(chart) {
    figure.dataset.view = chart ? 'chart' : 'stripes';
    toggle.textContent = chart ? 'Show as stripes' : 'Show as a chart';
    bars.forEach((bar, i) => {
      if (!chart) { bar.style.transform = ''; return; }
      const y = 50 - (temps[i] - mean) / SPAN * 50;
      const top = Math.min(50, y);
      const height = Math.max(0.6, Math.abs(y - 50));
      bar.style.transform = 'translate(' + (i * 10 * 0.2 + 1) + 'px,' + top + 'px) scale(0.8,' + height / 100 + ')';
    });
  }
  toggle.addEventListener('click', () => setView(figure.dataset.view !== 'chart'));
  setView(false);
  figure.classList.add('stripes--live');

  // On load the marker sweeps through the years once and uncovers the stripes.
  function endScan() {
    if (!scan) return;
    cancelAnimationFrame(scan);
    scan = 0;
    svg.style.clipPath = '';
  }
  show(temps.length - 1);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden || scrollY > innerHeight / 2) return;
  let start;
  scan = requestAnimationFrame(function sweep(now) {
    start = start || now;
    const p = Math.min(1, (now - start) / 2400);
    const i = Math.min(temps.length - 1, Math.floor(p * temps.length));
    svg.style.clipPath = 'inset(0 ' + (100 - (i + 1) / temps.length * 100) + '% 0 0)';
    show(i);
    if (p < 1) scan = requestAnimationFrame(sweep); else endScan();
  });
}());
