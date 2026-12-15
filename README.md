# 언론동향알리미

청와대·국무총리실(첫 화면 기본 기관), 중앙행정기관 50곳, 광역시도 16곳 가운데 사용자가 고른 기관의 언론 보도를 구글 뉴스 RSS로 모아, TPESTRE 7개 요인별 기회·위협으로 브리핑하는 웹앱입니다. (메티스경영연구소, 문의 ceo@metislab.co.kr)

- 운영 주소: https://press-trend-alert-12081926.netlify.app
- 기준: 정부24 정부조직도 2026. 10. 2. (19부 6처 19청 6위원회) + 지방자치단체 16개(전남광주통합특별시 포함)

## 파일 구조

| 파일 | 역할 |
|---|---|
| `PRD.md` | 똑같이 다시 만들기 위한 제품 요구사항 문서(기준·데이터·알고리즘·화면·디자인·인수 기준) |
| `PRD_붙여넣기용.md` | AI 코딩 도구에 붙여 넣으면 완성본처럼 만들도록 한 문서: 작업 지시 + 요구사항 + 실제 데이터·코드 부록. `node tools/build-prd.js`로 다시 만든다(`PRD.md` + 데이터·코드 파일) |
| `index.html` | 화면 전부(기관 선택, 기회·위협 브리핑, 섹션 보기, 설정, AI 요약 프롬프트 빌더). HTML·CSS·바닐라 JS 한 파일 |
| `netlify/functions/news.js` | 구글 뉴스 RSS·네이버 뉴스 검색 API 수집 중계 서버 함수 (`POST /api/news`) |
| `netlify/functions/press-domains.json` | 네이버 기사의 원문 도메인 → 언론사명 표 |
| `netlify.toml` | Netlify 배포 설정, `/api/news` 연결 |
| `data/agencies.json` | 기관 68곳(기본 기관 2 + 중앙 50 + 시도 16): 이름, 약칭, 요인별 수집 키워드, 섹션, 제외어 |
| `data/signals.json` | 기회·위협 판정 규칙 사전(요인별 match·기회어·위협어, 공통 사전, 제외 구문) |
| `data/press-tier.json` | 언론사 1~4등급 |
| `data/emblems.json` | 시도 휘장 파일과 출처·라이선스 |
| `assets/` | 메티스랩 로고, 시도 휘장 16개 |
| `manifest.json`, `sw.js`, `icon*` | 홈 화면 설치(PWA) |
| `tools/gen-agencies.js` | `data/agencies.json` 생성기 (`node tools/gen-agencies.js data/agencies.json`) |
| `tools/dev-server.js` | 로컬 실행 서버 (`node tools/dev-server.js` → http://localhost:8790) |
| `tools/make-icons.js` | 앱 아이콘 PNG 생성기 |

## 수정할 때 지켜야 할 규칙

1. 특정 기관의 브리핑을 자동으로 띄우지 않는다. 첫 화면은 기관 선택 화면이고(청와대·국무총리실은 맨 위 "기본 기관" 카드), 기관을 고르기 전에는 뉴스를 불러오지 않는다.
2. 구글 뉴스 RSS는 브라우저에서 직접 호출할 수 없다(CORS). 반드시 서버 함수 `/api/news`를 거친다.
3. 검색어에 OR 연산자를 쓰지 않는다. 키워드 1개당 요청 1건, 동시 요청 6건 이하, 키워드×기간 10분 캐시.
4. 기사 본문·요약을 앱이 만들지 않는다. RSS에는 제목과 언론사만 있다. 요약은 [AI 요약 프롬프트]로 만든 프롬프트를 사용자가 외부 AI에 붙여 넣는 방식이다.
5. 모든 기사에 언론사명과 원문 링크를 표시한다.
6. 기회·위협 판정은 `data/signals.json` 규칙 사전으로만 한다. LLM·외부 AI API를 호출하지 않는다. 판정 근거 단어를 기사마다 보여 준다. 근거 단어가 없으면 반드시 중립.
7. 디자인: 글꼴 페이퍼로지(Paperlogy), 메티스랩 로고색(노랑 #E6E21A → 연두 #A9CF6B → 청록 #5DBDB2 → 파랑 #00A9DD), 버튼·강조 #00739E, 위협 주황·기회 초록. 다크모드 없음. 모바일 가로 스크롤 금지, 터치 영역 44px 이상.

## 네이버 뉴스 검색 API 켜기

키는 운영자가 서버에 넣지 않고, **사용자가 각자 자기 키를 입력**합니다.

1. 사이트에 처음 들어오면 'Naver News API' 팝업이 뜹니다(키가 없고 '다시 묻지 않기'를 고르지 않은 경우, 창을 열 때마다 한 번).
2. 사용자는 네이버 클라우드 콘솔(https://console.ncloud.com) → Application Services → **NAVER API HUB** → Application → [Application 등록]에서 '검색' API를 골라 등록하고, [인증 정보]의 Client ID·Client Secret을 붙여 넣습니다. (네이버 검색 API 발급처가 개발자센터에서 NAVER API HUB로 옮겨졌습니다. 예전 개발자센터 키도 넣으면 자동으로 알아봅니다.)
3. [확인하고 저장]을 누르면 서버가 네이버에 1건만 요청해 키를 확인하고(캐시 없음, 새 방식 HUB → 실패 시 예전 방식 순서), 성공하면 브라우저 localStorage(`pta:naverKey`)에 저장합니다. '이 브라우저에 저장'을 끄면 sessionStorage에만 둡니다.
4. 팝업은 브리핑 화면의 [네이버 API] 버튼, 푸터의 '네이버 API 키 설정', 안내 배너의 링크, 꺼진 '네이버 뉴스' 출처 버튼으로 다시 열 수 있습니다. '저장된 키 지우기'도 있습니다.
5. 수집 요청 때마다 키를 `naverId`, `naverSecret`으로 서버 함수에 보내고, 서버는 네이버 호출에만 쓰고 저장·기록하지 않습니다. 키가 없으면 구글 뉴스만 모읍니다.

예전에 Netlify에 넣었던 환경변수 `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET`은 더 이상 쓰지 않으므로 지워도 됩니다.

- 하루 호출 한도 25,000건(사용자 각자의 애플리케이션 기준). 키워드 1개당 기간에 따라 1~3건 호출, 10분 캐시.
- 네이버 API에는 언론사명이 없어 원문 주소 도메인으로 언론사를 찾습니다. 표에 없는 매체는 도메인이 그대로 보이므로 `press-domains.json`에 추가하세요.
- 네이버가 주는 기사 요약문(description)은 쓰지 않습니다(본문·요약 생성 금지 규칙).
- 로컬 확인: `node tools/dev-server.js` 실행 후 팝업에 키를 넣으면 됩니다.

## 구글 AI Studio에서 수정할 때 주의

- AI Studio 미리보기에는 Netlify 서버 함수가 없어 `/api/news` 호출이 실패하고 "수집에 실패했습니다"가 뜹니다. 화면·디자인 수정은 그대로 확인할 수 있고, 실제 수집은 Netlify에 다시 배포하거나 `node tools/dev-server.js`로 로컬에서 확인하세요.
- AI Studio가 React 등으로 바꾸자고 제안해도, 이 앱은 빌드 도구 없는 단일 HTML이 원칙입니다.
- 수정한 파일을 이 폴더에 덮어쓴 뒤 `netlify deploy --prod --dir . --functions netlify/functions --no-build`로 배포합니다. 화면을 바꿨다면 `sw.js`의 `VERSION` 값(현재 pta-v17)도 올려야 설치된 앱에 바로 반영됩니다.

## 휘장 출처

시도 휘장은 위키미디어 공용(Wikimedia Commons)에서 받았습니다. 각 파일의 출처와 라이선스는 `data/emblems.json`에 있습니다. 저작권은 모두 퍼블릭 도메인 또는 CC0입니다(2026. 12. 15. 확인). 휘장·상표로서의 사용은 각 시도 규정을 따라야 하며, 전남광주 휘장은 읽을 수 있도록 두 줄로 재배치했습니다. 각 시도 공식 CI와 세부가 다를 수 있습니다.

## Vercel 배포

GitHub 저장소를 Vercel에 연결해도 동작합니다. `api/news.js`가 Netlify 함수를 그대로 불러 `/api/news`를 제공하고, `vercel.json`은 함수 제한 시간만 정합니다. 네이버 API 키는 접속 주소마다 따로 저장되므로 Vercel 주소에서 한 번 더 입력해야 합니다.
