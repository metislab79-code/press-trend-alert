// 붙여넣기용 PRD 생성기: node tools/build-prd.js
// PRD.md 본문(만드는 데 필요한 장만) + 실제 데이터·코드 부록을 합쳐 PRD_붙여넣기용.md 를 만든다.
// 앱이나 PRD.md를 고친 뒤 다시 실행하면 최신 내용으로 바뀐다.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const fence = (lang, body) => '```' + lang + '\n' + body.replace(/\s+$/, '') + '\n```';

/* ---------- PRD.md 본문: 만드는 데 필요 없는 장을 빼고 번호를 다시 매긴다 ---------- */
const prd = read('PRD.md');
const DROP = new Set([2, 3, 20]);            // 배경과 목표, 사용자, 알려진 한계
const DROP_SUB = new Set(['7.2', '7.4']);    // 기관 목록·키워드 규칙은 부록 C(생성기)가 원본
const chunks = prd.slice(prd.indexOf('## 1. 한 줄 정의')).split(/\n(?=## \d+\. )/);
const map = {};
let n = 0;
const kept = [];
for (const c of chunks) {
  const old = Number(c.match(/^## (\d+)\./)[1]);
  if (DROP.has(old)) continue;
  map[old] = ++n;
  kept.push(c);
}
const subCount = {};
const subNo = (ch) => (subCount[ch] = (subCount[ch] || 0) + 1);
let body = kept.map((c) => {
  // 하위 절 제거
  const subs = c.split(/\n(?=### )/).filter((s) => {
    const m = s.match(/^### (\d+\.\d+)/);
    return !(m && DROP_SUB.has(m[1]));
  });
  return subs.join('\n');
}).join('\n');
body = body
  .replace(/^## (\d+)\./gm, (_, d) => `## ${map[d]}.`)
  .replace(/^### (\d+)\.(\d+)/gm, (_, d) => `### ${map[d]}.${subNo(map[d])}`)
  .replace(/§(\d+)(\.\d+)?/g, (_, d, s) => `§${map[d]}${s || ''}`)
  .replace(', `tools/make-icons.js` | 데이터 생성기, 로컬 서버(포트 8790), 아이콘 생성기 |', ' | 데이터 생성기, 로컬 서버(포트 8790) |')
  .replace(/^- Google AI Studio 등 다른 도구 미리보기.*\n?/m, '')
  // 부록에 원본이 있는 긴 목록은 본문에서 뺀다
  .replace(/^- [123]등급: .*\n/gm, '')
  .replace(/^- 4등급: 그 외 전부\n/m, '- 등급별 언론사 목록은 부록 B. 목록에 없으면 4등급\n')
  .replace(/\n---\n/g, '\n')
  .replace(/\n{3,}/g, '\n\n')
  .replace(/\s+$/, '');
body = body.replace(/(### \d+\.1 기준\n[\s\S]*?)(\n### )/, (_, a, b) => a.replace(/\s+$/, '') + '\n- 기관 ' + JSON.parse(read('data/agencies.json')).agencies.length + '곳의 id·이름·약칭·키워드·섹션·제외어는 부록 C의 생성기가 원본이다.\n' + b);

/* ---------- 화면 코드의 핵심 계산 구현 ---------- */
const html = read('index.html').split('\n');
const from = html.findIndex((l) => l.startsWith('let tierIndex = null;'));
const to = html.findIndex((l) => l.startsWith('function cloudHtml('));
if (from < 0 || to < 0) throw new Error('index.html에서 참고 구현 위치를 찾지 못했습니다');
const core = html.slice(from, to).join('\n');
const pick = (start, endPrefix) => {
  const a = html.findIndex((l) => l.startsWith(start));
  let b = a;
  while (b < html.length && !html[b].startsWith(endPrefix)) b++;
  return html.slice(a, b + 1).join('\n');
};
const purpose = pick('const PURPOSE = {', '};') + '\n' + html.find((l) => l.startsWith('const LEN = '));

// 수집 요청(postNews)과 전체 뉴스 검색(searchOutside) 코드
const sliceFn = (startPrefix, endPrefix) => {
  const a = html.findIndex((l) => l.startsWith(startPrefix));
  const b = html.findIndex((l, i) => i > a && l.startsWith(endPrefix));
  if (a < 0 || b < 0) throw new Error('index.html에서 ' + startPrefix + ' 위치를 찾지 못했습니다');
  return html.slice(a, b).join('\n').replace(/\s+$/, '');
};
const postNewsCode = sliceFn('// 수집 요청. 연결 끊김', 'function renderStatus(');
const searchCode = sliceFn('let qTimer, outTimer, outSeq', "$('#nq').addEventListener('input'");

/* ---------- 데이터 ---------- */
const agencies = JSON.parse(read('data/agencies.json'));
const emblems = JSON.parse(read('data/emblems.json'));
const domains = JSON.parse(read('netlify/functions/press-domains.json'));
const ents = Object.entries(domains);
const domainLines = [];
for (let i = 0; i < ents.length; i += 4) domainLines.push(' ' + ents.slice(i, i + 4).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ') + (i + 4 < ents.length ? ',' : ''));
const domainJson = '{\n' + domainLines.join('\n') + '\n}';
const emblemJson = JSON.stringify(emblems);

const head = `# 언론동향알리미 PRD

## 작업 지시

이 문서대로 웹앱 "언론동향알리미"를 만든다. 완성본: https://press-trend-alert-12081926.netlify.app (소스: https://github.com/metislab79-code/press-trend-alert)

1. 부록 A~I의 파일을 내용 그대로 만든다. 한 글자도 바꾸지 않는다.
2. \`node tools/gen-agencies.js data/agencies.json\`을 실행해 기관 데이터를 만든다.
3. 본문 §1~§${n}대로 \`index.html\` 하나에 화면과 로직을 모두 만든다. 부록 G의 코드는 그대로 넣는다.
4. 앱 아이콘 \`icon.svg\`, \`icon-192.png\`, \`icon-512.png\`를 §${map[15]}대로 만든다.
5. 로고(\`assets/metislab-logo.jpg\`)와 시도 휘장(\`assets/emblems/\`, 부록 E)은 받은 파일을 그 이름으로 넣는다. 파일이 없으면 로고는 글자("Metis Lab")로, 휘장은 표시하지 않는 것으로 처리하고 나머지는 그대로 만든다.
6. \`node tools/dev-server.js\`로 띄워 §${map[18]} 완성 기준을 모두 확인하고, 통과하지 못한 항목은 고친다.

- 문서에 없는 기능을 더하지 않는다. 문서의 숫자·단어·문구·색을 바꾸지 않는다.
- §${map[4]} 절대 규칙과 충돌하는 구현(프레임워크 사용, OR 검색, 브라우저에서 뉴스 직접 호출, AI 호출, 본문·요약 생성)은 하지 않는다.
- 문서에 정해지지 않은 세부는 완성본과 같은 방향으로 정하고 진행한다.
`;

const appendix = `
## 부록

| 부록 | 파일 |
|---|---|
| A | \`data/signals.json\` |
| B | \`data/press-tier.json\` |
| C | \`tools/gen-agencies.js\` (실행 결과: \`data/agencies.json\`, 기관 ${agencies.agencies.length}곳) |
| D | \`netlify/functions/press-domains.json\` (${ents.length}개) |
| E | \`data/emblems.json\` |
| F | \`netlify/functions/news.js\` |
| G | \`index.html\` 스크립트에 넣는 코드 |
| H | \`netlify.toml\`, \`api/news.js\`, \`vercel.json\`, \`manifest.json\`, \`sw.js\` |
| I | \`tools/dev-server.js\` |

### 부록 A. \`data/signals.json\`

${fence('json', read('data/signals.json'))}

### 부록 B. \`data/press-tier.json\`

${fence('json', read('data/press-tier.json'))}

### 부록 C. \`tools/gen-agencies.js\`

${fence('js', read('tools/gen-agencies.js'))}

### 부록 D. \`netlify/functions/press-domains.json\`

${fence('json', domainJson)}

### 부록 E. \`data/emblems.json\`

이미지는 \`assets/emblems/\`에 \`file\` 이름으로 둔다. \`source\`는 위키미디어 공용 원본 주소다.

${fence('json', emblemJson)}

### 부록 F. \`netlify/functions/news.js\`

${fence('js', read('netlify/functions/news.js'))}

### 부록 G. \`index.html\` 스크립트에 넣는 코드

\`S.signals\` = 부록 A, \`S.press\` = 부록 B, \`S.agency\` = 선택한 기관 레코드, \`FACTORS = ['tech','pol','eco','soc','trust','reg','env']\`.

G-1. 언론사 등급, 판정, 중복 키, 단어 추출, 클라우드 단어 고르기

${fence('js', core)}

G-2. AI 요약 프롬프트의 용도별 출력 형식과 분량 문구

${fence('js', purpose)}

G-3. 수집 요청과 전체 뉴스 검색 (§8.3, §11 뉴스 검색). \`refresh()\`는 \`postNews({ keywords, when, sources, ...naverBody() }, signal)\`의 결과를 \`S.raw\`로 쓴다.

${fence('js', postNewsCode)}

${fence('js', searchCode)}

### 부록 H. 배포·PWA 설정

\`netlify.toml\`

${fence('toml', read('netlify.toml'))}

\`api/news.js\` (Vercel용)

${fence('js', read('api/news.js'))}

\`vercel.json\`

${fence('json', read('vercel.json'))}

\`manifest.json\`

${fence('json', read('manifest.json'))}

\`sw.js\`

${fence('js', read('sw.js'))}

### 부록 I. \`tools/dev-server.js\`

${fence('js', read('tools/dev-server.js'))}
`;

const out = head + '\n' + body + '\n' + appendix;
fs.writeFileSync(path.join(root, 'PRD_붙여넣기용.md'), out);
const fences = (out.match(/^```/gm) || []).length;
console.log('PRD_붙여넣기용.md', Math.round(out.length / 1000) + '천 자,', out.split('\n').length + '줄, 본문', n + '개 장, 코드블록 표시', fences, fences % 2 === 0 ? '(짝 맞음)' : '(짝 안 맞음!)');
