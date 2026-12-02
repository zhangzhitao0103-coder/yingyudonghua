import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clamp, lerp, sstep, ramp, env, eio, eout, ein, eback, lin, Track, rng, radialTex, textSprite, raw } from './lib.js';

const TIMING = await (await fetch('../narration/timing.json')).json();
const W = 1920, H = 1080, DUR = TIMING.duration;
const cue = id => TIMING.cues[id], st = id => cue(id).start, en = id => cue(id).end, dur = id => en(id) - st(id);
const seg = id => TIMING.segments.find(s => s.id === id);
{ // load every glyph before drawing any canvas text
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
const camera = new THREE.PerspectiveCamera(32, W / H, .1, 300);
const composer = new EffectComposer(renderer); composer.setPixelRatio(1); composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(W / 2, H / 2), .4, .45, .9));
composer.addPass(new OutputPass());

scene.add(new THREE.Mesh(new THREE.SphereGeometry(150, 48, 24), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, toneMapped: false,
  vertexShader: `varying vec3 vW; void main(){ vW = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `varying vec3 vW; void main(){ float y = vW.y*.5+.5;
    vec3 c = mix(vec3(.03,.04,.1), vec3(.1,.13,.32), smoothstep(.35,.95,y)); c += vec3(.12,.2,.45)*.35*exp(-pow((y-.5)/.1,2.));
    gl_FragColor = vec4(c,1.);}`,
})));
// workshop floor with grid
const floorU = { time: { value: 0 } };
const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShaderMaterial({
  uniforms: floorU, transparent: true, depthWrite: false, toneMapped: false,
  vertexShader: `varying vec3 vP; void main(){ vP = (modelMatrix*vec4(position,1.)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(vP,1.);}`,
  fragmentShader: `varying vec3 vP; void main(){
    vec2 g = abs(fract(vP.xz/2.)-.5); float l = smoothstep(.48,.5,max(g.x,g.y));
    float fade = exp(-length(vP.xz)/38.);
    vec3 c = mix(vec3(.05,.07,.16), vec3(.25,.45,.9), l*.55);
    gl_FragColor = vec4(c, (.85*fade + .0) ); }`,
}));
floor.rotation.x = -Math.PI / 2; floor.position.y = -.62; scene.add(floor);
// particles
const R = rng(11), NPt = 500, pp = new Float32Array(NPt * 3), ps = new Float32Array(NPt);
for (let i = 0; i < NPt; i++) { pp.set([(R() - .5) * 90, -2 + R() * 26, -10 - R() * 50], i * 3); ps[i] = R(); }
const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3)); pg.setAttribute('seed', new THREE.BufferAttribute(ps, 1));
const pU = { time: { value: 0 }, tex: { value: radialTex() } };
scene.add(new THREE.Points(pg, new THREE.ShaderMaterial({ uniforms: pU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  vertexShader: `uniform float time; attribute float seed; varying float vA; void main(){ vec3 p = position; p.y += sin(time*.3+seed*30.)*.6;
    vec4 mv = modelViewMatrix*vec4(p,1.); gl_Position = projectionMatrix*mv; gl_PointSize = (6.+seed*12.)*(40./-mv.z); vA = .2+.5*(.5+.5*sin(time*(.6+seed)+seed*40.)); }`,
  fragmentShader: `uniform sampler2D tex; varying float vA; void main(){ vec4 t = texture2D(tex, gl_PointCoord); gl_FragColor = vec4(vec3(.65,.8,1.)*t.a, t.a*vA); }` })));

const hemi = new THREE.HemisphereLight(0xcfe0ff, 0x2a2440, 1.15); scene.add(hemi);
const key = new THREE.DirectionalLight(0xffffff, 2.3); key.position.set(6, 12, 10); key.castShadow = true;
key.shadow.mapSize.set(4096, 2048); Object.assign(key.shadow.camera, { left: -22, right: 22, top: 8, bottom: -6, near: 1, far: 50 }); key.shadow.bias = -.0004; key.shadow.normalBias = .02;
scene.add(key); scene.add(new THREE.DirectionalLight(0x7aa8ff, 1.2).translateX(-8).translateY(6).translateZ(-8));

/* ------------------------------------------------------------------ bricks */
const CAT = {
  S: { c: 0x3a86ff, cn: '主语', en: 'Subject', ink: '#fff' }, V: { c: 0xef233c, cn: '谓语', en: 'Verb', ink: '#fff' }, O: { c: 0xff9f1c, cn: '宾语', en: 'Object', ink: '#fff' },
  adj: { c: 0x2ec4b6, cn: '定语', en: 'Attributive', ink: '#fff' }, adv: { c: 0x9b5de5, cn: '状语', en: 'Adverbial', ink: '#fff' },
  prep: { c: 0x80ed99, cn: '介词短语', en: 'Prep. phrase', ink: '#12301e' }, nonfin: { c: 0xf15bb5, cn: '非谓语', en: 'Non-finite', ink: '#fff' },
  rel: { c: 0xfee440, cn: '定语从句', en: 'Relative clause', ink: '#3a3000' }, P: { c: 0x8d99ae, cn: '', en: '', ink: '#fff' },
};
const hex = c => '#' + c.toString(16).padStart(6, '0');
const TOK = [
  { id: 'the', text: 'The', cat: 'S', core: 1, n: 1 }, { id: 'shy', text: 'shy', cat: 'adj', n: 1, head: 'boy' },
  { id: 'boy', text: 'boy', cat: 'S', core: 1, n: 1 }, { id: 'pp', text: 'in the corner', cat: 'prep', n: 3, head: 'boy' },
  { id: 'nf', text: 'wearing headphones', cat: 'nonfin', n: 2, head: 'boy' }, { id: 'adv', text: 'secretly', cat: 'adv', n: 1, head: 'likes' },
  { id: 'likes', text: 'likes', cat: 'V', core: 1, n: 1 }, { id: 'cls', text: 'classical', cat: 'adj', n: 1, head: 'music' },
  { id: 'music', text: 'music', cat: 'O', core: 1, n: 1 }, { id: 'rel', text: 'that his grandfather used to play', cat: 'rel', n: 6, head: 'music' },
  { id: 'dot', text: '.', cat: 'P', core: 1, n: 0 },
];
const GAP = .14, DEPTH = .9;
const studGeo = new THREE.CylinderGeometry(.13, .13, .12, 18);
function brickText(text, ink, hT) {
  const c = document.createElement('canvas'); const g = c.getContext('2d'); const f = '600 140px Fredoka'; g.font = f;
  const tw = Math.ceil(g.measureText(text).width); c.width = tw + 50; c.height = 190; g.font = f; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (ink === '#fff') { g.lineWidth = 10; g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineJoin = 'round'; g.strokeText(text, c.width / 2, 100); }
  g.fillStyle = ink; g.fillText(text, c.width / 2, 100);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false });
  return { mesh: new THREE.Mesh(new THREE.PlaneGeometry(hT * c.width / c.height, hT), m), w: hT * c.width / c.height };
}
const bricks = {};
for (const tk of TOK) {
  const h = tk.cat === 'P' ? .5 : tk.core ? 1.3 : .72, cat = CAT[tk.cat];
  const hT = tk.cat === 'P' ? .5 : tk.core ? .62 : .5;
  const txt = brickText(tk.text, cat.ink, hT);
  const w = tk.cat === 'P' ? .5 : Math.max(.95, txt.w + .3);
  const g = new THREE.Group(); const body = new THREE.Group(); g.add(body);
  const mat = new THREE.MeshStandardMaterial({ color: cat.c, roughness: .34, metalness: 0, transparent: true });
  const geo = new RoundedBoxGeometry(w, h, DEPTH, 4, .07); geo.translate(0, h / 2, 0);
  const box = new THREE.Mesh(geo, mat); box.castShadow = box.receiveShadow = true; body.add(box);
  const nS = Math.max(1, Math.round((w - .2) / .5));
  for (let i = 0; i < nS; i++) for (const z of [-.2, .2]) {
    const s = new THREE.Mesh(studGeo, mat); s.position.set(nS > 1 ? (i - (nS - 1) / 2) * ((w - .4) / (nS - 1)) : 0, h + .06, z); s.castShadow = true; body.add(s);
  }
  txt.mesh.position.set(0, h / 2, DEPTH / 2 + .005); body.add(txt.mesh);
  let tag = null;
  if (!tk.core) { tag = textSprite(cat.cn, { size: 52, height: .56, color: '#0b0f24', bg: hex(cat.c), pad: 14 }); tag.position.y = h + .7; g.add(tag); }
  else if (tk.id !== 'the' && tk.id !== 'dot') { tag = textSprite(`${cat.cn} ${tk.cat}`, { size: 52, height: .56, color: hex(cat.c), bg: 'rgba(10,14,36,.85)', pad: 14 }); tag.position.set(0, -.55, 1.25); g.add(tag); }
  scene.add(g);
  bricks[tk.id] = { tk, g, body, mat, txt: txt.mesh, tag, w, h, col: new THREE.Color(cat.c) };
}
// baseplate
const plate = new THREE.Mesh(new RoundedBoxGeometry(48, .3, 2.0, 3, .06), new THREE.MeshStandardMaterial({ color: 0x3b4a7a, roughness: .6 }));
plate.position.y = -.15; plate.receiveShadow = true; scene.add(plate);
{ const n = 96; const im = new THREE.InstancedMesh(studGeo, new THREE.MeshStandardMaterial({ color: 0x46578c, roughness: .6 }), n * 3); const m4 = new THREE.Matrix4(); let k = 0;
  for (let i = 0; i < n; i++) for (const z of [-.7, 0, .7]) { m4.makeTranslation(-23.75 + i * .5, .03, z); im.setMatrixAt(k++, m4); } im.receiveShadow = true; scene.add(im); }
// gantry
const metal = new THREE.MeshStandardMaterial({ color: 0x9aa6c4, roughness: .35, metalness: .7 });
const beam = new THREE.Mesh(new THREE.BoxGeometry(60, .25, .35), metal); beam.position.set(0, 7.2, 0); scene.add(beam);
const stripe = new THREE.Mesh(new THREE.BoxGeometry(60, .06, .36), new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: 0x6a4a00, roughness: .4 })); stripe.position.set(0, 7.05, 0); scene.add(stripe);

// claw factory (one per removal)
function makeClaw() {
  const g = new THREE.Group();
  const yellow = new THREE.MeshStandardMaterial({ color: 0xffc233, roughness: .35, metalness: .4 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b2f45, roughness: .4, metalness: .6 });
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, 1, 8), dark); g.add(cable);
  const trolley = new THREE.Mesh(new THREE.BoxGeometry(.7, .35, .6), yellow); g.add(trolley);
  const hub = new THREE.Mesh(new THREE.BoxGeometry(1, .22, .7), yellow); hub.castShadow = true; g.add(hub);
  const hubStripe = new THREE.Mesh(new THREE.BoxGeometry(1, .06, .71), dark); g.add(hubStripe);
  const light = new THREE.Mesh(new THREE.SphereGeometry(.07, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff3b3b, toneMapped: false })); g.add(light);
  const fingers = [-1, 1].map(s => { const f = new THREE.Mesh(new THREE.BoxGeometry(.07, .62, .5), dark); f.castShadow = true; g.add(f); return f; });
  g.userData.set = (x, y, w, open, blink) => {
    const top = 7.2;
    trolley.position.set(x, top - .25, 0);
    cable.position.set(x, (top + y + .2) / 2, 0); cable.scale.y = Math.max(.01, top - y - .2);
    hub.position.set(x, y + .2, 0); hub.scale.x = Math.max(.6, w * .8); hubStripe.position.copy(hub.position); hubStripe.scale.x = Math.max(.61, w * .8 + .01);
    light.position.set(x, y + .36, 0); light.material.color.setHex(blink ? 0xff3b3b : 0x5a1010);
    fingers.forEach((f, i) => { f.position.set(x + (i ? 1 : -1) * (w / 2 + .07 + .3 * open), y - .1, 0); f.rotation.z = (i ? -1 : 1) * .25 * open; });
  };
  scene.add(g); return g;
}
// dependency arcs
const arcs = {};
for (const tk of TOK) if (tk.head) {
  const U = { prog: { value: 0 }, op: { value: 1 }, col: { value: raw(CAT[tk.cat].c) }, time: { value: 0 } };
  const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform float prog, op, time; uniform vec3 col; varying vec2 vUv; void main(){ if(vUv.x>prog) discard;
      float d = step(.5, fract(vUv.x*10.-time*1.2)); gl_FragColor = vec4(mix(col, vec3(1.), d*.3), op); }` }));
  const head = new THREE.Mesh(new THREE.ConeGeometry(.12, .3, 14), new THREE.MeshBasicMaterial({ color: CAT[tk.cat].c, transparent: true, toneMapped: false }));
  scene.add(m, head); arcs[tk.id] = { m, U, head };
}
// skyline bar (connects the tops of the core bricks)
const sky = new THREE.Mesh(new THREE.BoxGeometry(1, .07, .07), new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, toneMapped: false }));
scene.add(sky);
const skyGlow = new THREE.Mesh(new THREE.BoxGeometry(1, .3, .3), new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: .2, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
scene.add(skyGlow);

/* ------------------------------------------------------------------ choreography */
const BT = {}; for (const tk of TOK) BT[tk.id] = new Track({ g: 1, y: 0, dim: 0, glow: 0, tag: 0, arc: 0, bump: 0 });
const MODS = TOK.filter(t => !t.core).map(t => t.id);
const misc = new Track({ sky: 0, blur: 0, dim: 0, coreTag: 0 });
const cam = new Track({ th: -.7, hy: .5, k: 1.35, ty: .7 });
const SFX = []; const sfx = (t, type, gain = 1) => SFX.push({ t: +t.toFixed(3), type, gain });
const CLAWS = []; const LEG = {}; // legend state times
const bounce = p => { const n1 = 7.5625, d1 = 2.75; if (p < 1 / d1) return n1 * p * p; if (p < 2 / d1) return n1 * (p -= 1.5 / d1) * p + .75; if (p < 2.5 / d1) return n1 * (p -= 2.25 / d1) * p + .9375; return n1 * (p -= 2.625 / d1) * p + .984375; };
function insert(id, T, { arc = true, fast = false } = {}) {
  const b = BT[id];
  b.set(T - .01, { y: 9 }); b.to(T, fast ? .45 : .6, { g: 1 }, eio);
  b.to(T + (fast ? .15 : .25), fast ? .55 : .75, { y: 0 }, bounce);
  sfx(T + .2, 'drop', .5); sfx(T + (fast ? .45 : .62), 'snap', .9);
  b.to(T + .9, .4, { tag: 1 }, eout);
  if (arc) b.to(T + 1.0, .7, { arc: 1 }, eio);
}
function remove(id, T, claw = true) {
  const b = BT[id];
  b.to(T + .1, .3, { arc: 0 }, eio); b.to(T + .4, .3, { tag: 0 }, eio);
  b.to(T + .55, .15, { glow: 1 }, eout); b.to(T + .75, .5, { glow: 0 }, eio);
  b.to(T + .8, 1.2, { y: 10 }, ein); b.to(T + 1.5, .8, { g: 0 }, eio);
  if (claw) { CLAWS.push({ id, T, g: makeClaw() }); sfx(T - .1, 'servo', .6); sfx(T + .58, 'clamp', .9); sfx(T + .8, 'servo', .7); }
}

{ // intro: the finished long sentence, seen from a low orbit
  misc.set(0, { blur: .7, dim: .5 });
  cam.to(0, 6, { th: -.32, hy: .3, k: 1.05 }, eio);
  sfx(.3, 'whoosh', .7); sfx(1.0, 'chime', .6);
}
{ // myth
  const s = seg('mis').start;
  misc.to(s - .2, .9, { blur: 0, dim: 0 }, eio);
  cam.to(s, seg('mis').end - s, { th: .3, hy: .16 }, lin);
  sfx(st('m1') + .3, 'pop'); sfx(st('m1') + 2.6, 'boing');
  // x-ray: modifiers fade, core glows
  for (const id of MODS) BT[id].to(st('m2') + 1.0, .8, { dim: 1 }, eio);
  for (const id of ['the', 'boy', 'likes', 'music']) BT[id].to(st('m2') + 1.0, .8, { glow: .8 }, eio);
  misc.to(st('m2') + 1.4, .8, { sky: 1 }, eio); sfx(st('m2') + 1.0, 'xray', .9);
  sfx(st('m2') + 2.4, 'ding', .7);
}
{ // back to the core: modifiers blast off
  const s = seg('core').start;
  misc.to(s, .5, { sky: 0 }, eio);
  MODS.forEach((id, i) => { BT[id].to(s + .1 + i * .06, 1.0, { y: 10 }, ein); BT[id].to(s + .9, .9, { g: 0 }, eio); BT[id].to(s + 1.4, .1, { dim: 0 }, lin); });
  for (const id of ['the', 'boy', 'likes', 'music']) BT[id].to(s, .5, { glow: 0 }, eio);
  sfx(s + .1, 'hit', .8); sfx(s + .3, 'whoosh', .9);
  cam.to(s, 2.0, { th: 0, hy: .26, k: 1.0, ty: .75 }, eio);
  // b2: read the core sentence brick by brick
  const words = ['the', 'boy', 'likes', 'music'];
  words.forEach((id, i) => { const T = st('b2') + .1 + i * dur('b2') / 4.6; BT[id].to(T, .18, { bump: 1 }, eout); BT[id].to(T + .18, .35, { bump: 0 }, eio); sfx(T, 'snap', .5); });
  // b3: labels for S / V / O
  [['boy', 0], ['likes', .36], ['music', .68]].forEach(([id, f]) => { const T = st('b3') + f * dur('b3'); BT[id].to(T, .45, { tag: 1, glow: .6 }, eback); BT[id].to(T + .8, .6, { glow: 0 }, eio); sfx(T, 'pop', .7); });
  for (const id of ['the', 'boy', 'likes', 'music']) BT[id].to(st('b4') + .2, .6, { glow: .7 }, eio);
  misc.to(st('b4') + .3, .7, { sky: 1 }, eio); sfx(st('b4') + .3, 'ding', .7);
  for (const id of ['the', 'boy', 'likes', 'music']) BT[id].to(en('b4') + .6, .5, { glow: 0 }, eio);
  misc.to(en('b4') + .6, .5, { sky: 0 }, eio);
}
{ // add modifiers step by step
  const steps = [['a1', [['shy', .3], ['cls', .62]]], ['a2', [['adv', .3]]], ['a3', [['pp', .32]]], ['a4', [['nf', .32]]], ['a5', [['rel', .32]]]];
  for (const [c, list] of steps) {
    sfx(st(c) - .05, 'whoosh', .5);
    for (const [id, f] of list) { const T = st(c) + f * dur(c) - .3; insert(id, T); LEG[TOK.find(t => t.id === id).cat] ??= T + .6; }
  }
  // older arcs settle back a little while new ones draw
  for (const id of MODS) BT[id].to(seg('add').end - .5, .6, { arc: .55 }, eio);
  cam.to(seg('add').start, seg('add').end - seg('add').start, { th: .1, hy: .22 }, lin);
}
{ // the long sentence
  const s = seg('long').start;
  sfx(st('g1') + .2, 'chime', .7);
  const order = TOK.map(t => t.id);
  order.forEach((id, i) => { const T = st('g2') + .1 + (i / order.length) * (dur('g2') - .4); BT[id].to(T, .2, { bump: .8 }, eout); BT[id].to(T + .2, .4, { bump: 0 }, eio); });
  // x-ray: low camera so the three tall core bricks read as a skyline
  cam.to(st('g3') - .3, 2.2, { th: .3, hy: .07, k: .97, ty: .9 }, eio);
  for (const id of MODS) BT[id].to(st('g3') + 1.6, .8, { dim: .6, arc: 1 }, eio);
  for (const id of ['the', 'boy', 'likes', 'music']) BT[id].to(st('g3') + 1.6, .8, { glow: .8 }, eio);
  misc.to(st('g3') + 3.0, .8, { sky: 1 }, eio); sfx(st('g3') + 1.6, 'xray', .9); sfx(st('g3') + 3.1, 'ding', .7);
  for (const id of MODS) BT[id].to(seg('long').end - .4, .6, { dim: 0, arc: 0 }, eio);
  for (const id of ['the', 'boy', 'likes', 'music']) BT[id].to(seg('long').end - .4, .6, { glow: 0 }, eio);
  misc.to(seg('long').end - .4, .6, { sky: 0 }, eio);
}
const REMOVE = [['d2', ['rel']], ['d3', ['nf']], ['d4', ['pp']], ['d5', ['adv']], ['d6', ['shy', 'cls']]];
const LEGOFF = {};
{ // mechanical disassembly
  const s = seg('dis').start;
  cam.to(s, 1.6, { th: .12, hy: .3, k: 1.0, ty: 1.4 }, eio); sfx(s + .1, 'whoosh', .7); sfx(st('d1') + .5, 'alarm', .6);
  for (const [c, ids] of REMOVE) { ids.forEach(id => remove(id, st(c) + .05)); LEGOFF[TOK.find(t => t.id === ids[0]).cat] = st(c) + 1.2; }
  cam.to(st('d7') - .5, 1.6, { th: 0, hy: .24, ty: .8 }, eio);
  for (const id of ['the', 'boy', 'likes', 'music']) { BT[id].to(st('d7') + .6, .5, { glow: .8 }, eio); BT[id].to(en('d7') + .6, .6, { glow: 0 }, eio); }
  sfx(st('d7') + .6, 'chime', .8);
}
{ // re-assemble with the method
  const s = seg('re').start;
  for (const id of ['the', 'boy', 'likes', 'music']) { BT[id].to(st('r1') + .5, .5, { glow: .8 }, eio); }
  misc.to(st('r1') + .6, .6, { sky: 1 }, eio); sfx(st('r1') + .5, 'ding', .7);
  MODS.forEach((id, i) => insert(id, st('r2') + .2 + i * .32, { fast: true }));
  misc.to(st('r2') + .1, .5, { sky: 0 }, eio);
  for (const id of ['the', 'boy', 'likes', 'music']) BT[id].to(st('r2') + .1, .5, { glow: 0 }, eio);
  cam.to(s, seg('re').end - s, { th: -.12, hy: .2 }, lin);
}
{ // the rule
  const s = seg('law').start;
  sfx(s + .2, 'hit', .7);
  cam.to(s, seg('law').end - s + 6, { th: .38, hy: .1, k: .95, ty: .3 }, lin);
  for (const id of MODS) BT[id].to(s + .3, .8, { dim: .55 }, eio);
  for (const id of ['the', 'boy', 'likes', 'music']) BT[id].to(s + .3, .8, { glow: .8 }, eio);
  misc.to(s + .6, .8, { sky: 1 }, eio);
  misc.to(seg('end').start, .8, { blur: .8, dim: .6 }, eio);
  sfx(seg('end').start + .2, 'outro', 1);
}

/* ------------------------------------------------------------------ layout */
function layout(t) {
  const S = {}; let total = 0;
  for (const tk of TOK) { const s = BT[tk.id].get(t); S[tk.id] = s; total += (bricks[tk.id].w + GAP) * s.g; }
  total -= GAP; let x = -total / 2;
  const X = {};
  for (const tk of TOK) { const s = S[tk.id], w = bricks[tk.id].w; X[tk.id] = x + (w * s.g) / 2; x += (w + GAP) * s.g; }
  return { S, X, total };
}

/* ------------------------------------------------------------------ overlays */
const $ = s => document.querySelector(s);
const set = (el, o, tf = '') => { el.style.opacity = o.toFixed(3); el.style.transform = tf; el.style.visibility = o < .003 ? 'hidden' : 'visible'; };
const MODCATS = ['adj', 'adv', 'prep', 'nonfin', 'rel'];
$('#legend').innerHTML = MODCATS.map(c => `<div class="it" data-c="${c}" style="--c:${hex(CAT[c].c)}"><i></i>${CAT[c].cn}<span class="x"></span></div>`).join('');
$('#endcard .cats').innerHTML = MODCATS.map(c => `<span style="background:${hex(CAT[c].c)}">${CAT[c].cn}</span>`).join('');
const CHIPS = [
  ['mis', null, '!', '常见误区', 'Misconception'], ['core', null, '0', '核心句', 'S · V · O'],
  ['add', 'a1', '+1', '加定语', 'Attributive'], ['add', 'a2', '+2', '加状语', 'Adverbial'], ['add', 'a3', '+3', '加介词短语', 'Prep. phrase'],
  ['add', 'a4', '+4', '加非谓语', 'Non-finite'], ['add', 'a5', '+5', '加定语从句', 'Relative clause'], ['long', null, '18', '长难句', 'Long sentence'],
  ['dis', null, '−', '机械拆解', 'Disassembly'], ['re', null, '↺', '模块重组', 'Reassembly'], ['law', null, '★', '核心原则', 'The Rule'],
];
function chipRange(c) {
  if (!c[1]) { const s = seg(c[0]); return [s.start, s.end]; }
  const i = ['a1', 'a2', 'a3', 'a4', 'a5'].indexOf(c[1]); const a = i === 0 ? seg('add').start : st(c[1]) - .2; const b = i === 4 ? seg('add').end : st(['a1', 'a2', 'a3', 'a4', 'a5'][i + 1]) - .2; return [a, b];
}
function overlays(t, L) {
  const sub = (a, b) => env(t, a, b, .4, .4);
  set($('#title'), env(t, .5, seg('intro').end + .1, .8, .6), `translateY(${(1 - ramp(t, .5, 1.2, eout)) * 30}px)`);
  set($('#myth'), env(t, st('m1') + .2, st('m2') + .6, .5, .5), `translateX(-50%) scale(${.9 + .1 * eback(ramp(t, st('m1') + .2, .6, lin))})`);
  const sa = ramp(t, st('m1') + 2.5, .45, eback); $('#myth .stamp').style.transform = `scale(${sa}) rotate(${12 - (1 - sa) * 40}deg)`;
  set($('#truth'), env(t, st('m2') + 2.2, seg('mis').end + .2, .5, .5), `translateX(-50%) scale(${.8 + .2 * eback(ramp(t, st('m2') + 2.2, .6, lin))})`);
  // chip
  let best = null, ba = 0;
  for (const c of CHIPS) { const [a, b] = chipRange(c); const v = env(t, a + .1, b, .35, .35); if (v > ba) { ba = v; best = c; } }
  const chip = $('#chip');
  if (best && chip.dataset.k !== best[3]) { chip.dataset.k = best[3]; chip.querySelector('.num').textContent = best[2]; chip.querySelector('.cn').textContent = best[3]; chip.querySelector('.en').textContent = best[4]; }
  const lawOn = env(t, seg('law').start + .2, DUR + 9, .6, .1), methOn = sub(st('r1') - .1, seg('re').end - .2);
  set(chip, ba * (1 - methOn), `translateX(${(1 - ba) * -30}px)`);
  // counters
  const words = Math.round(TOK.reduce((s, tk) => s + tk.n * L.S[tk.id].g, 0));
  const cOn = env(t, seg('core').start + 1.5, seg('law').start, .5, .5);
  set($('#counter'), cOn); $('#counter .len b').textContent = words;
  $('#counter .len b').style.color = words > 4 ? '#ff6b8b' : '#fff';
  // legend (modifier categories)
  const lOn = env(t, seg('add').start + .5, seg('re').end - .2, .5, .5);
  set($('#legend'), lOn * (1 - methOn));
  document.querySelectorAll('#legend .it').forEach(el => {
    const c = el.dataset.c, on = LEG[c] !== undefined && t >= LEG[c], off = LEGOFF[c] !== undefined && t >= LEGOFF[c] && t < st('r2');
    el.classList.toggle('off', !on || off); el.querySelector('.x').textContent = off ? '✓ 已拆' : '';
    el.style.transform = `scale(${on && t < LEG[c] + .5 ? 1 + .25 * Math.sin((t - LEG[c]) / .5 * Math.PI) : 1})`;
  });
  set($('#method'), methOn);
  ['.s1', '.s2'].forEach((s, i) => { const a = ramp(t, i ? st('r2') : st('r1') + .1, .5, eback); const el = $('#method ' + s); el.style.opacity = clamp(a); el.style.transform = `scale(${.7 + .3 * a})`; });
  set($('#law'), env(t, seg('law').start + .3, seg('end').start + .2, .6, .5));
  $('#law .l2').style.opacity = ramp(t, st('l2') - .1, .6, eout);
  set($('#endcard'), env(t, seg('end').start + .3, DUR + 9, .8, .1), `translateY(${(1 - ramp(t, seg('end').start + .3, 1, eout)) * 30}px)`);
  // live sentence
  const present = TOK.filter(tk => L.S[tk.id].g > .5 && L.S[tk.id].y < 4);
  const html = present.filter(tk => tk.id !== 'dot').map(tk => `<span style="color:${hex(CAT[tk.cat].c)}">${tk.text}</span>`).join(' ') + '.';
  const sent = $('#sent'); if (sent.dataset.h !== html) { sent.innerHTML = html; sent.dataset.h = html; sent.style.fontSize = (present.length > 8 ? 33 : present.length > 5 ? 38 : 44) + 'px'; }
  set(sent, env(t, seg('core').start + 1.8, seg('law').start + .2, .5, .5), 'translateX(-50%)');
  // subtitles
  let txt = '', s3 = 0;
  for (const k in TIMING.cues) { const c = TIMING.cues[k]; const a = env(t, c.start - .12, c.end + .3, .15, .2); if (a > s3) { s3 = a; txt = c.text; } }
  const subs = $('#subs'); if (subs.textContent !== txt) subs.textContent = txt; set(subs, s3, 'translateX(-50%)');
  const M = misc.get(t);
  canvas.style.filter = M.blur > .01 ? `blur(${(M.blur * 7).toFixed(2)}px) brightness(${(1 - .5 * M.dim).toFixed(3)})` : 'none';
}

/* ------------------------------------------------------------------ frame */
const dim = new THREE.Color(0x3c4466), tmp = new THREE.Color();
function render(t) {
  const L = layout(t);
  // camera frames the whole sentence
  const c = cam.get(t), fovH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
  const d = Math.max(8.5, (L.total / 2 + 1.1) / fovH) * c.k;
  camera.position.set(Math.sin(c.th) * d + Math.sin(t * .2) * .1, c.ty + d * c.hy + Math.sin(t * .27) * .05, Math.cos(c.th) * d);
  camera.lookAt(0, c.ty, 0); camera.updateProjectionMatrix();
  for (const tk of TOK) {
    const b = bricks[tk.id], s = L.S[tk.id];
    b.g.visible = s.y < 9.5; b.g.position.set(L.X[tk.id], s.y, 0);
    b.body.position.y = s.bump * .35; b.body.rotation.z = s.y > .01 ? Math.sin(s.y * 1.3) * .08 : 0;
    tmp.copy(b.col).lerp(dim, s.dim * .7); b.mat.color.copy(tmp); b.mat.opacity = 1 - s.dim * .55;
    b.mat.emissive.copy(b.col).multiplyScalar(s.glow * .45 + s.bump * .3);
    b.txt.material.opacity = 1 - s.dim * .6;
    if (b.tag) { b.tag.visible = s.tag > .01; b.tag.material.opacity = s.tag * (1 - s.dim * .5); b.tag.scale.copy(b.tag.userData.baseScale).multiplyScalar((.6 + .4 * s.tag) * clamp(d / 18, .5, 1.25)); }
  }
  // arcs
  for (const id in arcs) {
    const A = arcs[id], s = L.S[id], b = bricks[id], hb = bricks[bricks[id].tk.head];
    const on = s.arc > .01 && s.y < .5; A.m.visible = A.head.visible = on; if (!on) continue;
    const x0 = L.X[id], x1 = L.X[b.tk.head], y0 = b.h + .25 + b.body.position.y, y1 = hb.h + .25;
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x0, y0, 0), new THREE.Vector3((x0 + x1) / 2, Math.max(y0, y1) + .55 + Math.abs(x1 - x0) * .14, 0), new THREE.Vector3(x1, y1 + .12, 0));
    A.m.geometry.dispose(); A.m.geometry = new THREE.TubeGeometry(curve, 40, .05, 8, false);
    A.U.prog.value = Math.min(1, s.arc / .55) ; A.U.op.value = Math.min(1, .4 + s.arc); A.U.time.value = t;
    const tip = curve.getPoint(Math.min(1, s.arc / .55)), tan = curve.getTangent(Math.min(.999, s.arc / .55));
    A.head.position.copy(tip); A.head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tan); A.head.material.opacity = A.U.op.value;
  }
  // skyline
  const M = misc.get(t); sky.visible = skyGlow.visible = M.sky > .01;
  if (sky.visible) { const a = L.X.the - bricks.the.w / 2, z = L.X.music + bricks.music.w / 2, w = (z - a) * eio(clamp(M.sky * 1.2));
    for (const m of [sky, skyGlow]) { m.position.set(a + w / 2, 1.3 + .32, 0); m.scale.x = Math.max(.01, w); }
    sky.material.opacity = M.sky; skyGlow.material.opacity = .25 * M.sky; }
  // claws
  for (const C of CLAWS) {
    const on = t > C.T - .2 && t < C.T + 2.6; C.g.visible = on; if (!on) continue;
    const b = bricks[C.id], s = L.S[C.id];
    const x = L.X[C.id], grip = ramp(t, C.T + .45, .2, eio);
    const yDesc = lerp(7.0, b.h + .1, ramp(t, C.T - .2, .7, eio));
    const y = t < C.T + .8 ? yDesc : b.h + .1 + s.y;
    C.g.userData.set(x, y, b.w, 1 - grip, Math.floor(t * 6) % 2 === 0);
  }
  { const dS = seg('dis'); const a = env(t, dS.start - .5, dS.end, .8, .8); beam.visible = stripe.visible = a > .01; beam.position.y = stripe.position.y = 7.2 + (1 - a) * 4; stripe.position.y -= .15; }
  floorU.time.value = t; pU.time.value = t;
  camera.updateMatrixWorld(); scene.updateMatrixWorld(true);
  overlays(t, L);
  composer.render();
}

/* ------------------------------------------------------------------ boot */
await document.fonts.ready;
window.__duration = DUR;
window.__sfx = SFX.sort((a, b) => a.t - b.t);
window.__render = render;
window.__ready = true;
const q = new URLSearchParams(location.search);
if (q.has('t')) render(parseFloat(q.get('t')));
if (q.has('play')) { const t0 = performance.now() - (parseFloat(q.get('play')) || 0) * 1000; const loop = () => { render((performance.now() - t0) / 1000 % DUR); requestAnimationFrame(loop); }; loop(); }
