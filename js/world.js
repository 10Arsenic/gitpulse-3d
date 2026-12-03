// GitPulse 3D — the world. A neon data metropolis built from a contribution year.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const SPACING = 1.12;
const MAX_H = 15;
const FOG = new THREE.Color(0.008, 0.004, 0.022);
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const FONT = '"Space Grotesk", system-ui, sans-serif';

const FOG_GLSL = /* glsl */ `
  vec3 applyFog(vec3 col, float dist) {
    float f = 1.0 - exp(-dist * dist * 0.000085);
    return mix(col, uFog, clamp(f, 0.0, 1.0));
  }`;

/* ------------------------------------------------------------ shaders */

const TOWER_VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute float aId;
  attribute float aDelay;
  attribute float aLevel;
  uniform float uIntro, uMirror;
  varying vec3 vColor, vLocal, vN, vWorld;
  varying float vH, vId, vLevel;
  void main() {
    float h = instanceMatrix[1][1];
    float g = clamp((uIntro - aDelay) / 0.4, 0.0, 1.0);
    g = 1.0 - pow(1.0 - g, 3.0);
    vec4 p = instanceMatrix * vec4(position, 1.0);
    p.y *= g * uMirror;
    vH = max(h * g, 0.001);
    vLocal = vec3(position.x, position.y * vH, position.z);
    vN = normal; vColor = aColor; vId = aId; vLevel = aLevel;
    vec4 wp = modelMatrix * p;
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;

const TOWER_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime, uHover, uMirror;
  uniform vec3 uFog;
  varying vec3 vColor, vLocal, vN, vWorld;
  varying float vH, vId, vLevel;
  ${FOG_GLSL}
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main() {
    float top = step(0.5, vN.y);
    float side = 1.0 - step(0.5, abs(vN.y));
    float u = abs(vN.x) > 0.5 ? vLocal.z : vLocal.x;
    vec3 col = vColor * 0.035 + vec3(0.006, 0.008, 0.016);

    // lit windows — busier days light more floors
    vec2 cell = vec2((u + 0.5) * 3.0, vLocal.y * 2.4);
    vec2 id = floor(cell), f = fract(cell);
    float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.28, f.y) * step(f.y, 0.78);
    float r = hash(id + vId * 1.7 + vN.xz * 9.0);
    float lit = step(1.0 - (0.18 + 0.62 * vLevel), r);
    float flicker = 0.75 + 0.25 * sin(uTime * (0.6 + r * 2.0) + r * 40.0);
    col += vColor * win * lit * flicker * side * (0.55 + 0.9 * vLevel);

    // glass edges + rising gradient
    float edge = smoothstep(0.44, 0.5, abs(u));
    col += vColor * edge * side * (0.25 + 0.75 * vLevel);
    col += vColor * pow(clamp(vLocal.y / vH, 0.0, 1.0), 5.0) * side * 0.55 * vLevel;

    // glowing roof
    float rim = smoothstep(0.36, 0.5, max(abs(vLocal.x), abs(vLocal.z)));
    col += vColor * top * (0.12 + 1.5 * vLevel) * (0.45 + 0.55 * rim);

    float hov = 1.0 - step(0.5, abs(vId - uHover));
    col = mix(col, vec3(1.0), hov * 0.3) + vColor * hov * (1.1 + 0.5 * sin(uTime * 7.0));

    if (uMirror < 0.0) col *= 0.7 * exp(vWorld.y * 0.14);
    gl_FragColor = vec4(applyFog(col, distance(cameraPosition, vWorld)), 1.0);
  }`;

const FLOOR_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform vec3 uFog;
  varying vec3 vWorld;
  ${FOG_GLSL}
  void main() {
    vec2 g = vWorld.xz / ${SPACING.toFixed(2)} + 0.5;
    vec2 c = abs(fract(g - 0.5) - 0.5) / fwidth(g);
    float line = 1.0 - min(min(c.x, c.y), 1.0);
    float d = length(vWorld.xz * vec2(1.0, 1.9));
    float near = exp(-d * d / 2600.0);
    vec3 col = vec3(0.008, 0.011, 0.026);
    col += vec3(0.03, 0.3, 0.6) * line * (0.02 + 0.2 * near);
    float r = length(vWorld.xz);
    float ring = smoothstep(1.6, 0.0, abs(r - mod(uTime * 9.0, 130.0))) * exp(-r / 55.0);
    col += vec3(0.5, 0.15, 0.9) * ring * 0.3;
    float alpha = mix(0.5, 1.0, smoothstep(30.0, 95.0, r));
    gl_FragColor = vec4(applyFog(col, distance(cameraPosition, vWorld)), alpha);
  }`;

const WORLD_VERT = /* glsl */ `
  varying vec3 vWorld;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;

const SKY_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vWorld;
  void main() {
    float h = normalize(vWorld).y;
    vec3 col = mix(vec3(0.03, 0.008, 0.07), vec3(0.002, 0.003, 0.01), smoothstep(-0.02, 0.45, h));
    col += vec3(0.0, 0.12, 0.2) * pow(1.0 - abs(h), 30.0) * 0.5;
    col += vec3(0.25, 0.03, 0.3) * pow(1.0 - abs(h), 8.0) * 0.1;
    gl_FragColor = vec4(col, 1.0);
  }`;

const BEAM_VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSeed;
  varying vec3 vColor;
  varying float vY, vSeed;
  void main() {
    vColor = aColor; vSeed = aSeed; vY = position.y;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
  }`;

const BEAM_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime, uOn;
  varying vec3 vColor;
  varying float vY, vSeed;
  void main() {
    float fade = pow(1.0 - vY, 1.8);
    float pulse = 0.55 + 0.45 * sin(uTime * 2.2 + vSeed * 6.28);
    float packet = smoothstep(0.06, 0.0, abs(fract(vY * 1.5 - uTime * 0.35 - vSeed) - 0.5) - 0.02);
    float a = fade * (0.5 * pulse + packet * 0.9) * uOn;
    gl_FragColor = vec4(mix(vColor, vec3(1.0), 0.35) * a, a);
  }`;

const DUST_VERT = /* glsl */ `
  attribute float aSeed;
  uniform float uTime, uScale;
  varying float vSeed, vFade;
  void main() {
    vSeed = aSeed;
    vec3 p = position;
    p.y = mod(p.y + uTime * (0.35 + aSeed * 1.3), 34.0);
    p.x += sin(uTime * 0.3 + aSeed * 50.0) * 0.6;
    vFade = smoothstep(0.0, 2.0, p.y) * smoothstep(34.0, 22.0, p.y);
    vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
    gl_PointSize = (0.6 + aSeed * 1.6) * uScale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;

const DUST_FRAG = /* glsl */ `
  precision highp float;
  varying float vSeed, vFade;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d) * vFade * 0.75;
    vec3 col = mix(vec3(0.1, 0.85, 1.0), vec3(1.0, 0.2, 0.85), step(0.62, vSeed));
    gl_FragColor = vec4(col * a, a);
  }`;

const HOLO_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime, uHot;
  uniform vec3 uColor;
  varying vec3 vWorld;
  varying vec2 vUv;
  void main() {
    float scan = 0.55 + 0.45 * sin(vWorld.y * 14.0 - uTime * 3.0);
    vec2 e = abs(vUv - 0.5);
    float edge = smoothstep(0.42, 0.5, max(e.x, e.y));
    float sweep = smoothstep(0.08, 0.0, abs(fract(vUv.y - uTime * 0.18) - 0.5));
    float a = 0.16 * scan + edge * 0.85 + sweep * 0.25 + uHot * 0.5;
    gl_FragColor = vec4(mix(uColor, vec3(1.0), edge * 0.4 + uHot * 0.3) * a, a);
  }`;

/* ------------------------------------------------------------ helpers */

function textSprite(draw, w, h, scale) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
  sprite.scale.set(scale, (scale * h) / w, 1);
  return sprite;
}

const easeOut = (t) => 1 - Math.pow(1 - t, 4);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function dayColor(level, langHex) {
  const cyan = new THREE.Color(0x12d8ff), violet = new THREE.Color(0x7b5cff), pink = new THREE.Color(0xff2bd0);
  const c = level < 0.5 ? cyan.clone().lerp(violet, level * 2) : violet.clone().lerp(pink, (level - 0.5) * 2);
  if (langHex) {
    const l = new THREE.Color(langHex);
    const hsl = {}; l.getHSL(hsl);
    l.setHSL(hsl.h, Math.max(hsl.s, 0.75), Math.min(Math.max(hsl.l, 0.5), 0.62));
    c.lerp(l, 0.6);
  }
  return c;
}

/* ------------------------------------------------------------ World */

export class World {
  constructor(container, { onHover = () => {}, onOpen = () => {} } = {}) {
    this.container = container;
    this.onHover = onHover;
    this.onOpen = onOpen;
    this.onAfterRender = null;
    this.mobile = matchMedia('(pointer: coarse)').matches || innerWidth < 760;
    this.pixelRatio = Math.min(devicePixelRatio || 1, this.mobile ? 1.5 : 2);
    this.story = false;
    this.clock = new THREE.Clock();
    this.uniforms = { uTime: { value: 0 }, uFog: { value: FOG } };
    this.intro = { value: 0 };
    this.hover = { value: -1 };
    this.beamOn = { value: 0 };

    const renderer = (this.renderer = new THREE.WebGLRenderer({ antialias: !this.mobile, powerPreference: 'high-performance' }));
    renderer.setPixelRatio(this.pixelRatio);
    renderer.toneMapping = THREE.NoToneMapping;
    container.appendChild(renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = FOG;
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 900);
    this.target = new THREE.Vector3(0, 3.2, 0);

    const controls = (this.controls = new OrbitControls(this.camera, renderer.domElement));
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 14;
    controls.maxDistance = 120;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.rotateSpeed = 0.7;
    controls.zoomSpeed = 0.8;
    controls.autoRotateSpeed = 0.45;
    controls.target.copy(this.target);
    controls.enabled = false;
    controls.addEventListener('start', () => { this.idleAt = Infinity; controls.autoRotate = this.story; });
    controls.addEventListener('end', () => { this.idleAt = performance.now() + 3500; });
    this.idleAt = Infinity;

    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.5, 0.34);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.buildBackdrop();
    this.city = new THREE.Group();
    this.scene.add(this.city);
    this.monoliths = [];

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDirty = false;
    this.bindPointer();

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();

    this.fps = 60; this.fpsCheckAt = performance.now() + 4000;
    renderer.setAnimationLoop(() => this.frame());
  }

  /* ---------- static backdrop ---------- */

  buildBackdrop() {
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(600, 32, 16),
      new THREE.ShaderMaterial({ vertexShader: WORLD_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false }),
    );
    sky.renderOrder = -10;
    this.scene.add(sky);

    const n = this.mobile ? 900 : 2000;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection();
      v.y = Math.abs(v.y) * 0.9 + 0.04;
      v.normalize().multiplyScalar(520);
      pos.set([v.x, v.y, v.z], i * 3);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0x9fc4ff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.7, depthWrite: false, fog: false })));

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: WORLD_VERT, fragmentShader: FLOOR_FRAG, transparent: true, depthWrite: false }),
    );
    floor.renderOrder = 1;
    this.scene.add(floor);

    const dn = this.mobile ? 900 : 2200;
    const dpos = new Float32Array(dn * 3), dseed = new Float32Array(dn);
    for (let i = 0; i < dn; i++) {
      dpos.set([(Math.random() - 0.5) * 90, Math.random() * 34, (Math.random() - 0.5) * 44], i * 3);
      dseed[i] = Math.random();
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
    dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dseed, 1));
    this.dustScale = { value: 60 };
    const dust = new THREE.Points(dustGeo, new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uScale: this.dustScale },
      vertexShader: DUST_VERT, fragmentShader: DUST_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    dust.frustumCulled = false;
    dust.renderOrder = 3;
    this.scene.add(dust);
  }

  /* ---------- data-driven city ---------- */

  setData(model) {
    this.model = model;
    this.clearCity();
    const { days, details, repos } = model;
    const n = days.length;
    const firstDow = new Date(days[0].date + 'T00:00:00Z').getUTCDay();
    const cols = Math.ceil((n + firstDow) / 7);
    const max = Math.max(1, ...days.map((d) => d.count));
    const langOf = Object.fromEntries(repos.map((r) => [r.name, r.color]));

    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const aColor = new Float32Array(n * 3), aId = new Float32Array(n), aDelay = new Float32Array(n), aLevel = new Float32Array(n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    this.cells = [];
    const mats = [];

    days.forEach((d, i) => {
      const col = Math.floor((i + firstDow) / 7), row = (i + firstDow) % 7;
      const level = d.count ? Math.pow(d.count / max, 0.6) : 0;
      const h = d.count ? 0.7 + Math.pow(d.count / max, 0.78) * MAX_H : 0.1;
      p.set((col - (cols - 1) / 2) * SPACING, 0, (row - 3) * SPACING);
      s.set(0.82, h, 0.82);
      mats.push(m.compose(p, q, s).clone());
      let lang = null;
      const det = details[d.date];
      if (det) lang = langOf[Object.entries(det).sort((a, b) => b[1] - a[1])[0][0]] || null;
      const c = d.count ? dayColor(level, lang) : new THREE.Color(0x1c2c55);
      aColor.set([c.r, c.g, c.b], i * 3);
      aId[i] = i;
      aDelay[i] = (col / cols) * 0.85 + Math.random() * 0.12;
      aLevel[i] = level;
      this.cells.push({ x: p.x, z: p.z, h, color: c, col });
    });
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(aColor, 3));
    geo.setAttribute('aId', new THREE.InstancedBufferAttribute(aId, 1));
    geo.setAttribute('aDelay', new THREE.InstancedBufferAttribute(aDelay, 1));
    geo.setAttribute('aLevel', new THREE.InstancedBufferAttribute(aLevel, 1));

    const makeTowers = (mirror) => {
      const mesh = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({
        uniforms: { ...this.uniforms, uIntro: this.intro, uHover: this.hover, uMirror: { value: mirror } },
        vertexShader: TOWER_VERT, fragmentShader: TOWER_FRAG,
        side: mirror < 0 ? THREE.DoubleSide : THREE.FrontSide,
      }), n);
      mats.forEach((mm, i) => mesh.setMatrixAt(i, mm));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      this.city.add(mesh);
      return mesh;
    };
    this.towers = makeTowers(1);
    makeTowers(-1);

    this.buildBeams(days, model.stats);
    this.buildMonthLabels(days, firstDow, cols);
    this.buildMonoliths(repos, cols);
    this.half = (cols * SPACING) / 2;
    this.hover.value = -1;
    this.playIntro();
  }

  buildBeams(days, stats) {
    const picks = days.map((d, i) => ({ i, c: d.count })).filter((d) => d.c > 0).sort((a, b) => b.c - a.c).slice(0, 6).map((d) => d.i);
    if (stats.current > 1) {
      let last = days.length - 1;
      if (days[last].count === 0) last--;
      if (!picks.includes(last)) picks.push(last);
    }
    if (!picks.length) return;
    const geo = new THREE.CylinderGeometry(0.16, 0.16, 1, 10, 1, true).translate(0, 0.5, 0);
    const aColor = new Float32Array(picks.length * 3), aSeed = new Float32Array(picks.length);
    const mesh = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uOn: this.beamOn },
      vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }), picks.length);
    const m = new THREE.Matrix4();
    picks.forEach((idx, k) => {
      const c = this.cells[idx];
      m.makeScale(1, 70, 1).setPosition(c.x, c.h, c.z);
      mesh.setMatrixAt(k, m);
      aColor.set([c.color.r, c.color.g, c.color.b], k * 3);
      aSeed[k] = Math.random();
    });
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(aColor, 3));
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(aSeed, 1));
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    this.city.add(mesh);
  }

  buildMonthLabels(days, firstDow, cols) {
    let prev = -1;
    days.forEach((d, i) => {
      const dt = new Date(d.date + 'T00:00:00Z');
      if (dt.getUTCDate() > 7 || dt.getUTCMonth() === prev) return;
      prev = dt.getUTCMonth();
      const col = Math.floor((i + firstDow) / 7);
      if (col > cols - 2) return;
      const label = textSprite((ctx, w, h) => {
        ctx.font = `600 44px ${FONT}`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(140,190,255,0.75)';
        ctx.fillText(MONTHS[prev], w / 2, h / 2);
      }, 160, 64, 2.6);
      label.position.set((col - (cols - 1) / 2 + 1.5) * SPACING, 0.5, 4.6 * SPACING);
      label.renderOrder = 5;
      this.city.add(label);
    });
  }

  buildMonoliths(repos, cols) {
    const maxSize = Math.max(1, ...repos.map((r) => Math.log10(1 + r.size)));
    const rx = (cols * SPACING) / 2 + 9, rz = 16;
    repos.forEach((r, i) => {
      const color = new THREE.Color(r.color || '#7b8cff');
      const hsl = {}; color.getHSL(hsl);
      color.setHSL(hsl.h, Math.max(0.7, hsl.s), Math.min(Math.max(hsl.l, 0.5), 0.65));
      const h = 3.2 + (Math.log10(1 + r.size) / maxSize) * 4.5;
      const hot = { value: 0 };
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, h, 0.3),
        new THREE.ShaderMaterial({
          uniforms: { ...this.uniforms, uColor: { value: color }, uHot: hot },
          vertexShader: WORLD_VERT, fragmentShader: HOLO_FRAG,
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        }),
      );
      mesh.renderOrder = 4;
      const css = '#' + color.getHexString();
      const label = textSprite((ctx, w) => {
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = `700 50px ${FONT}`;
        ctx.fillStyle = '#f2f6ff';
        let name = r.name;
        while (ctx.measureText(name).width > w - 30 && name.length > 4) name = name.slice(0, -2);
        ctx.fillText(name === r.name ? name : name + '…', w / 2, 46);
        ctx.font = `500 32px ${FONT}`;
        ctx.fillStyle = css;
        ctx.fillText(`★ ${r.stars.toLocaleString()}${r.language ? '  ·  ' + r.language : ''}`, w / 2, 108);
      }, 512, 150, 7);
      label.renderOrder = 6;
      const group = new THREE.Group();
      group.add(mesh);
      label.position.y = h / 2 + 1.4;
      group.add(label);
      this.city.add(group);
      this.monoliths.push({ group, mesh, hot, repo: r, base: (i / repos.length) * Math.PI * 2, y: 10 + (i % 2) * 3.5, rx, rz });
    });
  }

  clearCity() {
    this.city.traverse((o) => {
      o.geometry?.dispose();
      if (o.material) { o.material.map?.dispose(); o.material.dispose(); }
    });
    this.city.clear();
    this.monoliths = [];
    this.towers = null;
  }

  /* ---------- camera ---------- */

  restPose() {
    const a = this.camera.aspect;
    const radius = a < 0.8 ? (this.story ? 50 : 60) : a < 1.3 ? 56 : Math.max(38, (this.half || 30) * 1.6);
    return { radius, phi: a < 0.8 ? 1.02 : 1.12, theta: a < 0.8 ? 1.05 : 0.55 };
  }

  setSpherical(radius, phi, theta) {
    // Story Mode keeps the bottom third for the streak HUD, so aim lower to lift the city.
    this.target.y = this.story ? -5 : 3.2;
    this.controls.target.copy(this.target);
    this.camera.position.set(
      this.target.x + radius * Math.sin(phi) * Math.sin(theta),
      this.target.y + radius * Math.cos(phi),
      this.target.z + radius * Math.sin(phi) * Math.cos(theta),
    );
    this.camera.lookAt(this.target);
  }

  playIntro() {
    this.introStart = this.clock.getElapsedTime();
    this.introActive = true;
    this.controls.enabled = false;
    this.controls.autoRotate = false;
    this.intro.value = 0;
    this.beamOn.value = 0;
  }

  skipIntro() {
    if (this.introActive) this.introStart = -100;
  }

  updateIntro(t) {
    const el = t - this.introStart;
    this.intro.value = Math.max(0, (el - 0.5) / 3.2) * 1.45;
    this.beamOn.value = THREE.MathUtils.clamp((el - 3.6) / 1.2, 0, 1);
    if (!this.introActive) return;
    const k = Math.min(1, el / 5.2);
    const rest = this.restPose();
    const e = easeOut(k);
    this.setSpherical(
      THREE.MathUtils.lerp(rest.radius * 3.1, rest.radius, e),
      THREE.MathUtils.lerp(0.32, rest.phi, easeInOut(k)),
      rest.theta - (1 - e) * 2.6,
    );
    if (k >= 1) {
      this.introActive = false;
      this.controls.enabled = true;
      this.controls.update();
      this.idleAt = performance.now() + (this.story ? 0 : 1200);
    }
  }

  setStory(on) {
    this.story = on;
    this.controls.autoRotateSpeed = on ? 1.1 : 0.45;
    this.onHover(null);
    this.hover.value = -1;
    requestAnimationFrame(() => {
      this.resize();
      if (!this.introActive) {
        const rest = this.restPose();
        const off = this.camera.position.clone().sub(this.target);
        const sph = new THREE.Spherical().setFromVector3(off);
        this.setSpherical(rest.radius, rest.phi, sph.theta);
        this.controls.update();
        this.controls.autoRotate = true;
      }
    });
  }

  /* ---------- sizing & quality ---------- */

  resize() {
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.applySize(w, h, this.pixelRatio);
    this.renderer.domElement.style.width = w + 'px';
    this.renderer.domElement.style.height = h + 'px';
  }

  applySize(w, h, pr) {
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    const bs = this.mobile ? 0.5 : 1;
    this.bloom.setSize(w * pr * bs, h * pr * bs);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.8 ? 58 : 50;
    this.camera.updateProjectionMatrix();
    this.dustScale.value = h * pr * 0.11;
  }

  adaptQuality(dt) {
    this.fps += (1 / Math.max(dt, 0.001) - this.fps) * 0.05;
    const now = performance.now();
    if (now < this.fpsCheckAt) return;
    this.fpsCheckAt = now + 2500;
    if (this.fps < 44 && this.pixelRatio > 0.75) {
      this.pixelRatio = Math.max(0.75, this.pixelRatio - 0.25);
      this.resize();
    }
  }

  /* ---------- picking ---------- */

  bindPointer() {
    const el = this.renderer.domElement;
    let down = null;
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      this.setPointer(e);
      this.pointerDirty = true;
    });
    el.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY };
      this.skipIntro();
    });
    el.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7) { down = null; return; }
      down = null;
      this.setPointer(e);
      const hit = this.pick();
      if (e.pointerType === 'touch') this.emitHover(hit);
      else if (hit?.type === 'repo') this.onOpen(hit.repo);
    });
    el.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'touch') return;
      this.emitHover(null);
    });
  }

  setPointer(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.client = { x: e.clientX, y: e.clientY };
  }

  pick() {
    if (!this.towers || this.introActive || this.story) return null;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const repoHit = this.raycaster.intersectObjects(this.monoliths.map((m) => m.mesh), false)[0];
    const dayHit = this.raycaster.intersectObject(this.towers, false)[0];
    if (repoHit && (!dayHit || repoHit.distance < dayHit.distance)) {
      return { type: 'repo', repo: this.monoliths.find((m) => m.mesh === repoHit.object).repo };
    }
    if (dayHit) {
      const day = this.model.days[dayHit.instanceId];
      return { type: 'day', index: dayHit.instanceId, day, details: this.model.details[day.date] || null };
    }
    return null;
  }

  emitHover(hit) {
    this.hover.value = hit?.type === 'day' ? hit.index : -1;
    for (const m of this.monoliths) m.hot.value = hit?.type === 'repo' && hit.repo === m.repo ? 1 : 0;
    this.renderer.domElement.style.cursor = hit?.type === 'repo' ? 'pointer' : '';
    this.onHover(hit, this.client?.x, this.client?.y);
  }

  /* ---------- frame ---------- */

  frame() {
    const dt = this.clock.getDelta();
    const t = this.clock.elapsedTime;
    this.uniforms.uTime.value = t;
    if (this.model) this.updateIntro(t);

    for (const m of this.monoliths) {
      const a = m.base + t * 0.05;
      m.group.position.set(Math.cos(a) * m.rx, m.y + Math.sin(t * 0.6 + m.base * 3) * 0.6, Math.sin(a) * m.rz);
      m.mesh.rotation.y = -a + Math.PI / 2;
    }

    if (!this.introActive) {
      if (!this.controls.autoRotate && performance.now() > this.idleAt) this.controls.autoRotate = true;
      this.controls.update();
      if (this.pointerDirty) { this.pointerDirty = false; this.emitHover(this.pick()); }
    }
    if (this.container.clientWidth < 2 || this.container.clientHeight < 2) return;
    this.composer.render();
    this.onAfterRender?.(this.renderer.domElement);
    this.adaptQuality(dt);
  }

  // Renders one frame at an exact pixel size and returns it as a 2D canvas.
  snapshot(w, h) {
    this.applySize(w, h, 1);
    this.composer.render();
    const out = document.createElement('canvas');
    out.width = w; out.height = h;
    out.getContext('2d').drawImage(this.renderer.domElement, 0, 0, w, h);
    this.resize();
    this.composer.render();
    return out;
  }
}
