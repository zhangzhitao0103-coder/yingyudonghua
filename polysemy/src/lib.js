// Small deterministic animation toolkit: every visual is a pure function of time t.
import * as THREE from 'three';

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, p) => a + (b - a) * p;
export const sstep = (a, b, x) => { const p = clamp((x - a) / (b - a)); return p * p * (3 - 2 * p); };
export const lin = p => p;
export const eio = p => (p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
export const eout = p => 1 - Math.pow(1 - p, 3);
export const ein = p => p * p * p;
export const eback = p => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); };
export const eelastic = p => (p === 0 || p === 1) ? p : Math.pow(2, -10 * p) * Math.sin((p * 10 - .75) * (2 * Math.PI / 3)) + 1;
/** eased 0..1 between a and a+d */
export const ramp = (t, a, d, e = eio) => e(clamp((t - a) / d));
/** in/out envelope: fades in at a (fi seconds), out at b (fo seconds) */
export const env = (t, a, b, fi = .45, fo = .45) => Math.min(ramp(t, a, fi, eout), 1 - ramp(t, b - fo, fo, eio));

export function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/** Keyframe track: sequential tweens of numeric props; value is a pure function of t. */
export class Track {
  constructor(init) { this.init = init; this.keys = []; this.sorted = true; }
  to(at, dur, vals, ease = eio) { this.keys.push({ at, dur, vals, ease }); this.sorted = false; return this; }
  set(at, vals) { return this.to(at, 0, vals); }
  get(t) {
    if (!this.sorted) { this.keys.sort((a, b) => a.at - b.at); this.sorted = true; }
    const s = { ...this.init };
    for (const k of this.keys) {
      if (t < k.at) break;
      const p = k.dur > 0 ? k.ease(clamp((t - k.at) / k.dur)) : 1;
      for (const key in k.vals) s[key] = lerp(s[key], k.vals[key], p);
    }
    return s;
  }
}

/** colour whose components are taken literally (for raw shader output) */
export const raw = hex => new THREE.Color().setHex(hex, THREE.LinearSRGBColorSpace);

/** Text rendered to a canvas texture, as a camera-facing sprite. height = world units */
export function textSprite(text, { size = 64, weight = 900, color = '#fff', font = '"Noto Sans SC"', height = .3, bg = null, pad = 18, radius = 22, stroke = null } = {}) {
  const c = document.createElement('canvas'); const g = c.getContext('2d');
  const f = `${weight} ${size}px ${font}`; g.font = f;
  const w = Math.ceil(g.measureText(text).width) + pad * 2, h = Math.ceil(size * 1.45) + pad * 2 * (bg ? .6 : .3);
  c.width = w * 2; c.height = h * 2; g.scale(2, 2); g.font = f; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (bg) { g.fillStyle = bg; roundRect(g, 1, 1, w - 2, h - 2, radius); g.fill(); }
  if (stroke) { g.lineWidth = 8; g.strokeStyle = stroke; g.lineJoin = 'round'; g.strokeText(text, w / 2, h / 2 + size * .04); }
  g.fillStyle = color; g.fillText(text, w / 2, h / 2 + size * .04);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
  const s = new THREE.Sprite(m); s.scale.set(height * w / h, height, 1); s.userData.baseScale = s.scale.clone();
  return s;
}
export function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

export function radialTex(stops = [[0, 'rgba(255,255,255,1)'], [1, 'rgba(255,255,255,0)']]) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); stops.forEach(([o, col]) => gr.addColorStop(o, col));
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
