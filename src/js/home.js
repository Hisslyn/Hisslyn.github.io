// The home page sculpture: one cloud of points that becomes a different shape for each chapter.
// home-shapes.js (a worker) makes the shapes; this file draws them and follows the scroll.
(function () {
  var canvas = document.getElementById('sculpture');
  var chapters = Array.prototype.slice.call(document.querySelectorAll('[data-shape]'));
  var gl = canvas && window.Worker && canvas.getContext('webgl2', { alpha: true, antialias: false, powerPreference: 'high-performance' });
  if (!gl) return; // the logo image stays in its place

  var still = matchMedia('(prefers-reduced-motion: reduce)');
  var STRIDE = 8;
  var COUNT = Math.min(innerWidth, innerHeight) < 700 ? 30000 : 64000;

  // How each shape is posed. yaw turns it, tilt leans it toward the viewer, sway is how far it
  // rocks by itself, spin turns it steadily, beat makes it pulse.
  var POSES = {
    cloud: { yaw: 0, tilt: 0, size: 1.3, y: 0, sway: 0, spin: 0.1, beat: 0 },
    hood: { yaw: -0.3, tilt: 0.08, size: 0.98, y: 0, sway: 0.22, spin: 0, beat: 0 },
    king: { yaw: 0.3, tilt: 0.16, size: 0.98, y: 0.02, sway: 0.5, spin: 0, beat: 0 },
    arena: { yaw: 0.45, tilt: 0.62, size: 0.8, y: 0.12, sway: 0.3, spin: 0, beat: 0 },
    heart: { yaw: -0.35, tilt: 0.05, size: 0.98, y: 0, sway: 0.25, spin: 0, beat: 1 },
    relay: { yaw: -0.3, tilt: 0.36, size: 0.88, y: 0.02, sway: 0.18, spin: 0, beat: 0 },
    orbit: { yaw: 0, tilt: 0.5, size: 0.72, y: 0, sway: 0, spin: 0.12, beat: 0 }
  };

  var VERTEX = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 posA; layout(location=1) in vec3 nrmA; layout(location=2) in vec2 infoA;
  layout(location=3) in vec3 posB; layout(location=4) in vec3 nrmB; layout(location=5) in vec2 infoB;
  uniform mat3 turnA, turnB;
  uniform vec4 poseA, poseB;            // size, y, beat, unused
  uniform vec2 place, view;             // centre in clip space, viewport in css pixels
  uniform float scale, blend, time, dpr, grain, solid, energy;
  uniform vec3 light;                   // the pointer: x, y, strength
  out vec3 color;
  out float alpha;
  const float EYE = 5.2;
  float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
  float beat(float t) { t = fract(t); return exp(-pow((t - .12) / .05, 2.)) + .55 * exp(-pow((t - .32) / .06, 2.)); }
  void main() {
    float id = float(gl_VertexID);
    float h = hash(id), h2 = hash(id + .37);
    float m = smoothstep(0., 1., clamp(blend * 1.7 - h * .7, 0., 1.));
    float loose = sin(m * 3.14159);
    vec3 a = turnA * (posA * poseA.x * (1. + .055 * poseA.z * beat(time * .95))) + vec3(0., poseA.y, 0.);
    vec3 b = turnB * (posB * poseB.x * (1. + .055 * poseB.z * beat(time * .95))) + vec3(0., poseB.y, 0.);
    vec3 p = mix(a, b, m);
    vec3 n = normalize(mix(turnA * nrmA, turnB * nrmB, m) + 1e-4);
    vec2 info = m < .5 ? infoA : infoB;

    // In flight, points swirl around the vertical axis and drift apart.
    float s = loose * (1.1 * (h - .5) + .5);
    p.xz = mat2(cos(s), -sin(s), sin(s), cos(s)) * p.xz;
    p += loose * .34 * vec3(sin(p.y * 3.1 + time * .7 + h * 6.), cos(p.x * 2.7 + h2 * 6.), sin(p.x * 2.3 + p.y * 2. + h * 6.));
    p += n * energy * (h - .3) * .22;

    // Points make way for the pointer.
    vec2 away = p.xy - light.xy;
    float near = exp(-dot(away, away) * 26.) * light.z * smoothstep(-.4, .5, p.z);
    p.xy += normalize(away + 1e-4) * near * .07 * (.4 + h);
    p.z += near * .09 * h2;

    float depth = EYE - p.z;
    vec2 xy = p.xy * EYE / depth * scale;
    float z = clamp((depth - 2.5) / 6., 0., 1.);
    gl_Position = vec4(place.x + xy.x * view.y / view.x, place.y + xy.y, z * 2. - 1., 1.);

    vec3 eye = normalize(vec3(0., 0., EYE) - p);
    float facing = dot(n, eye);
    float shown = mix(smoothstep(-.02, .2, facing), .55, loose);

    if (solid > .5) { // first pass: invisible discs that hide whatever is behind the surface
      gl_Position.z += .014;
      gl_PointSize = info.y >= 0. || loose > .02 ? 0. : grain * dpr * 3.6 * EYE / depth * step(0., facing);
      return;
    }

    float key = max(dot(n, normalize(vec3(-.35, .8, .55))), 0.);
    vec3 toLight = vec3(light.xy, 1.15) - p;
    float torch = max(dot(n, normalize(toLight)), 0.) * light.z * 1.25 / (1. + 2.6 * dot(toLight.xy, toLight.xy));
    float edge = pow(1. - max(facing, 0.), 2.1);
    float left = edge * smoothstep(.05, .85, -n.x + .25 * n.y);
    float right = edge * smoothstep(.05, .85, n.x + .15 * n.y);
    float body = (.05 + .1 * max(facing, 0.) + .5 * key * key + .7 * torch) * min(info.x, 1.);

    vec3 deep = vec3(.05, .3, .17), green = vec3(.24, .86, .52), hot = vec3(.79, 1., .87), apricot = vec3(1., .66, .38);
    color = mix(deep, green, smoothstep(0., .5, body)) * (.35 + body);
    color = mix(color, hot, smoothstep(.5, 1.1, body));
    color += (green * .9 + hot * .3) * left * 1.5 * min(info.x, 1.) + apricot * right * 1.7 * min(info.x, 1.);
    float bright = clamp(body + left + right, 0., 1.);
    if (info.x > 2.5) { color = hot * (.55 + .6 * max(facing, 0.) + torch); bright = .8; }
    else if (info.x > 1.5) { color = apricot * (.3 + .75 * key + .5 * torch + .5 * edge); bright = .45 + .4 * key; }

    if (info.y >= 0.) { // light travelling along a path
      float pulse = smoothstep(.055, 0., abs(fract(info.y - time * .32 + .5) - .5));
      color = mix(color * .5, vec3(1., .86, .68), pulse);
      bright = .22 + pulse;
      shown = max(shown, .5 + pulse);
    }

    alpha = shown * (.3 + .7 * bright);
    float size = grain * (.62 + 1.15 * bright) * mix(1., .8, loose);
    gl_PointSize = max(size * dpr * EYE / depth, 1.);
    if (alpha < .01) gl_PointSize = 0.;
  }`;

  var FRAGMENT = `#version 300 es
  precision highp float;
  in vec3 color; in float alpha;
  uniform float solid, fade;
  out vec4 result;
  void main() {
    float r = length(gl_PointCoord - .5) * 2.;
    if (r > 1.) discard;
    result = solid > .5 ? vec4(0.) : vec4(color * alpha * fade * smoothstep(1., .55, r), 0.);
  }`;

  function shader(type, source) {
    var s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return s;
  }
  var program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error(gl.getProgramInfoLog(program));
    return;
  }
  gl.useProgram(program);
  var uniform = {};
  ['turnA', 'turnB', 'poseA', 'poseB', 'place', 'view', 'scale', 'blend', 'time', 'dpr', 'grain', 'solid', 'energy', 'light', 'fade']
    .forEach(function (name) { uniform[name] = gl.getUniformLocation(program, name); });
  gl.enable(gl.DEPTH_TEST);
  gl.blendFunc(gl.ONE, gl.ONE);

  // ---------- shapes ----------

  var buffers = {}, vaos = {};

  function store(name, data) {
    buffers[name] = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers[name]);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  }

  function pair(a, b) {
    var key = a + '>' + b;
    if (vaos[key]) return vaos[key];
    var vao = vaos[key] = gl.createVertexArray();
    gl.bindVertexArray(vao);
    [a, b].forEach(function (name, i) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[name]);
      [[3, 0], [3, 12], [2, 24]].forEach(function (part, j) {
        gl.enableVertexAttribArray(i * 3 + j);
        gl.vertexAttribPointer(i * 3 + j, part[0], gl.FLOAT, false, STRIDE * 4, part[1]);
      });
    });
    return vao;
  }

  var cloud = new Float32Array(COUNT * STRIDE); // where the points wait before the first shape
  for (var i = 0; i < COUNT; i++) {
    var v = Math.random() * 2 - 1, a = Math.random() * 6.283, r = 0.5 + Math.random() * 1.6, w = Math.sqrt(1 - v * v);
    cloud.set([r * w * Math.cos(a) * 1.5, r * v, r * w * Math.sin(a), w * Math.cos(a), v, w * Math.sin(a), 0.7, -1], i * STRIDE);
  }
  store('cloud', cloud);

  var order = chapters.map(function (c) { return c.dataset.shape; });
  var queue = order.filter(function (name, i) { return order.indexOf(name) === i; });
  var worker = new Worker('../js/home-shapes.min.js');
  worker.onmessage = function (e) {
    store(e.data.name, e.data.data);
    if (arrivedAt === null) {
      arrivedAt = performance.now();
      document.documentElement.classList.add('has-sculpture');
    }
    queue.shift();
    if (queue.length) worker.postMessage({ name: queue[0], count: COUNT }); else worker.terminate();
    wake();
  };
  worker.postMessage({ name: queue[0], count: COUNT });

  // ---------- following the page ----------

  var arrivedAt = null, centers = [], width = 0, height = 0, dpr = 1, drawn = COUNT;
  var pointer = { x: 0, y: 0, on: 0, tx: -0.5, ty: 0.5, ton: 0 };
  var at = null, energy = 0, side = null, running = false, last = 0, slow = 0;

  function measure() {
    width = innerWidth;
    height = canvas.clientHeight || innerHeight;
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    centers = chapters.map(function (c) {
      var box = c.getBoundingClientRect();
      return box.top + scrollY + box.height / 2;
    });
    wake();
  }

  // Which chapter is on screen: 1.5 is halfway between the second and the third.
  function position() {
    var middle = scrollY + innerHeight / 2;
    if (middle <= centers[0]) return 0;
    for (var i = 1; i < centers.length; i++) {
      if (middle < centers[i]) return i - 1 + (middle - centers[i - 1]) / (centers[i] - centers[i - 1]);
    }
    return centers.length - 1;
  }

  function turn(pose, t, lean) {
    var sway = still.matches ? 0 : pose.sway * Math.sin(t * 0.45) + pose.spin * t;
    var y = pose.yaw + sway + lean.x * 0.32, x = pose.tilt + lean.y * 0.14;
    var cy = Math.cos(y), sy = Math.sin(y), cx = Math.cos(x), sx = Math.sin(x);
    return [cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy];
  }

  function layout(chapter) { // where the sculpture stands beside each chapter's text
    if (width < 860) return { x: 0, y: 0.34, scale: Math.min(0.5, width / height * 0.72) };
    var right = chapters[chapter].dataset.side !== 'left';
    return { x: right ? 0.42 : -0.42, y: 0, scale: Math.min(0.78, width / height * 0.44) };
  }

  function mixed(a, b, t) { return a + (b - a) * t; }

  function frame(now) {
    running = false;
    if (document.hidden || arrivedAt === null) return;
    var step = Math.min(now - last, 60);
    last = now;

    // Slower machines draw fewer points. They are shuffled, so any share still shows the shape.
    slow = mixed(slow, step > 26 ? 1 : 0, 0.04);
    if (slow > 0.7 && drawn > COUNT * 0.35) { drawn = Math.round(drawn * 0.8); slow = 0; }

    var ease = still.matches ? 1 : 1 - Math.exp(-step / 110);
    var target = position();
    if (at === null) at = target;
    energy = mixed(energy, Math.min(Math.abs(target - at) * 0.5, 0.35), 0.08);
    at = Math.abs(target - at) < 0.0005 ? target : mixed(at, target, ease);
    pointer.x = mixed(pointer.x, pointer.tx, ease);
    pointer.y = mixed(pointer.y, pointer.ty, ease);
    pointer.on = mixed(pointer.on, pointer.ton, ease * 0.5);

    var from = Math.min(Math.floor(at), order.length - 1), to = Math.min(from + 1, order.length - 1);
    var part = at - from;
    // Hold each shape while its chapter is being read, change in the space between.
    var blend = still.matches ? (part > 0.5 ? 1 : 0) : Math.min(Math.max((part - 0.2) / 0.6, 0), 1);
    var la = layout(from), lb = layout(to), move = blend * blend * (3 - 2 * blend);
    var place = { x: mixed(la.x, lb.x, move), y: mixed(la.y, lb.y, move), scale: mixed(la.scale, lb.scale, move) };

    var A = order[from], B = order[to];
    if (!buffers[B]) { B = A; blend = 0; }
    if (!buffers[A]) { A = B = order[0]; blend = 0; }
    var intro = still.matches ? 1 : Math.min((now - arrivedAt) / 2300, 1);
    if (intro < 1) { B = blend > 0.5 ? B : A; A = 'cloud'; blend = 1 - Math.pow(1 - intro, 2.2); }

    var t = still.matches ? 0 : now / 1000;
    var lean = { x: pointer.on * (pointer.x - place.x) * 0.6, y: pointer.on * -(pointer.y - place.y) * 0.6 };
    var pa = POSES[A], pb = POSES[B];
    var beat = still.matches ? 0 : 1;

    gl.bindVertexArray(pair(A, B));
    gl.uniformMatrix3fv(uniform.turnA, false, turn(pa, t, lean));
    gl.uniformMatrix3fv(uniform.turnB, false, turn(pb, t, lean));
    gl.uniform4f(uniform.poseA, pa.size, pa.y, pa.beat * beat, 0);
    gl.uniform4f(uniform.poseB, pb.size, pb.y, pb.beat * beat, 0);
    gl.uniform2f(uniform.place, place.x, place.y);
    gl.uniform2f(uniform.view, width, height);
    gl.uniform1f(uniform.scale, place.scale);
    gl.uniform1f(uniform.blend, blend);
    gl.uniform1f(uniform.time, t);
    gl.uniform1f(uniform.dpr, dpr);
    gl.uniform1f(uniform.grain, place.scale * height / 2 * 0.0062 * Math.sqrt(64000 / drawn));
    gl.uniform1f(uniform.energy, energy);
    gl.uniform1f(uniform.fade, Math.min((now - arrivedAt) / 700, 1));
    gl.uniform3f(uniform.light, (pointer.x - place.x) * width / height / place.scale, (pointer.y - place.y) / place.scale, pointer.on);

    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.BLEND);
    gl.uniform1f(uniform.solid, 1);
    gl.drawArrays(gl.POINTS, 0, drawn);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.uniform1f(uniform.solid, 0);
    gl.drawArrays(gl.POINTS, 0, drawn);

    // With reduced motion nothing moves by itself, so only draw again when something changes.
    if (!still.matches || at !== target || now - arrivedAt < 800) wake();
  }

  function wake() {
    if (running) return;
    running = true;
    requestAnimationFrame(frame);
  }

  addEventListener('pointermove', function (e) {
    if (e.pointerType === 'touch') return;
    pointer.tx = e.clientX / width * 2 - 1;
    pointer.ty = 1 - e.clientY / height * 2;
    pointer.ton = 1;
    wake();
  }, { passive: true });
  addEventListener('pointerdown', function (e) { // a click on the sculpture knocks it apart for a moment
    if (still.matches || e.target.closest('a, button, input, dialog, .chapter__text, footer')) return;
    energy = 2.2;
    wake();
  });
  document.documentElement.addEventListener('pointerleave', function () { pointer.ton = 0; });
  addEventListener('scroll', wake, { passive: true });
  addEventListener('resize', measure);
  document.addEventListener('visibilitychange', function () { last = performance.now(); wake(); });
  still.addEventListener('change', wake);
  canvas.addEventListener('webglcontextlost', function () { document.documentElement.classList.remove('has-sculpture'); });
  if (window.ResizeObserver) new ResizeObserver(measure).observe(document.querySelector('main'));
  measure();
}());
