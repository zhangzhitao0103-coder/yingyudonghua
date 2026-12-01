// Deterministic frame-by-frame render: N headless Chromium workers each render a slice of frames
// and pipe JPEG frames into their own ffmpeg; slices are concatenated losslessly afterwards.
// usage: node tools/render.cjs [--fps 30] [--workers 3] [--from 0] [--to <dur>] [--out build/video.mp4]
const { chromium } = require('playwright'); const { serve } = require('./serve.cjs');
const { spawn, execFileSync } = require('child_process'); const fs = require('fs'), path = require('path');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const FPS = +arg('fps', 30), WORKERS = +arg('workers', 3);
const BUILD = path.resolve(__dirname, '../build'); fs.mkdirSync(BUILD, { recursive: true });
const OUT = path.resolve(arg('out', path.join(BUILD, 'video_silent.mp4')));

async function openPage(port) {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-background-timer-throttling'] });
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  p.on('pageerror', e => console.error('[pageerror]', e.message));
  await p.goto(`http://localhost:${port}/src/index.html`); await p.waitForFunction('window.__ready', null, { timeout: 180000 });
  return { b, p };
}
(async () => {
  const srv = await serve(0); const port = srv.address().port;
  const probe = await openPage(port);
  const dur = await probe.p.evaluate(() => window.__duration);
  fs.writeFileSync(path.join(BUILD, 'sfx.json'), JSON.stringify(await probe.p.evaluate(() => window.__sfx), null, 1));
  await probe.b.close();
  const f0 = Math.round(+arg('from', 0) * FPS), f1 = Math.round(+arg('to', dur) * FPS);
  const total = f1 - f0, per = Math.ceil(total / WORKERS); const t0 = Date.now(); let done = 0;
  const parts = [];
  await Promise.all([...Array(WORKERS)].map(async (_, w) => {
    const a = f0 + w * per, z = Math.min(f1, a + per); if (a >= z) return;
    const part = path.join(BUILD, `part_${String(w).padStart(2, '0')}.mp4`); parts[w] = part;
    const { b, p } = await openPage(port);
    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '15', '-pix_fmt', 'yuv420p', '-r', String(FPS), part], { stdio: ['pipe', 'inherit', 'inherit'] });
    for (let f = a; f < z; f++) {
      await p.evaluate(t => window.__render(t), f / FPS);
      const buf = await p.screenshot({ type: 'jpeg', quality: 95 });
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
      if (++done % 60 === 0) { const el = (Date.now() - t0) / 1000; process.stdout.write(`\r${done}/${total} frames  ${(done / el).toFixed(2)} fps  eta ${((total - done) / (done / el) / 60).toFixed(1)} min   `); }
    }
    ff.stdin.end(); await new Promise(r => ff.on('close', r)); await b.close();
  }));
  srv.close();
  const list = path.join(BUILD, 'parts.txt'); fs.writeFileSync(list, parts.filter(Boolean).map(p => `file '${p}'`).join('\n'));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', OUT]);
  console.log(`\nwrote ${OUT} in ${((Date.now() - t0) / 60000).toFixed(1)} min`);
})();
