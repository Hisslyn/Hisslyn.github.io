// What each world looks like. The surfaces are GLSL that nexus.js runs once per
// planet at start-up, into a colour map and a relief map, so they stay sharp and
// flicker-free at any distance and cost almost nothing per frame.
//
// Each surface defines:
//   float relief(vec3 p)          height at a point on the unit sphere
//   vec4  skin(vec3 p, float h)   colour, and in alpha how much it glows (or, for Merch, whether the panel exists)
// and may read uData, a small texture made by its data() function.
(() => {
  const COMMON = `
    precision highp float;
    varying vec2 vUv;
    uniform float uPass;
    uniform sampler2D uData;
    const float PI = 3.14159265359;

    float hash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
    float noise(vec3 x) {
      vec3 i = floor(x), f = fract(x);
      f = f * f * f * (f * (f * 6. - 15.) + 10.);
      return mix(
        mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
        mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
    }
    float fbm(vec3 p) {
      float s = 0., a = .5;
      for (int i = 0; i < 6; i++) { s += a * noise(p); p = p * 2.02 + vec3(17.1, 9.2, 5.7); a *= .5; }
      return s;
    }
    float lon(vec3 p) { return fract(atan(p.z, -p.x) / (2. * PI)); }  // 0..1, matches the mesh's own u
    float lat(vec3 p) { return .5 + asin(clamp(p.y, -1., 1.)) / PI; } // 0 south, 1 north
  `;

  const MAIN = `
    void main() {
      float phi = vUv.x * 2. * PI, th = (1. - vUv.y) * PI;
      vec3 p = vec3(-cos(phi) * sin(th), cos(th), sin(phi) * sin(th));
      float h = relief(p);
      if (uPass < .5) { gl_FragColor = skin(p, h); return; }
      vec3 east = vec3(sin(phi), 0., cos(phi)), north = cross(p, east);
      float e = .004;
      vec2 slope = vec2(relief(normalize(p + east * e)) - h, relief(normalize(p + north * e)) - h) / e;
      gl_FragColor = vec4(.5 + .5 * clamp(slope * .1, -1., 1.), h, 1.);
    }
  `;

  // Yearly mean temperature in Yerevan, 1950 to 2025, from the Yerevan_Temperature project.
  const YEREVAN = [9.3, 10, 10.3, 9.5, 10.2, 11, 8.2, 9.8, 10.5, 9.5, 10.4, 10.4, 10.4, 9.7, 8.8, 9, 11.4, 8.6, 9.8,
    9.1, 10.5, 9.6, 8.8, 9.1, 9, 9.4, 8.9, 9.1, 9.7, 11, 10, 10.5, 8.4, 9.4, 9.4, 9.3, 10.2, 9.9, 9.3, 10.4, 10.2,
    9.9, 7.7, 8.6, 10, 10.3, 10.6, 9.6, 11.1, 11.1, 11, 11.5, 10.3, 10.1, 10, 10.4, 11.1, 10.2, 10.5, 10.2, 12.3,
    10.1, 11.1, 10.8, 11.5, 11.4, 10.7, 11, 12.7, 11.6, 11, 11.5, 11.4, 12, 11.9, 11.9];

  const dataTexture = (values, type) => {
    const t = new THREE.DataTexture(values, values.length / 4, 1, THREE.RGBAFormat, type);
    t.needsUpdate = true;
    return t;
  };

  const WORLDS = {
    // A gas giant whose bands are real data: north pole 1950, south pole 2025.
    projects: {
      radius: 2.6, orbit: 1, angle: 50, tilt: 0.3, spin: 0.05, air: '#9fc4ff', bump: 0.05,
      data() {
        const a = new Uint8Array(YEREVAN.length * 4);
        YEREVAN.forEach((t, i) => a.fill(Math.round((t - 7.7) / 5 * 255), i * 4, i * 4 + 4));
        return dataTexture(a, THREE.UnsignedByteType);
      },
      glsl: `
        vec3 swirl(vec3 p, vec3 c, float size, float turn) {
          c = normalize(c);
          float a = turn * exp(-dot(p - c, p - c) / (size * size));
          return p * cos(a) + cross(c, p) * sin(a) + c * dot(c, p) * (1. - cos(a));
        }
        float flow(vec3 p) {
          p = swirl(p, vec3(-.5, -.42, .75), .26, 3.6);
          p = swirl(p, vec3(.8, .3, .4), .17, -3.2);
          p = swirl(p, vec3(.1, -.62, -.8), .15, 3.);
          p = swirl(p, vec3(-.7, .45, -.5), .2, 3.);
          float n = fbm(vec3(p.x * 2.2, p.y * 7., p.z * 2.2)) - .5;
          float m = fbm(vec3(p.x * 6., p.y * 22., p.z * 6.) + n * 3.) - .5;
          return p.y + n * .1 + m * .035;
        }
        float year(vec3 p) { return clamp(.5 - .5 * flow(p) * 1.02, 0., .9999) * 76.; }
        vec3 heat(float t) {
          vec3 c = mix(vec3(.05, .15, .38), vec3(.16, .43, .76), smoothstep(.05, .32, t));
          c = mix(c, vec3(.90, .92, .90), smoothstep(.3, .52, t));
          c = mix(c, vec3(.93, .47, .30), smoothstep(.52, .72, t));
          return mix(c, vec3(.58, .08, .13), smoothstep(.72, .92, t));
        }
        float relief(vec3 p) { return fbm(vec3(p.x * 5., p.y * 24., p.z * 5.)) * .4; }
        vec4 skin(vec3 p, float h) {
          float y = year(p), i = floor(y), f = y - i;
          float a = texture2D(uData, vec2((i + .5) / 76., .5)).r;
          float b = texture2D(uData, vec2((min(i + 1., 75.) + .5) / 76., .5)).r;
          vec3 c = heat(mix(a, b, smoothstep(.7, 1., f)));
          return vec4(c * (.72 + h * 1.1), 0.);
        }`,
    },

    // Amber and quiet, so the rings do the talking: one for each year since 2015.
    cv: {
      radius: 1.5, orbit: 0, angle: 269, tilt: -0.42, spin: 0.08, air: '#ffd9a0', bump: 0.16, rings: 12,
      glsl: `
        float relief(vec3 p) { return fbm(vec3(p.x * 3., p.y * 14., p.z * 3.)); }
        vec4 skin(vec3 p, float h) {
          float n = fbm(vec3(p.x * 1.6, p.y * 9. + fbm(p * 3.) * 1.4, p.z * 1.6));
          vec3 c = mix(vec3(.40, .21, .10), vec3(.85, .56, .27), smoothstep(.3, .56, n));
          c = mix(c, vec3(.99, .88, .66), smoothstep(.52, .74, n));
          return vec4(c * (.75 + h * .5), 0.);
        }`,
    },

    // Two kinds of marble. Two pawns keep it company.
    chess: {
      radius: 1.75, orbit: 0, angle: 114, tilt: 0.34, spin: 0.1, air: '#dfe8dc', bump: 0.5, gloss: 0.5, moons: 'pawns',
      glsl: `
        vec3 board(vec3 p) { // dark or light, distance to the edge of the square, square id
          float u = lon(p) * 16., v = lat(p) * 8.;
          float ex = (.5 - abs(fract(u) - .5)) * max(cos((lat(p) - .5) * PI), .02), ey = .5 - abs(fract(v) - .5);
          return vec3(mod(floor(u) + floor(v), 2.), min(ex, ey), floor(u) + floor(v) * 16.);
        }
        float relief(vec3 p) {
          vec3 b = board(p);
          float chips = smoothstep(.62, .72, fbm(p * 9.));
          return smoothstep(.0, .07, b.y) * .22 + hash(vec3(b.z, 3., 1.)) * .05 - chips * .12;
        }
        vec4 skin(vec3 p, float h) {
          vec3 b = board(p);
          float q = fbm(p * 4. + b.z);
          float vein = pow(1. - abs(2. * fbm(p * 3.4 + q * 2. + b.z * .7) - 1.), 14.);
          vec3 light = mix(vec3(.93, .89, .79), vec3(.66, .60, .50), vein * .8 + q * .22);
          vec3 dark = mix(vec3(.055, .085, .075), vec3(.36, .48, .42), vein * .6);
          vec3 c = mix(light, dark, b.x) * (.82 + .3 * q);
          return vec4(c * mix(.3, 1., smoothstep(0., .035, b.y)), 0.);
        }`,
    },

    // Lit cities on every coast, and a transmitter calling out. A letter goes round it.
    contact: {
      radius: 1.6, orbit: 1, angle: 9, tilt: 0.2, spin: 0.09, air: '#a58bff', emit: '#ffd9b8', bump: 0.3, gloss: 0.6, pulse: 1, moons: 'letter',
      glsl: `
        float land(vec3 p) { return fbm(p * 1.9 + 4.) + .12 * fbm(p * 7.); }
        float relief(vec3 p) { return max(land(p) - .56, 0.) * 2. + fbm(p * 14.) * .06; }
        vec4 skin(vec3 p, float h) {
          float l = land(p), shore = smoothstep(.55, .57, l);
          vec3 sea = mix(vec3(.05, .03, .20), vec3(.20, .13, .55), smoothstep(.36, .56, l));
          vec3 c = mix(sea, mix(vec3(.42, .30, .72), vec3(.70, .56, .92), smoothstep(.58, .74, l)), shore);
          float town = smoothstep(.5, .66, noise(p * 7. + 2.));
          float lamp = smoothstep(.72, .86, noise(p * 46.)) + smoothstep(.62, .8, noise(p * 90.)) * .6;
          return vec4(c, shore * town * lamp);
        }`,
    },

    // Hexagonal plates, like a TFT board, over something that is still on fire.
    riot: {
      radius: 2.05, orbit: 2, angle: 127, tilt: -0.2, spin: 0.06, air: '#ff7a52', emit: '#ff6a2a', bump: 0.55, gloss: 0.25,
      data() { // centres of the 162 cells: the corners of a subdivided icosahedron
        const seen = new Set(), out = new Float32Array(256 * 4), pos = new THREE.IcosahedronGeometry(1, 3).attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const c = [pos.getX(i), pos.getY(i), pos.getZ(i)], key = c.map((x) => Math.round(x * 1e3)).join();
          if (!seen.has(key)) { out.set(c, seen.size * 4); seen.add(key); }
        }
        return dataTexture(out, THREE.FloatType);
      },
      glsl: `
        vec2 cell(vec3 p) { // distance to the edge of the plate, plate id
          float a = -2., b = -2., id = 0.;
          for (int i = 0; i < 162; i++) {
            float d = dot(p, texture2D(uData, vec2((float(i) + .5) / 256., .5)).xyz);
            if (d > a) { b = a; a = d; id = float(i); } else if (d > b) b = d;
          }
          return vec2(acos(min(b, 1.)) - acos(min(a, 1.)), id);
        }
        float relief(vec3 p) {
          vec2 c = cell(p + (fbm(p * 9.) - .5) * .035);
          float lift = hash(vec3(c.y, 7., 2.));
          return smoothstep(.02, .1, c.x) * (.2 + lift * .25) + fbm(p * 11.) * .22;
        }
        vec4 skin(vec3 p, float h) {
          vec2 c = cell(p + (fbm(p * 9.) - .5) * .035);
          float lift = hash(vec3(c.y, 7., 2.)), plate = smoothstep(.02, .06, c.x);
          vec3 rock = mix(vec3(.13, .055, .065), vec3(.34, .09, .10), fbm(p * 6.));
          rock = mix(rock, vec3(.74, .15, .15), step(.72, lift) * .85);
          float hot = smoothstep(.3, .62, fbm(p * 2.6 + 9.));
          float seam = (1. - smoothstep(0., .075, c.x)) * (.25 + hot) + smoothstep(.12, 0., c.x) * hot * .5;
          return vec4(rock * plate * (.6 + h), seam);
        }`,
    },

    // A globe with its labels printed all the way round, in the three languages on the page.
    translation: {
      radius: 2.0, orbit: 1, angle: 306, tilt: 0.26, spin: 0, shear: 0.012, air: '#bfe0ff', bump: 0.14,
      data() {
        const c = document.createElement('canvas'), g = c.getContext('2d');
        c.width = 2048; c.height = 1024;
        g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = '#fff'; g.textBaseline = 'middle';
        g.font = '800 100px "Helvetica Neue", Arial, "Noto Sans", "Noto Sans Armenian", sans-serif';
        // north to south, one per 24 degree belt
        ['Спасибо', 'Hello', 'Բարև', 'Привет', 'Thank you'].forEach((word, i) => {
          const deg = 48 - i * 24, stretch = 1 / Math.cos(deg * Math.PI / 180);
          const w = (g.measureText(word).width + 90) * stretch, n = Math.max(2, Math.floor(c.width / w));
          for (let k = 0; k < n; k++) {
            g.save();
            g.translate((k + 0.5) * c.width / n, (90 - deg) / 180 * c.height);
            g.scale(stretch, 1);
            g.textAlign = 'center';
            g.fillText(word, 0, 6);
            g.restore();
          }
        });
        const t = new THREE.CanvasTexture(c);
        t.wrapS = THREE.RepeatWrapping; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
        return t;
      },
      glsl: `
        float ink(vec3 p) { return texture2D(uData, vec2(lon(p), lat(p))).r; }
        float relief(vec3 p) { return ink(p) * .12 + fbm(p * 20.) * .08; }
        vec4 skin(vec3 p, float h) {
          float deg = (lat(p) - .5) * 180., belt = (deg + 60.) / 24.;
          float flip = mod(floor(belt), 2.), cap = step(60., abs(deg));
          vec3 paper = vec3(.90, .93, .95), blue = vec3(.13, .34, .63);
          vec3 c = mix(mix(paper, blue, flip), mix(blue * .7, paper, flip), ink(p));
          float gap = (.5 - abs(fract(belt) - .5)) * 24.;
          c = mix(c, vec3(.07, .16, .34), (1. - smoothstep(.5, .9, gap)) * (1. - cap));
          float grid = min(.5 - abs(fract(lon(p) * 24.) - .5), .5 - abs(fract(deg / 10.) - .5));
          c = mix(c, mix(vec3(.62, .77, .90), vec3(.35, .53, .76), 1. - smoothstep(.03, .07, grid)), cap);
          return vec4(c * (.86 + fbm(p * 7.) * .28), 0.);
        }`,
    },

    // Not finished: panels go on from the south, and the frame still shows at the top.
    merch: {
      radius: 1.9, orbit: 2, angle: 348, tilt: 0.24, spin: 0.09, air: '#6fe3cf', bump: 0.5, gloss: 0.35, frame: true,
      glsl: `
        vec3 panel(vec3 p) { // distance to the edge, whether it is fitted yet, id
          float v = lat(p) * 14., row = floor(v);
          float n = max(3., floor(22. * cos(((row + .5) / 14. - .5) * PI)));
          float u = lon(p) * n + hash(vec3(row, 1., 1.)), col = mod(floor(u), n);
          float id = col + row * 40.;
          float ex = (.5 - abs(fract(u) - .5)) * cos((lat(p) - .5) * PI) * 22. / n, ey = .5 - abs(fract(v) - .5);
          return vec3(min(ex, ey), step(hash(vec3(id, 2., 5.)), 1. - smoothstep(6.2, 11.2, row)), id);
        }
        float relief(vec3 p) { vec3 c = panel(p); return smoothstep(.02, .1, c.x) * .2 + hash(vec3(c.z, 1., 9.)) * .08; }
        vec4 skin(vec3 p, float h) {
          vec3 c = panel(p);
          float r = hash(vec3(c.z, 4., 4.));
          vec3 k = mix(vec3(.07, .37, .36), vec3(.20, .62, .56), r);
          k = mix(k, vec3(.87, .93, .88), step(.86, r));
          k *= mix(.35, 1., smoothstep(.02, .06, c.x)) * (.8 + .4 * fbm(p * 12.));
          return vec4(k, c.y * step(.018, c.x));
        }`,
    },

    // A document, with nearly every line of it blacked out.
    anonymous: {
      radius: 1.6, orbit: 2, angle: 83, tilt: 0.16, spin: 0.07, air: '#5fd49a', emit: '#3ddc84', bump: 0.22,
      glsl: `
        vec4 line(vec3 p) { // along the bar, across the line, line number, random per bar
          float v = lat(p) * 13., row = floor(v), wide = cos(((row + .5) / 13. - .5) * PI);
          float n = max(2., floor((6. + 5. * hash(vec3(row, 8., 1.))) * wide));
          float u = lon(p) * n + hash(vec3(row, 5., 5.));
          return vec4(fract(u), fract(v), row, hash(vec3(mod(floor(u), n), row, 3.)));
        }
        float bar(vec3 p) {
          vec4 l = line(p);
          float across = smoothstep(.1, .13, l.y) * smoothstep(.9, .87, l.y), end = .985 - .5 * fract(l.w * 7.3);
          return across * smoothstep(.012, .02, l.x) * smoothstep(end, end - .008, l.x) * step(l.w, .86);
        }
        float relief(vec3 p) { return bar(p) * .1 + fbm(p * 16.) * .06; }
        vec4 skin(vec3 p, float h) {
          vec4 l = line(p);
          float black = bar(p);
          vec3 c = vec3(.66, .76, .68) * (.7 + .5 * fbm(p * 8.));
          float text = smoothstep(.26, .3, l.y) * smoothstep(.74, .7, l.y) * step(.36, hash(vec3(floor(l.x * 34.), l.z, floor(l.w * 97.)))) * smoothstep(.2, .3, fract(l.x * 34.));
          c = mix(c, vec3(.12, .18, .14), text * .85);
          c = mix(c, vec3(.016, .024, .02), black);
          return vec4(c, black * step(l.w, .05) * smoothstep(.36, .4, l.y) * smoothstep(.64, .6, l.y));
        }`,
    },
  };

  window.WORLDS = { list: WORLDS, common: COMMON, main: MAIN };
})();
