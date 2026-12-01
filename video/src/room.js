// The diorama: Tom at a table with an apple. State is driven by "stage minutes" m (minutes after 7 pm, last night).
import * as THREE from 'three';
import { clamp, lerp, sstep, raw } from './lib.js';

const grad = (() => { const d = new Uint8Array([90, 170, 255]); const t = new THREE.DataTexture(d, 3, 1, THREE.RedFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
export const toon = (color, o = {}) => new THREE.MeshToonMaterial({ color, gradientMap: grad, ...o });

const outlineMat = new THREE.ShaderMaterial({
  uniforms: { thick: { value: .018 }, col: { value: raw(0x161a3a) } },
  vertexShader: `uniform float thick; void main(){ vec3 p = position + normal*thick; gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
  fragmentShader: `uniform vec3 col; void main(){ gl_FragColor = vec4(col,1.); }`,
  side: THREE.BackSide,
});
function outline(mesh, thick = .018) {
  const m = outlineMat.clone(); m.uniforms.thick.value = thick;
  const o = new THREE.Mesh(mesh.geometry, m); o.userData.isOutline = true; mesh.add(o); return mesh;
}
function M(geo, mat, { pos, rot, scl, shadow = true, ol = 0 } = {}) {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.set(...pos); if (rot) m.rotation.set(...rot); if (scl) m.scale.set(...scl);
  m.castShadow = shadow; m.receiveShadow = true; if (ol) outline(m, ol); return m;
}
/** orient a unit Y-capsule between two points */
function limb(mesh, a, b) {
  const d = new THREE.Vector3().subVectors(b, a); const len = d.length();
  mesh.position.copy(a).addScaledVector(d, .5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  mesh.scale.set(1, len, 1);
}
const capsule = (r) => { const g = new THREE.CapsuleGeometry(r, 1, 6, 14); return g; };
// a capsule whose length scales without stretching caps: emulate by cylinder + 2 spheres
function makeLimb(r, mat) {
  const g = new THREE.Group();
  const cyl = M(new THREE.CylinderGeometry(r, r, 1, 14), mat, { ol: .014 });
  const s1 = M(new THREE.SphereGeometry(r, 14, 10), mat, { ol: .014 }), s2 = s1.clone();
  g.add(cyl, s1, s2);
  g.userData.set = (a, b) => {
    limb(cyl, a, b); s1.position.copy(a); s2.position.copy(b);
  };
  return g;
}

/* ---------- apple: lathe whose radius morphs from whole apple to core ---------- */
const AR = .165, NP = 26, SEG = 30;
const ra = s => AR * Math.pow(Math.sin(Math.PI * s), .62) * (1 - .18 * Math.exp(-Math.pow((s - 1) / .1, 2)) - .1 * Math.exp(-Math.pow(s / .1, 2)));
const rc = s => AR * (.2 + .9 * Math.pow(Math.abs(2 * s - 1), 5));
function appleGeo(e) {
  const pts = [];
  for (let j = 0; j <= NP; j++) {
    const s = j / NP; const a = ra(s); const r = Math.max(.001, lerp(a, Math.min(a, rc(s)), e));
    pts.push(new THREE.Vector2(r, (s - .5) * AR * 1.9));
  }
  const g = new THREE.LatheGeometry(pts, SEG);
  const col = new Float32Array(g.attributes.position.count * 3);
  const red = new THREE.Color(0xe63946), dark = new THREE.Color(0xb3202e), cream = new THREE.Color(0xfff1c9), c = new THREE.Color();
  for (let i = 0; i <= SEG; i++) for (let j = 0; j <= NP; j++) {
    const s = j / NP; const a = ra(s); const r = lerp(a, Math.min(a, rc(s)), e);
    const flesh = clamp((a - r) / (AR * .12));
    const k = i * (NP + 1) + j; c.copy(red).lerp(dark, .35 * Math.pow(Math.abs(2 * s - 1), 2)).lerp(cream, flesh);
    col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
function makeApple() {
  const g = new THREE.Group();
  const body = M(appleGeo(0), toon(0xffffff, { vertexColors: true }), { ol: .012 });
  const stem = M(new THREE.CylinderGeometry(.012, .016, .11, 8), toon(0x6b4226), { pos: [0, AR * .95 + .03, 0], rot: [0, 0, .25] });
  const leaf = M(new THREE.SphereGeometry(.06, 12, 8), toon(0x4caf50), { pos: [.05, AR * .95 + .06, 0], scl: [1, .3, .55], rot: [0, 0, -.5] });
  g.add(body, stem, leaf);
  let lastE = -1;
  g.userData.setEaten = e => {
    e = Math.round(e * 200) / 200; if (e === lastE) return; lastE = e;
    const old = body.geometry; body.geometry = appleGeo(e); body.children[0].geometry = body.geometry; old.dispose();
  };
  return g;
}

/* ---------- characters ---------- */
function makeTom() {
  const skin = toon(0xffd9b8), shirt = toon(0x2a9d8f), hairM = toon(0x4a2c1d), dark = toon(0x1d1d35);
  const g = new THREE.Group();
  const Z = -.5;
  g.add(M(new THREE.CapsuleGeometry(.3, .36, 8, 18), shirt, { pos: [0, 1.12, Z], ol: .02 }));
  g.add(M(new THREE.CylinderGeometry(.1, .1, .12, 12), skin, { pos: [0, 1.48, Z] }));
  const head = new THREE.Group(); head.position.set(0, 1.8, Z); g.add(head);
  head.add(M(new THREE.SphereGeometry(.4, 32, 24), skin, { ol: .02 }));
  head.add(M(new THREE.SphereGeometry(.42, 32, 24, 0, Math.PI * 2, 0, Math.PI * .52), hairM, { pos: [0, .05, -.03], rot: [-.32, 0, 0], ol: .02 }));
  for (const sx of [-1, 1]) {
    head.add(M(new THREE.SphereGeometry(.09, 12, 10), skin, { pos: [sx * .39, -.02, -.02], ol: .015 }));
    head.add(M(new THREE.SphereGeometry(.12, 14, 10), hairM, { pos: [sx * .17, .3, .25], scl: [1.25, .55, .8], rot: [0, 0, sx * .3] }));
  }
  const eyes = [];
  for (const sx of [-1, 1]) {
    const e = M(new THREE.SphereGeometry(.058, 16, 12), dark, { pos: [sx * .14, .04, .355], scl: [1, 1.18, .6] });
    e.add(M(new THREE.SphereGeometry(.018, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), { pos: [.018, .022, .045], shadow: false }));
    head.add(e); eyes.push(e);
    head.add(M(new THREE.SphereGeometry(.07, 12, 8), toon(0xff9aa2), { pos: [sx * .24, -.1, .3], scl: [1, .55, .35], shadow: false }));
    const brow = M(new THREE.CapsuleGeometry(.014, .07, 4, 8), hairM, { pos: [sx * .14, .15, .37], rot: [0, 0, Math.PI / 2 + sx * .15], shadow: false });
    head.add(brow);
  }
  const mouth = M(new THREE.SphereGeometry(.06, 16, 12), toon(0x7a1e2c), { pos: [0, -.13, .375], scl: [1, .35, .4], shadow: false });
  head.add(mouth);
  const armR = makeLimb(.075, shirt), armL = makeLimb(.075, shirt);
  const handR = M(new THREE.SphereGeometry(.085, 14, 10), skin, { ol: .014 }), handL = handR.clone();
  g.add(armR, armL, handR, handL);
  // stool
  g.add(M(new THREE.CylinderGeometry(.34, .3, .1, 24), toon(0x8a5a3b), { pos: [0, .62, Z], ol: .015 }));
  g.add(M(new THREE.CylinderGeometry(.05, .05, .6, 8), toon(0x6b4226), { pos: [0, .32, Z] }));
  const shR = new THREE.Vector3(.33, 1.3, Z), shL = new THREE.Vector3(-.33, 1.3, Z);
  return { g, head, eyes, mouth, armR, armL, handR, handL, shR, shL };
}

function makeMom() {
  const skin = toon(0xffd2b0), dress = toon(0x9b6dff), hairM = toon(0x2b1a14), dark = toon(0x1d1d35);
  const g = new THREE.Group();
  g.add(M(new THREE.CylinderGeometry(.16, .48, 1.05, 24), dress, { pos: [0, .9, 0], ol: .02 }));
  g.add(M(new THREE.CapsuleGeometry(.23, .35, 8, 16), dress, { pos: [0, 1.52, 0], ol: .02 }));
  for (const sx of [-1, 1]) g.add(M(new THREE.CylinderGeometry(.06, .05, .4, 10), skin, { pos: [sx * .16, .2, 0] }));
  const head = new THREE.Group(); head.position.set(0, 2.08, 0); g.add(head);
  head.add(M(new THREE.SphereGeometry(.34, 28, 20), skin, { ol: .02 }));
  head.add(M(new THREE.SphereGeometry(.36, 28, 20, 0, Math.PI * 2, 0, Math.PI * .5), hairM, { pos: [0, .04, -.03], rot: [-.25, 0, 0], ol: .02 }));
  head.add(M(new THREE.SphereGeometry(.17, 18, 14), hairM, { pos: [0, .3, -.2], ol: .015 }));
  for (const sx of [-1, 1]) {
    head.add(M(new THREE.SphereGeometry(.045, 12, 10), dark, { pos: [sx * .12, .03, .3], scl: [1, 1.2, .6] }));
    head.add(M(new THREE.SphereGeometry(.055, 12, 8), toon(0xff9aa2), { pos: [sx * .2, -.08, .26], scl: [1, .5, .3], shadow: false }));
    head.add(M(new THREE.SphereGeometry(.12, 14, 12), hairM, { pos: [sx * .3, -.12, -.06], scl: [.6, 1.4, .8] }));
  }
  const mouth = M(new THREE.SphereGeometry(.05, 12, 10), toon(0x7a1e2c), { pos: [0, -.12, .32], scl: [1, .4, .4], shadow: false });
  head.add(mouth);
  const armR = makeLimb(.065, dress), armL = makeLimb(.065, dress);
  const hR = M(new THREE.SphereGeometry(.075, 12, 10), skin, { ol: .012 }), hL = hR.clone();
  g.add(armR, armL, hR, hL);
  const set = (wave) => {
    const sR = new THREE.Vector3(.27, 1.68, 0), sL = new THREE.Vector3(-.27, 1.68, 0);
    const eL = new THREE.Vector3(-.36, 1.1, .12);
    const eR = new THREE.Vector3().lerpVectors(new THREE.Vector3(.38, 1.1, .1), new THREE.Vector3(.5, 1.95 + .08 * Math.sin(wave * 9), .25), clamp(wave));
    armR.userData.set(sR, eR); armL.userData.set(sL, eL); hR.position.copy(eR); hL.position.copy(eL);
  };
  set(0);
  return { g, head, mouth, set };
}

/* ---------- the room ---------- */
export function makeRoom() {
  const room = new THREE.Group();
  const wallC = 0xf2e2c4, woodC = 0xb7794e;
  // platform
  room.add(M(new THREE.CylinderGeometry(3.55, 3.45, .34, 72), toon(0x5b3f8c), { pos: [0, -.18, -.2] }));
  room.add(M(new THREE.CylinderGeometry(3.4, 3.4, .06, 72), toon(woodC), { pos: [0, -.0, -.2] }));
  room.add(M(new THREE.CircleGeometry(2.0, 48), toon(0x3d5a98), { pos: [0, .035, .1], rot: [-Math.PI / 2, 0, 0] }));
  room.add(M(new THREE.RingGeometry(1.75, 1.85, 48), toon(0xffc93c), { pos: [0, .04, .1], rot: [-Math.PI / 2, 0, 0], shadow: false }));
  // back wall (slightly curved feel: three panels)
  const wallM = toon(wallC);
  room.add(M(new THREE.BoxGeometry(6.2, 3.3, .18), wallM, { pos: [0, 1.65, -2.05] }));
  room.add(M(new THREE.BoxGeometry(6.2, .9, .2), toon(0x7fb4c9), { pos: [0, .45, -1.98] }));
  room.add(M(new THREE.BoxGeometry(6.2, .06, .26), toon(0xffffff), { pos: [0, .92, -1.96] }));
  room.add(M(new THREE.BoxGeometry(6.3, .14, .3), toon(0x8a5a3b), { pos: [0, 3.32, -2.0] }));

  // window with sky shader
  const skyU = { day: { value: 0 }, time: { value: 0 } };
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.05), new THREE.ShaderMaterial({
    uniforms: skyU,
    vertexShader: `varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform float day, time; varying vec2 vUv;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      void main(){
        vec3 n = mix(vec3(.04,.07,.2), vec3(.15,.2,.45), vUv.y);
        vec3 d = mix(vec3(.62,.86,1.), vec3(.33,.66,.98), vUv.y);
        vec3 c = mix(n, d, day);
        vec2 g = floor(vUv*vec2(40.,34.)); float s = step(.965, h(g)) * (.6+.4*sin(time*2.+h(g+3.)*20.));
        c += (1.-day) * s * .9;
        vec2 mp = vUv - vec2(.7,.68); float moon = smoothstep(.15,.14,length(mp)) * (1.-smoothstep(.13,.12,length(mp-vec2(.06,.04))));
        c = mix(c, vec3(1.,.96,.8), moon*(1.-day));
        float sun = smoothstep(.17,.15,length(vUv-vec2(.72,.7)));
        c = mix(c, vec3(1.,.9,.45), sun*day); c += day*vec3(1.,.85,.4)*.35*exp(-length(vUv-vec2(.72,.7))*5.);
        float cl = smoothstep(.1,.0,length((vUv-vec2(.3+.03*sin(time*.2),.35))*vec2(1.,2.2))-.08) + smoothstep(.1,.0,length((vUv-vec2(.42,.38))*vec2(1.,2.2))-.07);
        c = mix(c, vec3(1.), clamp(cl,0.,1.)*day*.95);
        gl_FragColor = vec4(c,1.);
      }`,
  }));
  sky.position.set(-1.75, 1.95, -1.95); room.add(sky);
  const frameM = toon(0xffffff);
  for (const [w, h, x, y] of [[1.45, .1, 0, .57], [1.45, .1, 0, -.57], [.1, 1.22, .67, 0], [.1, 1.22, -.67, 0], [.05, 1.1, 0, 0], [1.3, .05, 0, 0]])
    room.add(M(new THREE.BoxGeometry(w, h, .1), frameM, { pos: [-1.75 + x, 1.95 + y, -1.92], ol: .01 }));
  room.add(M(new THREE.BoxGeometry(1.6, .08, .22), frameM, { pos: [-1.75, 1.34, -1.86] }));

  // clock
  const clock = new THREE.Group(); clock.position.set(.25, 2.68, -1.93); room.add(clock);
  clock.add(M(new THREE.CylinderGeometry(.38, .38, .06, 48), toon(0xffffff), { rot: [Math.PI / 2, 0, 0], ol: .015 }));
  clock.add(M(new THREE.TorusGeometry(.38, .04, 10, 48), toon(0xff7a59), { shadow: false }));
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    clock.add(M(new THREE.BoxGeometry(.03, i % 3 ? .05 : .09, .02), toon(0x1d1d35), { pos: [Math.sin(a) * .3, Math.cos(a) * .3, .04], rot: [0, 0, -a], shadow: false }));
  }
  const mkHand = (len, w, c) => { const p = new THREE.Group(); const b = M(new THREE.BoxGeometry(w, len, .02), toon(c), { pos: [0, len / 2 - .03, 0], shadow: false }); p.add(b); p.position.z = .055; clock.add(p); return p; };
  const hourH = mkHand(.19, .045, 0x1d1d35), minH = mkHand(.28, .03, 0x1d1d35);
  clock.add(M(new THREE.SphereGeometry(.035, 10, 8), toon(0xff7a59), { pos: [0, 0, .07], shadow: false }));

  // door (hinge on left edge)
  const doorG = new THREE.Group(); doorG.position.set(1.72, 0, -1.93); room.add(doorG);
  const doorLight = new THREE.Mesh(new THREE.PlaneGeometry(.92, 2.0), new THREE.MeshBasicMaterial({ color: 0xffe2a8, toneMapped: false }));
  doorLight.position.set(2.18, 1.04, -1.955); room.add(doorLight);
  const panel = new THREE.Group(); doorG.add(panel);
  panel.add(M(new THREE.BoxGeometry(.92, 2.02, .07), toon(0xd98b5f), { pos: [.46, 1.05, .0], ol: .012 }));
  panel.add(M(new THREE.BoxGeometry(.62, .7, .02), toon(0xc27a50), { pos: [.46, 1.48, .045], shadow: false }));
  panel.add(M(new THREE.BoxGeometry(.62, .62, .02), toon(0xc27a50), { pos: [.46, .58, .045], shadow: false }));
  panel.add(M(new THREE.SphereGeometry(.05, 10, 8), toon(0xffd166), { pos: [.8, 1.0, .07] }));
  for (const [w, h, x, y] of [[1.12, .1, .46, 2.1], [.1, 2.12, -.05, 1.05], [.1, 2.12, .97, 1.05]])
    doorG.add(M(new THREE.BoxGeometry(w, h, .12), frameM, { pos: [x, y, .02] }));

  // plant
  room.add(M(new THREE.CylinderGeometry(.22, .17, .38, 18), toon(0xff7a59), { pos: [-2.55, .19, -1.4], ol: .015 }));
  for (const [x, y, z, s] of [[-2.55, .62, -1.4, .3], [-2.4, .82, -1.35, .22], [-2.7, .8, -1.45, .2], [-2.55, .98, -1.42, .17]])
    room.add(M(new THREE.SphereGeometry(s, 16, 12), toon(0x43aa8b), { pos: [x, y, z], ol: .015 }));
  // shelf with books
  room.add(M(new THREE.BoxGeometry(1.0, .06, .3), toon(0x8a5a3b), { pos: [-.85, 2.35, -1.85] }));
  [[0xef476f, .2], [0x06d6a0, .26], [0x118ab2, .22], [0xffd166, .18]].forEach(([c, h], i) =>
    room.add(M(new THREE.BoxGeometry(.09, h, .22), toon(c), { pos: [-1.2 + i * .11, 2.38 + h / 2, -1.85], ol: .01 })));

  // table
  const tableM = toon(0xe9a46c);
  room.add(M(new THREE.BoxGeometry(1.8, .09, 1.05), tableM, { pos: [0, .8, .32], ol: .015 }));
  for (const [x, z] of [[-.78, -.1], [.78, -.1], [-.78, .74], [.78, .74]]) room.add(M(new THREE.CylinderGeometry(.045, .045, .78, 10), toon(0xb7794e), { pos: [x, .39, z] }));
  // plate
  const plate = new THREE.Group(); plate.position.set(.48, .85, .5); room.add(plate);
  plate.add(M(new THREE.CylinderGeometry(.27, .2, .035, 40), toon(0xffffff), { ol: .01 }));
  plate.add(M(new THREE.TorusGeometry(.235, .012, 8, 40), toon(0x8ecae6), { pos: [0, .02, 0], rot: [Math.PI / 2, 0, 0], shadow: false }));
  const plateRing = new THREE.Mesh(new THREE.RingGeometry(.3, .36, 48), new THREE.MeshBasicMaterial({ color: 0x45c8ff, transparent: true, opacity: 0, toneMapped: false, depthWrite: false }));
  plateRing.rotation.x = -Math.PI / 2; plateRing.position.set(.48, .875, .5); room.add(plateRing);
  // glass of milk for charm
  room.add(M(new THREE.CylinderGeometry(.08, .07, .24, 18), new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: grad }), { pos: [-.45, .97, .55], ol: .01 }));

  // lamp
  room.add(M(new THREE.CylinderGeometry(.008, .008, .7, 6), toon(0x222233), { pos: [0, 3.0, .3], shadow: false }));
  const shade = M(new THREE.ConeGeometry(.32, .3, 28, 1, true), toon(0x2ec4b6, { side: THREE.DoubleSide }), { pos: [0, 2.55, .3], shadow: false });
  room.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(.08, 12, 10), new THREE.MeshBasicMaterial({ color: 0xfff1c9, toneMapped: false }));
  bulb.position.set(0, 2.42, .3); room.add(bulb);
  const lamp = new THREE.PointLight(0xffc27a, 0, 7, 1.6); lamp.position.set(0, 2.35, .3); room.add(lamp);

  const tom = makeTom(); room.add(tom.g);
  const mom = makeMom(); room.add(mom.g);
  const apple = makeApple(); room.add(apple);

  /* --- eating model --- 5 bites, each a 3-minute cycle from 8:00 (m=60) to 8:15 (m=75) */
  const N = 5, L = 3;
  function eat(m) {
    if (m <= 60) return { arm: 0, eaten: 0, mouth: 0, chew: 0, eating: false };
    if (m >= 75) return { arm: 0, eaten: 1, mouth: 0, chew: 0, eating: false };
    const ph = (m - 60) / L, k = Math.floor(ph), f = ph - k;
    const arm = sstep(.1, .35, f) * (1 - sstep(.82, .98, f));
    const bite = sstep(.5, .56, f);
    const mouth = Math.exp(-Math.pow((f - .48) / .05, 2));
    const chew = f > .56 && f < .9 ? Math.abs(Math.sin((f - .56) * 40)) : 0;
    return { arm, eaten: Math.min(1, (k + bite) / N), mouth, chew, eating: true };
  }
  /** bite instants in stage minutes (for sound design) */
  const biteMinutes = Array.from({ length: N }, (_, k) => 60 + (k + .53) * L);

  const handRest = new THREE.Vector3(.48, .97, .5), handMouth = new THREE.Vector3(.14, 1.56, .02);
  const handL0 = new THREE.Vector3(-.45, .9, .22);
  const v = new THREE.Vector3();

  function update(st, t) {
    // st: {m, clock, day, mom, momWalk, door, wave, frame, plateRing, lookPlate}
    const e = eat(st.m);
    const blink = (k) => { const c = (t * .31 + k) % 1; return c < .035 ? .15 : 1; };
    // Tom
    const breathe = Math.sin(t * 2.2) * .012;
    tom.head.position.y = 1.8 + breathe;
    tom.head.rotation.x = -.06 + e.arm * .12 + st.lookPlate * .3 - e.chew * .02;
    tom.head.rotation.y = st.lookPlate * .35 + st.lookMom * .55 + Math.sin(t * .7) * .04;
    tom.head.rotation.z = Math.sin(t * .9) * .03;
    tom.eyes.forEach(o => o.scale.y = 1.18 * blink(.0));
    tom.mouth.scale.set(1 - e.mouth * .2 + st.smile * .3, .35 + e.mouth * .9 + e.chew * .25 + st.talk * Math.abs(Math.sin(t * 13)) * .5, .4);
    const hand = v.lerpVectors(handRest, handMouth, e.arm).clone();
    hand.y += Math.sin(t * 1.4) * .005;
    tom.armR.userData.set(tom.shR, hand); tom.handR.position.copy(hand);
    tom.armL.userData.set(tom.shL, handL0); tom.handL.position.copy(handL0);
    // apple
    apple.userData.setEaten(e.eaten);
    if (e.eating) { apple.position.copy(hand).add(new THREE.Vector3(-.08, .03, .1)); apple.rotation.set(.2, -.6 + e.arm * .5, -.15 * e.arm); }
    else { apple.position.set(.48, .87 + AR * .93, .5); apple.rotation.set(0, .4, 0); }
    // clock (st.clock = minutes of the day)
    const mins = st.clock % 720;
    hourH.rotation.z = -mins / 720 * Math.PI * 2; minH.rotation.z = -(mins % 60) / 60 * Math.PI * 2;
    // window + lights handled by main via st.day
    skyU.day.value = st.day; skyU.time.value = t;
    lamp.intensity = (1 - st.day) * 2.4;
    bulb.material.color.setHex(st.day > .5 ? 0xdddddd : 0xfff1c9);
    // door
    panel.rotation.y = -st.door * 1.6;
    doorLight.material.color.setRGB(1, .89, .66).multiplyScalar(st.door);
    // mom: walk from doorway to table side
    const w = st.momWalk;
    mom.g.visible = st.mom > .001;
    mom.g.scale.setScalar(Math.max(.001, st.mom));
    mom.g.position.set(lerp(2.18, 1.55, w), Math.abs(Math.sin(w * Math.PI * 4)) * .05 * (w > 0 && w < 1 ? 1 : 0), lerp(-1.75, -.35, w));
    mom.g.rotation.y = lerp(0, -.75, sstep(.5, 1, w));
    mom.head.rotation.z = Math.sin(t * 1.1) * .05; mom.head.rotation.y = -.2;
    mom.mouth.scale.y = .4 + st.momTalk * Math.abs(Math.sin(t * 12)) * .7;
    mom.set(st.wave);
    plateRing.material.opacity = st.plateRing * (.55 + .35 * Math.sin(t * 5));
    plateRing.scale.setScalar(1 + .08 * Math.sin(t * 5));
  }
  return { room, update, eat, biteMinutes, headPos: () => tom.head.getWorldPosition(new THREE.Vector3()), momHeadPos: () => mom.head.getWorldPosition(new THREE.Vector3()), skyU };
}
