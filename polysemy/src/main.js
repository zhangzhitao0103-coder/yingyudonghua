import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { clamp, lerp, sstep, ramp, env, eio, eout, ein, eback, lin, Track, rng, radialTex, raw } from './lib.js';

const TIMING = await (await fetch('../narration/timing.json')).json();
const W = 1920, H = 1080, DUR = TIMING.duration;
const cue = id => TIMING.cues[id], st = id => cue(id).start, en = id => cue(id).end, dur = id => en(id) - st(id);
const seg = id => TIMING.segments.find(s => s.id === id);
{
  const src = (await Promise.all(['main.js', 'index.html'].map(f => fetch(f).then(r => r.text())))).join('') + Object.values(TIMING.cues).map(c => c.text).join('');
  const glyphs = [...new Set(src)].join('');
  await Promise.all(['400 40px "Noto Sans SC"', '700 40px "Noto Sans SC"', '900 40px "Noto Sans SC"', '500 40px Fredoka', '600 40px Fredoka', '700 40px Fredoka'].map(f => document.fonts.load(f, glyphs)));
}

/* ------------------------------------------------------------------ renderer */
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(W, H, false);
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, W / H, .1, 300);
const composer = new EffectComposer(renderer); composer.setPixelRatio(1); composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(W / 2, H / 2), .5, .5, .85));
composer.addPass(new OutputPass());

scene.add(new THREE.Mesh(new THREE.SphereGeometry(150, 48, 24), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, toneMapped: false,
  vertexShader: `varying vec3 vW; void main(){ vW = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `varying vec3 vW; void main(){ float y = vW.y*.5+.5;
    vec3 c = mix(vec3(.03,.03,.09), vec3(.13,.1,.32), smoothstep(.3,.95,y)); c += vec3(.35,.15,.45)*.25*exp(-pow((y-.48)/.1,2.));
    gl_FragColor = vec4(c,1.);}`,
})));
const hemi = new THREE.HemisphereLight(0xdfe6ff, 0x2a2440, 1.2); scene.add(hemi);
const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(5, 10, 7); key.castShadow = true;
key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -4, near: 1, far: 30 }); key.shadow.bias = -.0005; key.shadow.normalBias = .02;
scene.add(key); { const r = new THREE.DirectionalLight(0x8aa8ff, 1.3); r.position.set(-6, 5, -6); scene.add(r); }

/* ------------------------------------------------------------------ helpers */
const MATS = new Map(); // group -> materials
const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .45, ...o });
function M(geo, mat, { pos, rot, scl, shadow = true } = {}) {
  const m = new THREE.Mesh(geo, mat); if (pos) m.position.set(...pos); if (rot) m.rotation.set(...rot); if (scl) m.scale.set(...scl);
  m.castShadow = shadow; m.receiveShadow = true; return m;
}
function limb(r, mat) {
  const g = new THREE.Group(); const cyl = M(new THREE.CylinderGeometry(r, r, 1, 12), mat); const a = M(new THREE.SphereGeometry(r, 12, 8), mat), b = a.clone(); g.add(cyl, a, b);
  const up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3();
  g.userData.set = (p, q) => { d.subVectors(q, p); const L = d.length(); cyl.position.copy(p).addScaledVector(d, .5); cyl.quaternion.setFromUnitVectors(up, d.normalize()); cyl.scale.set(1, L, 1); a.position.copy(p); b.position.copy(q); };
  return g;
}
function setOpacity(g, o) {
  if (!MATS.has(g)) { const list = []; g.traverse(m => { if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach(x => { if (!list.includes(x)) list.push(x); }); }); MATS.set(g, list); }
  g.visible = o > .003;
  for (const m of MATS.get(g)) { m.transparent = true; if (m.uniforms?.op) m.uniforms.op.value = o; else m.opacity = o * (m.userData.base ?? 1); m.depthWrite = o > .97; }
}
const flowMat = (c1, c2, speed, stripes, sampleColor) => {
  const m = new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, op: { value: 1 }, c1: { value: raw(c1) }, c2: { value: raw(c2) } }, transparent: true, toneMapped: false,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform float time, op; uniform vec3 c1, c2; varying vec2 vUv; void main(){
      float s = fract(vUv.x*${stripes.toFixed(1)} - time*${speed.toFixed(2)} + sin(vUv.y*6.283+time)*.05);
      float k = smoothstep(.0,.15,s)*smoothstep(.55,.4,s);
      gl_FragColor = vec4(mix(c1, c2, k), op); }` });
  m.userData.sampleColor = new THREE.Color(sampleColor ?? c1); return m;
};

/* ------------------------------------------------------------------ the five scenes */
const C = [0xff9f43, 0x38bdf8, 0xfacc15, 0x4ade80, 0xa78bfa, 0xf472b6];
const hex = c => '#' + c.toString(16).padStart(6, '0');
function makeRunner() {
  const g = new THREE.Group();
  const track = flowMat(0x283057, 0x4a5590, 1.6, 10, 0x39426f);
  g.add(M(new RoundedBoxGeometry(5.6, .22, 1.7, 3, .06), std(0x1b2140), { pos: [0, .11, 0] }));
  const belt = M(new THREE.PlaneGeometry(5.4, 1.3), track, { pos: [0, .225, 0], rot: [-Math.PI / 2, 0, 0], shadow: false }); g.add(belt);
  const skin = std(0xffd2b0), shirt = std(C[0]), pants = std(0x3a4a8a), hair = std(0x3b2418), shoe = std(0xffffff);
  const body = new THREE.Group(); g.add(body);
  const torso = M(new THREE.CapsuleGeometry(.24, .42, 8, 16), shirt); body.add(torso);
  const head = new THREE.Group(); body.add(head);
  head.add(M(new THREE.SphereGeometry(.26, 24, 18), skin));
  head.add(M(new THREE.SphereGeometry(.275, 24, 18, 0, Math.PI * 2, 0, Math.PI * .5), hair, { rot: [0, 0, .25] }));
  head.add(M(new THREE.SphereGeometry(.035, 8, 6), std(0x1d1d35), { pos: [.24, .03, .08] }));
  head.add(M(new THREE.TorusGeometry(.27, .03, 6, 20, Math.PI), std(0xef233c), { rot: [Math.PI / 2, 0, 0], pos: [0, .1, 0] }));
  const L = { th: limb(.075, pants), sh: limb(.065, pants), ua: limb(.06, shirt), fa: limb(.055, skin) };
  const legs = [0, 1].map(() => ({ th: limb(.075, pants), sh: limb(.065, pants), foot: M(new RoundedBoxGeometry(.26, .1, .14, 2, .04), shoe) }));
  const arms = [0, 1].map(() => ({ ua: limb(.06, shirt), fa: limb(.055, skin) }));
  legs.forEach(l => body.add(l.th, l.sh, l.foot)); arms.forEach(a => body.add(a.ua, a.fa));
  const lines = []; for (let i = 0; i < 6; i++) { const l = M(new THREE.BoxGeometry(.6, .03, .03), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .6, toneMapped: false }), { shadow: false }); l.material.userData.base = .6; g.add(l); lines.push(l); }
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  g.userData.pose = (t, k = 1) => {
    const ph = t * 9.5, bob = Math.abs(Math.sin(ph)) * .07;
    body.position.set(0, .25 + bob, 0); body.rotation.z = -.18;
    torso.position.set(0, 1.35, 0); head.position.set(.05, 1.92, 0);
    legs.forEach((l, i) => {
      const p = ph + i * Math.PI, z = i ? -.12 : .12, a1 = .75 * Math.sin(p), a2 = .9 * (.5 - .5 * Math.cos(p + .6));
      const hip = v(0, 1.0, z), knee = hip.clone().add(v(Math.sin(a1) * .48, -Math.cos(a1) * .48, 0)), ank = knee.clone().add(v(Math.sin(a1 - a2) * .46, -Math.cos(a1 - a2) * .46, 0));
      l.th.userData.set(hip, knee); l.sh.userData.set(knee, ank); l.foot.position.copy(ank).add(v(.08, -.03, 0)); l.foot.rotation.z = (a1 - a2) * .5;
    });
    arms.forEach((a, i) => {
      const p = ph + (i ? 0 : Math.PI), z = i ? -.3 : .3, b1 = .8 * Math.sin(p);
      const sh = v(.02, 1.62, z), el = sh.clone().add(v(Math.sin(b1) * .34, -Math.cos(b1) * .34, 0)), wr = el.clone().add(v(Math.sin(b1 + 1.4) * .3, -Math.cos(b1 + 1.4) * .3, 0));
      a.ua.userData.set(sh, el); a.fa.userData.set(el, wr);
    });
    lines.forEach((l, i) => { const f = ((t * 2.2 + i / 6) % 1); l.position.set(-.6 - f * 2.2, .7 + (i % 3) * .45, (i % 2 ? .35 : -.35)); l.scale.x = 1 - f; });
    track.uniforms.time.value = t;
  };
  return g;
}
function makeRiver() {
  const g = new THREE.Group();
  const grass = std(0x3fae6a), dirt = std(0x8a5a3b), stone = std(0x9aa3b5);
  g.add(M(new RoundedBoxGeometry(5.8, .45, 1.0, 3, .1), grass, { pos: [0, .22, -1.15] }));
  g.add(M(new RoundedBoxGeometry(5.8, .45, 1.0, 3, .1), grass, { pos: [0, .22, 1.15] }));
  g.add(M(new THREE.BoxGeometry(5.8, .14, 1.4), dirt, { pos: [0, .07, 0] }));
  const water = flowMat(0x1d6fd6, 0x8fd8ff, .9, 7, 0x38bdf8);
  g.add(M(new THREE.PlaneGeometry(5.8, 1.32, 1, 1), water, { pos: [0, .32, 0], rot: [-Math.PI / 2, 0, 0], shadow: false }));
  for (const [x, z, s] of [[-2, .55, .14], [1.2, -.5, .12], [2.4, .5, .1]]) g.add(M(new THREE.DodecahedronGeometry(s), stone, { pos: [x, .36, z] }));
  // little town on the far bank
  const houses = [[-1.8, 0xffd166], [-1.0, 0xff8fab], [.6, 0x90e0ef], [1.6, 0xffc6a5]];
  for (const [x, c] of houses) {
    g.add(M(new THREE.BoxGeometry(.5, .45, .45), std(c), { pos: [x, .67, -1.2] }));
    g.add(M(new THREE.ConeGeometry(.42, .35, 4), std(0xc0392b), { pos: [x, 1.07, -1.2], rot: [0, Math.PI / 4, 0] }));
  }
  for (const x of [-2.6, 2.6, 0]) { g.add(M(new THREE.CylinderGeometry(.05, .06, .4, 8), dirt, { pos: [x, .65, 1.25] })); g.add(M(new THREE.SphereGeometry(.28, 14, 10), std(0x2f8f55), { pos: [x, 1.0, 1.25] })); }
  const boat = new THREE.Group(); g.add(boat);
  boat.add(M(new THREE.CylinderGeometry(.18, .1, .12, 3, 1), std(0xffffff), { rot: [0, 0, Math.PI / 2], scl: [1, 1, 2.2] }));
  boat.add(M(new THREE.ConeGeometry(.12, .3, 3), std(0xff9f43), { pos: [0, .2, 0] }));
  const drops = []; for (let i = 0; i < 14; i++) { const d = M(new THREE.SphereGeometry(.045, 8, 6), new THREE.MeshBasicMaterial({ color: 0xcff4ff, transparent: true, toneMapped: false }), { shadow: false }); g.add(d); drops.push(d); }
  g.userData.pose = t => {
    water.uniforms.time.value = t;
    const f = (t * .18) % 1; boat.position.set(-2.6 + f * 5.2, .4 + Math.sin(t * 3) * .03, .1); boat.rotation.z = Math.sin(t * 2.4) * .06;
    drops.forEach((d, i) => { const q = (t * .5 + i / 14) % 1; d.position.set(-2.8 + q * 5.6, .36 + Math.sin(q * 30 + i) * .02, ((i * 37) % 10) / 10 * 1.0 - .5); });
  };
  return g;
}
function gearGeo(R, teeth, depth = .28) {
  const s = new THREE.Shape(), r0 = R * .82, n = teeth * 4;
  for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, k = i % 4, r = (k === 1 || k === 2) ? R : r0; const x = Math.cos(a) * r, y = Math.sin(a) * r; i ? s.lineTo(x, y) : s.moveTo(x, y); }
  const hole = new THREE.Path(); hole.absarc(0, 0, R * .22, 0, Math.PI * 2, true); s.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: .03, bevelSize: .03, bevelSegments: 2, curveSegments: 6 }); g.translate(0, 0, -depth / 2); return g;
}
function makeMachine() {
  const g = new THREE.Group();
  const steel = std(0x8d99ae, { metalness: .6, roughness: .35 }), dark = std(0x2b2f45, { metalness: .5 });
  g.add(M(new RoundedBoxGeometry(4.2, .45, 1.6, 3, .08), dark, { pos: [0, .22, 0] }));
  g.add(M(new RoundedBoxGeometry(.5, 2.4, .5, 3, .06), steel, { pos: [-1.95, 1.4, -.5] }));
  const gA = M(gearGeo(.95, 12), std(C[2], { metalness: .45, roughness: .35 }), { pos: [-.7, 1.55, 0] });
  const gB = M(gearGeo(.62, 8), std(0xff9f43, { metalness: .45, roughness: .35 }), { pos: [.83, 1.55, 0] });
  const gC = M(gearGeo(.42, 6), std(0x38bdf8, { metalness: .45, roughness: .35 }), { pos: [1.15, 2.5, 0] });
  g.add(gA, gB, gC);
  for (const p of [[-.7, 1.55], [.83, 1.55], [1.15, 2.5]]) g.add(M(new THREE.CylinderGeometry(.09, .09, .5, 12), steel, { pos: [p[0], p[1], 0], rot: [Math.PI / 2, 0, 0] }));
  const cyl = M(new THREE.CylinderGeometry(.22, .22, .8, 16), steel, { pos: [1.7, .85, .3] }); g.add(cyl);
  const rod = M(new THREE.CylinderGeometry(.08, .08, .9, 10), std(0xdddddd, { metalness: .8, roughness: .2 }), { pos: [1.7, 1.4, .3] }); g.add(rod);
  const lamp = M(new THREE.SphereGeometry(.12, 12, 10), new THREE.MeshStandardMaterial({ color: 0x4ade80, emissive: 0x4ade80, emissiveIntensity: 1 }), { pos: [-1.95, 2.75, -.5] }); g.add(lamp);
  const smoke = []; for (let i = 0; i < 6; i++) { const s = M(new THREE.SphereGeometry(.12, 10, 8), new THREE.MeshStandardMaterial({ color: 0xe8ecff, transparent: true, opacity: .5 }), { shadow: false }); s.material.userData.base = .5; g.add(s); smoke.push(s); }
  g.userData.pose = t => {
    gA.rotation.z = t * 1.4; gB.rotation.z = -t * 1.4 * 12 / 8 + .2; gC.rotation.z = t * 1.4 * 12 / 6;
    rod.position.y = 1.35 + Math.sin(t * 6) * .18; lamp.material.emissiveIntensity = .6 + .6 * (Math.sin(t * 8) > 0 ? 1 : 0);
    smoke.forEach((s, i) => { const q = (t * .35 + i / 6) % 1; s.position.set(-1.95 + Math.sin(q * 6 + i) * .1, 2.9 + q * 1.4, -.5); s.scale.setScalar(.6 + q * 1.6); });
  };
  return g;
}
function makeComputer() {
  const g = new THREE.Group();
  const dark = std(0x1c2036, { roughness: .3 }), grey = std(0x8d99ae, { metalness: .4 });
  g.add(M(new RoundedBoxGeometry(4.4, .16, 1.9, 3, .05), std(0x6b4a3a), { pos: [0, .7, 0] }));
  for (const [x, z] of [[-2, -.8], [2, -.8], [-2, .8], [2, .8]]) g.add(M(new THREE.CylinderGeometry(.05, .05, .7, 8), grey, { pos: [x, .35, z] }));
  g.add(M(new RoundedBoxGeometry(2.9, 1.9, .16, 3, .05), dark, { pos: [0, 2.05, -.4] }));
  g.add(M(new THREE.CylinderGeometry(.08, .08, .5, 10), grey, { pos: [0, 1.0, -.45] }));
  g.add(M(new RoundedBoxGeometry(.9, .06, .5, 2, .02), grey, { pos: [0, .8, -.45] }));
  g.add(M(new RoundedBoxGeometry(1.8, .08, .6, 2, .03), std(0x3a3f5c), { pos: [0, .82, .45] }));
  const cv = document.createElement('canvas'); cv.width = 640; cv.height = 400; const cx = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const scr = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, transparent: true }); scr.userData.sampleColor = new THREE.Color(C[3]);
  g.add(M(new THREE.PlaneGeometry(2.7, 1.7), scr, { pos: [0, 2.05, -.315], shadow: false }));
  const R2 = rng(5), lines = Array.from({ length: 40 }, () => ({ ind: Math.floor(R2() * 4), segs: Array.from({ length: 1 + Math.floor(R2() * 4) }, () => ({ w: 30 + R2() * 110, c: ['#4ade80', '#38bdf8', '#facc15', '#f472b6', '#c4b5fd'][Math.floor(R2() * 5)] })) }));
  g.userData.pose = t => {
    cx.fillStyle = '#0b1022'; cx.fillRect(0, 0, 640, 400);
    cx.fillStyle = '#151c38'; cx.fillRect(0, 0, 640, 40);
    cx.fillStyle = '#ff5f57'; cx.beginPath(); cx.arc(22, 20, 7, 0, 7); cx.fill(); cx.fillStyle = '#febc2e'; cx.beginPath(); cx.arc(44, 20, 7, 0, 7); cx.fill(); cx.fillStyle = '#28c840'; cx.beginPath(); cx.arc(66, 20, 7, 0, 7); cx.fill();
    cx.font = '700 22px Fredoka'; cx.fillStyle = '#4ade80'; cx.fillText('▶  RUNNING', 470, 28);
    const off = (t * 70) % 26, first = Math.floor(t * 70 / 26);
    cx.save(); cx.beginPath(); cx.rect(0, 46, 640, 290); cx.clip();
    for (let i = 0; i < 13; i++) { const L = lines[(first + i) % lines.length]; let x = 50 + L.ind * 26; const y = 56 + i * 26 - off;
      cx.fillStyle = '#3b4470'; cx.fillText(String(first + i + 1).padStart(2, ' '), 10, y + 14);
      for (const s of L.segs) { cx.fillStyle = s.c; cx.fillRect(x, y + 4, s.w, 12); x += s.w + 12; } }
    cx.restore();
    const hl = 56 + 12 * 26 - off - 26; cx.fillStyle = 'rgba(74,222,128,.12)'; cx.fillRect(0, Math.max(46, hl), 640, 26);
    cx.fillStyle = '#151c38'; cx.fillRect(30, 352, 580, 24); cx.fillStyle = '#4ade80'; cx.fillRect(30, 352, 580 * ((t * .22) % 1), 24);
    cx.strokeStyle = '#4ade80'; cx.lineWidth = 5; cx.beginPath(); cx.arc(600, 28 + 0, 0, 0, 0); cx.stroke();
    tex.needsUpdate = true;
  };
  return g;
}
function windowsTex() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 512; const g = c.getContext('2d');
  g.fillStyle = '#5b4bb7'; g.fillRect(0, 0, 256, 512);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) { g.fillStyle = (x * 7 + y * 3) % 5 ? '#ffe9a8' : '#2a2463'; g.fillRect(20 + x * 58, 24 + y * 60, 40, 40); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function makeCompany() {
  const g = new THREE.Group();
  const wt = windowsTex();
  const bm = new THREE.MeshStandardMaterial({ map: wt, roughness: .5, emissive: 0xffffff, emissiveMap: wt, emissiveIntensity: .35 }); bm.userData.sampleColor = new THREE.Color(C[4]);
  g.add(M(new THREE.BoxGeometry(1.1, 2.6, 1.0), bm, { pos: [-.35, 1.3, -.2] }));
  g.add(M(new THREE.BoxGeometry(.9, 1.8, .9), bm, { pos: [.65, .9, -.1] }));
  g.add(M(new THREE.BoxGeometry(1.2, .12, 1.1), std(0x3b2f80), { pos: [-.35, 2.66, -.2] }));
  const ring = M(new THREE.TorusGeometry(2.0, .045, 8, 80), new THREE.MeshBasicMaterial({ color: C[4], toneMapped: false, transparent: true }), { rot: [-Math.PI / 2, 0, 0], pos: [0, .06, 0], shadow: false }); g.add(ring);
  const arrows = [0, 1, 2].map(() => { const a = M(new THREE.ConeGeometry(.16, .4, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true }), { shadow: false }); g.add(a); return a; });
  const ppl = [0, 1, 2, 3, 4].map(i => { const p = new THREE.Group(); const c = [0xff9f43, 0x38bdf8, 0xf472b6, 0x4ade80, 0xfacc15][i];
    p.add(M(new THREE.CapsuleGeometry(.1, .2, 4, 8), std(c), { pos: [0, .25, 0] })); p.add(M(new THREE.SphereGeometry(.09, 10, 8), std(0xffd2b0), { pos: [0, .52, 0] })); g.add(p); return p; });
  const bars = [0, 1, 2].map(i => { const b = M(new THREE.BoxGeometry(.28, 1, .28), std([0x4ade80, 0x38bdf8, 0xfacc15][i]), { pos: [1.55 + i * .36, .5, .8] }); g.add(b); return b; });
  const coin = M(new THREE.CylinderGeometry(.22, .22, .06, 24), std(0xffd166, { metalness: .7, roughness: .25 }), { pos: [-1.6, 1.0, .8], rot: [Math.PI / 2, 0, 0] }); g.add(coin);
  g.userData.pose = t => {
    arrows.forEach((a, i) => { const ang = t * .9 + i * Math.PI * 2 / 3; a.position.set(Math.cos(ang) * 2, .1, Math.sin(ang) * 2); a.rotation.set(Math.PI / 2, 0, -ang); });
    ppl.forEach((p, i) => { const ang = t * .55 + i * Math.PI * 2 / 5 + .3; p.position.set(Math.cos(ang) * 1.65, Math.abs(Math.sin(t * 8 + i)) * .04, Math.sin(ang) * 1.65); p.rotation.y = -ang; });
    bars.forEach((b, i) => { const h = .5 + i * .35 + .15 * Math.sin(t * 2 + i); b.scale.y = h; b.position.y = h / 2; });
    coin.rotation.z = t * 3; coin.position.y = 1.0 + Math.sin(t * 2) * .1;
  };
  return g;
}
const SCN = [makeRunner(), makeRiver(), makeMachine(), makeComputer(), makeCompany()];
SCN.forEach(g => { scene.add(g); g.userData.pose(0); });

// turntable + the glowing "path" shared by every scene
const table = new THREE.Group(); scene.add(table);
table.add(M(new THREE.CylinderGeometry(3.6, 3.75, .35, 72), std(0x241d4f), { pos: [0, -.18, 0] }));
const rimM = new THREE.MeshBasicMaterial({ color: 0x7c6cff, toneMapped: false, transparent: true });
table.add(M(new THREE.TorusGeometry(3.62, .03, 8, 96), rimM, { rot: [Math.PI / 2, 0, 0], pos: [0, .0, 0], shadow: false }));
const pathM = flowMat(0x3b2f80, 0xffd166, 1.0, 9, 0xffd166);
const pathMesh = M(new THREE.PlaneGeometry(6.6, .32), pathM, { pos: [0, .01, 2.35], rot: [-Math.PI / 2, 0, 0], shadow: false }); table.add(pathMesh);
const arrowHead = M(new THREE.ConeGeometry(.28, .5, 3), new THREE.MeshBasicMaterial({ color: 0xffd166, toneMapped: false, transparent: true }), { pos: [3.5, .02, 2.35], rot: [0, 0, -Math.PI / 2], shadow: false }); table.add(arrowHead);

/* ------------------------------------------------------------------ particles (morph between scenes) */
const NP = 7000;
function samplePoints(g, n) {
  g.updateMatrixWorld(true); const meshes = []; let total = 0; const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  g.traverse(m => { if (!m.isMesh || !m.geometry.attributes.position) return; const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry; const p = geo.attributes.position; let area = 0;
    for (let i = 0; i < p.count; i += 3) { a.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); b.fromBufferAttribute(p, i + 1).applyMatrix4(m.matrixWorld); c.fromBufferAttribute(p, i + 2).applyMatrix4(m.matrixWorld); area += new THREE.Triangle(a, b, c).getArea(); }
    if (area > 0) { meshes.push({ m, area }); total += area; } });
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3); let k = 0; const v = new THREE.Vector3();
  meshes.forEach((e, idx) => {
    const cnt = idx === meshes.length - 1 ? n - k : Math.round(n * e.area / total); if (cnt <= 0) return;
    const s = new MeshSurfaceSampler(e.m).build(); const mt = e.m.material; const colr = mt.userData?.sampleColor ?? mt.color ?? new THREE.Color(1, 1, 1);
    for (let i = 0; i < cnt && k < n; i++, k++) { s.sample(v); v.applyMatrix4(e.m.matrixWorld); pos.set([v.x, v.y, v.z], k * 3); col.set([colr.r, colr.g, colr.b], k * 3); }
  });
  for (; k < n; k++) { pos.set(pos.slice(0, 3), k * 3); col.set(col.slice(0, 3), k * 3); }
  return { pos, col };
}
const SHAPES = SCN.map(g => samplePoints(g, NP));
{ // cloud / galaxy start shape
  const R3 = rng(21), pos = new Float32Array(NP * 3), col = new Float32Array(NP * 3); const cA = new THREE.Color(0x8b7cff), cB = new THREE.Color(0xffd166), cc = new THREE.Color();
  for (let i = 0; i < NP; i++) { const arm = i % 3, r = Math.pow(R3(), .7) * 5.5, a = arm * 2.094 + r * .9 + R3() * .5; pos.set([Math.cos(a) * r, 1.4 + (R3() - .5) * .5 * (1.2 - r / 6), Math.sin(a) * r], i * 3); cc.copy(cA).lerp(cB, R3() * .6 + r / 12); col.set([cc.r, cc.g, cc.b], i * 3); }
  SHAPES.unshift({ pos, col });
}
// shapes index: 0 cloud, 1..5 scenes
const pGeo = new THREE.BufferGeometry();
const pPos = new Float32Array(NP * 3), pCol = new Float32Array(NP * 3), pSeed = new Float32Array(NP);
{ const R4 = rng(9); for (let i = 0; i < NP; i++) pSeed[i] = R4(); }
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3)); pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3)); pGeo.setAttribute('seed', new THREE.BufferAttribute(pSeed, 1));
const pU = { op: { value: 0 }, tex: { value: radialTex() }, size: { value: 1 } };
const points = new THREE.Points(pGeo, new THREE.ShaderMaterial({ uniforms: pU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, vertexColors: true,
  vertexShader: `uniform float size; attribute float seed; varying vec3 vC; varying float vS; void main(){ vC = color; vS = seed; vec4 mv = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mv; gl_PointSize = size*(3.+seed*5.)*(14./-mv.z); }`,
  fragmentShader: `uniform sampler2D tex; uniform float op; varying vec3 vC; varying float vS; void main(){ float a = texture2D(tex, gl_PointCoord).a; gl_FragColor = vec4(vC*1.4*a, a*op); }` }));
points.frustumCulled = false; scene.add(points);

/* ------------------------------------------------------------------ abstract glyphs + core */
function glyph(kind, color) {
  const g = new THREE.Group(); const mat = new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: true });
  const tube = (curve, r = .045, closed = false) => new THREE.Mesh(new THREE.TubeGeometry(curve, 80, r, 8, closed), mat);
  let curve;
  if (kind === 0) { curve = new THREE.LineCurve3(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(.9, 0, 0)); g.add(tube(curve)); const h = new THREE.Mesh(new THREE.ConeGeometry(.14, .3, 14), mat); h.position.x = 1.0; h.rotation.z = -Math.PI / 2; g.add(h); }
  if (kind === 1) { curve = new THREE.CatmullRomCurve3(Array.from({ length: 21 }, (_, i) => new THREE.Vector3(-1 + i * .1, Math.sin(i / 20 * Math.PI * 3) * .22, 0))); g.add(tube(curve)); }
  if (kind === 2) { curve = new THREE.EllipseCurve(0, 0, .75, .75); const c3 = new THREE.CatmullRomCurve3(curve.getPoints(60).map(p => new THREE.Vector3(p.x, p.y, 0)), true); curve = c3; g.add(tube(c3, .045, true));
    for (let i = 0; i < 10; i++) { const tth = new THREE.Mesh(new THREE.BoxGeometry(.12, .2, .06), mat); const a = i / 10 * Math.PI * 2; tth.position.set(Math.cos(a) * .86, Math.sin(a) * .86, 0); tth.rotation.z = a - Math.PI / 2; g.add(tth); } }
  if (kind === 3) { const sh = new THREE.Shape(); sh.moveTo(-.25, -.3); sh.lineTo(.3, 0); sh.lineTo(-.25, .3); sh.closePath(); const tri = new THREE.Mesh(new THREE.ShapeGeometry(sh), mat); tri.position.set(0, .45, 0); g.add(tri);
    curve = new THREE.LineCurve3(new THREE.Vector3(-1, -.3, 0), new THREE.Vector3(1, -.3, 0)); const bar = new THREE.Mesh(new THREE.BoxGeometry(2.1, .26, .06), new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: true, opacity: .25 })); bar.position.y = -.3; bar.material.userData.base = .25; g.add(bar); }
  if (kind === 4) { const pts = []; for (let k = 0; k < 3; k++) { const arc = new THREE.EllipseCurve(0, 0, .75, .75, k * 2.094 + .2, k * 2.094 + 1.75); const p = arc.getPoints(20).map(q => new THREE.Vector3(q.x, q.y, 0)); g.add(tube(new THREE.CatmullRomCurve3(p))); const h = new THREE.Mesh(new THREE.ConeGeometry(.14, .3, 12), mat); const e = p[p.length - 1], ang = k * 2.094 + 1.75; h.position.copy(e); h.rotation.z = ang; g.add(h); }
    curve = new THREE.CatmullRomCurve3(new THREE.EllipseCurve(0, 0, .75, .75).getPoints(60).map(p => new THREE.Vector3(p.x, p.y, 0)), true); }
  if (kind === 5) { curve = new THREE.CatmullRomCurve3(Array.from({ length: 80 }, (_, i) => { const a = i / 80 * Math.PI * 2; const d = 1 + Math.sin(a) ** 2; return new THREE.Vector3(1.6 * Math.cos(a) / d, 1.6 * Math.sin(a) * Math.cos(a) / d, 0); }), true); g.add(tube(curve, .06, true)); }
  const dots = Array.from({ length: 6 }, (_, i) => { const d = new THREE.Mesh(new THREE.SphereGeometry(i ? .1 - i * .012 : .14, 14, 10), new THREE.MeshBasicMaterial({ color: i ? color : 0xffffff, toneMapped: false, transparent: true })); g.add(d); return d; });
  const loopy = kind === 2 || kind === 4 || kind === 5;
  g.userData.pose = (t, speed = .5) => { dots.forEach((d, i) => { let u = t * speed - i * .025; u = loopy ? ((u % 1) + 1) % 1 : clamp(((u % 1) + 1) % 1); d.position.copy(curve.getPoint(u)); d.position.z += .02; }); if (kind === 4) g.rotation.z = -t * .6; };
  scene.add(g); return g;
}
const GLY = [0, 1, 2, 3, 4].map(i => glyph(i, C[i]));
const CORE = glyph(5, 0xffd166);
const hourglass = new THREE.Group(); { const m = std(C[5], { emissive: C[5], emissiveIntensity: .3 }); hourglass.add(M(new THREE.ConeGeometry(.35, .5, 20), m, { pos: [0, .25, 0], rot: [Math.PI, 0, 0] })); hourglass.add(M(new THREE.ConeGeometry(.35, .5, 20), m, { pos: [0, -.25, 0] })); hourglass.add(M(new THREE.CylinderGeometry(.4, .4, .06, 20), std(0xffffff), { pos: [0, .52, 0] })); hourglass.add(M(new THREE.CylinderGeometry(.4, .4, .06, 20), std(0xffffff), { pos: [0, -.52, 0] })); scene.add(hourglass); }

/* ------------------------------------------------------------------ tree */
const ROOT = new THREE.Vector3(0, -2.4, 0), FORK = new THREE.Vector3(0, -.7, 0);
const ANG = [166, 136, 106, 74, 44, 14].map(a => a * Math.PI / 180);
const NODES = ANG.map(a => new THREE.Vector3(Math.cos(a) * 8.0, -.7 + Math.sin(a) * 3.7, 0));
const branchMat = c => new THREE.ShaderMaterial({ uniforms: { prog: { value: 0 }, op: { value: 1 }, col: { value: raw(c) }, time: { value: 0 }, glow: { value: 0 } }, transparent: true, toneMapped: false, depthWrite: false,
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform float prog, op, time, glow; uniform vec3 col; varying vec2 vUv; void main(){ if (vUv.x > prog) discard;
    float p = smoothstep(.0,.1, fract(vUv.x*6. - time*.8)) * smoothstep(.3,.2, fract(vUv.x*6. - time*.8)); vec3 c = col*(1.+glow*.6) + vec3(1.)*p*.35*(.4+glow);
    gl_FragColor = vec4(c, op); }` });
const trunk = new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(ROOT, FORK), 20, .16, 12), branchMat(0xffd166)); scene.add(trunk);
const BR = NODES.map((n, i) => { const mid = new THREE.Vector3(n.x * .35, FORK.y + (n.y - FORK.y) * .9 + .5, .4); const cv = new THREE.CatmullRomCurve3([FORK.clone(), mid, n.clone()]);
  const m = new THREE.Mesh(new THREE.TubeGeometry(cv, 60, .085, 10), branchMat(C[i])); scene.add(m);
  const node = new THREE.Mesh(new THREE.SphereGeometry(.2, 18, 14), new THREE.MeshBasicMaterial({ color: C[i], toneMapped: false, transparent: true })); node.position.copy(n); scene.add(node);
  return { m, node }; });
const rootOrb = new THREE.Mesh(new THREE.SphereGeometry(.42, 24, 18), new THREE.MeshBasicMaterial({ color: 0xffd166, toneMapped: false, transparent: true })); rootOrb.position.copy(ROOT); scene.add(rootOrb);

/* ------------------------------------------------------------------ choreography */
const SC = ['sc1', 'sc2', 'sc3', 'sc4', 'sc5'];
const cam = new Track({ px: 0, py: 9, pz: 20, tx: 0, ty: 1.2, tz: 0 });
const tr = new Track({ table: 0, path: 0, cloud: 0, blur: 0, dim: 0, row: 0, glyphs: 0, merge: 0, core: 0, coreY: 1.2, tree: 0, leaves: 0, treeDim: 0, hi5: 0 });
const SCO = SCN.map(() => new Track({ o: 0, s: 1, x: 0, y: 0, z: 0, tree: 0 }));
const BRT = BR.map(() => new Track({ g: 0, glow: 0 }));
const SFX = []; const sfx = (t, type, gain = 1) => SFX.push({ t: +t.toFixed(3), type, gain });
const MORPH = []; // {a, b, T}
{ // intro & myth: a galaxy of particles
  tr.to(.2, 1.5, { cloud: 1 }, eio); tr.set(0, { blur: .4, dim: .3 }); tr.to(seg('intro').end - .6, 1, { blur: 0, dim: 0 }, eio);
  cam.to(0, 6, { px: 0, py: 5, pz: 15, ty: 1.3 }, eio); sfx(.3, 'whoosh', .7); sfx(1.0, 'chime', .6);
  const s = seg('mis').start; cam.to(s, seg('mis').end - s, { px: 2, py: 4, pz: 14 }, lin);
  sfx(st('m1') + .5, 'pop'); [0, 1, 2, 3, 4, 5, 6, 7, 8].forEach(i => sfx(st('m2') + .4 + i * .32, 'pop', .45)); sfx(en('m2') - .2, 'boing');
  sfx(st('m3') + .6, 'sweep', .8);
}
{ // five scenes connected by particle morphs
  const s1 = seg('sc1').start;
  tr.to(s1 - .6, 1.2, { table: 1, path: 1 }, eio);
  SC.forEach((id, k) => {
    const T = seg(id).start + .3; MORPH.push({ a: k, b: k + 1, T });
    SCO[k].to(T + .9, .7, { o: 1 }, eout); if (k < 4) SCO[k].to(seg(SC[k + 1]).start + .3 - .7, .6, { o: 0 }, eio);
    sfx(T - .7, 'morph', .9); sfx(T + 1.0, 'snap', .5);
    const s = seg(id).start, e = seg(id).end;
    const a0 = [-.55, .45, -.35, .3, -.4][k];
    cam.to(s - .4, 1.4, { px: Math.sin(a0) * 10.5, py: 3.6, pz: Math.cos(a0) * 10.5, tx: 0, ty: 1.25, tz: 0 }, eio);
    cam.to(s + 1.0, e - s - 1.2, { px: Math.sin(a0 + (k % 2 ? -.35 : .35)) * 10.0, pz: Math.cos(a0 + (k % 2 ? -.35 : .35)) * 10.0, py: 3.2 }, lin);
    sfx(st(id.replace('sc', 's') + 'e') - .1, 'chime', .55);
  });
  tr.to(seg('sc1').start - .4, 1.0, { cloud: 0 }, eio);
}
const ROWX = [-7.6, -3.8, 0, 3.8, 7.6];
{ // abstraction: five minis in a row, each emits its glyph; glyphs merge into the core
  const s = seg('abs').start;
  tr.to(s, 1.0, { table: 0, path: 0 }, eio);
  cam.to(s, 1.6, { px: 0, py: 2.6, pz: 17.5, tx: 0, ty: .9, tz: 0 }, eio);
  SCN.forEach((g, k) => { const T = s + .2 + k * .12; SCO[k].set(T - .01, { s: k === 4 ? 1 : .001, o: k === 4 ? 1 : 0 }); SCO[k].to(T, 1.0, { s: .34, o: 1, x: ROWX[k], y: -.6 }, eio); });
  sfx(s + .1, 'whoosh', .8);
  [0, 1, 2, 3, 4].forEach(k => sfx(st('x1') + .4 + k * dur('x1') / 5.6, 'pop', .6));
  tr.to(st('x1') + .3, 1.5, { glyphs: 1 }, lin);
  tr.to(st('x2') + .1, 1.6, { merge: 1 }, eio); sfx(st('x2') + .1, 'sweep', .9);
  tr.to(st('x2') + 1.2, .8, { core: 1 }, eback); sfx(st('x2') + 1.4, 'ding', .8);
  SCN.forEach((g, k) => SCO[k].to(st('x2') + .2, 1.0, { o: 0, s: .2, y: -2 }, eio));
}
{ // tree
  const s = seg('tree').start;
  cam.to(s, 1.6, { px: 0, py: 1.4, pz: 18.5, tx: 0, ty: .45, tz: 0 }, eio);
  tr.to(s + .2, 1.2, { coreY: -2.4 }, eio); tr.to(s + 1.0, .6, { core: 0 }, eio);
  tr.to(st('t1') + .8, 1.4, { tree: 1 }, eio); sfx(st('t1') + .8, 'grow', .8);
  const order = [['t2', [0]], ['t3', [1]], ['t4', [2, 3]], ['t5', [4]], ['t6', [5]]];
  for (const [c, list] of order) list.forEach((i, j) => {
    const T = st(c) + .1 + j * .8; BRT[i].to(T, 1.0, { g: 1 }, eio); BRT[i].to(T + 1.0, .3, { glow: 1 }, eout); BRT[i].to(T + 1.5, .8, { glow: 0 }, eio);
    sfx(T, 'grow', .6); sfx(T + 1.0, 'pop', .7);
    if (i < 5) { SCO[i].set(T - .01, { o: 0, s: .001, x: NODES[i].x + (i === 0 ? .1 : i === 1 ? .9 : 0), y: NODES[i].y + (i === 0 ? .4 : i === 1 ? -1.15 : -1.25), z: 0 }); SCO[i].to(T + .9, .6, { o: 1, s: .27 }, eback); }
  });
}
{ // method + context
  const s = seg('meth').start;
  tr.to(s, .8, { leaves: 0, treeDim: .55 }, eio);
  cam.to(s, 1.5, { py: 1.0, pz: 21, ty: 2.4 }, eio);
  sfx(st('h1') + .4, 'buzz', .6); [0, 1, 2].forEach(i => sfx(st('h2') + .2 + i * dur('h2') / 3.2, 'ding', .6));
  tr.to(st('h3e') + .2, .6, { hi5: 1, treeDim: .75 }, eio); BRT[4].to(st('h3e') + .3, .5, { glow: 1 }, eout);
  sfx(st('h4') + 1.2, 'chime', .8);
  BRT[4].to(seg('meth').end - .3, .5, { glow: 0 }, eio);
  tr.to(seg('meth').end - .3, .5, { hi5: 0, treeDim: 0 }, eio);
}
{ // the rule
  const s = seg('law').start;
  cam.to(s, 1.4, { py: 1.0, pz: 20, ty: 2.0 }, eio); cam.to(s + 1.4, 12, { px: 3, pz: 19.5 }, lin);
  BRT.forEach((b, i) => { b.to(s + .3 + i * .12, .4, { glow: 1 }, eout); });
  sfx(s + .2, 'hit', .7); sfx(seg('end').start + .3, 'outro', 1);
  tr.to(seg('end').start, .8, { blur: .8, dim: .6 }, eio);
}
// leaves visible during the tree segment
tr.to(seg('tree').start + 1, .5, { leaves: 1 }, eout);

/* ------------------------------------------------------------------ overlays */
const $ = s => document.querySelector(s);
const set = (el, o, tf = '') => { el.style.opacity = o.toFixed(3); el.style.transform = tf; el.style.visibility = o < .003 ? 'hidden' : 'visible'; };
const MEAN = [['跑', 'He <b>runs</b> every morning.'], ['流', 'The river <b>runs</b> through the town.'], ['运转', 'The engine is <b>running</b>.'], ['运行', 'The program is <b>running</b>.'], ['经营', 'She <b>runs</b> a small company.']];
$('#shelf').innerHTML = MEAN.map((m, i) => `<div class="it" style="--c:${hex(C[i])}"><i></i>${m[0]}</div>`).join('');
const MYTH = ['流', '运转', '运行', '经营', '主持', '持续', '竞选', '褪色', '管理'];
$('#myth .list').innerHTML = MYTH.map(w => `<span>${w}</span>`).join('');
const LEAF = [['身体移动', '跑', 'run a race', '逃跑', 'run away'], ['液体流动', '流', 'The river runs.', '流（鼻涕）', 'My nose is running.'], ['机器运转', '运转', 'The engine runs.'],
  ['程序运行', '运行', 'run a program'], ['组织运转', '经营 / 管理', 'run a company', '主持', 'run a meeting'], ['时间持续', '持续', 'The play ran for two years.']];
$('#leaves').innerHTML = LEAF.map((l, i) => `<div class="lf" style="--c:${hex(C[i])}"><span class="cat">${l[0]}</span><div class="m"><b>${l[1]}</b><span>${l[2]}</span></div>${l[3] ? `<div class="sub2"><b>${l[3]}</b><span>${l[4]}</span></div>` : ''}</div>`).join('');
$('#endcard .row').innerHTML = LEAF.map((l, i) => `<span style="background:${hex(C[i])}">${l[1].split(' ')[0]}</span>`).join('');
const CHIPS = [['mis', '?', '常见认知', 'One word = one meaning?'], ['sc1', '1', 'run · 跑', 'body moves'], ['sc2', '2', 'run · 流', 'liquid moves'], ['sc3', '3', 'run · 运转', 'machine works'], ['sc4', '4', 'run · 运行', 'program runs'], ['sc5', '5', 'run · 经营', 'business runs'],
  ['abs', '∞', '抽象：找共同点', 'What do they share?'], ['tree', '🌳', '词义树', 'Meaning tree'], ['meth', '★', '学习方法', 'How to learn'], ['law', '★', '底层逻辑', 'The rule']];
const _v = new THREE.Vector3();
const proj = p => { _v.copy(p).project(camera); return [(_v.x * .5 + .5) * W, (-_v.y * .5 + .5) * H]; };
function overlays(t, T) {
  set($('#title'), env(t, .5, seg('intro').end + .1, .8, .6), `translateY(${(1 - ramp(t, .5, 1.2, eout)) * 30}px)`);
  // myth: meanings pile up
  const my = env(t, st('m1') + .2, st('m3') + 1.2, .5, .6); set($('#myth'), my);
  const R5 = rng(3);
  [...document.querySelectorAll('#myth .list span')].forEach((el, i) => {
    const a = ramp(t, st('m2') + .4 + i * .32, .45, eout), x = (R5() - .5) * 900, y = 40 + R5() * 380, r = (R5() - .5) * 30;
    el.style.opacity = clamp(a * 1.5); el.style.transform = `translate(calc(-50% + ${x}px), ${y - (1 - a) * 300}px) rotate(${r * a}deg) scale(${.6 + .4 * a})`;
  });
  const sa = ramp(t, en('m2') - .2, .45, eback); $('#myth .stamp').style.transform = `scale(${sa}) rotate(${12 - (1 - sa) * 40}deg)`;
  // chip
  let best = null, ba = 0; for (const c of CHIPS) { const s = seg(c[0]); const v = env(t, s.start + .1, s.end, .35, .35); if (v > ba) { ba = v; best = c; } }
  const chip = $('#chip'); if (best && chip.dataset.k !== best[2]) { chip.dataset.k = best[2]; chip.querySelector('.num').textContent = best[1]; chip.querySelector('.cn').textContent = best[2]; chip.querySelector('.en').textContent = best[3]; }
  set(chip, ba, `translateX(${(1 - ba) * -30}px)`);
  // meaning card per scene
  let mk = -1, ma = 0; SC.forEach((id, k) => { const v = env(t, seg(id).start + 1.2, seg(id).end + .1, .4, .4); if (v > ma) { ma = v; mk = k; } });
  const mean = $('#mean'); if (mk >= 0 && mean.dataset.k != mk) { mean.dataset.k = mk; mean.style.setProperty('--mc', hex(C[mk])); mean.querySelector('.zh').innerHTML = `<b>run</b> = ${MEAN[mk][0]}`; mean.querySelector('.en').innerHTML = MEAN[mk][1]; }
  set(mean, ma, `translateY(${(1 - ma) * -20}px)`);
  if (mk >= 0) mean.querySelector('.en').style.opacity = ramp(t, st(SC[mk].replace('sc', 's') + 'e') - .2, .4, eout);
  // shelf of collected meanings
  set($('#shelf'), env(t, seg('sc1').start + 2, st('x2') + .4, .5, .5), 'translateX(-50%)');
  [...document.querySelectorAll('#shelf .it')].forEach((el, k) => { const a = ramp(t, st(SC[k].replace('sc', 's') + 'e') + .3, .45, eback); el.style.opacity = clamp(a); el.style.transform = `scale(${a})`; el.style.display = a > 0 ? 'flex' : 'none'; });
  // core
  set($('#core'), env(t, st('x2') + 1.3, seg('tree').start + .8, .5, .5));
  [...document.querySelectorAll('#core .kw span')].forEach((el, i) => { const a = ramp(t, st('x2') + 2.0 + i * .35, .4, eback); el.style.opacity = clamp(a); el.style.transform = `scale(${a})`; el.style.display = 'inline-block'; });
  // leaves
  const lv = T.leaves;
  [...document.querySelectorAll('#leaves .lf')].forEach((el, i) => {
    const g = BRT[i].get(t).g; const a = sstep(.75, 1, g) * Math.max(lv, i === 4 ? T.hi5 : 0);
    const [x, y] = proj(NODES[i]); const below = i === 0 || i === 5;
    el.style.left = x + 'px'; el.style.top = (y + (below ? 34 : -30)) + 'px'; el.style.opacity = a.toFixed(3);
    el.style.transformOrigin = below ? '50% 0' : '50% 100%';
    el.style.transform = `translate(-50%,${below ? 0 : -100}%) scale(${(.7 + .3 * a) * (i === 4 ? 1 + .12 * T.hi5 : 1)})`;
    const sub = el.querySelector('.sub2'); if (sub) sub.style.opacity = ramp(t, st(['t2', 't3', 't4', 't5', 't6'][[0, 1, 2, 2, 3, 4][i]]) + dur(['t2', 't3', 't4', 't5', 't6'][[0, 1, 2, 2, 3, 4][i]]) * .55, .5, eout);
  });
  set($('#leaves'), 1);
  { const [x, y] = proj(ROOT); const r = $('#rootlab'); r.style.top = (y + 30) + 'px'; set(r, env(t, st('t1') + .6, seg('meth').start + .2, .5, .5), 'translateX(-50%)'); }
  set($('#meth'), env(t, st('h1') + .1, seg('meth').end - .2, .5, .5));
  $('#meth .no').style.opacity = ramp(t, st('h1') + .3, .5, eout);
  ['.s1', '.s2', '.s3'].forEach((c, i) => { const a = ramp(t, st('h2') + .2 + i * dur('h2') / 3.2, .45, eback); const el = $('#meth ' + c); el.style.opacity = clamp(a); el.style.transform = `scale(${.7 + .3 * a})`; });
  set($('#ctx'), env(t, st('h3') - .1, seg('meth').end - .2, .5, .5));
  $('#ctx .why').style.opacity = ramp(t, st('h4') + .2, .5, eout);
  $('#ctx .why .r').style.transform = `scale(${ramp(t, st('h4') + 1.2, .5, eback)})`;
  set($('#law'), env(t, seg('law').start + .3, seg('end').start + .2, .6, .5));
  set($('#endcard'), env(t, seg('end').start + .3, DUR + 9, .8, .1), `translateY(${(1 - ramp(t, seg('end').start + .3, 1, eout)) * 30}px)`);
  let txt = '', s3 = 0; for (const k in TIMING.cues) { const c = TIMING.cues[k]; const a = env(t, c.start - .12, c.end + .3, .15, .2); if (a > s3) { s3 = a; txt = c.text; } }
  const subs = $('#subs'); if (subs.textContent !== txt) subs.textContent = txt; set(subs, s3, 'translateX(-50%)');
  canvas.style.filter = T.blur > .01 ? `blur(${(T.blur * 7).toFixed(2)}px) brightness(${(1 - .5 * T.dim).toFixed(3)})` : 'none';
}

/* ------------------------------------------------------------------ frame */
function render(t) {
  const c = cam.get(t), T = tr.get(t);
  camera.position.set(c.px + Math.sin(t * .23) * .08, c.py + Math.sin(t * .31) * .05, c.pz); camera.lookAt(c.tx, c.ty, c.tz); camera.updateProjectionMatrix();
  // turntable + path
  setOpacity(table, T.table); table.rotation.y = 0; pathM.uniforms.time.value = t;
  // scenes
  SCN.forEach((g, k) => { const s = SCO[k].get(t); g.userData.pose(t); g.position.set(s.x, s.y, s.z); g.scale.setScalar(Math.max(.001, s.s)); setOpacity(g, s.o); });
  // particles: cloud or morph
  let pop = T.cloud * .9; let A = 0, B = 0, p = 0, active = false;
  for (const mo of MORPH) {
    if (t > mo.T - 1.0 && t < mo.T + 1.8) { active = true; A = mo.a; B = mo.b;
      p = ramp(t, mo.T - .5, 1.5, eio); pop = Math.max(pop, Math.min(ramp(t, mo.T - 1.0, .4, eout), 1 - ramp(t, mo.T + 1.1, .6, eio)));
      if (mo.a > 0) setOpacity(SCN[mo.a - 1], Math.min(SCO[mo.a - 1].get(t).o, 1 - ramp(t, mo.T - .8, .5, eio)));
    }
  }
  if (!active && T.cloud > .01) { A = 0; B = 0; p = 0; }
  pU.op.value = pop; points.visible = pop > .003;
  if (points.visible) {
    const sa = SHAPES[A], sb = SHAPES[B], spin = t * .15;
    for (let i = 0; i < NP; i++) {
      const sd = pSeed[i], j = i * 3; let x = lerp(sa.pos[j], sb.pos[j], p), y = lerp(sa.pos[j + 1], sb.pos[j + 1], p), z = lerp(sa.pos[j + 2], sb.pos[j + 2], p);
      if (A === 0 && B === 0 || (A === 0 && p < 1)) { const w = (1 - p); const ca = Math.cos(spin * w), sn = Math.sin(spin * w); const nx = x * ca - z * sn, nz = x * sn + z * ca; x = nx; z = nz; }
      const sw = Math.sin(Math.PI * p); const ang = sw * (sd - .5) * 2.4; const ca = Math.cos(ang), sn = Math.sin(ang);
      const nx = x * ca - z * sn, nz = x * sn + z * ca; x = nx; z = nz; y += sw * (.4 + sd * 1.4) * Math.sin(sd * 40 + t * 2) ;
      pPos[j] = x; pPos[j + 1] = y; pPos[j + 2] = z;
      pCol[j] = lerp(sa.col[j], sb.col[j], p); pCol[j + 1] = lerp(sa.col[j + 1], sb.col[j + 1], p); pCol[j + 2] = lerp(sa.col[j + 2], sb.col[j + 2], p);
    }
    pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
  }
  // glyphs above the minis, then merged into the core loop
  GLY.forEach((g, k) => {
    const a = sstep(k * .15, k * .15 + .35, T.glyphs) * (1 - sstep(.55, 1, T.merge));
    g.visible = a > .003; g.userData.pose(t, k === 0 || k === 3 ? .6 : .4);
    const home = new THREE.Vector3(ROWX[k], 1.75, 0), ctr = new THREE.Vector3(0, 1.6, 0);
    g.position.lerpVectors(home, ctr, eio(T.merge)); g.scale.setScalar(Math.max(.001, .85 * eback(clamp(a))));
    g.traverse(m => { if (m.material) m.material.opacity = (m.material.userData.base ?? 1) * clamp(a * 1.4); });
  });
  CORE.visible = T.core > .003; CORE.userData.pose(t, .35); CORE.position.set(0, T.coreY === 1.2 ? 1.5 : lerp(-2.4, 1.5, (T.coreY + 2.4) / 3.6), 0);
  CORE.scale.setScalar(Math.max(.001, 1.6 * eback(clamp(T.core)))); CORE.traverse(m => { if (m.material) m.material.opacity = clamp(T.core * 1.5); });
  // tree
  const dimT = 1 - T.treeDim * .7;
  trunk.material.uniforms.prog.value = T.tree; trunk.material.uniforms.time.value = t; trunk.material.uniforms.op.value = dimT; trunk.visible = T.tree > .003;
  rootOrb.visible = T.tree > .003; rootOrb.scale.setScalar(Math.max(.001, eback(clamp(T.tree * 2))) * (1 + .06 * Math.sin(t * 3))); rootOrb.material.opacity = dimT;
  BR.forEach((b, i) => { const s = BRT[i].get(t); b.m.visible = s.g > .003; const u = b.m.material.uniforms; u.prog.value = s.g; u.time.value = t; u.glow.value = s.glow + (i === 4 ? T.hi5 : 0);
    u.op.value = i === 4 ? Math.max(dimT, T.hi5) : dimT;
    b.node.visible = s.g > .95; b.node.scale.setScalar(1 + .3 * s.glow + (i === 4 ? .4 * T.hi5 * (1 + .2 * Math.sin(t * 6)) : 0)); b.node.material.opacity = u.op.value; });
  // dim minis in tree during method
  if (t > seg('meth').start - 1) SCN.forEach((g, k) => { const s = SCO[k].get(t); setOpacity(g, s.o * (k === 4 ? Math.max(dimT, T.hi5) : dimT)); });
  hourglass.position.copy(NODES[5]).add(new THREE.Vector3(0, .9, 0)); const hg = BRT[5].get(t).g; hourglass.visible = hg > .95;
  hourglass.scale.setScalar(Math.max(.001, eback(clamp((hg - .95) * 20)) * .55)); hourglass.rotation.z = Math.floor(t / 2.5) * Math.PI + ramp(t % 2.5, 2.0, .5, eio) * Math.PI;
  camera.updateMatrixWorld(); scene.updateMatrixWorld(true);
  overlays(t, T);
  composer.render();
}

await document.fonts.ready;
window.__duration = DUR;
window.__sfx = SFX.sort((a, b) => a.t - b.t);
window.__render = render;
window.__ready = true;
const q = new URLSearchParams(location.search);
if (q.has('t')) render(parseFloat(q.get('t')));
