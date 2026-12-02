"""Audio for the film, fully synthesized offline:
   - background music: gentle lo-fi progression (pad + electric-piano arpeggio + soft drums)
   - sound effects placed at the event times exported by the renderer (build/sfx.json)
   - narration clips placed at their cue times (narration/timing.json)
   - music is side-chain ducked under the voice; master is peak-limited
Writes build/mix.wav"""
import json, os
import numpy as np, soundfile as sf
from scipy import signal

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SR = 44100
timing = json.load(open(os.path.join(ROOT, 'narration/timing.json'), encoding='utf-8'))
sfx = json.load(open(os.path.join(ROOT, 'build/sfx.json')))
DUR = timing['duration'] + 0.5
N = int(DUR * SR)
rng = np.random.default_rng(3)

def t_(d): return np.arange(int(d * SR)) / SR
def env_adsr(n, a=.01, d=.1, s=.6, r=.2, sus=None):
    a_, d_, r_ = int(a * SR), int(d * SR), int(r * SR)
    sus_n = max(0, n - a_ - d_ - r_)
    e = np.concatenate([np.linspace(0, 1, a_, endpoint=False), np.linspace(1, s, d_, endpoint=False), np.full(sus_n, s), np.linspace(s, 0, r_)])
    return e[:n] if len(e) >= n else np.pad(e, (0, n - len(e)))
def lp(x, fc, order=2): b, a = signal.butter(order, min(fc, SR / 2 - 100) / (SR / 2)); return signal.lfilter(b, a, x)
def hp(x, fc, order=2): b, a = signal.butter(order, fc / (SR / 2), 'high'); return signal.lfilter(b, a, x)
def bp(x, f1, f2, order=2): b, a = signal.butter(order, [f1 / (SR / 2), min(f2, SR / 2 - 100) / (SR / 2)], 'band'); return signal.lfilter(b, a, x)
def mtof(m): return 440 * 2 ** ((m - 69) / 12)
def place(buf, x, t, g=1.0):
    i = int(t * SR)
    if i >= len(buf) or i + len(x) <= 0: return
    if i < 0: x = x[-i:]; i = 0
    n = min(len(x), len(buf) - i); buf[i:i + n] += x[:n] * g
def reverb(x, wet=.25, decay=1.6):
    n = int(decay * SR); ir = rng.standard_normal(n) * np.exp(-np.linspace(0, 7, n)); ir = lp(ir, 5000)
    ir /= np.sqrt(np.sum(ir ** 2))
    y = signal.fftconvolve(x, ir)[:len(x)]
    return x * (1 - wet) + y * wet

# ------------------------------------------------------------------ SFX
def s_whoosh(d=.7):
    n = int(d * SR); x = rng.standard_normal(n); p = np.linspace(0, 1, n)
    lo, hi = bp(x, 200, 900), bp(x, 1500, 6000)
    mixp = np.sin(np.pi * p) ** 2                      # sweep up then down through the band
    out = (lo * (1 - mixp) + hi * mixp) * np.sin(np.pi * p) ** 1.5
    return out * .5
def s_pop():
    t = t_(.14); f = 900 * np.exp(-t * 28) + 240
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 30) * .5
def s_blink():
    t = t_(.12); return (np.sin(2 * np.pi * 1600 * t) + .4 * np.sin(2 * np.pi * 2400 * t)) * np.exp(-t * 45) * .25
def s_boing():
    t = t_(.5); f = 220 + 90 * np.sin(2 * np.pi * 9 * t) * np.exp(-t * 5)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 6) * .45
def bell(freq, d=1.6, g=.3):
    t = t_(d); y = sum(a * np.sin(2 * np.pi * freq * r * t) * np.exp(-t * k) for r, a, k in [(1, 1, 3), (2.0, .5, 4), (3.01, .25, 6), (4.2, .12, 8)])
    return y * g * np.minimum(1, t * 400)
def s_chime():
    out = np.zeros(int(1.7 * SR))
    for k, (m, g) in enumerate([(84, .16), (88, .13), (91, .11)]): place(out, bell(mtof(m), 1.5, g), k * .07)
    return out
def s_ding(): return bell(mtof(93), 1.0, .14)
def s_crunch():
    n = int(.22 * SR); out = np.zeros(n)
    for k in range(7):
        i = int(rng.uniform(0, .13) * SR); m = int(rng.uniform(.01, .03) * SR)
        b = bp(rng.standard_normal(m), 1500, 7000) * np.exp(-np.linspace(0, 6, m)); out[i:i + m] += b[:n - i] * rng.uniform(.4, 1)
    return out * .5
def s_shutter():
    out = np.zeros(int(.25 * SR))
    for t0 in (0, .09):
        m = int(.03 * SR); place(out, hp(rng.standard_normal(m), 2000) * np.exp(-np.linspace(0, 8, m)) * .5, t0)
    return out
def s_sweep(d=.9):
    t = t_(d); f = 300 * (2 ** (t / d * 2.2))
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * .12 + bp(rng.standard_normal(len(t)), 2000, 8000) * .04
    return y * np.sin(np.pi * t / d) ** 2
def s_rewind(d=1.0):
    t = t_(d); f = 1400 * (2 ** (-t / d * 2.5))
    y = (signal.sawtooth(2 * np.pi * np.cumsum(f) / SR) * .06) * (0.6 + .4 * np.sin(2 * np.pi * 18 * t))
    return lp(y, 4000) * np.sin(np.pi * t / d)
def s_freeze():
    t = t_(1.6); y = sum(np.sin(2 * np.pi * f * t) * np.exp(-t * 2.2) for f in (1760, 2217, 2637, 3520)) * .05
    y += bp(rng.standard_normal(len(t)), 4000, 12000) * np.exp(-t * 3) * .06
    return y
def s_buzz():
    t = t_(.42); y = signal.square(2 * np.pi * 140 * t) * .12 * (t < .18) + signal.square(2 * np.pi * 120 * t) * .12 * (t > .22)
    return lp(y, 2500) * np.exp(-t * 2)
def s_door():
    t = t_(.9); f = 160 + 60 * np.sin(2 * np.pi * 3 * t) + 40 * rng.standard_normal(len(t)).cumsum() / SR
    y = signal.sawtooth(2 * np.pi * np.cumsum(f) / SR) * (.5 + .5 * np.sin(2 * np.pi * 23 * t))
    return bp(y, 300, 2500) * np.sin(np.pi * t / .9) * .08
def s_steps():
    out = np.zeros(int(1.6 * SR))
    for k in range(5):
        m = int(.08 * SR); y = lp(rng.standard_normal(m), 400) * np.exp(-np.linspace(0, 9, m)) * .6
        place(out, y, k * .3)
    return out
def s_hit():
    t = t_(1.2); f = 120 * np.exp(-t * 6) + 45
    return (np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 3.5) * .55 + lp(rng.standard_normal(len(t)), 3000) * np.exp(-t * 18) * .15)
def s_outro():
    out = np.zeros(int(4 * SR))
    for i, m in enumerate([72, 76, 79, 83, 84, 88]): place(out, bell(mtof(m), 2.6, .09), i * .12)
    return out
def s_snap():
    out = np.zeros(int(.2 * SR))
    for t0, g in ((0, 1), (.018, .6)):
        m = int(.025 * SR); place(out, bp(rng.standard_normal(m), 1800, 9000) * np.exp(-np.linspace(0, 9, m)) * .7 * g, t0)
    tt = t_(.12); place(out, np.sin(2 * np.pi * 180 * tt) * np.exp(-tt * 40) * .35, 0)
    return out
def s_drop(d=.35):
    t = t_(d); f = 2200 * 2 ** (-t / d * 2)
    return bp(rng.standard_normal(len(t)), 600, 5000) * .25 * np.sin(np.pi * t / d) ** 2 + np.sin(2 * np.pi * np.cumsum(f) / SR) * .03 * np.sin(np.pi * t / d)
def s_servo(d=.7):
    t = t_(d); f = 220 + 160 * np.sin(np.pi * t / d)
    y = signal.sawtooth(2 * np.pi * np.cumsum(f) / SR) * .06 + signal.sawtooth(2 * np.pi * np.cumsum(f * 1.5) / SR) * .03
    return lp(y, 2500) * np.minimum(1, t * 30) * np.minimum(1, (d - t) * 20)
def s_clamp():
    t = t_(.5); y = sum(np.sin(2 * np.pi * f * t) * np.exp(-t * k) for f, k in ((520, 12), (1340, 16), (2710, 22))) * .12
    m = int(.02 * SR); y[:m] += hp(rng.standard_normal(m), 1500) * .5 * np.exp(-np.linspace(0, 5, m))
    return y
def s_xray(d=1.4):
    t = t_(d); f = 400 * 2 ** (t / d * 2.5)
    y = (np.sin(2 * np.pi * np.cumsum(f) / SR) + .5 * np.sin(2 * np.pi * np.cumsum(f * 1.5) / SR)) * .05 * np.sin(np.pi * t / d)
    return y + bp(rng.standard_normal(len(t)), 3000, 10000) * .03 * np.sin(np.pi * t / d)
def s_alarm():
    t = t_(1.0); return signal.square(2 * np.pi * np.where((t * 4) % 1 < .5, 880, 660) * t) * .045 * lp(np.ones(len(t)), 20) * (t < .95)
def s_morph(d=1.8):
    t = t_(d); y = np.zeros(len(t))
    for k, f0 in enumerate((880, 1320, 1760, 2640)):
        f = f0 * (1 + .25 * np.sin(np.pi * t / d)); y += np.sin(2 * np.pi * np.cumsum(f) / SR + k) * .025 * (.5 + .5 * np.sin(2 * np.pi * (3 + k) * t))
    y += bp(rng.standard_normal(len(t)), 2500, 9000) * .05
    return y * np.sin(np.pi * t / d) ** 2
def s_grow(d=1.0):
    t = t_(d); f = 220 * 2 ** (t / d * 1.6)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * .09 + np.sin(2 * np.pi * np.cumsum(f * 2) / SR) * .03
    return lp(y, 3000) * np.sin(np.pi * t / d) ** .7
SFX = dict(morph=s_morph, grow=s_grow, snap=s_snap, drop=s_drop, servo=s_servo, clamp=s_clamp, xray=s_xray, alarm=s_alarm, whoosh=s_whoosh, pop=s_pop, blink=s_blink, boing=s_boing, chime=s_chime, ding=s_ding, crunch=s_crunch, shutter=s_shutter,
           sweep=s_sweep, rewind=s_rewind, freeze=s_freeze, buzz=s_buzz, door=s_door, steps=s_steps, hit=s_hit, outro=s_outro)
fx = np.zeros(N)
for e in sfx: place(fx, SFX[e['type']](), e['t'], e.get('gain', 1))
fx = reverb(fx, .18, 1.2)

# ------------------------------------------------------------------ music
BPM = 88; beat = 60 / BPM; bar = 4 * beat
prog = [[48, 52, 55, 59], [45, 48, 52, 55], [53, 57, 60, 64], [55, 59, 62, 65]]   # Fmaj7 Em7 Dm7 Cmaj7
bass = [36, 33, 41, 43]
mus = np.zeros(N)
nbars = int(DUR / bar) + 1
def epiano(f, d, g):
    t = t_(d); y = (np.sin(2 * np.pi * f * t) + .35 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t * 3) + .12 * np.sin(2 * np.pi * 3 * f * t) * np.exp(-t * 6))
    return y * np.exp(-t * 1.8) * np.minimum(1, t * 300) * g
def pad(freqs, d, g):
    t = t_(d); y = np.zeros(len(t))
    for f in freqs:
        for det in (-.12, .12): y += signal.sawtooth(2 * np.pi * f * 2 ** (det / 12) * t)
    y = lp(y, 900) * env_adsr(len(t), 1.2, .5, .8, 1.4) * g
    return y
arp_pat = [0, 2, 1, 3, 2, 1, 3, 2]
for b in range(nbars):
    ch = prog[b % 4]; t0 = b * bar
    place(mus, pad([mtof(m) for m in ch], bar + 1.2, .016), t0)
    place(mus, epiano(mtof(bass[b % 4]), bar, .10), t0)
    for k, idx in enumerate(arp_pat):
        place(mus, epiano(mtof(ch[idx] + 12), beat * 1.6, .045 * (1.0 if k % 2 == 0 else .7)), t0 + k * beat / 2)
    if b >= 2:
        for k in range(4):   # soft kick / snare / hats
            tk = t0 + k * beat
            if k in (0, 2):
                tt = t_(.25); place(mus, np.sin(2 * np.pi * np.cumsum(55 + 90 * np.exp(-tt * 25)) / SR) * np.exp(-tt * 12) * .16, tk)
            else:
                m = int(.15 * SR); place(mus, bp(rng.standard_normal(m), 1200, 6000) * np.exp(-np.linspace(0, 10, m)) * .05, tk)
            for h in (0, .5):
                m = int(.04 * SR); place(mus, hp(rng.standard_normal(m), 7000) * np.exp(-np.linspace(0, 8, m)) * .022, tk + h * beat)
mus = reverb(mus, .3, 2.2)
# music arc: softer during the four tense sections, swell at the rule & outro
seg = {s['id']: s for s in timing['segments']}
tt = np.arange(N) / SR
lvl = np.interp(tt, [0, 1.5, seg['sc1']['start'], seg['abs']['start'], seg['tree']['start'], seg['law']['start'], seg['end']['start'], DUR - 2.5, DUR],
                     [0, 1.0, .9, .75, .85, .95, 1.15, 1.0, 0])
mus *= lvl

# ------------------------------------------------------------------ narration + ducking
vox = np.zeros(N)
for cid, c in timing['cues'].items():
    x, sr = sf.read(os.path.join(ROOT, f'narration/audio/{cid}.wav'), dtype='float32')
    if x.ndim > 1: x = x.mean(1)
    if sr != SR: x = signal.resample_poly(x, SR, sr)
    place(vox, x, c['start'])
vox = hp(vox, 70)
vox = reverb(vox, .07, .6)
# side-chain: smooth voice envelope
envv = np.abs(vox); win = int(.25 * SR); envv = signal.fftconvolve(envv, np.ones(win) / win, mode='same')
duck = 1 - .55 * np.clip(envv / (envv.max() * .25 + 1e-9), 0, 1)
duck = signal.fftconvolve(duck, np.ones(int(.15 * SR)) / int(.15 * SR), mode='same')
mix = vox * 1.0 + mus * 0.55 * duck + fx * 0.8
# gentle limiter
peak = np.max(np.abs(mix)); mix = mix / peak * .93
mix = np.tanh(mix * 1.15) / np.tanh(1.15)
st = np.stack([mix, mix], 1)
sf.write(os.path.join(ROOT, 'build/mix.wav'), st.astype(np.float32), SR)
print('mix written', round(DUR, 2), 's, peak', round(float(np.abs(st).max()), 3))
