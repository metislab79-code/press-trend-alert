// 언론동향알리미 수집 중계 함수 (Netlify Functions, Node 18+)
// POST /api/news  { keywords: string[], when: "1h"|"6h"|"1d"|"7d", sources?: ["google","naver"], naverId?, naverSecret? }
// → { fetchedAt, items: [{ title, press, link, pubDate, keyword, guid, source }], failed: string[], naver: "on"|"off"|"nokey" }
// 규칙: 키워드 1개당 요청 1건(OR 금지), 동시 6건 이하, 출처×키워드×기간 10분 메모리 캐시, 개별 실패는 건너뜀
// 네이버 뉴스 검색 API: 사용자가 화면에서 입력한 키(naverId, naverSecret, naverBackend)를 요청마다 받아 쓴다.
//   hub    = 네이버 클라우드 NAVER API HUB (naverapihub.apigw.ntruss.com, X-NCP-APIGW-API-KEY-ID / X-NCP-APIGW-API-KEY) — 기본
//   legacy = 예전 네이버 개발자센터 (openapi.naver.com, X-Naver-Client-Id / X-Naver-Client-Secret) — 기존 키용
//   키는 저장·기록하지 않으며 네이버 API 호출에만 쓴다. 키가 없으면 구글 뉴스만 모은다.
//   제목·원문 링크·발행 시각만 쓴다(description 요약문은 쓰지 않음). 언론사명은 원문 도메인으로 찾는다.

const CACHE_TTL = 10 * 60 * 1000;
const STALE_TTL = 60 * 60 * 1000;
const CONCURRENCY = 6;
const TIMEOUT_MS = 7000;
const MAX_KEYWORDS = 40;
const ALLOWED_WHEN = new Set(['1h', '6h', '1d', '7d']);
const cache = new Map(); // key: `${source}|${keyword}|${when}` → { at, items }
const WHEN_MS = { '1h': 3600e3, '6h': 6 * 3600e3, '1d': 24 * 3600e3, '7d': 7 * 24 * 3600e3 };
const NAVER_PAGES = { '1h': 1, '6h': 1, '1d': 2, '7d': 3 }; // 100건씩, 기간을 넘으면 중단
const PRESS_DOMAINS = require('./press-domains.json');

const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
};

function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function tag(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  if (!m) return '';
  let v = m[1].trim();
  const cdata = v.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  if (cdata) v = cdata[1];
  return decodeEntities(v).trim();
}

function parseRss(xml, keyword) {
  const items = [];
  const re = /<item>([\s\S]*?)<\/item>/g;
  let m;
  while ((m = re.exec(xml))) {
    const b = m[1];
    const rawTitle = tag(b, 'title');
    const link = tag(b, 'link');
    if (!rawTitle || !link) continue;
    let press = tag(b, 'source');
    let title = rawTitle;
    const cut = rawTitle.lastIndexOf(' - ');
    if (cut > 0) {
      const tail = rawTitle.slice(cut + 3).trim();
      if (!press) press = tail;
      if (!press || tail === press) title = rawTitle.slice(0, cut).trim();
    }
    const d = new Date(tag(b, 'pubDate'));
    items.push({
      title,
      press: press || '언론사 미상',
      link,
      pubDate: isNaN(d) ? null : d.toISOString(),
      keyword,
      guid: tag(b, 'guid') || link,
      source: 'google',
    });
  }
  return items;
}

async function fetchKeyword(keyword, when) {
  const key = `google|${keyword}|${when}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL) return hit.items;

  const q = `${encodeURIComponent(keyword)}+when:${when}`;
  const url = `https://news.google.com/rss/search?q=${q}&hl=ko&gl=KR&ceid=KR:ko`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PressTrendAlert/1.0)', Accept: 'application/rss+xml, application/xml' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const items = parseRss(await res.text(), keyword);
    cache.set(key, { at: Date.now(), items });
    return items;
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- 네이버 뉴스 검색 API ---------- */
const KEY_RE = /^[A-Za-z0-9_-]{4,100}$/;
const cleanKey = (v) => (typeof v === 'string' && KEY_RE.test(v.trim()) ? v.trim() : '');

function pressFromUrl(u) {
  let host = '';
  try { host = new URL(u).hostname.toLowerCase(); } catch { return '언론사 미상'; }
  const parts = host.split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    const d = parts.slice(i).join('.');
    if (PRESS_DOMAINS[d]) return PRESS_DOMAINS[d];
  }
  return host.replace(/^(www|m|news|mobile)./, '');
}

const stripTags = (s) => decodeEntities(String(s || '').replace(/<[^>]+>/g, '')).replace(/s+/g, ' ').trim();

function parseNaver(json, keyword) {
  return (json.items || []).map((it) => {
    const link = it.originallink || it.link;
    const d = new Date(it.pubDate);
    return {
      title: stripTags(it.title),
      press: pressFromUrl(it.originallink || it.link),
      link,
      pubDate: isNaN(d) ? null : d.toISOString(),
      keyword,
      guid: 'naver:' + link,
      source: 'naver',
    };
  }).filter((x) => x.title && x.link);
}

function naverReq(backend, qs, id, secret) {
  return backend === 'legacy'
    ? { url: 'https://openapi.naver.com/v1/search/news.json?' + qs, headers: { 'X-Naver-Client-Id': id, 'X-Naver-Client-Secret': secret } }
    : { url: 'https://naverapihub.apigw.ntruss.com/search/v1/news?' + qs, headers: { 'X-NCP-APIGW-API-KEY-ID': id, 'X-NCP-APIGW-API-KEY': secret } };
}
async function naverErrMsg(res) {
  try {
    const e = await res.json();
    const g = e.error || {};
    return `${e.errorCode || g.errorCode || ''} ${e.errorMessage || g.message || ''} ${g.details || ''}`.replace(/s+/g, ' ').trim();
  } catch { return ''; }
}

async function fetchNaver(keyword, when, { id, secret, backend }) {
  const key = `naver|${keyword}|${when}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL) return hit.items;
  const cutoff = Date.now() - WHEN_MS[when];
  const out = [];
  for (let page = 0; page < NAVER_PAGES[when]; page++) {
    const { url, headers } = naverReq(backend, `query=${encodeURIComponent(keyword)}&display=100&start=${page * 100 + 1}&sort=date`, id, secret);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    let json;
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers });
      if (!res.ok) {
        const msg = await naverErrMsg(res);
        const err = new Error(`HTTP ${res.status} ${msg}`.trim());
        err.naver = { status: res.status, message: msg };
        throw err;
      }
      json = await res.json();
    } finally {
      clearTimeout(timer);
    }
    const items = parseNaver(json, keyword);
    // 네이버 API에는 기간 조건이 없으므로 발행 시각으로 거른다
    out.push(...items.filter((x) => x.pubDate && Date.parse(x.pubDate) >= cutoff));
    const last = items[items.length - 1];
    if (items.length < 100 || !last?.pubDate || Date.parse(last.pubDate) < cutoff) break;
  }
  cache.set(key, { at: Date.now(), items: out });
  return out;
}

function pruneCache() {
  const now = Date.now();
  for (const [k, v] of cache) if (now - v.at >= STALE_TTL) cache.delete(k);
}

// 실패한 요청은 잠시 쉬었다가 2개씩 천천히 다시 시도한다(구글 429·일시 오류 대비). 함수 제한 시간을 넘기지 않게 총 시간을 정해 둔다
const RETRY_WAITS = [700, 1500];
const RETRY_BUDGET_MS = 8000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const canRetry = (reason) => !(reason && reason.naver && [400, 401, 403].includes(reason.naver.status));

async function collect(keywords, when, sources, naverKey) {
  const started = Date.now();
  const items = [];
  const failed = [];
  let naverError = null;
  const jobs = [];
  for (const k of keywords) {
    if (sources.includes('google')) jobs.push({ label: k, cacheKey: `google|${k}|${when}`, run: () => fetchKeyword(k, when) });
    if (sources.includes('naver')) jobs.push({ label: '네이버: ' + k, cacheKey: `naver|${k}|${when}`, run: () => fetchNaver(k, when, naverKey) });
  }
  // 동시 요청 6건 이하: 6개씩 묶어 순차 처리
  const runAll = async (list, size) => {
    const bad = [];
    for (let i = 0; i < list.length; i += size) {
      const chunk = list.slice(i, i + size);
      const results = await Promise.allSettled(chunk.map((j) => j.run()));
      results.forEach((r, j) => {
        if (r.status === 'fulfilled') items.push(...r.value);
        else bad.push({ ...chunk[j], reason: r.reason });
      });
    }
    return bad;
  };
  let bad = await runAll(jobs, CONCURRENCY);
  for (const wait of RETRY_WAITS) {
    const again = bad.filter((j) => canRetry(j.reason));
    if (!again.length || Date.now() - started > RETRY_BUDGET_MS - wait) break;
    await sleep(wait);
    bad = bad.filter((j) => !canRetry(j.reason)).concat(await runAll(again, 2));
  }
  for (const j of bad) {
    // 다시 시도해도 안 되면 직전에 받아 둔 결과(최대 1시간)를 대신 쓴다
    const old = cache.get(j.cacheKey);
    if (old && Date.now() - old.at < STALE_TTL) items.push(...old.items);
    else failed.push(j.label);
    if (!naverError && j.reason && j.reason.naver) naverError = j.reason.naver;
  }
  return { items, failed, naverError };
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: HEADERS, body: '' };
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers: HEADERS, body: JSON.stringify({ error: 'POST만 지원합니다' }) };
  }
  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return { statusCode: 400, headers: HEADERS, body: JSON.stringify({ error: '잘못된 JSON' }) };
  }
  // 키 확인: 캐시 없이 네이버에 1건만 요청해 인증 결과만 돌려준다
  if (body.naverTest) {
    const id = cleanKey(body.naverId), secret = cleanKey(body.naverSecret);
    if (!id || !secret) return { statusCode: 200, headers: HEADERS, body: JSON.stringify({ ok: false, status: 0, message: 'Client ID와 Client Secret 형식을 확인해 주세요.' }) };
    // 새 방식(HUB)을 먼저, 인증 실패면 예전 개발자센터 방식으로 한 번 더 확인
    const tryOne = async (backend) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
      try {
        const { url, headers } = naverReq(backend, 'query=' + encodeURIComponent('뉴스') + '&display=1', id, secret);
        const res = await fetch(url, { signal: ctrl.signal, headers });
        return { ok: res.ok, status: res.status, message: res.ok ? '' : await naverErrMsg(res), backend };
      } catch {
        return { ok: false, status: 0, message: '네이버에 연결하지 못했습니다.', backend };
      } finally {
        clearTimeout(timer);
      }
    };
    let r = await tryOne('hub');
    if (!r.ok) { const r2 = await tryOne('legacy'); if (r2.ok) r = r2; }
    return { statusCode: 200, headers: HEADERS, body: JSON.stringify(r) };
  }

  const when = ALLOWED_WHEN.has(body.when) ? body.when : '1d';
  const keywords = [...new Set((Array.isArray(body.keywords) ? body.keywords : [])
    .filter((k) => typeof k === 'string')
    .map((k) => k.trim().replace(/\s+/g, ' '))
    .filter((k) => k && k.length <= 60 && !/\sOR\s/i.test(k)))]
    .slice(0, MAX_KEYWORDS);

  if (!keywords.length) {
    return { statusCode: 400, headers: HEADERS, body: JSON.stringify({ error: '키워드가 없습니다' }) };
  }

  const want = Array.isArray(body.sources) ? body.sources : ['google', 'naver'];
  const naverKey = { id: cleanKey(body.naverId), secret: cleanKey(body.naverSecret), backend: body.naverBackend === 'legacy' ? 'legacy' : 'hub' };
  const hasNaverKey = !!(naverKey.id && naverKey.secret);
  const sources = want.filter((x) => x === 'google' || (x === 'naver' && hasNaverKey));
  if (!sources.length) sources.push('google');
  const naver = !hasNaverKey ? 'nokey' : sources.includes('naver') ? 'on' : 'off';

  pruneCache();
  const { items, failed, naverError } = await collect(keywords, when, sources, naverKey);
  return {
    statusCode: 200,
    headers: HEADERS,
    body: JSON.stringify({ fetchedAt: new Date().toISOString(), when, sources, naver, naverError, items, failed }),
  };
};

// 로컬 테스트용
exports._parseRss = parseRss;
exports._parseNaver = parseNaver;
exports._pressFromUrl = pressFromUrl;
