// icon.svg와 같은 도안을 PNG로 그린다 (외부 라이브러리 없음): node tools/make-icons.js
const fs = require('fs'), zlib = require('zlib'), path = require('path');
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const shapes = [[0,0,512,512,96,'grad'],[112,128,288,256,24,'#ffffff'],[144,164,224,36,8,'#00739E'],
  [144,224,100,16,6,'#9FD3E6'],[144,256,100,16,6,'#9FD3E6'],[144,288,100,16,6,'#9FD3E6'],[144,320,100,16,6,'#9FD3E6'],
  [268,224,100,44,8,'#E8823A'],[268,292,100,44,8,'#86BF5A']];
// 메티스랩 로고 그라데이션(좌상→우하)
const STOPS = [[0, '#E6E21A'], [.32, '#A9CF6B'], [.64, '#5DBDB2'], [1, '#00A9DD']];
function gradAt(x, y) {
  const t = Math.min(1, Math.max(0, (x + y) / 1024));
  for (let i = 1; i < STOPS.length; i++) if (t <= STOPS[i][0]) {
    const [t0, c0] = STOPS[i - 1], [t1, c1] = STOPS[i], k = (t - t0) / (t1 - t0), a = hex(c0), b = hex(c1);
    return a.map((v, j) => Math.round(v + (b[j] - v) * k));
  }
  return hex(STOPS[STOPS.length - 1][1]);
}
function inside(x, y, [sx, sy, w, h, r]) {
  if (x < sx || y < sy || x >= sx + w || y >= sy + h) return false;
  const cx = Math.min(Math.max(x, sx + r), sx + w - r), cy = Math.min(Math.max(y, sy + r), sy + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
function png(size, full) {
  const s = 512 / size, raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let col = null; const X = (x + .5) * s, Y = (y + .5) * s;
      for (const sh of shapes) if (inside(X, Y, full && sh === shapes[0] ? [0, 0, 512, 512, 0] : sh)) col = sh[5];
      const o = y * (size * 4 + 1) + 1 + x * 4;
      if (col) { const [r, g, b] = col === 'grad' ? gradAt(X, Y) : hex(col); raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = 255; }
    }
  }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(size, 0); ih.writeUInt32BE(size, 4); ih[8] = 8; ih[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const root = path.join(__dirname, '..');
fs.writeFileSync(path.join(root, 'icon-192.png'), png(192, false));
fs.writeFileSync(path.join(root, 'icon-512.png'), png(512, true));
console.log('icons written');
