// Render stills at given times for review: node tools/snap.cjs out_dir t1 t2 ...
const { chromium } = require('playwright'); const { serve } = require('./serve.cjs'); const fs = require('fs'), path = require('path');
(async () => {
  const [out, ...ts] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
  const srv = await serve(0); const port = srv.address().port;
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  p.on('console', m => { if (!/GPU stall|GL Driver/.test(m.text())) console.log('[page]', m.text()); });
  p.on('pageerror', e => console.log('[pageerror]', e.message));
  await p.goto(`http://localhost:${port}/src/index.html`); await p.waitForFunction('window.__ready', null, { timeout: 120000 });
  for (const t of ts) { await p.evaluate(t => window.__render(t), +t); await p.evaluate(() => new Promise(r => requestAnimationFrame(() => r()))); await p.screenshot({ path: path.join(out, `t${(+t).toFixed(2).padStart(7, '0')}.jpg`), type: 'jpeg', quality: 85 }); }
  await b.close(); srv.close();
})();
