// 3D time axis with Event (E), Reference/observation window + eye (R) and Speech time flag (S).
import * as THREE from 'three';
import { clamp, lerp, sstep, raw, textSprite, radialTex, eback } from './lib.js';

export const AX0 = -6.2, AX1 = 6.3, XNOW = 4.55, XBREAK = 2.35;
const MAP = [[0, -6.0], [30, -5.15], [60, -3.75], [75, -1.15], [120, .75], [150, 1.5]];
/** evening minutes after 7 pm -> local x */
export function X(m) {
  for (let i = 1; i < MAP.length; i++) if (m <= MAP[i][0]) { const [a, xa] = MAP[i - 1], [b, xb] = MAP[i]; return xa + (xb - xa) * (m - a) / (b - a); }
  return MAP[MAP.length - 1][1];
}
export const XE0 = X(60), XE1 = X(75), X805 = X(65), X900 = X(120);

const COL = { E: 0xff8a3d, R: 0x45c8ff, S: 0x55f08f, axis: 0xdfe8ff };

export function makeEye(scale = 1) {
  const g = new THREE.Group(); const inner = new THREE.Group(); g.add(inner);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTex([[0, 'rgba(69,200,255,.85)'], [.4, 'rgba(69,200,255,.25)'], [1, 'rgba(69,200,255,0)']]), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  glow.scale.setScalar(1.6); g.add(glow);
  const sclera = new THREE.Mesh(new THREE.SphereGeometry(.3, 40, 30), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .25, emissive: 0x9fdfff, emissiveIntensity: .25 }));
  inner.add(sclera);
  const iris = new THREE.Mesh(new THREE.SphereGeometry(.301, 40, 20, 0, Math.PI * 2, 0, .62), new THREE.MeshStandardMaterial({ color: 0x1f8fff, emissive: 0x1a7bff, emissiveIntensity: .5, roughness: .3 }));
  iris.rotation.x = Math.PI / 2; inner.add(iris);
  const pupil = new THREE.Mesh(new THREE.SphereGeometry(.303, 30, 12, 0, Math.PI * 2, 0, .3), new THREE.MeshBasicMaterial({ color: 0x07102a }));
  pupil.rotation.x = Math.PI / 2; inner.add(pupil);
  const hl = new THREE.Mesh(new THREE.SphereGeometry(.045, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff })); hl.position.set(.08, .09, .27); inner.add(hl);
  const lidM = new THREE.MeshStandardMaterial({ color: 0x3a63d8, roughness: .5, side: THREE.DoubleSide });
  const lidU = new THREE.Mesh(new THREE.SphereGeometry(.318, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), lidM);
  const lidD = lidU.clone(); lidD.rotation.x = Math.PI;
  const lids = new THREE.Group(); lids.add(lidU, lidD); inner.add(lids);
  // eyelashes ring
  const lash = new THREE.Mesh(new THREE.TorusGeometry(.322, .018, 8, 40, Math.PI), new THREE.MeshBasicMaterial({ color: 0x0b1440 }));
  inner.add(lash);
  g.scale.setScalar(scale);
  const tgt = new THREE.Vector3();
  g.userData.update = ({ open = 1, look = null, t = 0 }) => {
    // lids: rotate halves around X axis; open=1 => fully open
    const a = lerp(0, 1.35, open);
    lidU.rotation.x = -a - .0; lidD.rotation.x = Math.PI + a;
    lash.rotation.x = -a + Math.PI / 2 * 0; lash.visible = open > .05;
    if (look) { tgt.copy(look); inner.lookAt(tgt); }
    glow.material.opacity = .55 + .25 * Math.sin(t * 3);
  };
  return g;
}

function shaderMat(uniforms, frag, opts = {}) {
  return new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: `varying vec3 vP; varying vec2 vUv; varying float vH; attribute float h;
      void main(){ vP=position; vUv=uv; vH=h; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: frag, ...opts,
  });
}

export class Timeline {
  constructor({ labels = true, eyeH = 1.55, eyeScale = 1 } = {}) {
    this.eyeH = eyeH; this.labels = labels;
    const g = this.g = new THREE.Group();
    this.mats = [];
    const basic = (c, o = {}) => { const m = new THREE.MeshBasicMaterial({ color: c, transparent: true, toneMapped: false, ...o }); this.mats.push(m); return m; };
    // axis
    const ag = new THREE.CylinderGeometry(.032, .032, 1, 12); ag.rotateZ(Math.PI / 2); ag.translate(.5, 0, 0);
    this.axis = new THREE.Mesh(ag, basic(COL.axis)); this.axis.position.x = AX0; g.add(this.axis);
    const gg = new THREE.CylinderGeometry(.11, .11, 1, 12); gg.rotateZ(Math.PI / 2); gg.translate(.5, 0, 0);
    this.axisGlow = new THREE.Mesh(gg, basic(0x6aa8ff, { opacity: .18, blending: THREE.AdditiveBlending, depthWrite: false })); this.axisGlow.position.x = AX0; g.add(this.axisGlow);
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(.1, .3, 18), basic(COL.axis)); this.arrow.rotation.z = -Math.PI / 2; this.arrow.position.x = AX1 + .1; g.add(this.arrow);
    // ticks
    this.ticks = [];
    const tickDefs = [[30, '7:30'], [60, '8:00'], [75, '8:15'], [120, '9:00']];
    for (const [m, lab] of tickDefs) {
      const tk = new THREE.Mesh(new THREE.BoxGeometry(.028, .24, .028), basic(COL.axis)); tk.position.x = X(m); g.add(tk);
      const s = labels ? textSprite(lab, { font: 'Fredoka', weight: 600, size: 56, height: .26, color: '#dfe8ff' }) : null;
      if (s) { s.position.set(X(m), -.42, 0); g.add(s); }
      this.ticks.push({ tk, s, m });
    }
    this.t805 = new THREE.Mesh(new THREE.BoxGeometry(.03, .3, .03), basic(COL.R)); this.t805.position.x = X805; g.add(this.t805);
    this.t805s = labels ? textSprite('8:05', { font: 'Fredoka', weight: 700, size: 56, height: .28, color: '#9fe6ff' }) : null;
    if (this.t805s) { this.t805s.position.set(X805, -.38, 0); g.add(this.t805s); }
    this.lastNight = labels ? textSprite('昨晚  last night', { size: 50, weight: 700, height: .25, color: '#a9b2d6' }) : null;
    if (this.lastNight) { this.lastNight.position.set((X(30) + X(120)) / 2, -.72, 0); g.add(this.lastNight); }
    // break marks
    this.brk = new THREE.Group(); this.brk.position.x = XBREAK; g.add(this.brk);
    for (const dx of [-.07, .07]) { const b = new THREE.Mesh(new THREE.BoxGeometry(.04, .36, .04), basic(COL.axis)); b.position.x = dx; b.rotation.z = -.45; this.brk.add(b); }
    const gap = new THREE.Mesh(new THREE.BoxGeometry(.1, .09, .09), basic(0x0b1030)); gap.rotation.z = -.45; this.brk.add(gap);

    // Event bar with flowing stripes + fog
    this.eU = { col: { value: raw(0xf26a1b) }, col2: { value: raw(0xffa24a) }, time: { value: 0 }, flow: { value: 0 }, fog: { value: 0 }, focus: { value: .33 }, op: { value: 1 }, len: { value: XE1 - XE0 }, mark: { value: 0 } };
    const eg = new THREE.BoxGeometry(1, .18, .3, 40, 1, 1); eg.translate(.5, 0, 0);
    eg.setAttribute('h', new THREE.BufferAttribute(new Float32Array(eg.attributes.position.count), 1));
    this.eMat = shaderMat(this.eU, `uniform vec3 col, col2; uniform float time, flow, fog, focus, op, len, mark; varying vec3 vP;
      void main(){
        float x = vP.x; vec3 c = mix(col, col2, .5+.5*vP.y/.1);
        float st = step(.5, fract((x*len - time*.9)*2.2)); c = mix(c, c*1.18+.04, st*flow*.5);
        float edge = max(smoothstep(.06,0.,x), smoothstep(.94,1.,x)); c = mix(c, vec3(1.), edge*mark);
        float a = op * mix(1., exp(-pow((x-focus)/.16,2.)), fog);
        gl_FragColor = vec4(c, a);
      }`);
    this.ebar = new THREE.Mesh(eg, this.eMat); this.ebar.position.x = XE0; this.ebar.renderOrder = 3; g.add(this.ebar);
    const ehg = new THREE.BoxGeometry(1, .5, .6); ehg.translate(.5, 0, 0);
    this.eHalo = new THREE.Mesh(ehg, basic(0xff8a3d, { opacity: .05, blending: THREE.AdditiveBlending, depthWrite: false })); this.eHalo.position.x = XE0; g.add(this.eHalo);
    this.eLabel = labels ? textSprite('E  事件时间', { size: 54, height: .3, color: '#ffb27a' }) : null;
    if (this.eLabel) { this.eLabel.position.set((XE0 + XE1) / 2, .6, 0); g.add(this.eLabel); }
    // start/end markers (past simple: a complete whole)
    this.marks = [XE0, XE1].map((x, i) => {
      const r = new THREE.Mesh(new THREE.TorusGeometry(.2, .03, 10, 40), basic(0xffffff)); r.position.x = x; g.add(r);
      const s = labels ? textSprite(i ? '结束' : '开始', { size: 46, height: .24, color: '#fff', bg: 'rgba(255,138,61,.9)', pad: 14 }) : null;
      if (s) { s.position.set(x, -.75, .1); g.add(s); }
      return { r, s };
    });

    // "can't see" marks at both ends when viewing from inside (progressive)
    this.qmarks = labels ? [XE0, XE1].map(x => { const s = textSprite('?', { font: 'Fredoka', weight: 700, size: 80, height: .42, color: '#9fe6ff' }); s.position.set(x, .45, 0); g.add(s); return s; }) : [];
    // S flag
    this.flag = new THREE.Group(); this.flag.position.x = XNOW; g.add(this.flag);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, 1.05, 10), basic(0xeaffef)); pole.position.y = .52; this.flag.add(pole);
    this.flagU = { time: { value: 0 }, op: { value: 1 } };
    const fgeo = new THREE.PlaneGeometry(.55, .34, 16, 4); fgeo.translate(.275, 0, 0);
    fgeo.setAttribute('h', new THREE.BufferAttribute(new Float32Array(fgeo.attributes.position.count), 1));
    const fm = new THREE.ShaderMaterial({ uniforms: this.flagU, transparent: true, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: `uniform float time; varying vec2 vUv; void main(){ vUv=uv; vec3 p=position; p.z += sin(p.x*9.-time*5.)*.05*p.x/.55; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
      fragmentShader: `uniform float op; varying vec2 vUv; void main(){ vec3 c = mix(vec3(.2,.82,.45), vec3(.45,1.,.62), vUv.y); gl_FragColor=vec4(c,op);}` });
    const flagM = new THREE.Mesh(fgeo, fm); flagM.position.y = .86; this.flag.add(flagM);
    const base = new THREE.Mesh(new THREE.TorusGeometry(.16, .03, 8, 30), basic(COL.S)); base.rotation.x = Math.PI / 2; this.flag.add(base);
    this.flagLabel = labels ? textSprite('S  现在', { size: 54, height: .3, color: '#7dffaa' }) : null;
    if (this.flagLabel) { this.flagLabel.position.set(.05, -.42, 0); this.flag.add(this.flagLabel); }
    this.flagMats = [pole.material, base.material];

    // R window (observation window)
    this.rU = { op: { value: 0 }, time: { value: 0 }, w: { value: 1 } };
    const rg = new THREE.BoxGeometry(1, .62, .62); rg.translate(.5, 0, 0);
    rg.setAttribute('h', new THREE.BufferAttribute(new Float32Array(rg.attributes.position.count), 1));
    this.rwin = new THREE.Mesh(rg, shaderMat(this.rU, `uniform float op, time, w; varying vec3 vP;
      void main(){
        float ex = min(vP.x, 1.-vP.x)*w; float ey = .31-abs(vP.y); float ez = .31-abs(vP.z);
        float e = min(min(ex*3., ey), ez); float border = smoothstep(.035,.0,e);
        vec3 c = vec3(.2,.62,.95); float a = op*(.035 + .6*border);
        gl_FragColor = vec4(mix(c, vec3(.6,.9,1.), border*.5), a);
      }`, { side: THREE.DoubleSide }));
    this.rwin.renderOrder = 5; g.add(this.rwin);

    // eye + beam
    this.eye = makeEye(eyeScale); g.add(this.eye);
    this.beamU = { op: { value: 0 }, time: { value: 0 } };
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(5 * 3), 3));
    bg.setAttribute('h', new THREE.BufferAttribute(new Float32Array([1, 0, 0, 0, 0]), 1));
    bg.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1]);
    this.beam = new THREE.Mesh(bg, new THREE.ShaderMaterial({ uniforms: this.beamU, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float h; varying float vH; void main(){ vH=h; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform float op, time; varying float vH; void main(){ float a = op*(.03 + .16*(1.-vH)) * (.85+.15*sin(time*4.+vH*12.)); gl_FragColor = vec4(.35,.8,1., a);}` }));
    this.beam.renderOrder = 4; g.add(this.beam);
    this.eyeLabel = labels ? textSprite('R  观察点', { size: 54, height: .3, color: '#9fe6ff' }) : null;
    if (this.eyeLabel) g.add(this.eyeLabel);

    // result arcs (perfect tenses)
    this.arcs = {};
    for (const [key, x1, hgt] of [['now', XNOW, 1.25], ['nine', X900, .95]]) {
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(XE1, .12, 0), new THREE.Vector3((XE1 + x1) / 2, hgt, 0), new THREE.Vector3(x1 - .02, .12, 0));
      const geo = new THREE.TubeGeometry(curve, 80, .035, 10, false);
      geo.setAttribute('h', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count), 1));
      const U = { prog: { value: 0 }, time: { value: 0 }, op: { value: 1 } };
      const m = new THREE.Mesh(geo, shaderMat(U, `uniform float prog, time, op; varying vec2 vUv;
        void main(){ if(vUv.x>prog) discard; vec3 c = mix(vec3(1.,.54,.24), vec3(.27,.78,1.), vUv.x);
          float d = step(.45, fract(vUv.x*14. - time*1.4)); c = mix(c, vec3(1.), d*.35);
          gl_FragColor = vec4(c, op);}`));
      g.add(m);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(.07, 14, 10), basic(0xffffff)); g.add(dot);
      const lab = labels ? textSprite(key === 'now' ? '结果延续到现在' : '到 9 点时已完成', { size: 50, height: .34, color: '#fff', bg: 'rgba(20,30,80,.85)', pad: 14 }) : null;
      if (lab) { lab.position.copy(curve.getPoint(.5)).add(new THREE.Vector3(0, .33, 0)); g.add(lab); }
      this.arcs[key] = { m, U, curve, dot, lab };
    }
    this._v = new THREE.Vector3();
  }

  static defaults() {
    return { op: 1, axis: 0, ticks: 0, t805: 0, night: 0, brk: 0, e: 0, eFlow: 0, eFog: 0, eFocus: .33, eMark: 0, eLabel: 0,
      s: 0, r: 0, rx0: 0, rx1: 0, eye: 0, ex: 0, eyeOpen: 1, lookX: null, beam: 0, eyeLabel: 0, arcNow: 0, arcNine: 0, arcLab: 0, hiNine: 0 };
  }

  update(s, t) {
    const op = s.op;
    this.g.visible = op > .002;
    for (const m of this.mats) m.opacity = (m.userData.base ?? (m.userData.base = m.opacity)) * op;
    const vis = (o, a) => { if (!o) return; o.visible = a > .002; o.renderOrder = 10; if (o.isSprite) { o.material.opacity = a * op; o.scale.copy(o.userData.baseScale).multiplyScalar(.6 + .4 * a); } };
    // axis draw
    const L = (AX1 - AX0) * Math.max(.0001, s.axis);
    this.axis.scale.x = L; this.axisGlow.scale.x = L;
    this.arrow.visible = s.axis > .98; this.arrow.material.opacity = op * sstep(.96, 1, s.axis);
    this.ticks.forEach(({ tk, s: sp, m }, i) => {
      const a = sstep(i * .12, i * .12 + .4, s.ticks);
      tk.visible = a > .002; tk.scale.y = a; vis(sp, a);
      if (m === 120 && sp) sp.material.color.setRGB(1, 1, 1).lerp(new THREE.Color(0x9fe6ff), s.hiNine);
    });
    this.t805.visible = s.t805 > .002; this.t805.scale.y = s.t805; vis(this.t805s, s.t805);
    vis(this.lastNight, s.ticks * (1 - s.t805 * .0));
    this.brk.visible = s.brk > .002; this.brk.scale.setScalar(s.brk);
    // E
    this.ebar.visible = s.e > .002; this.eHalo.visible = false;
    const len = (XE1 - XE0) * Math.max(.001, s.e);
    this.ebar.scale.x = len; this.eHalo.scale.x = len;
    Object.assign(this.eU.time, { value: t }); this.eU.flow.value = s.eFlow; this.eU.fog.value = s.eFog; this.eU.focus.value = s.eFocus;
    this.eU.op.value = op; this.eU.mark.value = s.eMark;
    this.eHalo.material.opacity = op * .05 * (1 - s.eFog);
    vis(this.eLabel, s.eLabel * (1 - s.eFog));
    this.qmarks.forEach((q, i) => { vis(q, s.eFog); q.position.y = .45 + Math.sin(t * 3 + i * 2) * .06; });
    this.marks.forEach(({ r, s: sp }, i) => {
      const a = sstep(i * .3, i * .3 + .5, s.eMark);
      r.visible = a > .002; r.scale.setScalar(a * (1 + .12 * Math.sin(t * 6 + i))); r.material.opacity = op * a; vis(sp, a);
    });
    // S
    this.flag.visible = s.s > .002; this.flag.scale.setScalar(Math.max(.001, eback(clamp(s.s))));
    this.flagU.time.value = t; this.flagU.op.value = op; vis(this.flagLabel, s.s);
    // R window
    const x0 = Math.min(s.rx0, s.rx1), w = Math.max(.07, Math.abs(s.rx1 - s.rx0));
    this.rwin.visible = s.r > .002; this.rwin.position.x = (x0 + s.rx1 + Math.min(s.rx0, s.rx1) - x0) / 2 - w / 2 + (x0 - Math.min(s.rx0, s.rx1)); // centered
    this.rwin.position.x = (s.rx0 + s.rx1) / 2 - w / 2; this.rwin.scale.set(w, .4 + .6 * s.r, .4 + .6 * s.r);
    this.rU.op.value = s.r * op; this.rU.w.value = w;
    // eye
    const ey = this.eyeH + Math.sin(t * 1.6) * .06;
    this.eye.visible = s.eye > .002; this.eye.position.set(s.ex, ey, 0);
    this.eye.scale.setScalar(this.eye.userData.s0 ?? (this.eye.userData.s0 = this.eye.scale.x));
    this.eye.scale.multiplyScalar(Math.max(.001, eback(clamp(s.eye))));
    const lookX = s.lookX ?? s.ex;
    const lookW = this.g.localToWorld(this._v.set(lookX, s.lookX === null ? this.eyeH * .9 : .35, s.lookX === null ? 6 : 4.2));
    this.eye.userData.update({ open: s.eyeOpen, look: lookW.clone(), t });
    if (this.eyeLabel) { this.eyeLabel.position.set(s.ex + .95, ey + .05, 0); vis(this.eyeLabel, s.eyeLabel * s.eye); }
    // beam pyramid from eye to window top
    const bp = this.beam.geometry.attributes.position; const top = .31 * (.4 + .6 * s.r);
    const bx0 = (s.rx0 + s.rx1) / 2 - w / 2, bx1 = bx0 + w, z = .3;
    bp.setXYZ(0, s.ex, ey - .22, 0); bp.setXYZ(1, bx0, top, -z); bp.setXYZ(2, bx1, top, -z); bp.setXYZ(3, bx1, top, z); bp.setXYZ(4, bx0, top, z);
    bp.needsUpdate = true; this.beam.geometry.computeBoundingSphere();
    this.beam.visible = s.beam > .002; this.beamU.op.value = s.beam * op; this.beamU.time.value = t;
    // arcs
    for (const [k, a] of [['now', s.arcNow], ['nine', s.arcNine]]) {
      const A = this.arcs[k]; A.m.visible = a > .002; A.U.prog.value = a; A.U.time.value = t; A.U.op.value = op;
      A.dot.visible = a > .99; A.dot.material.opacity = op;
      if (a > .99) A.dot.position.copy(A.curve.getPoint((t * .45) % 1));
      vis(A.lab, s.arcLab * sstep(.85, 1, a));
    }
  }
}
