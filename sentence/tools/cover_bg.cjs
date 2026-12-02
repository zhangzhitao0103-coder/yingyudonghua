// Render clean 3D stills (overlays hidden) for cover art: node tools/cover_bg.cjs out_dir t1 t2 ...
const { chromium } = require('playwright'); const { serve } = require('./serve.cjs'); const fs = require('fs'), path = require('path');
(async () => {
  const [out, ...ts] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
  const srv = await serve(0); const port = srv.address().port;
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  await p.goto(`http://localhost:${port}/src/index.html`); await p.waitForFunction('window.__ready', null, { timeout: 120000 });
  await p.addStyleTag({ content: '.ov,#subs,#vignette,#fx-fog{display:none!important}' });
  for (const t of ts) { await p.evaluate(t => window.__render(t), +t); await p.screenshot({ path: path.join(out, `bg_${t}.png`) }); }
  await b.close(); srv.close();
})();
