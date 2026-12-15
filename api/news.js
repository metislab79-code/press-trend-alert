// Vercel용 진입점: Netlify 함수(netlify/functions/news.js)를 그대로 불러 /api/news 로 연결한다
const { handler } = require('../netlify/functions/news.js');

module.exports = async (req, res) => {
  const body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
  const out = await handler({ httpMethod: req.method, body, headers: req.headers });
  for (const [k, v] of Object.entries(out.headers || {})) res.setHeader(k, v);
  res.status(out.statusCode).send(out.body || '');
};
