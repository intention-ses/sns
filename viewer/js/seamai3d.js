/* SEAmai 3D — realistic display tray of shumai skewers (three.js r128, UMD).
   window.SEAmai3D(canvas, {interactive, onReady, onSelect}) -> {select(key), keys, flavours} */
(function () {
'use strict';
const FLAVOURS = {
  ebi:     { ja: 'えび焼売',   en: 'Shrimp shumai',    p: '650円', wrap: [236, 190, 168], fill: [226, 160, 135], mix: .4 },
  shirasu: { ja: 'しらす焼売', en: 'Whitebait shumai', p: '650円', wrap: [238, 228, 210], fill: [214, 190, 160], mix: .15 },
  tako:    { ja: 'たこ焼売',   en: 'Octopus shumai',   p: '650円', wrap: [240, 234, 226], fill: [226, 210, 200], mix: .12, speck: [112, 24, 36] },
  ika:     { ja: 'いか焼売',   en: 'Squid shumai',     p: '650円', wrap: [122, 114, 108], fill: [214, 172, 150], mix: .3 },
  cheese:  { ja: 'チーズ焼売', en: 'Cheese shumai',    p: '650円', wrap: [240, 230, 212], fill: [222, 196, 160], mix: .2 },
  pork:    { ja: 'しゅうまい', en: 'Pork shumai',      p: '600円', wrap: [236, 220, 196], fill: [205, 160, 120], mix: .3 }
};
const KEYS = Object.keys(FLAVOURS);

window.SEAmai3D = function (canvas, opt) {
  opt = opt || {};
  const T = THREE;
  const interactive = opt.interactive !== false;

  // ---------- deterministic noise ----------
  let seed = 7;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const hash = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const vn = (x, y, px) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const X0 = px ? ((xi % px) + px) % px : xi, X1 = px ? (((xi + 1) % px) + px) % px : xi + 1;
    const a = hash(X0, yi), b = hash(X1, yi), c = hash(X0, yi + 1), d = hash(X1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  const fbm = (x, y, o, px) => { let s = 0, a = .5, f = 1; for (let i = 0; i < o; i++) { s += a * vn(x * f, y * f, px ? px * f : 0); a *= .5; f *= 2; } return s / (1 - Math.pow(.5, o)); };
  const paint = (w, h, fn, srgb, rep) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), id = g.createImageData(w, h), d = id.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = fn(x / w, y / h, x, y), i = (y * w + x) * 4;
      d[i] = o[0]; d[i + 1] = o[1]; d[i + 2] = o[2]; d[i + 3] = 255;
    }
    g.putImageData(id, 0, 0);
    const t = new T.CanvasTexture(c); if (srgb) t.encoding = T.sRGBEncoding; t.anisotropy = 8;
    t.wrapS = t.wrapT = T.RepeatWrapping; if (rep) t.repeat.set(rep[0], rep[1]);
    return t;
  };
  const cl = v => v < 0 ? 0 : v > 255 ? 255 : v;
  const tint = (c, k) => [cl(c[0] * k), cl(c[1] * k), cl(c[2] * k)];
  const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  // ---------- renderer ----------
  const R = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: !!opt.preserve, powerPreference: 'high-performance' });
  R.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = .82; R.outputEncoding = T.sRGBEncoding;
  R.physicallyCorrectLights = true;
  R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap;
  const S = new T.Scene();
  const pm = new T.PMREMGenerator(R);
  S.environment = pm.fromScene(new T.RoomEnvironment(), .04).texture;
  S.fog = new T.Fog(0x1a110b, 16, 34);

  // ---------- textures ----------
  const wrinkle = paint(512, 256, (u, v) => { const n = .55 * fbm(u * 48, v * 3, 3, 48) + .45 * fbm(u * 20, v * 14, 4, 20); const k = cl(n * 255); return [k, k, k]; });
  const grainBump = paint(256, 256, (u, v, x, y) => { const n = .5 * fbm(u * 26, v * 26, 3, 26) + .5 * hash(x, y); const k = cl(n * 255); return [k, k, k]; });
  const wrapMap = f => paint(256, 256, (u, v, x, y) => {
    const m = fbm(u * 6, v * 6, 4, 6), t = ss(.45, .8, fbm(u * 3 + 9, v * 3, 3, 3)) * f.mix;
    let c = lerp3(f.wrap, f.fill, t); c = tint(c, .93 + .14 * m);
    if (f.speck && fbm(u * 24 + 3, v * 8, 3, 24) > .68) c = lerp3(c, f.speck, ss(.68, .76, fbm(u * 24 + 3, v * 8, 3, 24)) * .85);
    return tint(c, .97 + .06 * hash(x, y));
  }, true);
  const fillMap = f => paint(256, 256, (u, v, x, y) => {
    const b = fbm(u * 18, v * 18, 3, 18), h = hash(x, y);
    let c = tint(f.fill, .72 + .45 * b + .12 * (h - .5));
    if (hash(x >> 2, y >> 2) > .93) c = lerp3(c, [250, 238, 220], .5);
    if (f.speck && fbm(u * 10, v * 10, 2, 10) > .66) c = lerp3(c, f.speck, .7);
    return c;
  }, true);
  const wood = (base, rep) => paint(512, 512, (u, v) => {
    const w = fbm(u * 3, v * 40, 4, 3), line = Math.sin((v * 70 + fbm(u * 2, v * 6, 3, 2) * 9) * Math.PI);
    return tint(base, .78 + .3 * w + .08 * line);
  }, true, rep);
  const paper = paint(1024, 1024, (u, v, x, y) => {
    const fib = .94 + .05 * fbm(u * 60, v * 60, 3, 60) + .02 * hash(x, y);
    // perforated lace: staggered holes
    const gx = u * 34, gy = v * 34 + ((Math.floor(u * 34) % 2) ? .5 : 0);
    const dx = gx - Math.floor(gx) - .5, dy = gy - Math.floor(gy) - .5;
    const d = Math.sqrt(dx * dx + dy * dy);
    const hole = 1 - ss(.1, .14, d);
    const ring = (1 - ss(.0, .03, Math.abs(d - .22))) * .05;
    const k = fib - hole * .62 - ring;
    return [cl(244 * k), cl(240 * k), cl(232 * k)];
  }, true, [2, 2]);
  const paperBump = paint(512, 512, (u, v) => { const k = cl(fbm(u * 10, v * 10, 5, 10) * 255); return [k, k, k]; }, false, [2, 2]);

  // ---------- materials ----------
  const env = .38;
  const wrapGeoBump = { bumpMap: wrinkle, bumpScale: .012 };
  const mats = {};
  KEYS.forEach(k => {
    const f = FLAVOURS[k];
    mats[k] = {
      wrap: new T.MeshPhysicalMaterial(Object.assign({ map: wrapMap(f), vertexColors: true, roughness: .36, clearcoat: .55, clearcoatRoughness: .28, sheen: new T.Color(0x3a2a1a), envMapIntensity: env, side: T.DoubleSide }, wrapGeoBump)),
      fill: new T.MeshPhysicalMaterial({ map: fillMap(f), bumpMap: grainBump, bumpScale: .02, roughness: .55, clearcoat: .25, clearcoatRoughness: .5, envMapIntensity: env })
    };
  });
  const cheeseM = new T.MeshPhysicalMaterial({ color: 0xd46a00, roughness: .26, clearcoat: .8, clearcoatRoughness: .12, bumpMap: grainBump, bumpScale: .004, envMapIntensity: .8 });
  const fishM = new T.MeshPhysicalMaterial({ color: 0xf0ede8, roughness: .35, clearcoat: .5, envMapIntensity: env });
  const stickM = new T.MeshStandardMaterial({ map: wood([214, 178, 120], [1, 4]), roughness: .7, envMapIntensity: .4 });

  // ---------- shumai geometry (4 variants) ----------
  const prof = [[.001, 0], [.55, 0], [.86, .04], [.99, .22], [1.03, .48], [.99, .72], [.92, .9], [.82, 1.02], [.68, 1.1], [.56, 1.13]];
  const profPts = new T.SplineCurve(prof.map(p => new T.Vector2(p[0], p[1]))).getPoints(60);
  const makeWrap = s => {
    const g = new T.LatheGeometry(profPts, 150), p = g.attributes.position, v = new T.Vector3();
    const n = 6 + (s % 3), ph = s * 1.7, col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const th = Math.atan2(v.x, v.z), r = Math.hypot(v.x, v.z), k = ss(.2, 1.1, v.y);
      const w = th / (2 * Math.PI) * n + .35 * Math.sin(th * 3 + ph) + .15 * Math.sin(th * 5 - ph);
      const pl = Math.pow(Math.abs(Math.sin(Math.PI * w)), .55) * 2 - 1;
      const lump = Math.sin(th * 2 + ph) * .03 + Math.sin(th * 7 + v.y * 4 + ph) * .012;
      const nr = r * (1 + .16 * k * pl + lump + .015 * Math.sin(v.y * 9 + th * 4));
      v.x = Math.sin(th) * nr; v.z = Math.cos(th) * nr; v.y += k * k * (.045 * pl + .03 * Math.sin(th * 3 + ph));
      p.setXYZ(i, v.x, v.y, v.z);
      const ao = (.82 + .18 * (pl * .5 + .5) * k + .18 * (1 - k)) * (.86 + .14 * ss(0, .18, v.y));
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = Math.min(1, ao);
    }
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    g.computeVertexNormals(); return g;
  };
  const wraps = [0, 1, 2, 3].map(makeWrap);
  const makeFill = s => {
    const g = new T.SphereGeometry(.86, 72, 24, 0, Math.PI * 2, 0, Math.PI / 2), p = g.attributes.position, v = new T.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const n = fbm(v.x * 3 + s * 5 + 10, v.z * 3 + 10, 3);
      v.multiplyScalar(1 + .06 * (n - .5)); v.y = v.y * .36 + .03 * (n - .5);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals(); return g;
  };
  const fills = [0, 1].map(makeFill);
  const cheeseGeo = (() => {
    const g = new T.SphereGeometry(.5, 64, 24), p = g.attributes.position, v = new T.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const th = Math.atan2(v.x, v.z), d = 1 + .06 * Math.sin(th * 3 + 1) + .03 * Math.sin(th * 7);
      v.x *= d; v.z *= d; v.y = v.y > 0 ? v.y * .3 : v.y * .1;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals(); return g;
  })();
  const fishGeo = (() => {
    const g = new T.SphereGeometry(1, 14, 6), p = g.attributes.position, v = new T.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const x = v.x * .11, taper = 1 - .55 * ss(-.11, .11, x);
      p.setXYZ(i, x, v.y * .013 * taper + 6 * x * x * .5, v.z * .017 * taper);
    }
    g.computeVertexNormals(); return g;
  })();

  const shumai = (k, s) => {
    const g = new T.Group(), m = mats[k];
    const w = new T.Mesh(wraps[s % 4], m.wrap); w.castShadow = w.receiveShadow = true; g.add(w);
    const f = new T.Mesh(fills[s % 2], m.fill); f.position.y = .86; f.rotation.y = s; f.receiveShadow = true; g.add(f);
    if (k === 'cheese') { const c = new T.Mesh(cheeseGeo, cheeseM); c.position.y = 1.15; c.rotation.y = s * 2; c.castShadow = true; g.add(c); }
    if (k === 'shirasu') {
      const N = 340, im = new T.InstancedMesh(fishGeo, fishM, N), o = new T.Object3D();
      for (let i = 0; i < N; i++) {
        const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * .62;
        o.position.set(Math.sin(a) * r, .86 + .31 * Math.sqrt(Math.max(0, 1 - (r / .86) ** 2)) + .015 + rnd() * .05, Math.cos(a) * r);
        o.rotation.set((rnd() - .5) * .6, rnd() * 6.3, (rnd() - .5) * .6);
        const sc = 1.5 + rnd() * .9; o.scale.set(sc, sc, sc); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
      }
      im.castShadow = true; g.add(im);
    }
    return g;
  };

  // ---------- skewer: 3 shumai lying top-up along -z, stick toward +z ----------
  const SCALE = .42, GAP = .84;
  const skewer = (k, s) => {
    const g = new T.Group();
    for (let i = 0; i < 3; i++) {
      const sh = shumai(k, s + i); sh.scale.setScalar(SCALE * (.96 + rnd() * .08));
      sh.position.set((rnd() - .5) * .04, 0, -i * GAP); sh.rotation.set((rnd() - .5) * .1, rnd() * 6.3, (rnd() - .5) * .1); g.add(sh);
    }
    const st = new T.Mesh(new T.CylinderGeometry(.034, .038, 3.6, 14), stickM);
    st.rotation.x = Math.PI / 2; st.position.set(0, .2, -.2); st.castShadow = true; g.add(st);
    g.userData.k = k; return g;
  };

  // ---------- tray, liner, counter ----------
  const world = new T.Group(); S.add(world);
  const IN = { x0: -3.4, x1: 3.4, z0: -4.25, z1: 2.3 };
  const woodM = new T.MeshStandardMaterial({ map: wood([118, 80, 46], [2, 1]), roughness: .55, envMapIntensity: .5 });
  const wall = (w, h, d, x, y, z) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), woodM); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; world.add(m); };
  const TW = .32;
  wall(IN.x1 - IN.x0 + 2 * TW, .95, TW, 0, .3, IN.z0 - TW / 2);
  wall(IN.x1 - IN.x0 + 2 * TW, .55, TW, 0, .1, IN.z1 + TW / 2);
  wall(TW, .95, IN.z1 - IN.z0, IN.x0 - TW / 2, .3, (IN.z0 + IN.z1) / 2);
  wall(TW, .95, IN.z1 - IN.z0, IN.x1 + TW / 2, .3, (IN.z0 + IN.z1) / 2);
  wall(IN.x1 - IN.x0 + 2 * TW, .2, IN.z1 - IN.z0 + 2 * TW, 0, -.12, (IN.z0 + IN.z1) / 2);
  const liner = (() => {
    const g = new T.PlaneGeometry(IN.x1 - IN.x0, IN.z1 - IN.z0, 80, 80), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, .035 * fbm(p.getX(i) * .9 + 20, p.getY(i) * .9, 4) + .012 * fbm(p.getX(i) * 4, p.getY(i) * 4, 2));
    g.computeVertexNormals();
    const m = new T.Mesh(g, new T.MeshStandardMaterial({ map: paper, bumpMap: paperBump, bumpScale: .02, roughness: .85, envMapIntensity: .5 }));
    m.rotation.x = -Math.PI / 2; m.position.set(0, -.01, (IN.z0 + IN.z1) / 2); m.receiveShadow = true; return m;
  })();
  world.add(liner);
  const counter = new T.Mesh(new T.PlaneGeometry(60, 40), new T.MeshStandardMaterial({ map: wood([70, 44, 28], [6, 3]), roughness: .45, envMapIntensity: .4 }));
  counter.rotation.x = -Math.PI / 2; counter.position.y = -.22; counter.receiveShadow = true; S.add(counter);

  // backdrop: warm shop lights out of focus
  const back = (() => {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, '#120c09'); gr.addColorStop(.6, '#2a1a10'); gr.addColorStop(1, '#3a2414'); g.fillStyle = gr; g.fillRect(0, 0, 1024, 512);
    const cols = ['255,190,120', '255,220,170', '255,160,90', '120,150,255', '255,240,220'];
    for (let i = 0; i < 46; i++) {
      const x = rnd() * 1024, y = 60 + rnd() * 300, r = 14 + rnd() * 46, col = cols[(rnd() * cols.length) | 0];
      const rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, `rgba(${col},${.25 + rnd() * .35})`); rg.addColorStop(.75, `rgba(${col},${.12})`); rg.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = rg; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; return t;
  })();
  const bd = new T.Mesh(new T.PlaneGeometry(60, 30), new T.MeshBasicMaterial({ map: back, fog: false, toneMapped: false }));
  bd.position.set(0, 9, -22); S.add(bd);

  // ---------- skewers ----------
  const front = ['ebi', 'shirasu', 'tako', 'ika', 'cheese', 'pork'];
  const backRow = ['pork', 'ebi', 'cheese', 'shirasu', 'tako'];
  const heroes = {};
  front.forEach((k, i) => {
    const s = skewer(k, i * 3); s.position.set(-2.5 + i * 1.0, .0, .25 + (rnd() - .5) * .25); s.rotation.y = (rnd() - .5) * .12;
    world.add(s); heroes[k] = s;
  });
  backRow.forEach((k, i) => { const s = skewer(k, 20 + i * 3); s.position.set(-2 + i * 1.0, .0, -2.15 + (rnd() - .5) * .2); s.rotation.y = (rnd() - .5) * .1; world.add(s); });
  // a lone stick resting across (as in the shop)
  world.traverse(o => { if (o.isMesh && o !== liner) o.castShadow = true; });

  // ---------- lights ----------
  const hemi = new T.HemisphereLight(0xffe8cc, 0x2a1a10, .15); S.add(hemi);
  const key = new T.DirectionalLight(0xffdcb0, 4.2); key.position.set(-6, 7, -5);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -.0004; key.shadow.normalBias = .02; key.shadow.radius = 4;
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 30 }); S.add(key);
  const fill = new T.DirectionalLight(0xfff1e0, .55); fill.position.set(5, 5, 8); S.add(fill);
  const rim = new T.PointLight(0xffb070, 18, 14, 2); rim.position.set(4, 2.5, -5.5); S.add(rim);

  // ---------- steam ----------
  const steamTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), id = g.createImageData(128, 128);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
      const dx = x / 64 - 1, dy = y / 64 - 1, d = Math.sqrt(dx * dx + dy * dy), n = fbm(x / 22, y / 22, 4);
      const a = Math.max(0, 1 - d) ** 1.6 * (.4 + .9 * n); const i = (y * 128 + x) * 4;
      id.data[i] = id.data[i + 1] = id.data[i + 2] = 255; id.data[i + 3] = cl(a * 255);
    }
    g.putImageData(id, 0, 0); return new T.CanvasTexture(c);
  })();
  const steam = new T.Group(); S.add(steam);
  const puffs = [];
  for (let i = 0; i < 30; i++) {
    const sp = new T.Sprite(new T.SpriteMaterial({ map: steamTex, transparent: true, depthWrite: false, opacity: 0, color: 0xfff6ea, fog: false }));
    sp.userData = { t: rnd(), x: (rnd() - .5) * 6, z: -3.5 + rnd() * 4.5, sp: .12 + rnd() * .1, rot: (rnd() - .5) * .6 };
    steam.add(sp); puffs.push(sp);
  }

  // ---------- camera & controls ----------
  const cam = new T.PerspectiveCamera(30, 1, .1, 80);
  const ctl = new T.OrbitControls(cam, canvas);
  ctl.enableDamping = true; ctl.dampingFactor = .07; ctl.enablePan = false; ctl.rotateSpeed = .6;
  ctl.minPolarAngle = .5; ctl.maxPolarAngle = 1.25; ctl.minAzimuthAngle = -.9; ctl.maxAzimuthAngle = .9;
  ctl.minDistance = 5; ctl.maxDistance = 15; ctl.enableZoom = opt.zoom !== false; ctl.enabled = interactive;
  if (opt.zoom === false) canvas.style.touchAction = 'pan-y';
  const tgt = new T.Vector3(0, .3, -.7), want = tgt.clone();
  ctl.target.copy(tgt);

  // ---------- post: DOF + bloom + grade ----------
  const comp = new T.EffectComposer(R);
  comp.addPass(new T.RenderPass(S, cam));
  const bokeh = new T.BokehPass(S, cam, { focus: 9, aperture: .006, maxblur: .012, width: 1, height: 1 });
  const bRender = bokeh.render.bind(bokeh);
  bokeh.render = function () { steam.visible = false; bd.visible = false; const r = bRender.apply(null, arguments); steam.visible = true; bd.visible = true; return r; };
  comp.addPass(bokeh);
  const bloom = new T.UnrealBloomPass(new T.Vector2(1, 1), .22, .5, .88); comp.addPass(bloom);
  const grade = new T.ShaderPass({
    uniforms: { tDiffuse: { value: null }, time: { value: 0 } },
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform sampler2D tDiffuse;uniform float time;varying vec2 vUv;float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233))+time)*43758.5453);}' +
      'void main(){vec4 c=LinearTosRGB(texture2D(tDiffuse,vUv));vec2 d=vUv-.5;float v=smoothstep(.95,.25,length(d*vec2(1.,.85)));' +
      'c.rgb*=mix(.62,1.,v);c.rgb=mix(c.rgb,c.rgb*vec3(1.03,1.,.95),.6);c.rgb+=(h(vUv*1000.)-.5)*.025;gl_FragColor=vec4(c.rgb,1.);}'
  });
  comp.addPass(grade);

  // ---------- sizing ----------
  let W = 1, H = 1;
  const size = () => {
    const r = canvas.getBoundingClientRect(); W = Math.max(1, r.width | 0); H = Math.max(1, r.height | 0);
    R.setSize(W, H, false); comp.setSize(W, H); bloom.setSize(W, H);
    const asp = W / H; cam.aspect = asp; cam.fov = asp < 1 ? 44 : asp < 1.5 ? 36 : 30; cam.updateProjectionMatrix();
    const dist = asp < 1 ? 11 : asp < 1.5 ? 8.6 : 8.2;
    const dir = cam.position.clone().sub(ctl.target); if (dir.lengthSq() < .01) dir.set(0, .66, .75);
    cam.position.copy(ctl.target).add(dir.normalize().multiplyScalar(dist));
  };
  cam.position.set(0, 4.4, 7.4);
  const ro = new ResizeObserver(size); ro.observe(canvas); size();

  // ---------- selection ----------
  let sel = null;
  const select = k => {
    if (!heroes[k]) return; sel = k;
    const p = new T.Vector3(); heroes[k].getWorldPosition(p); want.set(p.x * .55, .3, p.z - .7);
    if (opt.onSelect) opt.onSelect(k, FLAVOURS[k]);
  };

  // ---------- loop ----------
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let visible = true, t = 0, raf = 0, last = performance.now();
  if ('IntersectionObserver' in window) { const io = new IntersectionObserver(e => { visible = e[0].isIntersecting; if (visible && !raf) raf = requestAnimationFrame(loop); }); io.observe(canvas); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); } });
  const lifted = new T.Vector3(), fp = new T.Vector3();
  function loop(now) {
    raf = 0; if (!visible || document.hidden) return;
    const dt = Math.min((now - last) / 1000, .05); last = now; if (!reduce) t += dt;
    world.rotation.y = Math.sin(t * .18) * .06;
    tgt.lerp(want, .06); ctl.target.copy(tgt);
    KEYS.forEach(k => { const h = heroes[k]; const y = k === sel ? .06 + Math.sin(t * 2) * .01 : 0; h.position.y += (y - h.position.y) * .1; });
    puffs.forEach(sp => {
      const u = sp.userData; u.t += dt * u.sp; if (u.t > 1) { u.t = 0; u.x = (rnd() - .5) * 6; u.z = -3.5 + rnd() * 4.5; }
      sp.position.set(u.x + Math.sin(u.t * 3 + u.z) * .35, .5 + u.t * 3.4, u.z);
      sp.scale.setScalar(.8 + u.t * 2.6); sp.material.rotation = u.rot * u.t * 3;
      sp.material.opacity = reduce ? 0 : Math.sin(u.t * Math.PI) ** 1.5 * .16;
    });
    ctl.update();
    if (sel) heroes[sel].getWorldPosition(fp); else fp.copy(tgt);
    fp.y = .35; bokeh.uniforms.focus.value = cam.position.distanceTo(fp);
    grade.uniforms.time.value = t % 10;
    comp.render();
    raf = requestAnimationFrame(loop);
  }
  select(opt.initial || 'ebi');
  tgt.copy(want); ctl.target.copy(tgt); size();
  raf = requestAnimationFrame(loop);
  if (opt.onReady) opt.onReady();
  return { select, keys: KEYS, flavours: FLAVOURS, render: () => comp.render(), canvas };
};
window.SEAmai3D.FLAVOURS = FLAVOURS;
})();
