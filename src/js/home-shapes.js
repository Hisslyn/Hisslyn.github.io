// Web Worker: turns shapes written as distance functions into evenly spread surface points.
// Message in:  { name, count }
// Message out: { name, data } with 8 floats per point:
//   position xyz, normal xyz, tone, phase
// tone: 0..1 is green stone at that brightness, 2 is apricot, 3 is pale light.
// phase: -1 for still points, 0..1 for points along a path that light travels on.

var STRIDE = 8;
var seed = 1;

function random() { // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

var sin = Math.sin, cos = Math.cos, abs = Math.abs, min = Math.min, max = Math.max, sqrt = Math.sqrt;
function len(x, y, z) { return sqrt(x * x + y * y + z * z); }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function smooth(a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
function smoothUnion(a, b, k) { var h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k / 4; }

function ellipsoid(x, y, z, rx, ry, rz) {
  var k0 = len(x / rx, y / ry, z / rz);
  var k1 = len(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return k1 === 0 ? -min(rx, ry, rz) : k0 * (k0 - 1) / k1;
}

function box(x, y, z, hx, hy, hz, r) {
  var qx = abs(x) - hx + r, qy = abs(y) - hy + r, qz = abs(z) - hz + r;
  return len(max(qx, 0), max(qy, 0), max(qz, 0)) + min(max(qx, qy, qz), 0) - r;
}

function capsule(x, y, z, a, b, r) {
  var bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  var px = x - a[0], py = y - a[1], pz = z - a[2];
  var h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return len(px - bx * h, py - by * h, pz - bz * h) - r;
}

// ---------- collecting points ----------

function Cloud(count) {
  this.data = new Float32Array(count * STRIDE);
  this.count = count;
  this.n = 0;
}

Cloud.prototype.add = function (x, y, z, nx, ny, nz, tone, phase) {
  if (this.n >= this.count) return false;
  this.data.set([x, y, z, nx, ny, nz, tone, phase], this.n * STRIDE);
  this.n++;
  return true;
};

// Samples a thin shell around the zero surface, which gives even density per area. A coarse grid
// finds the cells the surface passes through, so few samples are wasted.
// shade(x, y, z, nx, ny, nz) returns the tone, or -1 to drop the point.
Cloud.prototype.surface = function (count, f, bounds, shade) {
  var size = 44, x0 = bounds[0], y0 = bounds[1], z0 = bounds[2];
  var cx = (bounds[3] - x0) / size, cy = (bounds[4] - y0) / size, cz = (bounds[5] - z0) / size;
  var reach = len(cx, cy, cz) * 0.62;
  var cells = [];
  for (var i = 0; i < size; i++) for (var j = 0; j < size; j++) for (var k = 0; k < size; k++) {
    if (abs(f(x0 + (i + 0.5) * cx, y0 + (j + 0.5) * cy, z0 + (k + 0.5) * cz)) < reach) cells.push(i, j, k);
  }
  var shell = min(cx, cy, cz) * 0.22, e = 0.0015, end = min(this.n + count, this.count);
  for (var tries = count * 60; this.n < end && tries > 0; tries--) {
    var c = Math.floor(random() * cells.length / 3) * 3;
    var x = x0 + (cells[c] + random()) * cx, y = y0 + (cells[c + 1] + random()) * cy, z = z0 + (cells[c + 2] + random()) * cz;
    var d = f(x, y, z);
    if (abs(d) > shell) continue;
    var nx, ny, nz;
    for (var step = 0; step < 2; step++) {
      nx = f(x + e, y, z) - f(x - e, y, z);
      ny = f(x, y + e, z) - f(x, y - e, z);
      nz = f(x, y, z + e) - f(x, y, z - e);
      var l = len(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      d = f(x, y, z);
      x -= nx * d; y -= ny * d; z -= nz * d;
    }
    var tone = shade ? shade(x, y, z, nx, ny, nz) : 1;
    if (tone >= 0) this.add(x, y, z, nx, ny, nz, tone, -1);
  }
};

Cloud.prototype.sphere = function (count, x, y, z, r, tone) {
  for (var i = 0; i < count; i++) {
    var v = random() * 2 - 1, a = random() * 6.28318, s = sqrt(1 - v * v);
    this.add(x + r * s * cos(a), y + r * v, z + r * s * sin(a), s * cos(a), v, s * sin(a), tone, -1);
  }
};

// Points come out grouped by part. Shuffling them makes any prefix a fair sample, so slower
// devices can draw fewer, and it scatters each part across the next shape.
Cloud.prototype.finish = function () {
  var d = this.data, row = new Float32Array(STRIDE), i, j;
  for (i = this.n; i < this.count; i++) { // top up with copies if a shape came out short
    j = Math.floor(random() * this.n) * STRIDE;
    d.copyWithin(i * STRIDE, j, j + STRIDE);
  }
  for (i = this.count - 1; i > 0; i--) {
    j = Math.floor(random() * (i + 1));
    row.set(d.subarray(i * STRIDE, (i + 1) * STRIDE));
    d.copyWithin(i * STRIDE, j * STRIDE, (j + 1) * STRIDE);
    d.set(row, j * STRIDE);
  }
  return d;
};

// ---------- the shapes, each about 2 units tall ----------

var shapes = {};

// The site's logo: a hood with nobody in it, under a graduation cap.
shapes.hood = function (cloud, n) {
  function outer(x, y, z) {
    var side = abs(x), angle = Math.atan2(side, z + 0.15);
    // Cloth hangs from the cap: narrow at the top, falling straight past the jaw to the shoulders.
    var taper = 1 - 0.3 * smooth(-0.1, 0.85, y) + 0.2 * smooth(0, -0.7, y);
    var head = ellipsoid(x / taper, y + 0.02, z + 0.08 + 0.1 * smooth(0.2, 0.8, y), 0.66, 0.84, 0.62) * taper;
    var shoulders = ellipsoid(x, y + 1.12, z + 0.1, 1.16, 0.74, 0.62);
    var d = smoothUnion(head, shoulders, 0.6);
    // Folds sweep back from the opening, and fall as pleats over the shoulders.
    d += 0.02 * sin(angle * 11 - y * 6) * smooth(0.55, 1.1, angle) * smooth(0.7, 0.1, y) * smooth(-0.75, -0.3, y);
    return d + 0.026 * sin(side * 15 + sin(y * 4 + 1) * 1.6) * smooth(-0.35, -0.7, y);
  }
  function hood(x, y, z) {
    var d = outer(x, y, z);
    var hollow = ellipsoid(x, y - 0.06, z - 0.02, 0.44, 0.6, 0.6);
    // The opening is an almond, pointed at the brow and the collar.
    var w = 0.35 * Math.pow(max(0, 1 - Math.pow(abs(y - 0.02) / 0.6, 1.6)), 0.7);
    var opening = max(abs(x) - w, 0.05 - z) * 0.8;
    d = max(d, -min(hollow, opening));
    // A thick hem around the opening.
    var rim = len(max(abs(abs(x) - w - 0.02), 0), d + 0.012, 0) - 0.035;
    return z > 0.1 && y < 0.6 && y > -0.56 ? smoothUnion(d, rim, 0.03) : d;
  }
  cloud.surface(Math.floor(n * 0.72), hood, [-1.25, -1.15, -0.9, 1.25, 0.95, 0.9], function (x, y, z) {
    if (random() < smooth(-0.62, -1.08, y)) return -1; // the cloak dissolves toward the bottom
    return outer(x, y, z) < -0.045 ? 0.1 : 1;
  });

  var tz = 0.13, tx = 0.4; // the cap sits tilted, showing its top
  function local(x, y, z) {
    y -= 0.79; z += 0.1;
    var a = x * cos(tz) + y * sin(tz), b = -x * sin(tz) + y * cos(tz);
    return [a, b * cos(tx) + z * sin(tx), -b * sin(tx) + z * cos(tx)];
  }
  function cap(x, y, z) {
    var p = local(x, y, z);
    var u = (p[0] + p[2]) * 0.70711, v = (p[0] - p[2]) * 0.70711; // corner to the front
    var board = box(u, p[1] - 0.04, v, 0.5, 0.022, 0.5, 0.01);
    var skull = max(sqrt(p[0] * p[0] + p[2] * p[2]) - 0.37 + p[1] * 0.1, abs(p[1] + 0.1) - 0.13);
    return min(board, skull);
  }
  cloud.surface(Math.floor(n * 0.2), cap, [-0.95, 0.3, -1, 0.95, 1.25, 0.9]);

  function tassel(x, y, z) {
    var p = local(x, y, z);
    var d = len(p[0], p[1] - 0.08, p[2]) - 0.045;
    d = min(d, capsule(p[0], p[1], p[2], [0, 0.075, 0], [-0.52, 0.075, 0.22], 0.012));
    var ex = x + 0.55, ey = y - 0.7, ez = z - 0.16; // hangs straight down, whatever the tilt
    d = min(d, capsule(ex, ey, ez, [0, 0, 0], [0, -0.3, 0], 0.012));
    d = min(d, len(ex, ey + 0.3, ez) - 0.036);
    var t = clamp((-0.3 - ey) / 0.2, 0, 1);
    return min(d, max(sqrt(ex * ex + ez * ez) - 0.028 - 0.03 * t, abs(ey + 0.41) - 0.1));
  }
  cloud.surface(n - cloud.n, tassel, [-0.75, 0.1, -0.35, 0.15, 1.1, 0.45], function () { return 2; });
};

// A turned chess king on a fading board.
shapes.king = function (cloud, n) {
  var profile = [[0, -1], [0.5, -1], [0.53, -0.97], [0.53, -0.89], [0.46, -0.85], [0.48, -0.81], [0.45, -0.75], [0.36, -0.69],
    [0.29, -0.58], [0.21, -0.38], [0.17, -0.12], [0.165, 0.1], [0.19, 0.23], [0.31, 0.27], [0.32, 0.31], [0.22, 0.34], [0.215, 0.37],
    [0.27, 0.39], [0.27, 0.425], [0.19, 0.45], [0.22, 0.54], [0.3, 0.71], [0.315, 0.75], [0.27, 0.78], [0.12, 0.83], [0.06, 0.85], [0, 0.85]];
  function king(x, y, z) {
    var r = sqrt(x * x + z * z), best = 9, inside = false;
    for (var i = 0, j = profile.length - 1; i < profile.length; j = i++) {
      var a = profile[i], b = profile[j], ex = b[0] - a[0], ey = b[1] - a[1], wx = r - a[0], wy = y - a[1];
      if (a[0] || b[0]) { // the axis itself is not a surface
        var h = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1), dx = wx - ex * h, dy = wy - ey * h;
        best = min(best, dx * dx + dy * dy);
      }
      if ((a[1] > y) !== (b[1] > y) && r < ex * (y - a[1]) / ey + a[0]) inside = !inside;
    }
    var d = sqrt(best) * (inside ? -1 : 1);
    return min(d, box(x, y - 0.96, z, 0.036, 0.14, 0.036, 0.01), box(x, y - 0.985, z, 0.11, 0.034, 0.036, 0.01));
  }
  cloud.surface(Math.floor(n * 0.86), king, [-0.56, -1.04, -0.56, 0.56, 1.14, 0.56]);
  while (cloud.n < n) {
    var a = random() * 6.28318, r = sqrt(random()) * 1.5, x = r * cos(a), z = r * sin(a);
    if ((Math.floor(x / 0.34 + 50.5) + Math.floor(z / 0.34 + 50.5)) % 2 || r < 0.5 || random() < smooth(0.7, 1.5, r)) continue;
    cloud.add(x, -1, z, 0, 1, 0, 0.55, -1);
  }
};

// Two teams on a hex board, for the auto-battler.
shapes.arena = function (cloud, n) {
  var hexes = [], R = 0.2, q, r;
  for (q = -4; q <= 4; q++) for (r = -4; r <= 4; r++) {
    if (abs(q + r) > 4 || (random() < 0.1 && abs(q) + abs(r) > 4)) continue;
    hexes.push({ x: R * 1.732 * (q + r / 2), z: R * 1.5 * r, h: -0.42 + random() * 0.09 });
  }
  var units = [[-3, -1, 1], [-2, -1, 1], [0, -2, 1], [2, -3, 1], [1, 1, 2], [-1, 2, 2], [-3, 3, 2], [2, 0, 2]];
  var each = Math.floor(n * 0.6 / hexes.length);
  hexes.forEach(function (hex) {
    for (var i = 0; i < each; i++) {
      var side = Math.floor(random() * 6), a0 = side * 1.0472 + 0.5236, a1 = a0 + 1.0472, t = random(), rr = R * 0.93;
      var x = rr * (cos(a0) * (1 - t) + cos(a1) * t), z = rr * (sin(a0) * (1 - t) + sin(a1) * t);
      if (random() < 0.62) {
        var s = random() < 0.35 ? 1 : sqrt(random()); // a third of the points draw the edge
        cloud.add(hex.x + x * s, hex.h, hex.z + z * s, 0, 1, 0, s === 1 ? 1 : 0.42, -1);
      } else {
        var m = (a0 + a1) / 2;
        cloud.add(hex.x + x, hex.h - random() * 0.2, hex.z + z, cos(m), 0, sin(m), 0.7, -1);
      }
    }
  });
  var per = Math.floor((n - cloud.n) / units.length * 0.92);
  units.forEach(function (unit, i) {
    var ux = R * 1.732 * (unit[0] + unit[1] / 2), uz = R * 1.5 * unit[1], tall = 0.3 + (i % 3) * 0.07, base = -0.35;
    cloud.surface(per, function (x, y, z) {
      x -= ux; z -= uz; y -= base;
      var rad = sqrt(x * x + z * z);
      var body = max(rad - 0.115 + 0.075 * clamp(y / tall, 0, 1), abs(y - tall / 2) - tall / 2) * 0.9;
      return min(body, len(x, y - tall - 0.05, z) - 0.075);
    }, [ux - 0.15, base - 0.02, uz - 0.15, ux + 0.15, base + tall + 0.15, uz + 0.15], function () { return unit[2] === 2 ? 2 : 3; });
  });
  arc(cloud, n - cloud.n, [-0.52, 0.05, -0.3], [0.17, 0.05, 0.3], 0.35);
};

// Points along a raised path that light travels on.
function arc(cloud, count, a, b, height) {
  for (var i = 0; i < count; i++) {
    var t = random();
    cloud.add(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + 4 * height * t * (1 - t), a[2] + (b[2] - a[2]) * t, 0, 0.3, 1, 0.9, t);
  }
}

// A heart with its trace running through it.
shapes.heart = function (cloud, n) {
  var S = 0.74;
  function heart(x, y, z) { // Taubin's heart, rearranged so its slope stays even near the surface
    x /= S; y = y / S + 0.08; z /= S;
    var d = x * x + 2.25 * z * z + y * y - 1 - Math.cbrt(x * x + 0.1125 * z * z) * y;
    return d * 0.4 * S;
  }
  cloud.surface(Math.floor(n * 0.88), heart, [-1.05, -1, -0.6, 1.05, 1.1, 0.6]);
  function trace(t) { // one heartbeat as a chart draws it
    return 0.09 * Math.exp(-Math.pow((t - 0.3) / 0.035, 2)) - 0.1 * Math.exp(-Math.pow((t - 0.42) / 0.012, 2)) +
      0.62 * Math.exp(-Math.pow((t - 0.455) / 0.014, 2)) - 0.24 * Math.exp(-Math.pow((t - 0.49) / 0.014, 2)) +
      0.14 * Math.exp(-Math.pow((t - 0.63) / 0.045, 2));
  }
  while (cloud.n < n) {
    var u = random(), side = random() < 0.5 ? -1 : 1, t = random();
    // Spread points along the line's length, not its width, or the spikes would look dotted.
    if (random() > min(1, 0.12 + abs(trace(t + 0.002) - trace(t - 0.002)) * 14)) continue;
    // The right side is only the tail of the beat, so it stops short of the text.
    if (side > 0) t = 0.55 + t * 0.45;
    cloud.add(side < 0 ? -1.95 + t * 1.25 : 0.72 + (t - 0.55) * 1.05, trace(t) + (u - 0.5) * 0.014, 0, 0, 0, 1, 3, side < 0 ? t * 0.4 : 0.6 + (t - 0.55) * 0.85);
  }
};

// Mountains with relay masts passing traffic between them, for the day job.
shapes.relay = function (cloud, n) {
  function wave(x, z) {
    return 0.5 * sin(x * 2.3 + 1.3) * cos(z * 2.9) + 0.28 * sin(x * 5.1 + z * 3.7) + 0.16 * cos(x * 9.3 - z * 8.1) + 0.08 * sin(x * 17 + z * 15);
  }
  function height(x, z) {
    var big = 0.98 * Math.exp(-(Math.pow(x + 0.3, 2) + Math.pow(z + 0.55, 2)) * 3.2);
    var small = 0.52 * Math.exp(-(Math.pow(x - 0.72, 2) + Math.pow(z + 0.5, 2)) * 8);
    var ridge = 0.05 * abs(sin(Math.atan2(z + 0.55, x + 0.3) * 9 + x * 2)) * (big + small);
    return -0.55 + big + small + 0.09 * wave(x, z) - ridge;
  }
  var masts = [[-0.98, 0.35], [-0.42, 0.72], [0.28, 0.5], [0.9, 0.28], [0.72, 0.88], [-0.3, -0.5], [-0.75, 0.95]], M = 0.24;
  var ground = Math.floor(n * 0.76);
  while (cloud.n < ground) {
    var a = random() * 6.28318, r = sqrt(random()) * 1.45, x = r * cos(a), z = r * sin(a);
    if (random() < smooth(1.05, 1.45, r)) continue;
    var e = 0.01, y = height(x, z), nx = height(x - e, z) - height(x + e, z), nz = height(x, z - e) - height(x, z + e), l = len(nx, 2 * e, nz);
    cloud.add(x, y, z, nx / l, 2 * e / l, nz / l, y > 0.12 ? 1 : 0.8, -1);
  }
  var tops = masts.map(function (m) { return [m[0], height(m[0], m[1]) + M, m[1]]; });
  var per = Math.floor(n * 0.012);
  tops.forEach(function (t) {
    for (var i = 0; i < per; i++) {
      var h = random(), leg = Math.floor(random() * 3) * 2.094, w = 0.045 * (1 - h);
      cloud.add(t[0] + cos(leg) * w, t[1] - M * (1 - h), t[2] + sin(leg) * w, cos(leg), 0, sin(leg), 1, -1);
    }
    cloud.sphere(Math.floor(per * 0.5), t[0], t[1], t[2], 0.022, 2);
  });
  var links = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 2], [1, 6], [5, 3], [2, 4]], share = Math.floor((n - cloud.n) / links.length);
  links.forEach(function (link) { arc(cloud, share, tops[link[0]], tops[link[1]], 0.16); });
};

// The Universe page in miniature.
shapes.orbit = function (cloud, n) {
  cloud.sphere(Math.floor(n * 0.24), 0, 0, 0, 0.27, 2);
  [[0.46, 0.06, 0.9], [0.68, 0.095, 2.7], [0.93, 0.075, 4.4], [1.2, 0.14, 5.65], [1.5, 0.1, 1.75]].forEach(function (o, i) {
    var x = o[0] * cos(o[2]), z = o[0] * sin(o[2]), k;
    cloud.sphere(Math.floor(n * 2.2 * o[1] * o[1]), x, 0, z, o[1], 0.85); // by area, so all are equally bright
    for (k = 0; k < n * 0.05 * o[0]; k++) {
      var a = random() * 6.28318, w = o[0] + (random() - 0.5) * 0.009;
      cloud.add(w * cos(a), 0, w * sin(a), 0, 1, 0.2, 0.55, (a / 6.28318 + i * 0.37) % 1);
    }
    if (i === 3) for (k = 0; k < n * 0.07; k++) {
      var b = random() * 6.28318, r = 0.19 + 0.13 * random();
      if (abs(r - 0.265) < 0.008) continue;
      cloud.add(x + r * cos(b), r * sin(b) * 0.25, z + r * sin(b), 0, 1, 0.3, 0.6, -1);
    }
  });
  for (var j = 0; j < n * 0.1; j++) { // asteroid belt
    var c = random() * 6.28318, d = 1.07 + (random() + random() - 1) * 0.07;
    cloud.add(d * cos(c), (random() - 0.5) * 0.04, d * sin(c), 0, 1, 0.3, 0.3 + 0.4 * random(), -1);
  }
};

self.onmessage = function (e) {
  seed = 7;
  var cloud = new Cloud(e.data.count);
  shapes[e.data.name](cloud, e.data.count);
  var data = cloud.finish();
  self.postMessage({ name: e.data.name, data: data }, [data.buffer]);
};
