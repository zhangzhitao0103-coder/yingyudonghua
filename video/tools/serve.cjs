// Minimal static server rooted at video/ (serves src/, narration/, node_modules/)
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.wav': 'audio/wav' };
function serve(port = 0) {
  return new Promise(res => {
    const srv = http.createServer((q, s) => {
      const p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
      if (!p.startsWith(ROOT)) { s.writeHead(403); return s.end(); }
      fs.readFile(p, (e, d) => { if (e) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' }); s.end(d); });
    }).listen(port, () => res(srv));
  });
}
module.exports = { serve, ROOT };
if (require.main === module) serve(+process.argv[2] || 8080).then(s => console.log('http://localhost:' + s.address().port + '/src/index.html?play'));
