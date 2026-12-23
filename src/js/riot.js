// The table map. Without this script the map is a list of links to every table's description.
// With it, one description shows at a time and the lines between tables are drawn.
(function () {
  const map = document.getElementById('map');
  const details = document.getElementById('entities');
  if (!map || !details) return;

  const SVG = 'http://www.w3.org/2000/svg';
  const nodes = Array.from(map.querySelectorAll('.node'));
  const nameOf = node => node.hash.slice(1);
  const byName = Object.fromEntries(nodes.map(n => [nameOf(n), n]));
  const steps = Array.from(document.querySelectorAll('#steps li'));
  const status = document.getElementById('map-status');

  // ---------- lines ----------

  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  map.prepend(svg);
  const edges = [];
  function edge(child, parent, soft) {
    const path = document.createElementNS(SVG, 'path');
    if (soft) path.classList.add('is-soft');
    svg.append(path);
    edges.push({ child, parent, soft, path });
  }
  nodes.forEach(n => {
    if (n.dataset.parent) edge(nameOf(n), n.dataset.parent, false);
    if (/_match_/.test(nameOf(n))) edge(nameOf(n), 'accounts', true); // same puuid, deliberately no key
  });

  // Straight runs with rounded corners.
  function line(points) {
    const R = 10;
    let d = 'M' + points[0];
    for (let i = 1; i < points.length; i++) {
      const p = points[i], next = points[i + 1];
      if (!next) { d += 'L' + p; break; }
      const toward = q => {
        const length = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const r = Math.min(R, length / 2) / length;
        return [p[0] + (q[0] - p[0]) * r, p[1] + (q[1] - p[1]) * r];
      };
      d += 'L' + toward(points[i - 1]) + 'Q' + p + ' ' + toward(next);
    }
    return d;
  }

  function layout() {
    const origin = map.getBoundingClientRect();
    const box = name => {
      const r = byName[name].getBoundingClientRect();
      const left = r.left - origin.left, top = r.top - origin.top;
      return { left, top, right: left + r.width, bottom: top + r.height, x: left + r.width / 2, y: top + r.height / 2 };
    };
    const accounts = box('accounts');
    const narrow = box('lol_summoners').top > accounts.bottom;
    edges.forEach(({ child, parent, soft, path }) => {
      const a = box(parent), b = box(child);
      let points;
      if (parent !== 'accounts') points = narrow ? [[a.x, a.bottom], [b.x, b.top]] : [[a.right, a.y], [b.left, b.y]];
      else if (narrow) {
        // Down the left margin for keys, down the right one for the dashed lines.
        const side = soft ? origin.width - 4 : 4;
        points = [[soft ? a.right : a.left, a.y], [side, a.y], [side, b.y], [soft ? b.right : b.left, b.y]];
      } else if (soft) points = [[a.right, a.y], [a.right + 12, a.y], [a.right + 12, b.bottom + 18], [b.x, b.bottom + 18], [b.x, b.bottom]];
      else points = [[a.right, a.y], [(a.right + b.left) / 2, a.y], [(a.right + b.left) / 2, b.y], [b.left, b.y]];
      path.setAttribute('d', line(points));
    });
  }

  // ---------- selection ----------

  // main is the table whose description shows, lit are the tables to highlight with it.
  function highlight(main, lit, isOn) {
    nodes.forEach(n => {
      const name = nameOf(n);
      n.classList.toggle('is-lit', lit.includes(name));
      if (name === main) n.setAttribute('aria-current', 'true'); else n.removeAttribute('aria-current');
    });
    edges.forEach(e => e.path.classList.toggle('is-on', isOn(e)));
    Array.from(details.children).forEach(entity => { entity.hidden = entity.id !== main; });
  }

  function select(name) {
    const mine = edges.filter(e => e.child === name || e.parent === name);
    const others = soft => mine.filter(e => e.soft === soft).map(e => (e.child === name ? e.parent : e.child));
    highlight(name, others(false).concat(others(true)), e => mine.includes(e));
    steps.forEach(li => li.classList.remove('is-on'));
    status.textContent = name + (others(false).length ? ', foreign keys with ' + others(false).join(' and ') : ', no foreign keys') +
      (others(true).length ? ', same puuid as ' + others(true).join(', ') : '') + '.';
  }

  const inView = (el, block) => el.scrollIntoView({ block, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

  function open(name) {
    select(name);
    if (details.getBoundingClientRect().top > innerHeight - 160) inView(details, 'nearest');
  }

  nodes.forEach(n => {
    n.addEventListener('focus', () => select(nameOf(n)));
    n.addEventListener('click', e => { e.preventDefault(); open(nameOf(n)); });
  });
  details.addEventListener('click', e => {
    const link = e.target.closest('a');
    if (!link) return;
    e.preventDefault();
    byName[link.hash.slice(1)].focus({ preventScroll: true });
    select(link.hash.slice(1));
  });

  steps.forEach(li => {
    const title = li.querySelector('h4');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = title.textContent;
    title.replaceChildren(button);
    button.addEventListener('click', () => {
      const tables = li.dataset.tables.split(' ');
      highlight(tables[0], tables, e => !e.soft && tables.includes(e.child));
      steps.forEach(other => other.classList.toggle('is-on', other === li));
      status.textContent = 'Fills ' + tables.join(', ') + '.';
      const box = map.getBoundingClientRect();
      if (box.bottom < innerHeight / 3 || box.top > innerHeight - 200) inView(map, 'center');
    });
  });

  details.classList.add('is-live');
  document.querySelector('.map__key').hidden = false;
  select(byName[location.hash.slice(1)] ? location.hash.slice(1) : 'accounts');
  layout();
  new ResizeObserver(layout).observe(map);
}());
