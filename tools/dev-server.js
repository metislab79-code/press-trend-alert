// 로컬 확인용 서버: node tools/dev-server.js [포트]  → http://localhost:8790
// 정적 파일 + /api/news 를 netlify/functions/news.js 로 연결 (netlify dev 없이 테스트)
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const { handler } = require(path.join(root, 'netlify/functions/news.js'));
const port = Number(process.argv[2] || 8790);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/news') {
    let body = ''; for await (const c of req) body += c;
    const r = await handler({ httpMethod: req.method, body });
    res.writeHead(r.statusCode, r.headers); return res.end(r.body);
  }
  let p = path.normalize(path.join(root, decodeURIComponent(url.pathname)));
  if (!p.startsWith(root)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  fs.readFile(p, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); res.end(data);
  });
}).listen(port, () => console.log(`언론동향알리미 http://localhost:${port}`));
