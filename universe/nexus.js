// The Universe: a solar system where every planet is a page of the site.
// index.html holds the list of worlds (names, lines, links); worlds.js says what
// each one looks like; this file draws them and handles input. If three.js or
// WebGL is missing, the page falls back to the plain list.
(() => {
  const THREE_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
  const THREE_HASH = 'sha512-dLxUelApnYxpLt6K2iomGngnHO83iUvZytA3YjDUCjT0HDOHKXnVYdf3hU4JjM8uEhxf9nD1/ey98U3t2vZ0qQ==';

  const root = document.documentElement;
  const $ = (id) => document.getElementById(id);
  let stopped = false;

  function plainList() {
    stopped = true;
    root.classList.remove('live', 'ready', 'leaving');
    root.classList.add('plain');
    $('sun').hidden = $('hint').hidden = true;
  }

  // Every way out of here ends on the next page's own colour, so there is nothing to cross-fade.
  addEventListener('pageswap', (e) => {
    if (!e.viewTransition) return;
    e.viewTransition.ready.catch(() => {}); // being skipped is the point, not an error
    e.viewTransition.skipTransition();
  });

  root.classList.add('live');
  const script = document.createElement('script');
  const giveUp = setTimeout(plainList, 12000);
  script.src = THREE_SRC;
  script.integrity = THREE_HASH;
  script.crossOrigin = 'anonymous';
  script.onerror = () => { clearTimeout(giveUp); plainList(); };
  script.onload = () => {
    clearTimeout(giveUp);
    if (stopped) return;
    start().catch((e) => { console.warn('Universe: showing the plain list.', e); plainList(); });
  };
  document.head.appendChild(script);

  async function start() {
    const TAU = Math.PI * 2;
    const ORBITS = [8.4, 14.6, 21.6];
    const ORBIT_SPEED = [0.022, 0.014, 0.009];
    const SUN_R = 2.7;
    const FOV = 44;
    const ARRIVAL = 2.6; // seconds
    const FLIGHT = 1.2;

    const canvas = $('scene'), labels = $('labels'), reticle = $('reticle'), veil = $('veil');
    const panel = $('panel'), hint = $('hint'), sunLink = $('sun'), home = document.querySelector('.home');
    const touch = matchMedia('(pointer: coarse)').matches;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = motion.matches;

    const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
    const mix = (a, b, t) => a + (b - a) * t;
    const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
    const follow = (rate, dt) => (reduced ? 1 : 1 - Math.exp(-rate * dt)); // frame-rate independent easing
    const turn = (from, to) => ((to - from + Math.PI) % TAU + TAU) % TAU - Math.PI; // shortest way round

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x050814);
    canvas.addEventListener('webglcontextlost', plainList);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 900);
    const shader = (o) => new THREE.ShaderMaterial(o);
    const colour = (hex) => new THREE.Color(hex || '#000');
    const glow = { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false };
    const uTime = { value: 0 };

    const HASH2 = 'float hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }';

    /* ---------- sky ---------- */

    // The Milky Way crosses the disc of planets on the opposite diagonal in the first view.
    const GALAXY = new THREE.Vector3(0.787, -0.567, 0.24).normalize();
    const CORE = new THREE.Vector3(0.3, -0.08, -0.95).projectOnPlane(GALAXY).normalize();
    const uGalaxy = { value: GALAXY }, uCore = { value: CORE };

    function makeSky() {
      const paint = shader({
        side: THREE.BackSide, depthWrite: false, uniforms: { uGalaxy, uCore },
        vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: WORLDS.common.replace('varying vec2 vUv;', 'varying vec3 vDir; uniform vec3 uGalaxy, uCore;') + `
          void main() {
            vec3 d = normalize(vDir);
            float h = dot(d, uGalaxy) + (fbm(d * 1.7 + 3.) - .5) * .22;
            float core = pow(max(dot(d, uCore), 0.), 3.);
            float band = exp(-h * h * mix(26., 11., core));
            float clouds = fbm(d * 3. + fbm(d * 2.1) * 1.6);
            float fine = fbm(d * 9. + clouds * 2.);
            float dust = smoothstep(.42, .66, fbm(d * vec3(4.2, 5.4, 4.2) + clouds * 1.4 + 11.)) * exp(-h * h * 60.);
            float light = band * smoothstep(.22, .85, clouds * .65 + fine * .5) * (.4 + core * 1.25);
            vec3 c = mix(vec3(.010, .016, .042), vec3(.020, .032, .078), clouds);
            c += light * mix(vec3(.09, .20, .46), vec3(.30, .34, .50), core * .9) * .72 + light * light * core * vec3(.55, .27, .11) * .42;
            c += band * smoothstep(.54, .8, fbm(d * 6. + 31.)) * vec3(.26, .05, .13) * .38;
            c += pow(smoothstep(.45, .85, fbm(d * 2.4 + 53.)), 2.) * vec3(.045, .15, .19) * (1. - band) * 1.3;
            c += pow(smoothstep(.5, .85, fbm(d * 2.1 + 77.)), 2.) * vec3(.14, .07, .22) * (1. - band);
            c *= 1. - dust * .82;
            gl_FragColor = vec4(sqrt(c), 1.); // square root keeps detail in the darks
          }`,
      });
      const target = new THREE.WebGLCubeRenderTarget(touch ? 768 : 1024, { magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false });
      const once = new THREE.Scene();
      once.add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), paint));
      new THREE.CubeCamera(0.1, 10, target).update(renderer, once);
      paint.dispose();

      const sky = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), shader({
        side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: { uSky: { value: target.texture } },
        vertexShader: 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p; }',
        fragmentShader: `varying vec3 vDir; uniform samplerCube uSky; ${HASH2}
          void main() {
            vec3 c = textureCube(uSky, vDir).rgb;
            gl_FragColor = vec4(c * c + (hash2(gl_FragCoord.xy) - .5) / 200., 1.); // grain below one level hides banding
          }`,
      }));
      sky.frustumCulled = false;
      sky.renderOrder = -10;
      scene.add(sky);
    }

    function makeStars() {
      const n = touch ? 9000 : 16000, pos = new Float32Array(n * 3), look = new Float32Array(n * 4);
      const v = new THREE.Vector3(), c = new THREE.Color();
      const tints = ['#9db8ff', '#cfdcff', '#ffffff', '#fff1dc', '#ffcf9a'];
      for (let i = 0; i < n;) {
        v.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
        if (v.lengthSq() > 1 || v.lengthSq() < 0.01) continue;
        v.normalize();
        const h = v.dot(GALAXY);
        if (Math.random() > 0.2 + 0.8 * Math.exp(-h * h * 14)) continue;
        v.multiplyScalar(500).toArray(pos, i * 3);
        const m = Math.pow(Math.random(), 12); // most are faint, a few are bright
        c.set(tints[Math.floor(Math.random() * tints.length)]).toArray(look, i * 4);
        look[i * 4 + 3] = m;
        i++;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('look', new THREE.BufferAttribute(look, 4));
      const stars = new THREE.Points(g, shader({
        ...glow, uniforms: { uTime, uRatio },
        vertexShader: `attribute vec4 look; varying vec4 vLook; uniform float uTime, uRatio;
          void main() {
            float m = look.w;
            float twinkle = 1. - .35 * smoothstep(.05, .5, m) * (.5 + .5 * sin(uTime * 1.7 + position.x * 3.));
            vLook = vec4(look.rgb, (.34 + .66 * smoothstep(0., .25, m)) * twinkle);
            gl_PointSize = (2.1 + m * 8.) * uRatio;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
          }`,
        fragmentShader: `varying vec4 vLook;
          void main() {
            float r = length(gl_PointCoord - .5) * 2.;
            gl_FragColor = vec4(vLook.rgb, vLook.a * (exp(-r * r * 7.) - .001));
          }`,
      }));
      stars.renderOrder = -9;
      scene.add(stars);
    }

    // Streaks that rush past during the arrival and on the way down to a planet.
    function makeStreaks() {
      const n = 520, seed = new Float32Array(n * 6), end = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        const s = [Math.random(), Math.random(), Math.random()];
        seed.set(s, i * 6); seed.set(s, i * 6 + 3);
        end[i * 2 + 1] = 1;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(seed, 3));
      g.setAttribute('tail', new THREE.BufferAttribute(end, 1));
      const m = new THREE.LineSegments(g, shader({
        ...glow, depthTest: false, uniforms: { uTravel: { value: 0 }, uSpeed: { value: 0 } },
        vertexShader: `attribute float tail; uniform float uTravel, uSpeed; varying vec4 vC;
          void main() {
            float a = position.x * 6.2832, r = 3. + position.y * 42., L = 130.;
            float z = -mod(position.z * L - uTravel, L);
            vC = vec4(mix(vec3(.62, .75, 1.), vec3(1., .84, .66), step(.7, position.x)),
              (1. - tail) * uSpeed * smoothstep(-L, -L * .55, z) * .75);
            gl_Position = projectionMatrix * vec4(cos(a) * r, sin(a) * r, z - tail * uSpeed * 34., 1.);
          }`,
        fragmentShader: 'varying vec4 vC; void main() { gl_FragColor = vC; }',
      }));
      m.frustumCulled = false;
      m.renderOrder = 10;
      scene.add(m);
      return m;
    }

    /* ---------- sun ---------- */

    function makeSun() {
      const uKey = { value: 0 }, uLift = { value: 0 };
      const core = new THREE.Mesh(new THREE.SphereGeometry(SUN_R, 48, 32), shader({
        uniforms: { uTime, uKey, uLift, uData: { value: null } },
        vertexShader: `varying vec3 vP, vN, vV;
          void main() {
            vP = position / ${SUN_R.toFixed(2)};
            vec4 v = modelViewMatrix * vec4(position, 1.);
            vN = normalize(normalMatrix * normal); vV = normalize(-v.xyz);
            gl_Position = projectionMatrix * v;
          }`,
        fragmentShader: WORLDS.common.replace('i < 6', 'i < 4').replace('varying vec2 vUv;', 'varying vec3 vP, vN, vV; uniform float uTime, uKey, uLift;') + `
          void main() {
            vec3 p = normalize(vP);
            float t = uTime * .05;
            float a = fbm(p * 3.2 + vec3(0., t, t * .6));
            float b = fbm(p * 8.5 + a * 2.4 - vec3(t * 1.7, 0., t));
            float heat = a * .55 + b * .6;
            float face = max(dot(normalize(vN), normalize(vV)), 0.);
            vec3 c = mix(vec3(.80, .24, .06), vec3(1., .60, .24), smoothstep(.30, .52, heat));
            c = mix(c, vec3(1., .86, .58), smoothstep(.48, .68, heat));
            c = mix(c, vec3(1., .96, .86), pow(face, 2.2) * .62);
            c += vec3(1., .52, .22) * pow(1. - face, 2.6) * .85;

            // a dark patch that only settles into a shape when someone is looking
            vec2 q = normalize(vN).xy;
            float hole = min(length(q - vec2(0., .13)) - .145, max(abs(q.x) - (.055 + (.1 - q.y) * .17), max(q.y - .1, -.34 - q.y)));
            c = mix(c, vec3(.30, .06, .02), (1. - smoothstep(-.05, .05, hole)) * uKey * .92);
            gl_FragColor = vec4(c * (1. + uLift * .12), 1.);
          }`,
      }));
      const flare = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shader({
        ...glow, uniforms: { uTime, uLift },
        vertexShader: 'varying vec2 vQ; void main() { vQ = position.xy * 2.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: WORLDS.common.replace('i < 6', 'i < 3').replace('varying vec2 vUv;', 'varying vec2 vQ; uniform float uTime, uLift;') + `
          void main() {
            float r = length(vQ), edge = ${(1 / 7).toFixed(4)};
            vec2 dir = vQ / max(r, 1e-4);
            float rays = fbm(vec3(dir * 2.6, uTime * .045)) * .7 + fbm(vec3(dir * 8., uTime * .07 + 9.)) * .45;
            float near = exp(-(r - edge) * 17.) * (.5 + rays * .95);
            float wide = pow(max(1. - r, 0.), 3.2) * .26;
            vec3 c = vec3(1., .62, .30) * near + vec3(1., .55, .36) * wide * (.75 + rays * .4);
            c *= smoothstep(1., .8, r) * (1. + uLift * .35);
            gl_FragColor = vec4(c, 1.);
          }`,
      }));
      flare.scale.setScalar(SUN_R * 14);
      flare.renderOrder = 1;
      scene.add(core, flare);
      return { core, flare, uKey, uLift };
    }

    /* ---------- worlds ---------- */

    const LIT = `
      vec3 sunlit(vec3 albedo, float d) {
        float day = smoothstep(-.18, .95, d);
        return albedo * (vec3(.050, .062, .115) + vec3(1.34, 1.24, 1.08) * day + vec3(.32, .10, .02) * smoothstep(-.2, .05, d) * (1. - smoothstep(.05, .4, d)));
      }`;

    const bakeScene = new THREE.Scene();
    const bakeQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    const bakeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    bakeQuad.frustumCulled = false;
    bakeScene.add(bakeQuad);

    function bake(look) {
      const width = touch ? 1024 : 2048;
      const data = look.data ? look.data() : null;
      const material = shader({
        uniforms: { uPass: { value: 0 }, uData: { value: data } }, blending: THREE.NoBlending, depthTest: false, depthWrite: false,
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
        fragmentShader: WORLDS.common + look.glsl + WORLDS.main,
      });
      bakeQuad.material = material;
      const maps = [0, 1].map((pass) => {
        const target = new THREE.WebGLRenderTarget(width >> pass, width >> (pass + 1), {
          wrapS: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, depthBuffer: false,
        });
        target.texture.anisotropy = 4;
        material.uniforms.uPass.value = pass;
        renderer.setRenderTarget(target);
        renderer.render(bakeScene, bakeCamera);
        return target.texture;
      });
      renderer.setRenderTarget(null);
      material.dispose();
      if (data) data.dispose();
      return maps;
    }

    const ball = new THREE.SphereGeometry(1, 72, 48);

    function makeWorld(link, order) {
      const look = WORLDS.list[link.dataset.world];
      const [skin, relief] = bake(look);
      const R = look.radius;
      const shared = { uLight: { value: new THREE.Vector3(0, 1, 0) }, uDim: { value: 1 } };

      const group = new THREE.Group();  // follows the orbit
      const axis = new THREE.Group();   // leans
      axis.rotation.z = look.tilt;
      group.add(axis);
      scene.add(group);

      const body = new THREE.Mesh(ball, shader({
        side: look.frame ? THREE.DoubleSide : THREE.FrontSide,
        uniforms: {
          ...shared, uTime, uSkin: { value: skin }, uRelief: { value: relief },
          uAir: { value: colour(look.air) }, uEmit: { value: colour(look.emit) },
          uBump: { value: look.bump }, uGloss: { value: look.gloss || 0 }, uShear: { value: look.shear || 0 }, uPulse: { value: look.pulse || 0 },
        },
        defines: look.frame ? { OPEN: 1 } : {},
        vertexShader: `varying vec2 vUv; varying vec3 vN, vL, vV; uniform vec3 uLight;
          void main() {
            vUv = uv; vN = normal;
            vec4 w = modelMatrix * vec4(position, 1.);
            vL = uLight * mat3(modelMatrix);              // into the planet's own space
            vV = (cameraPosition - w.xyz) * mat3(modelMatrix);
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: `varying vec2 vUv; varying vec3 vN, vL, vV;
          uniform sampler2D uSkin, uRelief; uniform vec3 uAir, uEmit; uniform float uDim, uBump, uGloss, uShear, uPulse, uTime;
          ${LIT}
          void main() {
            vec3 n = normalize(vN), L = normalize(vL), V = normalize(vV);
            vec2 uv = vUv;
            float belt = (uv.y * 180. - 30.) / 24.; // Translation: neighbouring belts turn opposite ways
            if (uShear > 0. && belt > 0. && belt < 5.) uv.x += uShear * uTime * (mod(floor(belt), 2.) * 2. - 1.);
            vec4 s = texture2D(uSkin, uv);
            vec2 slope = (texture2D(uRelief, uv).xy - .5) * 20. * uBump;
            vec3 east = normalize(vec3(n.z, 0., -n.x) + 1e-5), north = cross(n, east);
            vec3 m = normalize(n - east * slope.x - north * slope.y);
            vec3 c;
            float rim;
            #ifdef OPEN
              if (s.a < .5) discard;
              if (!gl_FrontFacing) { gl_FragColor = vec4(s.rgb * vec3(.30, .20, .13) * uDim, 1.); return; } // lit by the lamp inside
              s.a = 0.;
            #endif
            float d = dot(m, L), day = smoothstep(-.2, .5, d);
            c = sunlit(s.rgb, d);
            c += vec3(1., .9, .75) * pow(max(dot(m, normalize(L + V)), 0.), 42.) * uGloss * day * (.35 + s.g);
            c += uEmit * s.a * (1.5 - .9 * day);
            if (uPulse > 0.) { // rings spreading from the transmitter
              float a = acos(clamp(dot(n, normalize(vec3(-.35, .5, .8))), -1., 1.));
              float wave = fract(a * 1.5 - uTime * .22);
              c += uEmit * (smoothstep(.86, .97, wave) * smoothstep(1., .985, wave) * exp(-a * 1.25) * 1.1 + smoothstep(.045, .02, a) * 1.6);
            }
            rim = pow(1. - max(dot(n, V), 0.), 2.8);
            c += uAir * rim * (.10 + .85 * smoothstep(-.35, .65, dot(n, L)));
            gl_FragColor = vec4(c * uDim, 1.);
          }`,
      }));
      body.scale.setScalar(R);
      axis.add(body);

      const HALO = 1.14;
      const halo = new THREE.Mesh(ball, shader({
        ...glow, side: THREE.BackSide, uniforms: { ...shared, uAir: { value: colour(look.air) } },
        vertexShader: `varying vec3 vN, vV; varying float vD; uniform vec3 uLight;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.);
            vN = normalize(mat3(modelMatrix) * normal); vV = cameraPosition - w.xyz; vD = dot(vN, uLight);
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: `varying vec3 vN, vV; varying float vD; uniform vec3 uAir; uniform float uDim;
          void main() {
            float k = clamp(-dot(normalize(vN), normalize(vV)) / ${Math.sqrt(1 - 1 / HALO / HALO).toFixed(3)}, 0., 1.);
            gl_FragColor = vec4(uAir * k * k * k * (.08 + .5 * smoothstep(-.4, .8, vD)) * uDim, 1.);
          }`,
      }));
      halo.scale.setScalar(R * HALO);
      group.add(halo);

      const moons = new THREE.Group();
      axis.add(moons);
      if (look.rings) axis.add(makeRings(R, shared));
      if (look.moons === 'pawns') addPawns(moons, R, shared);
      if (look.moons === 'letter') addLetter(moons, R, shared);
      if (look.frame) addFrame(axis, R, shared);

      const tag = document.createElement('div');
      const name = document.createElement('b'), line = document.createElement('span');
      name.textContent = link.querySelector('strong').textContent;
      line.textContent = link.querySelector('span').textContent;
      tag.className = 'tag';
      tag.append(name, line);
      labels.appendChild(tag);

      return {
        link, href: link.href, look, group, axis, body, moons, tag, shared, order,
        angle: look.angle * Math.PI / 180, reach: look.rings ? 2.35 : look.moons ? 1.95 : 1, // how far its rings or moons stick out, in radii
        orbit: ORBITS[look.orbit], speed: ORBIT_SPEED[look.orbit],
        lift: 0, dim: 1, x: 0, y: 0, px: 0, depth: 0, ox: 0, oy: 0, side: 0, wait: 0, w: 0, h: 0, shown: false,
      };
    }

    function makeRings(R, shared) {
      const inner = R * 1.34, outer = R * 2.35;
      const years = new Date().getFullYear() - 2014; // one ring per year since 2015
      const m = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 144, 1), shader({
        side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: { ...shared },
        extensions: { derivatives: true },
        vertexShader: `varying vec2 vP; varying vec3 vL; uniform vec3 uLight;
          void main() { vP = position.xy; vL = uLight * mat3(modelMatrix); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
        fragmentShader: `varying vec2 vP; varying vec3 vL; uniform float uDim; ${HASH2}
          void main() {
            float r = length(vP), k = (r - ${inner.toFixed(3)}) / ${(outer - inner).toFixed(3)} * ${years.toFixed(1)};
            float w = fwidth(k), f = fract(k), id = floor(k);
            float gap = smoothstep(.09 - w, .09 + w, f) * smoothstep(.09 - w, .09 + w, 1. - f);
            float tone = hash2(vec2(id, 4.));
            float groove = mix(1., .78 + .3 * hash2(vec2(floor(k * 9.), 2.)), clamp(1. - w * 5., 0., 1.));
            vec3 p = vec3(vP, 0.), L = normalize(vL);
            float along = dot(p, L);
            float shade = along < 0. ? smoothstep(${(R * 0.93).toFixed(3)}, ${(R * 1.07).toFixed(3)}, length(p - L * along)) : 1.;
            vec3 c = mix(vec3(.72, .45, .24), vec3(1., .90, .70), tone) * groove * (.1 + .98 * shade);
            gl_FragColor = vec4(c * uDim, gap * (.55 + .4 * tone));
          }`,
      }));
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 2;
      return m;
    }

    function solid(shared, hex, fill, extra = '') {
      return shader({
        uniforms: { ...shared, uColour: { value: colour(hex) } },
        vertexShader: `varying vec3 vN, vV; varying vec2 vUv;
          void main() { vUv = uv; vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(position, 1.); vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: `varying vec3 vN, vV; varying vec2 vUv; uniform vec3 uLight, uColour; uniform float uDim; ${LIT}
          void main() {
            vec3 n = normalize(vN), c = uColour; ${extra}
            c = sunlit(c, dot(n, uLight)) + c * ${fill} + pow(1. - abs(dot(n, normalize(vV))), 3.) * vec3(.2, .24, .3);
            gl_FragColor = vec4(c * uDim, 1.);
          }`,
      });
    }

    function addPawns(moons, R, shared) {
      const p = [[0, 0], [0.36, 0], [0.36, 0.09], [0.29, 0.15], [0.21, 0.21], [0.14, 0.42], [0.115, 0.6], [0.23, 0.63], [0.23, 0.68], [0.1, 0.71]];
      for (let a = -0.9; a <= 1.571; a += 0.25) p.push([Math.cos(a) * 0.19, 0.87 + Math.sin(a) * 0.19]);
      p.push([0, 1.06]);
      const g = new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y - 0.5)), 28);
      ['#efe7d2', '#26352f'].forEach((hex, i) => {
        const pawn = new THREE.Mesh(g, solid(shared, hex, '.15'));
        pawn.scale.setScalar(0.95);
        pawn.position.set((i ? -1 : 1) * R * 1.6, i ? -0.2 : 0.2, 0);
        pawn.rotation.z = i ? -0.35 : 0.3;
        moons.add(pawn);
      });
    }

    function addLetter(moons, R, shared) {
      const letter = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.76, 0.06), solid(shared, '#f3ead9', '.45', `
        float y = 1. - vUv.y, x = abs(vUv.x - .5);
        float flap = abs(y - (.58 - x * 1.16)), fold = abs(y - (.5 + x * 1.0));
        c *= 1. - .55 * (1. - smoothstep(.012, .035, flap)) - .22 * (1. - smoothstep(.008, .028, fold)) * step(.58 - x * 1.16, y);
        c = mix(c, vec3(1., .5, .2), 1. - smoothstep(.055, .07, length(vec2(x * 1.5, y - .56))));`));
      letter.position.set(R * 1.6, 0.2, 0);
      moons.add(letter);
      moons.userData.letter = letter; // turned to face us every frame
    }

    function addFrame(axis, R, shared) {
      const g = new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(R * 0.965, 3));
      axis.add(new THREE.LineSegments(g, shader({
        transparent: true, depthWrite: false, uniforms: { ...shared },
        vertexShader: `varying float vF; void main() { vec4 w = modelMatrix * vec4(position, 1.); vF = dot(normalize(mat3(modelMatrix) * position), normalize(cameraPosition - w.xyz)); gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: 'varying float vF; uniform float uDim; void main() { gl_FragColor = vec4(vec3(.55, .95, .86) * uDim, mix(.12, .62, smoothstep(-.3, .5, vF))); }',
      })));
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(R * 0.62, 32, 20), shader({
        ...glow, uniforms: { ...shared },
        vertexShader: 'varying float vF; void main() { vec4 v = modelViewMatrix * vec4(position, 1.); vF = dot(normalize(normalMatrix * normal), normalize(-v.xyz)); gl_Position = projectionMatrix * v; }',
        fragmentShader: 'varying float vF; uniform float uDim; void main() { float k = max(vF, 0.); gl_FragColor = vec4((vec3(1., .56, .26) * pow(k, 3.) * .55 + vec3(1., .86, .62) * pow(k, 26.)) * uDim, 1.); }',
      }));
      axis.add(lamp);
    }

    /* ---------- between the worlds ---------- */

    // Three orbits on one plane, each planet dragging a bright arc behind it.
    function makeOrbits() {
      const angles = { value: Array(9).fill(-99) }, sizes = { value: Array(9).fill(0) };
      const m = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), shader({
        ...glow, side: THREE.DoubleSide, extensions: { derivatives: true },
        uniforms: { uAngles: angles, uSizes: sizes, uOrbits: { value: ORBITS }, uShow: { value: 0 } },
        vertexShader: 'varying vec2 vP; void main() { vP = vec2(position.x, -position.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `varying vec2 vP; uniform float uAngles[9], uSizes[9], uOrbits[3], uShow;
          void main() {
            float r = length(vP), a = atan(vP.x, vP.y), w = fwidth(r);
            vec3 c = vec3(1., .55, .32) * exp(-r * .19) * .10 * smoothstep(30., 18., r);
            for (int i = 0; i < 3; i++) {
              float d = abs(r - uOrbits[i]), trail = 0., clear = 1.;
              for (int j = 0; j < 3; j++) {
                float to = uAngles[i * 3 + j];
                if (to < -50.) continue;
                trail = max(trail, exp(-mod(to - a, 6.28319) * 1.5));
                clear *= smoothstep(1.2, 1.7, length(vP - vec2(sin(to), cos(to)) * uOrbits[i]) / uSizes[i * 3 + j]);
              }
              float line = 1. - smoothstep(w * .4, w * 1.5, d);
              c += line * clear * mix(vec3(.10, .13, .23), vec3(.85, .82, .95), trail * trail);
              c += exp(-d * 4.5) * clear * trail * vec3(.20, .17, .30) * .5;
            }
            gl_FragColor = vec4(c * uShow, 1.);
          }`,
      }));
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 0;
      scene.add(m);
      return { angles: angles.value, sizes: sizes.value, show: m.material.uniforms.uShow };
    }

    function makeBelt() {
      const n = 340, belt = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), shader({
        uniforms: { uShow: { value: 0 } },
        vertexShader: `varying vec3 vN, vW, vV;
          void main() {
            mat4 m = modelMatrix * instanceMatrix; vec4 w = m * vec4(position, 1.);
            vN = mat3(m) * normal; vW = w.xyz; vV = cameraPosition - w.xyz;
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: `varying vec3 vN, vW, vV; uniform float uShow; ${LIT}
          void main() {
            vec3 L = normalize(normalize(-vW) + normalize(vV) * .5);
            gl_FragColor = vec4(sunlit(vec3(.42, .36, .34), dot(normalize(vN), L)) * uShow, 1.);
          }`,
      }), n);
      const o = new THREE.Object3D();
      for (let i = 0; i < n; i++) {
        const a = Math.random() * TAU, r = 18.1 + (Math.random() + Math.random() - 1) * 1.1;
        o.position.set(Math.sin(a) * r, (Math.random() - 0.5) * 0.7, Math.cos(a) * r);
        o.rotation.set(Math.random() * 6, Math.random() * 6, 0);
        o.scale.setScalar(0.03 + Math.pow(Math.random(), 4) * 0.17);
        o.scale.y *= 0.6 + Math.random() * 0.4;
        o.updateMatrix();
        belt.setMatrixAt(i, o.matrix);
      }
      belt.frustumCulled = false;
      scene.add(belt);
      return belt;
    }

    /* ---------- build, one piece per frame so the page stays responsive ---------- */

    const uRatio = { value: 1 };
    const breath = () => new Promise((r) => setTimeout(r));
    makeSky(); await breath();
    makeStars();
    const sun = makeSun(), orbits = makeOrbits(), belt = makeBelt(), streaks = makeStreaks();
    const worlds = [];
    for (const link of document.querySelectorAll('[data-world]')) {
      worlds.push(makeWorld(link, worlds.length));
      await breath();
    }
    const slots = [0, 0, 0];
    worlds.forEach((w) => { w.slot = w.look.orbit * 3 + slots[w.look.orbit]++; orbits.sizes[w.slot] = w.look.radius; });

    /* ---------- camera ---------- */

    // The view is fitted to the window: the disc of orbits is rolled so its outline has the same
    // proportions as the free space (nearly level on a laptop, steep on a phone), then the camera
    // backs off until the outer orbit just fits.
    const fit = { dist: 60, roll: 0.2, el: 0.42, low: 0.2, ox: 0, oy: 0, area: [0, 0, 1, 1], at: -1 };
    let W = 0, H = 0, focal = 1, ratio = 1, boost = 1, fixedBoxes = [];

    function outline(dist, el, roll) {
      const R = ORBITS[2] + 2.1 * boost + 0.3, s = Math.sin(el), c = Math.cos(el), b = [1e9, 1e9, -1e9, -1e9];
      for (let i = 0; i < 40; i++) {
        const t = i / 40 * TAU, x = R * Math.sin(t), y = -R * Math.cos(t) * s, depth = dist - R * Math.cos(t) * c;
        const sx = (x * Math.cos(roll) + y * Math.sin(roll)) / depth * focal;
        const sy = (x * Math.sin(roll) - y * Math.cos(roll)) / depth * focal;
        b[0] = Math.min(b[0], sx); b[1] = Math.min(b[1], sy); b[2] = Math.max(b[2], sx); b[3] = Math.max(b[3], sy);
      }
      return b;
    }

    function resize() {
      W = innerWidth; H = innerHeight;
      const cap = Math.min(devicePixelRatio || 1, 2, Math.sqrt(3.4e6 / (W * H)));
      uRatio.value = ratio * cap;
      renderer.setPixelRatio(ratio * cap);
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
      focal = H / 2 / Math.tan(FOV * Math.PI / 360);

      const p = panel.getBoundingClientRect(), wide = W > H, low = wide && H <= 520;
      const area = low ? [p.right, 8, W - 8, H - 8] : wide ? [W * 0.03, 24, W * 0.97, H * 0.95] : [4, 78, W - 4, p.top - 34];
      const aw = area[2] - area[0], ah = area[3] - area[1];
      fit.el = wide ? 0.4 : 0.62;
      fit.low = wide ? 0.18 : 0.4; // seen any flatter, the planets hide one another
      boost = clamp(1.55 - Math.min(aw, ah) / 1400, 1, 1.35); // fuller planets on small screens
      let best = 1e9;
      for (let roll = 0.16; roll < 1.3; roll += 0.02) {
        const b = outline(70, fit.el, roll), miss = Math.abs(Math.log((b[2] - b[0]) / (b[3] - b[1]) / (aw / ah)));
        if (miss < best) { best = miss; fit.roll = roll; }
      }
      fit.area = area;
      fit.at = -1;
      fixedBoxes = [p, home.getBoundingClientRect(), hint.getBoundingClientRect()].map((r) => [r.left - 6, r.top - 6, r.right + 6, r.bottom + 6]);
      worlds.forEach(measure);
      wake();
    }

    // Distance and offset that put the whole system inside fit.area, seen from this height.
    function backOff(el) {
      const [left, top, right, bottom] = fit.area;
      let near = 26, far = 400;
      for (let i = 0; i < 18; i++) {
        const mid = (near + far) / 2, b = outline(mid, el, fit.roll);
        if (b[2] - b[0] > right - left || b[3] - b[1] > bottom - top) near = mid; else far = mid;
      }
      const b = outline(far, el, fit.roll);
      fit.dist = far;
      fit.ox = (left + right) / 2 - W / 2 - (b[0] + b[2]) / 2;
      fit.oy = (top + bottom) / 2 - H / 2 - (b[1] + b[3]) / 2;
      fit.at = el;
    }

    function measure(w) { w.w = w.tag.offsetWidth; w.h = w.tag.offsetHeight; }

    const view = { az: 0, lean: 0, zoom: 1, zoomGoal: 1, look: new THREE.Vector3(), lookGoal: new THREE.Vector3(), spin: 0, tip: 0, near: 0 };
    let clock = 0, calm = 1, arrived = reduced ? 1 : 0;
    let active = null, turnTo = null, sunHot = false, flight = null, leaving = null, dragging = false;

    /* ---------- choosing a world ---------- */

    function setActive(w, fromList) {
      if (flight || (active === w && !fromList)) return;
      if (active) { active.tag.classList.remove('on'); active.link.classList.remove('on'); measure(active); }
      active = w;
      turnTo = null;
      if (w) {
        w.tag.classList.add('on'); w.link.classList.add('on'); measure(w);
        if (fromList && !reduced) turnTo = w;
        prefetch(w.href);
      }
      root.classList.toggle('aiming', !!w);
      wake();
    }

    function setSun(on) {
      if (sunHot === on || flight) return;
      sunHot = on;
      if (on) prefetch(sunLink.href);
      wake();
    }

    const fetched = new Set();
    function prefetch(href) {
      if (fetched.has(href)) return;
      fetched.add(href);
      const l = document.createElement('link');
      l.rel = 'prefetch'; l.href = href;
      document.head.appendChild(l);
    }

    function land(href, body, radius) {
      if (flight || leaving) return;
      if (reduced) { location.href = href; return; }
      hint.classList.add('done');
      root.classList.add('leaving');
      const blocked = body !== sun.core && camera.position.dot(body.position) < 0; // on the far side: go over the sun, not through it
      flight = { t: 0, href, body, radius, over: blocked ? 14 : 0, ahead: worlds.filter((w) => w.group !== body && w.depth < flightDepth(body)), from: camera.position.clone(), turn: camera.quaternion.clone(), ox: camera.view ? camera.view.offsetX : 0, oy: camera.view ? camera.view.offsetY : 0 };
      setTimeout(() => { location.href = href; }, FLIGHT * 1000 + 60);
    }
    const flightDepth = (body) => (worlds.find((w) => w.group === body) || sun).depth;
    const landOn = (w) => { setActive(w); land(w.href, w.group, w.look.radius); };
    const landOnSun = () => { setActive(null); sunHot = true; land(sunLink.href, sun.core, SUN_R); };

    const native = (e) => e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey; // leave "open in new tab" alone
    worlds.forEach((w) => {
      w.link.addEventListener('click', (e) => { if (!native(e)) { e.preventDefault(); landOn(w); } });
      w.link.addEventListener('focus', () => { if (w.link.matches(':focus-visible')) setActive(w, true); });
      w.link.addEventListener('blur', () => { if (active === w) setActive(null); });
      w.link.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') setActive(w, true); });
      w.link.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && active === w && !w.link.matches(':focus-visible')) setActive(null); });
    });
    sunLink.addEventListener('click', (e) => { if (!native(e)) { e.preventDefault(); landOnSun(); } });
    sunLink.addEventListener('focus', () => setSun(true));
    sunLink.addEventListener('blur', () => setSun(false));

    // Going home: back away until only the point of light is left, which is where the portal starts.
    home.addEventListener('click', (e) => {
      if (native(e) || reduced || flight) return;
      e.preventDefault();
      if (leaving) return;
      setActive(null);
      leaving = { t: 0 };
      root.classList.add('leaving');
      setTimeout(() => { location.href = home.href; }, 620);
    });

    /* ---------- pointer, touch, wheel ---------- */

    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), disc = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), spot = new THREE.Vector3();
    const pointers = new Map();
    let moved = 0, downAt = 0, pinch = 0, pinched = false;

    function hit(x, y, slack) {
      let found = null, best = 1e9;
      for (const w of worlds) {
        const inDisc = Math.hypot(x - w.x, y - w.y) < Math.max(w.px * 1.12, slack);
        const inTag = w.shown && x > w.tx && x < w.tx + w.w && y > w.ty && y < w.ty + w.h;
        if ((inDisc || inTag) && w.depth < best) { best = w.depth; found = w; }
      }
      if (Math.hypot(x - sun.x, y - sun.y) < Math.max(sun.px, slack) && sun.depth < best) return 'sun';
      return found;
    }

    function zoomBy(k, x, y) {
      const goal = clamp(view.zoomGoal * k, 0.3, 1.2);
      ndc.set(x / W * 2 - 1, 1 - y / H * 2);
      ray.setFromCamera(ndc, camera);
      if (ray.ray.intersectPlane(disc, spot)) { // towards whatever is under the pointer
        spot.clampLength(0, ORBITS[2]);
        view.lookGoal.sub(spot).multiplyScalar(goal / view.zoomGoal).add(spot);
      }
      view.zoomGoal = goal;
      view.lookGoal.y = 0;
      view.lookGoal.clampLength(0, 26 * clamp(1 - goal, 0, 1));
      hint.classList.add('done');
      wake();
    }

    function hover(e) {
      if (e.pointerType !== 'mouse' || flight || leaving) return;
      const h = hit(e.clientX, e.clientY, 14);
      setActive(h && h !== 'sun' ? h : null);
      setSun(h === 'sun');
      canvas.classList.toggle('over', !!h);
    }

    const spread = () => { const [a, b] = [...pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) { moved = 0; downAt = performance.now(); pinched = false; } else if (pointers.size === 2) { pinch = spread(); pinched = true; }
      dragging = true;
      view.spin = view.tip = 0;
      turnTo = null;
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = pointers.get(e.pointerId);
      if (!p) { hover(e); return; }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (flight) return;
      if (pointers.size === 2) {
        const now = spread(), [a, b] = [...pointers.values()];
        zoomBy(pinch / Math.max(now, 1), (a.x + b.x) / 2, (a.y + b.y) / 2);
        pinch = now;
        return;
      }
      if (pointers.size > 2) return;
      moved += Math.hypot(dx, dy);
      if (moved < 5) return;
      canvas.classList.add('dragging');
      hint.classList.add('done');
      // along the rolled horizon, so the disc follows the finger at any tilt
      const c = Math.cos(fit.roll), s = Math.sin(fit.roll), k = 2.6 / Math.min(W, H) * Math.sqrt(view.zoom);
      view.spin = -(dx * c + dy * s) * k;
      view.tip = (dy * c - dx * s) * k * 0.5;
      view.az += view.spin;
      view.lean += view.tip;
      wake();
    });
    const release = (e) => {
      if (!pointers.delete(e.pointerId)) return;
      if (pointers.size) return;
      dragging = false;
      canvas.classList.remove('dragging');
      const tap = e.type === 'pointerup' && !pinched && moved < (e.pointerType === 'mouse' ? 5 : 12) && performance.now() - downAt < 600;
      if (!tap) return;
      const h = hit(e.clientX, e.clientY, e.pointerType === 'mouse' ? 14 : 26);
      if (h === 'sun') landOnSun(); else if (h) landOn(h);
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', (e) => { if (!pointers.size && e.pointerType === 'mouse') { setActive(null); setSun(false); } });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (!flight) zoomBy(Math.exp(clamp(e.deltaY * (e.deltaMode ? 24 : 1), -120, 120) * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX, e.clientY);
    }, { passive: false });

    /* ---------- one frame ---------- */

    const v = new THREE.Vector3(), toCam = new THREE.Vector3(), look = new THREE.Vector3(), eye = new THREE.Object3D();

    function moveCamera(dt) {
      const come = 1 - Math.pow(1 - arrived, 4); // fast, then settling
      if (!dragging && !reduced) {
        view.spin *= Math.exp(-3.5 * dt); view.tip *= Math.exp(-3.5 * dt);
        if (Math.abs(view.spin) > 1e-5) view.az += view.spin;
        if (Math.abs(view.tip) > 1e-5) view.lean += view.tip;
        view.az += 0.028 * dt * calm;
      }
      if (turnTo) view.az += turn(view.az, turnTo.angle - 0.55) * follow(3, dt);
      view.lean = clamp(view.lean, fit.low - fit.el, 1.3 - fit.el);
      if (Math.abs(fit.el + view.lean - fit.at) > 0.001) backOff(fit.el + view.lean);
      view.zoom += (view.zoomGoal - view.zoom) * follow(9, dt);
      view.look.lerp(view.lookGoal, follow(9, dt));
      view.near += ((turnTo ? 1 : 0) - view.near) * follow(3.2, dt);

      const away = 1 + 7 * (1 - come), az = view.az - 1.5 * (1 - come), el = mix(1.15, fit.el + view.lean, come);
      const dist = fit.dist * view.zoom * away * (1 - 0.2 * view.near);
      look.copy(view.look);
      if (turnTo) look.addScaledVector(turnTo.home, (0.62 - 4.4 / turnTo.orbit) * view.near);
      camera.position.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).multiplyScalar(dist).add(look);
      camera.up.set(0, 1, 0);
      camera.lookAt(look);
      camera.rotateZ(fit.roll * come);
      camera.fov = FOV;
      camera.setViewOffset(W, H, -fit.ox * come, -fit.oy * come, W, H);
    }

    function flyCamera(dt) {
      flight.t = Math.min(flight.t + dt / FLIGHT, 1);
      const t = flight.t, e = Math.pow(t, 1.6);
      flight.body.getWorldPosition(v);
      toCam.copy(flight.from).sub(v);
      const far = toCam.length(), near = flight.radius * 1.12;
      camera.position.copy(v).addScaledVector(toCam, Math.pow(near / far, e)); // the planet grows at a steady rate
      camera.position.y += flight.over * 4 * e * (1 - e);
      eye.position.copy(camera.position); eye.up.set(0, 1, 0);
      eye.lookAt(v); eye.rotateY(Math.PI); eye.rotateZ(fit.roll);
      camera.quaternion.copy(flight.turn).slerp(eye.quaternion, smooth(0, 0.6, t));
      camera.fov = mix(FOV, 66, t * t * t);
      const back = 1 - smooth(0, 0.6, t);
      camera.setViewOffset(W, H, flight.ox * back, flight.oy * back, W, H);
      veil.style.opacity = smooth(0.8, 1, t);
    }

    function project(o, position, radius) {
      v.copy(position).applyMatrix4(camera.matrixWorldInverse);
      o.depth = -v.z;
      v.applyMatrix4(camera.projectionMatrix);
      o.x = (v.x * 0.5 + 0.5) * W;
      o.y = (0.5 - v.y * 0.5) * H;
      o.px = radius * H / 2 / Math.tan(camera.fov * Math.PI / 360) / Math.max(o.depth, 0.1);
    }

    const touches = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

    // Where a name would go: 0 below its planet, 1 above, 2 right, 3 left. Null if that is not free.
    function spotFor(w, side, taken, strict) {
      const on = w === active, bare = on ? w.px * 1.12 + 14 : w.px + 7;
      const flat = Math.sin(fit.el + view.lean), c = Math.cos(fit.roll), s = Math.sin(fit.roll);
      const reach = side < 2 ? Math.hypot(s, c * flat) : Math.hypot(c, s * flat); // clear of its rings or moons
      const gap = Math.max(bare, w.px * w.reach * reach + 7);
      let x = w.x + [0, 0, gap + w.w / 2, -gap - w.w / 2][side], y = w.y + [gap + w.h / 2, -gap - w.h / 2, 0, 0][side];
      if (on || side < 2) x = clamp(x, w.w / 2 + 10, W - w.w / 2 - 10);
      if (on) y = clamp(y, w.h / 2 + 10, H - w.h / 2 - 10);
      const box = [x - w.w / 2 - 4, y - w.h / 2 - 3, x + w.w / 2 + 4, y + w.h / 2 + 3];
      const covers = (o, px) => Math.hypot(clamp(o.x, box[0], box[2]) - o.x, clamp(o.y, box[1], box[3]) - o.y) < px;
      const clash = box[0] < 0 || box[2] > W || box[1] < 0 || box[3] > H || taken.some((t) => touches(t, box))
        || (on && covers(w, bare - 6)) || (strict && [...worlds, sun].some((o) => o !== w && covers(o, o.px)));
      return clash ? null : { side, box, ox: x - w.x, oy: y - w.y };
    }

    // A name that has nowhere to go is left out rather than printed over something else.
    function placeLabels(dt) {
      const taken = fixedBoxes.slice(), visible = arrived > 0.62 && !leaving;
      const order = worlds.slice().sort((a, b) => (b === active) - (a === active) || a.depth - b.depth);
      for (const w of order) {
        const on = w === active;
        const behind = (o) => o !== w && o.depth < w.depth && Math.hypot(o.x - w.x, o.y - w.y) < o.px * 0.9;
        const hidden = w.x < 0 || w.x > W || w.y < 0 || w.y > H || worlds.some(behind) || behind(sun);
        let spot = null;
        if (flight && on) spot = { side: w.side, box: [0, 0, 0, 0], ox: W / 2 - w.x, oy: H * 0.8 - w.y }; // stays in sight on the way down
        else if (on || !hidden) {
          const find = (sides, strict) => { for (const i of sides) { const f = spotFor(w, i, taken, strict); if (f) return f; } return null; };
          spot = spotFor(w, w.side, taken, true);
          const better = spot && find([0, 1, 2].slice(0, w.side), true);
          w.wait = better ? w.wait + dt : 0; // come back to a better side, but not the instant it clears
          if (!spot || w.wait > 0.8) spot = better || find([0, 1, 2, 3], true);
          if (!spot && on) spot = find([0, 1, 2, 3], false) || { side: 0, box: [0, 0, 0, 0], ox: clamp(w.x, w.w / 2 + 10, W - w.w / 2 - 10) - w.x, oy: Math.min(w.px + 30, H - 40 - w.y) };
        }
        const k = w.shown ? follow(flight ? 5 : 10, dt) : 1;
        w.shown = visible && !!spot && (!flight || on);
        if (spot) {
          w.side = spot.side;
          w.ox += (spot.ox - w.ox) * k; w.oy += (spot.oy - w.oy) * k;
          if (visible) taken.push(spot.box);
        }
        w.tx = w.x + w.ox - w.w / 2; w.ty = w.y + w.oy - w.h / 2;
        w.tag.style.transform = `translate(${w.tx.toFixed(1)}px, ${w.ty.toFixed(1)}px)`;
        w.tag.style.opacity = w.shown ? (active && !on ? 0.45 : 1) : 0;
      }
    }

    function frame(dt) {
      calm += ((active || flight ? 0.04 : 1) - calm) * follow(6, dt); // hold still while someone is aiming
      const flow = reduced ? 0 : dt * calm;
      clock += flow;
      uTime.value = clock;
      if (arrived < 1 && !leaving) arrived = Math.min(1, arrived + dt / ARRIVAL);
      if (leaving) { leaving.t = Math.min(1, leaving.t + dt / 0.6); arrived = 1 - 0.75 * Math.pow(leaving.t, 1.6); }

      worlds.forEach((w) => {
        w.angle += w.speed * flow;
        orbits.angles[w.slot] = w.angle;
        (w.home = w.home || new THREE.Vector3()).set(Math.sin(w.angle) * w.orbit, 0, Math.cos(w.angle) * w.orbit);
      });

      if (flight) flyCamera(dt); else moveCamera(dt);
      camera.updateMatrixWorld();

      worlds.forEach((w) => {
        const on = w === active;
        w.lift += ((on && !flight ? 1 : 0) - w.lift) * follow(7, dt);
        w.dim += ((active && !on ? 0.42 : 1) - w.dim) * follow(6, dt);
        const grown = smooth(0.12 + w.look.orbit * 0.1 + w.order * 0.02, 0.5 + w.look.orbit * 0.12 + w.order * 0.02, arrived);
        const aside = flight && flight.ahead.includes(w) ? 1 - smooth(0.05, 0.4, flight.t) : 1; // out of the way
        toCam.copy(camera.position).sub(w.home);
        // coming straight at the camera makes it larger without sliding out from under the pointer
        w.group.position.copy(w.home).addScaledVector(toCam, 0.2 * w.lift);
        w.group.scale.setScalar(Math.max(grown * aside, 0.001) * (1 + 0.12 * w.lift) * boost);
        w.body.rotation.y += w.look.spin * flow * 2;
        w.moons.rotation.y += 0.28 * flow;
        if (w.moons.userData.letter) {
          w.moons.userData.letter.quaternion.copy(w.axis.quaternion).multiply(w.moons.quaternion).invert().multiply(camera.quaternion);
          w.moons.userData.letter.rotateZ(Math.sin(clock * 0.5) * 0.12 + 0.12);
        }
        // Sunlight, bent a little towards the viewer so the near planets are not black.
        w.shared.uLight.value.copy(w.home).multiplyScalar(-1).normalize().addScaledVector(toCam.normalize(), 0.95).add(UP).normalize();
        w.shared.uDim.value = w.dim;
        project(w, w.group.position, w.look.radius * w.group.scale.x);
      });

      sun.uKey.value += ((sunHot ? 1 : 0) - sun.uKey.value) * follow(3, dt);
      sun.uLift.value += ((sunHot ? 1 : 0) - sun.uLift.value) * follow(6, dt);
      sun.core.rotation.y = clock * 0.04;
      sun.flare.quaternion.copy(camera.quaternion);
      project(sun, ORIGIN, SUN_R);
      sunLink.style.width = sunLink.style.height = `${(sun.px * 2).toFixed(1)}px`;
      sunLink.style.transform = `translate(${(sun.x - sun.px).toFixed(1)}px, ${(sun.y - sun.px).toFixed(1)}px)`;

      belt.rotation.y = clock * 0.011;
      belt.material.uniforms.uShow.value = orbits.show.value = smooth(0.35, 0.9, arrived);

      const rush = flight ? smooth(0.1, 0.8, flight.t) * 0.7 : leaving ? leaving.t * 0.5 : Math.pow(1 - arrived, 2.2);
      streaks.visible = rush > 0.002;
      streaks.material.uniforms.uSpeed.value = rush;
      streaks.material.uniforms.uTravel.value += (leaving ? -1 : 1) * rush * 150 * dt;

      placeLabels(dt);
      if (active) {
        const s = active.px * 1.12 + 6;
        reticle.style.width = reticle.style.height = `${(s * 2).toFixed(1)}px`;
        reticle.style.transform = `translate(${(active.x - s).toFixed(1)}px, ${(active.y - s).toFixed(1)}px)`;
      }
      reticle.style.opacity = active && !flight ? 1 : 0;

      renderer.render(scene, camera);
    }

    const UP = new THREE.Vector3(0, 0.3, 0), ORIGIN = new THREE.Vector3();

    /* ---------- loop ---------- */

    let last = 0, queued = false, slow = 0, counted = 0;

    function tick(now) {
      queued = false;
      if (stopped) return;
      const gap = last ? (now - last) / 1000 : 0.016;
      last = now;
      frame(Math.min(gap, 0.05));
      // If this machine cannot keep up, draw fewer pixels rather than fewer frames.
      if (arrived === 1 && !flight && gap < 0.25) {
        slow += gap; counted++;
        if (counted === 50) {
          if (slow / counted > 0.023 && ratio > 0.55) { ratio *= 0.82; resize(); }
          slow = counted = 0;
        }
      }
      if (!reduced) wake();
    }

    function wake() {
      if (queued || stopped || document.hidden) return;
      queued = true;
      requestAnimationFrame(tick);
    }

    document.addEventListener('visibilitychange', () => { last = 0; slow = counted = 0; queued = false; wake(); });
    motion.addEventListener('change', () => { reduced = motion.matches; if (reduced) arrived = 1; last = 0; wake(); });
    addEventListener('resize', resize);
    addEventListener('pageshow', (e) => { // back button: undo the landing
      if (!e.persisted) return;
      flight = leaving = null;
      root.classList.remove('leaving');
      veil.style.opacity = 0;
      arrived = 1;
      sunHot = false;
      setActive(null);
      last = 0; queued = false;
      wake();
    });

    hint.textContent = touch ? 'Drag to turn, pinch to zoom, tap a world' : 'Drag to turn, scroll to zoom, click a world';
    hint.hidden = sunLink.hidden = false;
    resize();
    document.fonts.ready.then(resize);
    frame(0); // compiles every shader before anything is shown moving
    root.classList.add('ready');
  }
})();
