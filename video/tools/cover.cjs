// Compose WeChat Channels covers from src/cover.html -> output/cover_3x4.jpg, output/cover_16x9.jpg
const { chromium } = require('playwright'); const { serve } = require('./serve.cjs'); const path = require('path');
(async () => {
  const srv = await serve(0); const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1920, height: 2600 } });
  await p.goto(`http://localhost:${srv.address().port}/src/cover.html`);
  await p.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.querySelectorAll('img')].map(i => i.decode?.())); });
  await p.waitForTimeout(500);
  const out = path.resolve(__dirname, '../output');
  await (await p.$('#p')).screenshot({ path: path.join(out, 'cover_3x4.jpg'), type: 'jpeg', quality: 92 });
  await (await p.$('#l')).screenshot({ path: path.join(out, 'cover_16x9.jpg'), type: 'jpeg', quality: 92 });
  await b.close(); srv.close();
})();
