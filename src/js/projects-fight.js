// A toy deterministic fight, written for this page. simulate() is a pure function of its seed: whole
// numbers only, one seeded generator, a fixed tick. It returns an ordered event log, and the drawing
// code below only folds that log. It never decides anything.
(function () {
  const root = document.getElementById('fight');
  if (!root) return;

  const COLS = 7, ROWS = 8, RATE = 30, MAX_TICKS = 1200, STRAY_TICK = 60;
  const KINDS = {
    blade: { range: 1, hp: 640, damage: 62, wait: 21, step: 9 },
    bow: { range: 3, hp: 400, damage: 44, wait: 25, step: 12 }
  };

  // ---------- simulation ----------

  function mulberry32(seed) {
    let s = seed | 0;
    return below => {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) % below;
    };
  }

  function fnv1a(text, hash) {
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    return hash >>> 0;
  }

  const cell = (col, row) => row * COLS + col;
  function distance(a, b) {
    const qa = a.col - (a.row >> 1), qb = b.col - (b.row >> 1);
    const dq = qa - qb, dr = a.row - b.row;
    return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2; // always even before halving
  }
  function neighbours(p) {
    const k = p.row & 1;
    return [[1, 0], [-1, 0], [k, 1], [k - 1, 1], [k, -1], [k - 1, -1]]
      .map(d => ({ col: p.col + d[0], row: p.row + d[1] }))
      .filter(n => n.col >= 0 && n.col < COLS && n.row >= 0 && n.row < ROWS);
  }
  // First step of a shortest free path that ends within range of the target.
  function firstStep(unit, target, taken) {
    const seen = new Set([cell(unit.col, unit.row)]);
    let edge = [{ at: unit, first: null }];
    while (edge.length) {
      const next = [];
      for (const { at, first } of edge) {
        for (const n of neighbours(at)) {
          const id = cell(n.col, n.row);
          if (seen.has(id) || taken.has(id)) continue;
          seen.add(id);
          if (distance(n, target) <= unit.range) return first || n;
          next.push({ at: n, first: first || n });
        }
      }
      edge = next;
    }
    return null;
  }

  function simulate(seed, strayTick) {
    const roll = mulberry32(seed);
    const events = [], lines = [], hashes = [];
    let hash = 0x811c9dc5;
    function log(t, type, unit, data) {
      const line = [String(t).padStart(4, '0'), type, unit.name].concat(Object.values(data)).join(' ');
      hash = fnv1a(line + '\n', hash);
      events.push(Object.assign({ t, type, unit: unit.id }, data));
      lines.push(line);
      hashes.push(hash);
    }

    const units = [], taken = new Set();
    for (let i = 0; i < 10; i++) {
      const team = i % 2;
      const kind = roll(5) < 3 ? 'blade' : 'bow';
      let col, row;
      do { col = roll(COLS); row = team ? roll(3) : ROWS - 1 - roll(3); } while (taken.has(cell(col, row)));
      taken.add(cell(col, row));
      const unit = Object.assign({ id: i, team, kind, name: (team ? 'white' : 'green') + ((i >> 1) + 1), col, row, rest: roll(12), target: null }, KINDS[kind]);
      units.push(unit);
      log(0, 'enter', unit, { kind, col, row, hp: unit.hp });
    }

    const alive = team => units.filter(u => u.team === team && u.hp > 0).length;
    let t = 0;
    while (t < MAX_TICKS && alive(0) && alive(1)) {
      t++;
      if (t === strayTick) roll(2); // the extra roll: nothing uses it, but every later roll shifts by one
      for (const unit of units) {
        if (unit.hp <= 0) continue;
        if (unit.rest > 0) { unit.rest--; continue; }
        if (!unit.target || unit.target.hp <= 0) {
          unit.target = units.filter(u => u.team !== unit.team && u.hp > 0)
            .sort((a, b) => distance(unit, a) - distance(unit, b) || a.id - b.id)[0];
          if (!unit.target) break;
        }
        const foe = unit.target;
        if (distance(unit, foe) <= unit.range) {
          const crit = roll(100) < 22 ? 1 : 0;
          const damage = (unit.damage + roll(25)) * (crit ? 2 : 1);
          foe.hp = Math.max(0, foe.hp - damage);
          unit.rest = unit.wait;
          log(t, 'hit', unit, { foe: foe.name, damage, crit, hp: foe.hp });
          events[events.length - 1].foe = foe.id;
          if (!foe.hp) {
            taken.delete(cell(foe.col, foe.row));
            log(t, 'fall', foe, {});
          }
        } else {
          const to = firstStep(unit, foe, taken);
          unit.rest = unit.step;
          if (!to) { unit.target = null; continue; } // no way through, look for someone else
          taken.delete(cell(unit.col, unit.row));
          unit.col = to.col;
          unit.row = to.row;
          taken.add(cell(to.col, to.row));
          log(t, 'move', unit, { col: to.col, row: to.row });
        }
      }
    }
    return { events, lines, hashes, ticks: t, left: [alive(0), alive(1)] };
  }

  // Typed numbers are used as they are, words are hashed to a number.
  const toSeed = text => (/^\d{1,9}$/.test(text) ? Number(text) : fnv1a(text, 0x811c9dc5));

  // ---------- drawing ----------

  const css = getComputedStyle(document.documentElement);
  const ink = name => css.getPropertyValue(name).trim();
  const GREEN = ink('--phosphor'), WHITE = ink('--text'), LINE = ink('--line'), HOT = ink('--phosphor-hot'), VOID = ink('--void');
  const TAU = Math.PI * 2;
  const ease = p => 1 - (1 - p) * (1 - p);

  function fold(run, now) {
    const units = [], hits = [];
    let count = 0;
    for (const e of run.events) {
      if (e.t > now) break;
      count++;
      const u = units[e.unit];
      if (e.type === 'enter') units[e.unit] = { kind: e.kind, team: e.unit % 2, col: e.col, row: e.row, from: e, moved: -99, hp: e.hp, max: e.hp, struck: -99, fell: 0 };
      else if (e.type === 'move') { u.from = { col: u.col, row: u.row }; u.col = e.col; u.row = e.row; u.moved = e.t; }
      else if (e.type === 'hit') { units[e.foe].hp = e.hp; units[e.foe].struck = e.t; if (now - e.t < 9) hits.push(e); }
      else u.fell = e.t;
    }
    return { units, hits, count };
  }

  function draw(board, run, now) {
    const { ctx, canvas } = board;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * ratio)) { canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio); }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const s = Math.min(w / (Math.sqrt(3) * (COLS + 0.5)), h / (1.5 * ROWS + 0.5)) * 0.99;
    const dx = Math.sqrt(3) * s;
    const spot = p => ({ x: (p.col + (p.row & 1) / 2 + 0.5) * dx + 1, y: (p.row * 1.5 + 1) * s + 1 });

    ctx.lineWidth = 1;
    ctx.strokeStyle = LINE;
    ctx.beginPath();
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        const c = spot({ col, row });
        for (let k = 0; k <= 6; k++) {
          const a = (k + 0.5) * TAU / 6;
          ctx[k ? 'lineTo' : 'moveTo'](c.x + Math.cos(a) * s * 0.93, c.y + Math.sin(a) * s * 0.93);
        }
      }
    }
    ctx.stroke();

    const { units, hits, count } = fold(run, now);
    const place = u => {
      const a = spot(u.from), b = spot(u), p = ease(Math.max(0, Math.min(1, (now - u.moved) / 8)));
      return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p };
    };

    for (const e of hits) {
      const a = place(units[e.unit]), b = place(units[e.foe]), p = (now - e.t) / 9;
      ctx.globalAlpha = 1 - p;
      ctx.strokeStyle = units[e.unit].team ? WHITE : GREEN;
      ctx.lineWidth = e.crit ? s * 0.22 : s * 0.09;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    units.forEach(u => {
      const gone = u.fell ? Math.min(1, (now - u.fell) / 14) : 0;
      if (gone === 1) return;
      const c = place(u), r = s * 0.5 * (1 + gone * 0.6), color = u.team ? WHITE : GREEN;
      ctx.globalAlpha = 1 - gone;
      ctx.beginPath();
      if (u.kind === 'blade') ctx.arc(c.x, c.y, r * 0.82, 0, TAU);
      else {
        for (let k = 0; k < 3; k++) {
          const a = k * TAU / 3 - TAU / 4;
          ctx.lineTo(c.x + Math.cos(a) * r, c.y + r * 0.12 + Math.sin(a) * r);
        }
        ctx.closePath();
      }
      const flash = now - u.struck < 4;
      ctx.fillStyle = flash ? HOT : u.team ? VOID : color;
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, s * 0.12);
      ctx.strokeStyle = flash ? HOT : color;
      ctx.stroke();
      ctx.lineWidth = Math.max(1.5, s * 0.1);
      ctx.beginPath();
      ctx.arc(c.x, c.y, s * 0.76, -TAU / 4, -TAU / 4 + TAU * u.hp / u.max);
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
    return count;
  }

  // ---------- controls ----------

  const find = name => root.querySelector('[data-fight-' + name + ']');
  const seedInput = root.querySelector('#fight-seed');
  const time = find('time'), play = find('play'), stray = find('stray'), result = find('result');
  const boards = ['server', 'client'].map(name => {
    const canvas = root.querySelector('[data-fight-board=' + name + ']');
    return { canvas, ctx: canvas.getContext('2d'), hash: root.querySelector('[data-fight-hash=' + name + ']') };
  });
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let runs = [], end = 0, now = 0, playing = false, frame = 0, before = 0, seen = false, visible = false, splitAt = -1, verdict = '';

  const hex = n => n.toString(16).padStart(8, '0');

  function render() {
    const hashes = boards.map((board, i) => {
      const count = draw(board, runs[i], now);
      return hex(runs[i].hashes[Math.max(0, count - 1)]);
    });
    boards.forEach((board, i) => { board.hash.textContent = hashes[i]; });
    const differs = hashes[0] !== hashes[1];
    boards[1].hash.toggleAttribute('data-differs', differs);
    const text = now >= end ? verdict : differs ? 'Event ' + (splitAt + 1) + ' differs. The client is now watching another fight.' : 'Same seed, two runs. Identical so far.';
    if (result.textContent !== text) result.textContent = text;
    time.value = Math.floor(now);
    time.setAttribute('aria-valuetext', (now / RATE).toFixed(1) + ' seconds');
  }

  function step(stamp) {
    frame = 0;
    now = Math.min(end, now + Math.min(100, stamp - before) * RATE / 1000);
    before = stamp;
    render();
    if (now >= end) setPlaying(false);
    schedule();
  }
  function schedule() {
    if (!playing || !visible || document.hidden || frame) return;
    before = performance.now();
    frame = requestAnimationFrame(function first(stamp) {
      if (stamp > before) step(stamp); else frame = requestAnimationFrame(first);
    });
  }
  function setPlaying(on) {
    playing = on;
    play.textContent = on ? 'Pause' : now >= end ? 'Replay' : 'Play';
    schedule();
  }

  function outcome(run) {
    const winner = run.left[0] && run.left[1] ? 'Nobody wins' : (run.left[0] ? 'Green' : 'White') + ' wins';
    const count = Math.max(run.left[0], run.left[1]);
    return winner + ' after ' + (run.ticks / RATE).toFixed(1) + ' seconds with ' + count + ' standing';
  }

  function fight(animate) {
    const seed = toSeed(seedInput.value.trim());
    runs = [simulate(seed), simulate(seed, stray.checked ? STRAY_TICK : -1)];
    const [server, client] = runs;
    splitAt = client.lines.findIndex((line, i) => line !== server.lines[i]);
    if (splitAt < 0 && client.lines.length !== server.lines.length) splitAt = client.lines.length;
    end = Math.max(server.ticks, client.ticks) + 15; // room for the last unit to fade
    time.max = end;
    verdict = splitAt < 0
      ? outcome(server) + '. Run twice, ' + server.lines.length + ' events each, and both logs hash to ' + hex(server.hashes[server.hashes.length - 1]) + '.'
      : 'One extra roll at ' + STRAY_TICK / RATE + ' seconds and the logs part ways at event ' + (splitAt + 1) + '. Server: ' + outcome(server) + '. Client: ' + outcome(client) + '.';
    find('log').textContent = client.lines.map((line, i) => (i === splitAt ? '--- differs from the server from here ---\n' : '') + line).join('\n');
    now = animate ? 0 : end;
    render();
    setPlaying(animate);
  }

  root.querySelector('form').addEventListener('submit', e => { e.preventDefault(); fight(!calm.matches); });
  find('random').addEventListener('click', () => {
    seedInput.value = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
    fight(!calm.matches);
  });
  stray.addEventListener('change', () => fight(!calm.matches));
  play.addEventListener('click', () => {
    if (!playing && now >= end) now = 0;
    setPlaying(!playing);
  });
  time.addEventListener('input', () => { now = Number(time.value); setPlaying(false); render(); });
  document.addEventListener('visibilitychange', schedule);

  root.hidden = false;
  fight(false);
  new ResizeObserver(render).observe(boards[0].canvas);
  new IntersectionObserver(entries => {
    visible = entries[entries.length - 1].isIntersecting;
    if (visible && !seen) {
      seen = true;
      if (!calm.matches) fight(true);
    }
    schedule();
  }, { threshold: 0.35 }).observe(root.querySelector('.fight__boards'));
}());
