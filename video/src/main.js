import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { clamp, lerp, sstep, ramp, env, eio, eout, ein, eback, lin, Track, rng, radialTex, textSprite } from './lib.js';
import { makeRoom } from './room.js';
import { Timeline, makeEye, X, XE0, XE1, X805, X900, XNOW } from './timeline.js';

const TIMING = await (await fetch('../narration/timing.json')).json();
const W = 1920, H = 1080;
const cue = id => TIMING.cues[id];
const st = id => cue(id).start, en = id => cue(id).end;
const seg = id => TIMING.segments.find(s => s.id === id);
const DUR = TIMING.duration;
// load every glyph that will ever be drawn (canvas sprites + HTML overlays) before building anything
{
  const src = (await Promise.all(['main.js', 'timeline.js', 'index.html'].map(f => fetch(f).then(r => r.text())))).join('');
  const text = src + Object.values(TIMING.cues).map(c => c.text).join('');
  const glyphs = [...new Set(text)].join('');
  await Promise.all(['400 40px "Noto Sans SC"', '700 40px "Noto Sans SC"', '900 40px "Noto Sans SC"', '500 40px Fredoka', '600 40px Fredoka', '700 40px Fredoka'].map(f => document.fonts.load(f, glyphs)));
}

/* ------------------------------------------------------------------ renderer */
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(W, H, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, W / H, .1, 200);

const composer = new EffectComposer(renderer);
composer.setPixelRatio(1); composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(W / 2, H / 2), .38, .45, .92);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// sky dome
const skyU = { day: { value: 0 } };
const dome = new THREE.Mesh(new THREE.SphereGeometry(90, 48, 24), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, uniforms: skyU, toneMapped: false,
  vertexShader: `varying vec3 vW; void main(){ vW = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform float day; varying vec3 vW; void main(){
    float y = vW.y*.5+.5;
    vec3 top = mix(vec3(.06,.07,.2), vec3(.12,.2,.42), day), bot = mix(vec3(.02,.03,.09), vec3(.05,.08,.2), day);
    vec3 c = mix(bot, top, smoothstep(.2,.9,y));
    c += vec3(.25,.12,.45)*.35*exp(-pow((y-.5)/.12,2.));
    gl_FragColor = vec4(c,1.);}`,
}));
scene.add(dome);

// floating particles (deterministic)
const R = rng(7); const NP = 700; const pp = new Float32Array(NP * 3), ps = new Float32Array(NP);
for (let i = 0; i < NP; i++) { const a = R() * Math.PI * 2, r = 8 + R() * 30; pp.set([Math.cos(a) * r, -6 + R() * 22, Math.sin(a) * r - 6], i * 3); ps[i] = R(); }
const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3)); pg.setAttribute('seed', new THREE.BufferAttribute(ps, 1));
const pU = { time: { value: 0 }, tex: { value: radialTex() } };
scene.add(new THREE.Points(pg, new THREE.ShaderMaterial({
  uniforms: pU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  vertexShader: `uniform float time; attribute float seed; varying float vA;
    void main(){ vec3 p = position; p.y += sin(time*.3+seed*30.)*.6; p.x += cos(time*.2+seed*20.)*.5;
      vec4 mv = modelViewMatrix*vec4(p,1.); gl_Position = projectionMatrix*mv; gl_PointSize = (6.+seed*14.)*(30./-mv.z);
      vA = .25+.55*(.5+.5*sin(time*(.6+seed)+seed*40.)); }`,
  fragmentShader: `uniform sampler2D tex; varying float vA; void main(){ vec4 t = texture2D(tex, gl_PointCoord); gl_FragColor = vec4(vec3(.65,.8,1.)*t.a, t.a*vA); }`,
})));

// lights
const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x30244a, 1.3); scene.add(hemi);
const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(4, 8, 6); key.castShadow = true;
key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -3, near: 1, far: 30 }); key.shadow.bias = -.0005; key.shadow.normalBias = .02;
scene.add(key);
const rim = new THREE.DirectionalLight(0x7aa8ff, 1.4); rim.position.set(-6, 5, -6); scene.add(rim);

/* ------------------------------------------------------------------ world */
const R0 = makeRoom(); const room = R0.room; scene.add(room);
const TL = new Timeline({ eyeH: 1.45, eyeScale: .95 }); TL.g.position.set(0, -.82, 3.55); TL.g.scale.setScalar(.86); scene.add(TL.g);
// comparison: four stacked mini timelines
const minis = [0, 1, 2, 3].map(i => { const m = new Timeline({ labels: false, eyeH: .62, eyeScale: .55 }); m.g.scale.setScalar(.72); scene.add(m.g); return m; });
const MINI_Y = [2.55, 1.35, .15, -1.05];
minis.forEach((m, i) => m.g.position.set(1.15, MINI_Y[i], 2.6));
const column = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, toneMapped: false, uniforms: { op: { value: 0 }, time: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform float op, time; varying vec2 vUv; void main(){
    float edge = smoothstep(.04,.0,min(vUv.x,1.-vUv.x)); float dash = step(.5, fract(vUv.y*22.-time*.8));
    gl_FragColor = vec4(1.,.6,.3, op*(.1 + .8*edge*dash)); }`,
}));
scene.add(column);
const colLabel = textSprite('动作 E 始终没动', { size: 54, height: .36, color: '#ffb27a', bg: 'rgba(20,24,64,.85)', pad: 16 }); scene.add(colLabel);
// big eye for the finale
const bigEye = makeEye(2.4); bigEye.position.set(0, 1.4, 2.5); scene.add(bigEye);
// photo frame around the stage (past simple: "the whole picture")
const frame = new THREE.Group(); frame.position.set(0, 1.55, .9); scene.add(frame);
const frameMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, toneMapped: false });
const FW = 6.9, FH = 3.95;
const fparts = [[FW, .06, 0, FH / 2], [FW, .06, 0, -FH / 2], [.06, FH, FW / 2, 0], [.06, FH, -FW / 2, 0]].map(([w, h, x, y]) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, .04), frameMat); m.position.set(x, y, 0); frame.add(m); return m; });
const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([sx, sy]) => { const c = new THREE.Mesh(new THREE.BoxGeometry(.5, .5, .05), frameMat); c.position.set(sx * (FW / 2 - .02), sy * (FH / 2 - .02), 0); c.scale.set(1, .2, 1); const c2 = c.clone(); c2.scale.set(.2, 1, 1); frame.add(c, c2); return [c, c2]; });

/* ------------------------------------------------------------------ choreography */
const CAM = {
  high: { px: 0, py: 11, pz: 20, tx: 0, ty: .3, tz: 0, fov: 40 },
  intro: { px: -1.2, py: 3.0, pz: 10.5, tx: 0, ty: 1.3, tz: 0, fov: 36 },
  close: { px: .9, py: 2.2, pz: 5.6, tx: .15, ty: 1.35, tz: -.2, fov: 38 },
  wide: { px: 0, py: 2.55, pz: 13.6, tx: 0, ty: .86, tz: .9, fov: 36 },
  ppIn: { px: -1.7, py: 1.75, pz: 11.0, tx: -1.3, ty: .3, tz: 1.5, fov: 36 },
  cmp: { px: 0, py: 1.0, pz: 13.6, tx: 0, ty: .78, tz: 2.6, fov: 36 },
  law: { px: 0, py: 1.4, pz: 12, tx: 0, ty: 1.4, tz: 2.5, fov: 36 },
};
const cam = new Track({ ...CAM.high });
const stage = new Track({ m: 50, clock: 19 * 60 + 50, day: 0, mom: 0, momWalk: 0, door: 0, wave: 0, momTalk: 0, talk: 0, smile: 0, lookPlate: 0, lookMom: 0, plateRing: 0, room: 1, frame: 0, fog: 0, blur: 0, dim: 0 });
const tl = new Track(Timeline.defaults());
const minisT = [0, 1, 2, 3].map(() => new Track({ ...Timeline.defaults(), op: 0, axis: 1, ticks: 0, e: 1, s: 1, brk: 1, eye: 1, beam: 1, r: 1 }));
const misc = new Track({ col: 0, bigEye: 0, bigEyeOpen: 1 });
const SFX = [];
const sfx = (t, type, gain = 1) => SFX.push({ t: +t.toFixed(3), type, gain });

const timeLapse = (track, at, dur, from, to) => { track.set(at, { m: from, clock: 19 * 60 + from }); track.to(at + .001, dur, { m: to, clock: 19 * 60 + to }, lin); };

{ // ---------------- intro
  cam.to(.2, 5.0, CAM.intro, eio);
  stage.set(0, { blur: .5, dim: .6 }); stage.to(3.6, 1.6, { blur: 0, dim: 0 }, eio);
  sfx(.25, 'whoosh', .8); sfx(1.2, 'chime', .7);
}
{ // ---------------- myth
  const s = seg('mis').start;
  cam.to(s, 1.2, { px: -3.6, py: 3.2, pz: 8.5, tx: 0, ty: 1.2, tz: 0 }, eio);
  cam.to(s + 1.3, seg('mis').end - s - 1.5, { px: 3.6, py: 2.9, pz: 8.5 }, lin);
  stage.to(s, .8, { blur: 1, dim: 1 }, eio);
  stage.to(seg('mis').end - .6, .8, { blur: 0, dim: 0 }, eio);
  sfx(s + .1, 'whoosh', .7); sfx(st('m1') + .25, 'pop'); sfx(en('m1') - .3, 'boing');
  [0, 1, 2, 3].forEach(i => sfx(st('m2') + .9 + i * .55, 'pop', .8));
  sfx(st('m3') + .9, 'hit');
}
{ // ---------------- setup
  const s = seg('setup').start;
  cam.to(s - .4, 1.4, CAM.close, eio);
  sfx(s - .3, 'whoosh', .7);
  timeLapse(stage, st('s1') + .9, 3.6, 59, 75);
  // s2: pull back, axis draws, E grows while replaying
  cam.to(st('s2') - .3, 2.0, CAM.wide, eio);
  sfx(st('s2') - .2, 'whoosh', .8);
  tl.to(st('s2') + .2, 1.3, { axis: 1 }, eio); sfx(st('s2') + .2, 'sweep', .8);
  tl.to(st('s2') + .9, 1.2, { ticks: 1 }, eio);
  stage.to(st('s2') + 1.0, 1.1, { m: 59.9, clock: 19 * 60 + 59.9 }, eio); sfx(st('s2') + 1.0, 'rewind', .7);
  timeLapse(stage, st('s2') + 2.2, 3.0, 60, 75);
  tl.to(st('s2') + 2.2, 3.0, { e: 1 }, lin); tl.to(st('s2') + 2.2, 3.0, { eFlow: 1 }, eio);
  tl.to(st('s2') + 3.0, .6, { eLabel: 1 }, eout);
  tl.to(en('s2') + .3, .6, { eFlow: 0 }, eio);
  // s3: NOW flag
  tl.to(st('s3') - .1, .5, { brk: 1 }, eout);
  tl.to(st('s3') + .2, .7, { s: 1 }, lin); sfx(st('s3') + .25, 'pop');
  // s4: the eye
  tl.set(st('s4') - .01, { ex: .2, lookX: null }); tl.to(st('s4') + .1, .8, { eye: 1, eyeOpen: 0 }, lin); sfx(st('s4') + .15, 'pop', .9);
  tl.to(st('s4') + .9, .35, { eyeOpen: 1 }, eout); sfx(st('s4') + .95, 'blink', .8);
  tl.to(st('s4') + 1.6, .6, { eyeLabel: 1 }, eout);
  tl.to(st('s4') + 2.4, 1.4, { ex: -1.6 }, eio); tl.to(st('s4') + 4.0, 1.6, { ex: 1.8 }, eio); tl.to(st('s4') + 5.8, 1.2, { ex: .2 }, eio);
  tl.to(st('s4') + 2.0, .6, { beam: .35, r: .5, rx0: -.05, rx1: .05 }, eio);
}
{ // ---------------- past simple
  const s = seg('ps').start;
  sfx(s, 'whoosh', .8);
  tl.to(s + .1, .5, { beam: 0, r: 0 }, eio);
  // rewind the stage to before dinner
  stage.to(s + .2, 1.0, { m: 58, clock: 19 * 60 + 58 }, eio); sfx(s + .2, 'rewind', .7);
  tl.to(st('p1') + .4, 1.4, { ex: (XE0 + XE1) / 2, lookX: (XE0 + XE1) / 2, rx0: (XE0 + XE1) / 2 - .05, rx1: (XE0 + XE1) / 2 + .05 }, eio);
  tl.to(st('p1') + 1.6, 1.2, { r: 1, beam: 1, rx0: XE0 - .12, rx1: XE1 + .12 }, eio); sfx(st('p1') + 1.6, 'sweep', .7);
  stage.to(st('p1') + 2.0, .9, { frame: 1 }, eio); sfx(st('p1') + 2.1, 'shutter', .9);
  timeLapse(stage, st('p1') + 2.6, 3.2, 59, 75);
  tl.to(st('p1') + 2.6, 3.2, { eFlow: 1 }, eio);
  tl.to(st('p2') + .2, 1.1, { eMark: 1 }, eio); sfx(st('p2') + .25, 'ding', .7); sfx(st('p2') + .6, 'ding', .7);
  tl.to(en('p2'), .4, { eFlow: 0 }, eio);
  sfx(st('p3') - .15, 'chime', .8);
  stage.to(seg('ps').end - .9, .8, { frame: 0 }, eio);
  tl.to(seg('ps').end - .9, .8, { eMark: 0 }, eio);
}
{ // ---------------- past progressive
  const s = seg('pp').start;
  sfx(s, 'whoosh', .8);
  tl.to(st('q1') + .2, 1.5, { ex: X805, lookX: X805, rx0: X805 - .04, rx1: X805 + .04, t805: 1 }, eio);
  sfx(st('q1') + .3, 'sweep', .7);
  cam.to(st('q1') + .6, 2.4, CAM.ppIn, eio);
  stage.to(s + .1, 1.0, { m: 59, clock: 19 * 60 + 59 }, eio); sfx(s + .1, 'rewind', .7);
  timeLapse(stage, st('q1') + .8, 2.4, 59, 65);
  tl.to(st('q1') + .8, 2.4, { eFlow: 1 }, eio);
  // freeze
  stage.to(en('q1') - .2, .6, { fog: 1 }, eio); sfx(en('q1') - .2, 'freeze', .9);
  tl.to(en('q1') - .2, 1.2, { eFog: 1, eFocus: (X805 - XE0) / (XE1 - XE0) }, eio);
  sfx(st('q3') - .15, 'chime', .8);
  stage.to(seg('pp').end - 1.0, .8, { fog: 0 }, eio);
  tl.to(seg('pp').end - 1.0, .8, { eFog: 0, eFlow: 0, t805: 0 }, eio);
  cam.to(seg('pp').end - 1.0, 1.4, CAM.wide, eio);
}
{ // ---------------- present perfect
  const s = seg('prf').start;
  sfx(s, 'whoosh', .8);
  tl.to(st('r1') + .1, 1.7, { ex: XNOW, lookX: null, rx0: XNOW - .05, rx1: XNOW + .05 }, eio);
  sfx(st('r1') + .15, 'sweep', .8);
  stage.to(st('r1') + .2, 1.6, { m: 76, clock: 10 * 60 + 600, day: 1 }, eio);
  stage.to(st('r1') + 1.2, .8, { mom: 1, momWalk: 1, door: 0 }, eback); sfx(st('r1') + 1.3, 'pop', .8);
  stage.to(st('r1') + 1.6, .6, { lookMom: 1, wave: 0 }, eio);
  stage.to(st('r1') + 1.5, .4, { momTalk: 1 }, eio); stage.to(en('r1') + .2, .3, { momTalk: 0 }, eio);
  // r2: result arc + plate highlight
  tl.to(st('r2') + .3, 1.8, { arcNow: 1, lookX: XE1 }, eio); sfx(st('r2') + .35, 'sweep', .8);
  tl.to(st('r2') + 2.0, .5, { arcLab: 1 }, eout);
  stage.to(st('r2') + 2.2, .6, { plateRing: 1, lookPlate: 1, lookMom: 0 }, eio); sfx(st('r2') + 2.3, 'ding', .7);
  stage.to(st('r3') - .2, .4, { talk: 1, lookPlate: 0, lookMom: .8, smile: 1 }, eio); stage.to(en('r3') + .2, .3, { talk: 0 }, eio);
  sfx(st('r3') - .15, 'chime', .8);
  sfx(st('r5') + .2, 'buzz', .8);
  stage.to(seg('prf').end - 1.0, .8, { plateRing: 0 }, eio);
  tl.to(seg('prf').end - 1.0, .8, { arcNow: 0, arcLab: 0 }, eio);
}
{ // ---------------- past perfect
  const s = seg('pf').start;
  sfx(s, 'whoosh', .8);
  stage.to(s + .1, .6, { mom: 0, lookMom: 0, smile: 0 }, eio);
  stage.set(s + .75, { momWalk: 0 });
  tl.to(st('f1') + .1, 1.8, { ex: X900, lookX: null, rx0: X900 - .05, rx1: X900 + .05, hiNine: 1 }, eio);
  sfx(st('f1') + .15, 'sweep', .8);
  stage.to(st('f1') + .2, 1.6, { day: 0, clock: 21 * 60, m: 76 }, eio);
  stage.to(st('f1') + 1.9, .7, { door: 1 }, eout); sfx(st('f1') + 1.9, 'door', .9);
  stage.to(st('f1') + 2.1, .01, { mom: 1 }, lin);
  stage.to(st('f1') + 2.2, 1.6, { momWalk: 1 }, eio); sfx(st('f1') + 2.3, 'steps', .6);
  stage.to(st('f1') + 3.6, .6, { door: 0, lookMom: 1, wave: 1 }, eio); stage.to(st('f1') + 4.4, .5, { wave: 0 }, eio);
  // f2: look back
  tl.to(st('f2') + .1, 1.0, { lookX: (XE0 + XE1) / 2 }, eio);
  tl.to(st('f2') + .5, 1.8, { arcNine: 1 }, eio); sfx(st('f2') + .5, 'sweep', .8);
  tl.to(st('f2') + 2.2, .5, { arcLab: 1 }, eout);
  stage.to(st('f2') + 1.2, .6, { plateRing: 1 }, eio); sfx(st('f2') + 2.3, 'ding', .7);
  sfx(st('f3') - .15, 'chime', .8);
  stage.to(seg('pf').end - 1.0, .8, { plateRing: 0 }, eio);
}
{ // ---------------- comparison
  const s = seg('cmp').start;
  sfx(s, 'whoosh', 1);
  stage.to(s, 1.4, { room: 0 }, eio);
  tl.to(s, 1.0, { op: 0 }, eio);
  cam.to(s, 1.8, CAM.cmp, eio);
  const cfg = [
    { ex: (XE0 + XE1) / 2, lookX: (XE0 + XE1) / 2, rx0: XE0 - .12, rx1: XE1 + .12, eMark: 1 },
    { ex: X805, lookX: X805, rx0: X805 - .04, rx1: X805 + .04, eFog: 1, eFocus: (X805 - XE0) / (XE1 - XE0), eFlow: 1, t805: 0 },
    { ex: XNOW, lookX: XE1, rx0: XNOW - .05, rx1: XNOW + .05, arcNow: 1 },
    { ex: X900, lookX: XE1, rx0: X900 - .05, rx1: X900 + .05, arcNine: 1 },
  ];
  minisT.forEach((m, i) => {
    m.set(0, cfg[i]);
    m.to(s + .5 + i * .35, .9, { op: 1 }, eout); sfx(s + .55 + i * .35, 'pop', .6);
    m.to(seg('cmp').end - .2, .7, { op: 0 }, eio);
    m.to(st('c2') + .3 + i * .5, .3, { eye: 1.35 }, eout); m.to(st('c2') + .6 + i * .5, .5, { eye: 1 }, eio);
    sfx(st('c2') + .3 + i * .5, 'blink', .6);
  });
  misc.to(st('c1') + 1.2, .9, { col: 1 }, eio); sfx(st('c1') + 1.3, 'sweep', .6);
  misc.to(seg('cmp').end - .2, .7, { col: 0 }, eio);
}
{ // ---------------- law
  const s = seg('law').start;
  cam.to(s, 1.2, CAM.law, eio);
  sfx(s + .2, 'hit', .8);
  [0, 1, 2, 3, 4, 5].forEach(i => sfx(st('l2') + 1.0 + i * .28, 'pop', .45));
  misc.to(st('l3') + .2, 1.0, { bigEye: 1, bigEyeOpen: 0 }, eout); misc.to(st('l3') + 1.0, .4, { bigEyeOpen: 1 }, eout);
  sfx(st('l3') + 1.0, 'blink', .9); sfx(en('l3') - 1.2, 'chime', .9);
  cam.to(st('l3'), seg('law').end - st('l3') + 6, { pz: 10.5, py: 1.5 }, lin);
}
{ // ---------------- end
  const s = seg('end').start;
  misc.to(s, .8, { bigEye: 0 }, eio);
  sfx(s + .1, 'whoosh', .6); sfx(s + .4, 'outro', 1);
}

// bite sounds: detect the bite instants inside every time-lapse
{ let prev = stage.get(0).m;
  for (let t = 0; t < DUR; t += 1 / 120) { const m = stage.get(t).m; for (const b of R0.biteMinutes) if (prev < b && m >= b) sfx(t, 'crunch', .9); prev = m; } }

/* ------------------------------------------------------------------ overlays */
const $ = s => document.querySelector(s);
const set = (el, o, tf = '') => { el.style.opacity = o.toFixed(3); el.style.transform = tf; el.style.visibility = o < .003 ? 'hidden' : 'visible'; };
const chips = {
  setup: ['◎', '同一个动作', 'One action'], ps: ['1', '一般过去时', 'Past Simple'], pp: ['2', '过去进行时', 'Past Progressive'],
  prf: ['3', '现在完成时', 'Present Perfect'], pf: ['4', '过去完成时', 'Past Perfect'], cmp: ['=', '四种时态，一个动作', 'Same E, moving R'], law: ['★', '底层规律', 'The Rule'],
};
const sentences = {
  ps: { at: 'p3', html: 'Tom <b style="background:rgba(255,179,71,.25);color:#ffb347">ate</b> an apple last night.', tags: [['r', '观察点：过去'], ['v', '视角：整体'], ['n', 'E = R < S']] },
  pp: { at: 'q3', html: 'At 8:05 last night, Tom <b style="background:rgba(69,200,255,.22);color:#6fd6ff">was eating</b> an apple.', tags: [['r', '观察点：过去 8:05'], ['v', '视角：内部 · 过程'], ['n', 'R ⊂ E,  R < S']] },
  prf: { at: 'r3', until: 'r5', html: 'I <b style="background:rgba(85,240,143,.2);color:#55f08f">have eaten</b> the apple.', tags: [['r', '观察点：现在'], ['v', '视角：结果'], ['n', 'E < R = S']] },
  pf: { at: 'f3', html: 'When Mom <u style="text-decoration-color:#45c8ff;text-decoration-thickness:4px;text-underline-offset:8px">came</u> home, Tom <b style="background:rgba(197,139,255,.22);color:#c58bff">had eaten</b> the apple.', tags: [['r', '观察点：过去 9:00'], ['v', '视角：结果'], ['n', 'E < R < S']] },
};
const ruleLines = {
  ps: { at: 'p4', html: '<span style="color:#45c8ff">观察点在过去</span> · <span style="color:#ffd166">看整体</span>' },
  pp: { at: 'q4', html: '<span style="color:#45c8ff">观察点在过去</span> · <span style="color:#ffd166">从内部看过程</span>' },
  prf: { at: 'r4', html: '<span style="color:#ff8a3d">动作在过去</span> · <span style="color:#45c8ff">观察点在现在</span> · <span style="color:#ffd166">看结果</span>' },
  pf: { at: 'f4', html: '<span style="color:#45c8ff">观察点在过去</span> · <span style="color:#ff8a3d">动作更早</span> · <span style="color:#ffd166">过去的过去</span>' },
};
const sentEnv = (k, t) => env(t, st(sentences[k].at) - .2, sentences[k].until ? st(sentences[k].until) + .2 : seg(k).end - .6, .5, .5);
const sentEl = $('#sentence'), sentEn = $('#sentence .en'), sentTags = $('#sentence .tags'), ruleEl = $('#rule-line');
let curSent = null;
const cmpLab = $('#cmp-labels');
const CMP = [['ate', '一般过去时', 'past · whole'], ['was eating', '过去进行时', 'past · inside'], ['have eaten', '现在完成时', 'now · result'], ['had eaten', '过去完成时', 'past · result']];
const CMPC = ['#ffb347', '#45c8ff', '#55f08f', '#c58bff'];
cmpLab.innerHTML = CMP.map((c, i) => `<div class="lab"><b style="color:${CMPC[i]}">${c[0]}</b><span>${c[1]}</span><em>${c[2]}</em></div>`).join('');
const cmpEls = [...cmpLab.children];

function overlays(t) {
  // intro title
  const iS = seg('intro');
  const ti = env(t, .6, iS.end + .2, .9, .7);
  set($('#title'), ti, `translateY(${(1 - ramp(t, .6, 1.2, eout)) * 40}px) scale(${1 + .03 * ramp(t, .6, 6, lin)})`);
  $('#title .formula-mini').style.opacity = ramp(t, st('i1') + 1.6, .6, eout);
  // myth
  const mS = seg('mis');
  const myth = env(t, st('m1') + .2, st('m2') + .5, .5, .5);
  set($('#myth'), myth, `scale(${.9 + .1 * eback(ramp(t, st('m1') + .2, .6, lin))})`);
  const stamp = $('#myth .stamp'); const sa = ramp(t, en('m1') - .3, .45, eback);
  stamp.style.transform = `scale(${sa}) rotate(${(1 - sa) * -40 + 12}deg)`; stamp.style.opacity = sa > 0 ? 1 : 0;
  const cardsO = env(t, st('m2') + .7, mS.end - .1, .3, .6);
  set($('#cards'), cardsO);
  const PL = [[-330, -130], [330, -130], [-330, 110], [330, 110]];
  document.querySelectorAll('#cards .card').forEach((c, i) => {
    const a = ramp(t, st('m2') + .9 + i * .55, .7, eback), back = ramp(t, st('m3') + .6, 1.2, eio);
    const [x, y] = PL[i]; const fl = Math.sin(t * 1.3 + i * 1.7) * 8;
    c.style.opacity = (clamp(a * 1.5) * (1 - back * .7)).toFixed(3);
    c.style.transform = `translate(${x * (.4 + .6 * a)}px, ${y + fl + (1 - a) * 80 - back * 30}px) translateZ(${-back * 300}px) rotateY(${(x < 0 ? 12 : -12) * (1 - back) + Math.sin(t * .8 + i) * 4}deg) rotateX(${(1 - a) * 50}deg) scale(${.6 + .4 * a})`;
  });
  const neq = env(t, st('m3') + .8, mS.end - .1, .5, .5);
  set($('#neq'), neq, `scale(${.7 + .3 * eback(ramp(t, st('m3') + .8, .6, lin))})`);
  // chip
  let chipKey = null, chipA = 0;
  for (const k in chips) { const s = seg(k); const a = env(t, s.start + .15, s.end - .1, .5, .5); if (a > chipA) { chipA = a; chipKey = k; } }
  if (chipKey) { const c = chips[chipKey]; const ch = $('#chip'); if (ch.dataset.k !== chipKey) { ch.dataset.k = chipKey; ch.querySelector('.num').textContent = c[0]; ch.querySelector('.cn').textContent = c[1]; ch.querySelector('.en').textContent = c[2]; } }
  const sentOn = Math.max(...Object.keys(sentences).map(k => sentEnv(k, t)), env(t, st('r5') + .1, seg('prf').end - .5, .4, .4));
  chipA *= 1 - sentOn;
  set($('#chip'), chipA, `translateX(${(1 - chipA) * -40}px)`);
  // legend E R S (from s4 to before cmp)
  const lg = env(t, st('s4') + 1.0, seg('pf').end, .6, .6);
  set($('#legend'), lg * (1 - sentOn), `translateY(${(1 - lg) * -20}px)`);
  // sentences
  let sk = null, sa2 = 0;
  for (const k in sentences) { const a = sentEnv(k, t); if (a > sa2) { sa2 = a; sk = k; } }
  if (sk !== curSent && sk) { curSent = sk; sentEn.innerHTML = sentences[sk].html; sentTags.innerHTML = sentences[sk].tags.map(([c, s]) => `<span class="tagc ${c}">${s}</span>`).join(''); ruleEl.innerHTML = ruleLines[sk].html; }
  set(sentEl, sa2, `translateY(${(1 - sa2) * -30}px) scale(${.92 + .08 * sa2})`);
  if (sk) {
    const ta = ramp(t, st(ruleLines[sk].at) - .1, .5, eout);
    [...sentTags.children].forEach((c, i) => { const a = ramp(t, st(ruleLines[sk].at) + i * .35, .45, eback); c.style.opacity = clamp(a); c.style.display = 'inline-block'; c.style.transform = `scale(${a})`; });
    const ra = Math.min(ta, sa2); set(ruleEl, ra * 0, '');
  }
  // warn (present perfect + last night)
  const wa = env(t, st('r5') + .1, seg('prf').end - .5, .4, .4);
  const shake = wa > 0 ? Math.sin(t * 60) * 8 * (1 - ramp(t, st('r5') + .1, .5, lin)) : 0;
  set($('#warn'), wa, `translateX(calc(-50% + ${shake}px)) translateY(${(1 - wa) * 20}px)`);
  // bubbles
  bubble($('#bub-mom'), R0.momHeadPos(), [.15, .7, 0], env(t, st('r1') + 1.6, en('r1') + 1.4, .35, .35), 'Where’s the apple?<small>苹果呢？</small>');
  bubble($('#bub-tom'), R0.headPos(), [-.2, .75, 0], env(t, st('r3') - .25, en('r3') + 1.2, .35, .35), 'I have eaten it! 😋');
  // ongoing pill
  const og = env(t, st('q2') + .1, seg('pp').end - 1.0, .4, .4);
  set($("#ongoing"), og, `scale(${.9 + .1 * og})`);
  $('#ongoing .dot').style.opacity = .4 + .6 * Math.abs(Math.sin(t * 4));
  $('#fx-fog').style.opacity = stage.get(t).fog.toFixed(3);
  // comparison labels follow the 3D rows
  cmpEls.forEach((el, i) => {
    const m = minisT[i].get(t); const p = minis[i].g.localToWorld(new THREE.Vector3(-6.2, 0, 0)).project(camera);
    el.style.top = ((-p.y * .5 + .5) * H) + 'px'; el.style.opacity = m.op.toFixed(3);
    el.style.transform = `translateY(-50%) translateX(${(1 - m.op) * -30}px)`;
  });
  set(cmpLab, 1);
  // law
  const lS = seg('law');
  const la = env(t, lS.start + .3, st('l3') + .4, .6, .6);
  set($('#law'), la);
  const eqA = ramp(t, lS.start + .3, .8, eback);
  $('#law .eq').style.transform = `scale(${.6 + .4 * eqA})`;
  $('#law .q-time').style.opacity = ramp(t, st('l2') + .1, .5, eout);
  $('#law .q-view').style.opacity = ramp(t, st('l2') + 2.4, .5, eout);
  const grid = $('#grid'); grid.style.opacity = ramp(t, st('l2') + .8, .5, eout);
  [...grid.querySelectorAll('.cell')].forEach((c, i) => { const a = ramp(t, st('l2') + 1.0 + i * .28, .5, eback); c.style.transform = `scale(${a}) rotateX(${(1 - a) * 60}deg)`; c.style.opacity = clamp(a); });
  grid.style.transform = `perspective(1400px) rotateX(${12 - 6 * ramp(t, st('l2'), 6, eio)}deg)`;
  const ask = env(t, st('l3') + 3.2, lS.end + .2, .6, .5);
  set($('#ask'), ask, `translateY(${(1 - ask) * 30}px)`);
  // end card
  const e = env(t, seg('end').start + .2, DUR + 5, .8, .1);
  set($('#endcard'), e, `translateY(${(1 - e) * 30}px)`);
  [...document.querySelectorAll('#endcard .four div')].forEach((d, i) => { const a = ramp(t, seg('end').start + .6 + i * .2, .5, eback); d.style.transform = `scale(${a})`; d.style.opacity = clamp(a); });
  $('#endcard .ref').style.opacity = ramp(t, seg('end').start + 1.8, .8, eout);
  // subtitles
  let txt = '', sa3 = 0;
  for (const k in TIMING.cues) { const c = TIMING.cues[k]; const a = env(t, c.start - .12, c.end + .3, .15, .2); if (a > sa3) { sa3 = a; txt = c.text; } }
  const subs = $('#subs'); if (subs.textContent !== txt) subs.textContent = txt;
  set(subs, sa3, 'translateX(-50%)');
  // canvas focus filter
  const S = stage.get(t);
  canvas.style.filter = S.blur > .01 ? `blur(${(S.blur * 7).toFixed(2)}px) brightness(${(1 - .5 * S.dim).toFixed(3)})` : 'none';
}
const _v = new THREE.Vector3();
function bubble(el, worldPos, off, a, html) {
  if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
  _v.copy(worldPos).add(new THREE.Vector3(...off)).project(camera);
  const x = (_v.x * .5 + .5) * W, y = (-_v.y * .5 + .5) * H;
  el.style.left = x + 'px'; el.style.top = y + 'px';
  set(el, a, `translate(-50%,-100%) scale(${.5 + .5 * eback(clamp(a))})`);
}

/* ------------------------------------------------------------------ frame */
const look = new THREE.Vector3();
function render(t) {
  // camera (+ gentle handheld drift)
  const c = cam.get(t);
  camera.position.set(c.px + Math.sin(t * .23) * .08, c.py + Math.sin(t * .31) * .05, c.pz);
  look.set(c.tx, c.ty, c.tz); camera.lookAt(look); camera.fov = c.fov; camera.updateProjectionMatrix();
  // stage
  const S = stage.get(t);
  R0.update(S, t);
  room.visible = S.room > .002;
  room.position.y = -(1 - S.room) * 7; room.scale.setScalar(.6 + .4 * S.room);
  // lights follow day/night
  hemi.intensity = lerp(.95, 1.2, S.day); hemi.color.setHex(S.day > .5 ? 0xffffff : 0xbfd4ff);
  key.intensity = lerp(1.5, 2.0, S.day); key.color.setRGB(lerp(.75, 1, S.day), lerp(.82, .97, S.day), lerp(1, .9, S.day));
  skyU.day.value = S.day * .6;
  // frame
  frame.visible = S.frame > .002; frameMat.opacity = S.frame;
  frame.scale.setScalar(1.08 - .08 * eout(S.frame));
  // timeline
  TL.update(tl.get(t), t);
  minis.forEach((m, i) => m.update(minisT[i].get(t), t));
  const M = misc.get(t);
  column.visible = M.col > .002; column.material.uniforms.op.value = M.col; column.material.uniforms.time.value = t;
  { const a = minis[0].g.localToWorld(new THREE.Vector3(XE0, 1.0, 0)), b = minis[3].g.localToWorld(new THREE.Vector3(XE1, -.5, 0));
    column.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, a.z - .05); column.scale.set(b.x - a.x, a.y - b.y, 1);
    colLabel.position.set((a.x + b.x) / 2, a.y + .32, a.z); colLabel.material.opacity = M.col; colLabel.visible = M.col > .002; }
  bigEye.visible = M.bigEye > .002; bigEye.scale.setScalar(2.4 * Math.max(.001, eback(clamp(M.bigEye))));
  bigEye.position.y = 1.55 + Math.sin(t * 1.4) * .08;
  const lk = t < st('l3') + 3.0 ? new THREE.Vector3(Math.sin(t * 1.7) * 4, 1.3 + Math.cos(t * 1.1), 6) : camera.position;
  bigEye.userData.update({ open: M.bigEyeOpen * ((((t + .7) / 3.1) % 1) < .03 ? .1 : 1), look: lk, t });
  pU.time.value = t;
  camera.updateMatrixWorld(); scene.updateMatrixWorld(true);
  overlays(t);
  composer.render();
}

/* ------------------------------------------------------------------ boot */
await document.fonts.ready;
window.__duration = DUR;
window.__sfx = SFX.sort((a, b) => a.t - b.t);
window.__render = t => { render(t); };
window.__ready = true;
const q = new URLSearchParams(location.search);
if (q.has('t')) render(parseFloat(q.get('t')));
if (q.has('play')) { const t0 = performance.now() - (parseFloat(q.get('play')) || 0) * 1000; const loop = () => { render((performance.now() - t0) / 1000 % DUR); requestAnimationFrame(loop); }; loop(); }
