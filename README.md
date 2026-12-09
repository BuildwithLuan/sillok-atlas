# 실록지도 · Sillok Atlas

조선왕조실록(태조~철종) 기사를 고을 단위로 지도에 보여 주는 여행자용 웹앱(PWA)입니다. 고을을 고르면 그곳에서 있었던 일을 연도순으로 보여 주고, 국사편찬위원회 조선왕조실록 누리집의 해당 기사로 연결합니다.

A travel-oriented web app (PWA) that maps entries of the *Annals of the Joseon Dynasty* (Taejo–Cheoljong, 1392–1863) to historical counties. Pick a county to see what happened there, in order, with links to the original entries on the National Institute of Korean History site.

**▶ 데모 · Demo: https://buildwithluan.github.io/sillok-atlas/**
고을 351곳, 발생 사건 33,003건의 실제 데이터로 동작합니다.
Runs on the real data: 351 counties, 33,003 events.

![지도 · Map](web/test-shots/desktop-map.png)

## 기능 · Features
| 한국어 | English |
|---|---|
| 고을 지도(치소 점 + 추정 반경), 현재 행정경계·강·도로·철도·산 이름을 함께 표시 | County map (seat point + estimated radius) over present-day boundaries, rivers, roads, railways and peaks |
| 밝은·어두운(기기 설정)·옛 지도 스타일 | Light, dark (follows the device) and old-map styles |
| 연도 범위·분류 필터, 고을 검색 | Year range and category filters, county search |
| 오늘의 실록(양력 날짜 기준) | "On this day" entries (by solar date) |
| 고을·사건별 정적 페이지, 원문 링크 | Static pages per county and event, links to the original text |
| 오프라인 동작(PWA, 본 지역 지도는 저장, 나머지는 기본 해안선 지도) | Works offline (PWA; viewed map areas are cached, elsewhere a built-in coastline map) |
| 위치 기능은 기본 꺼짐(`VITE_GEO=1`로만 켜짐, 위치는 기기 안에서만 쓰고 저장·전송 안 함, 위치로 고를 땐 지도도 옮기지 않음) | Location is off by default (`VITE_GEO=1` to enable; used on-device only, never stored or sent; the map does not move when picking by location) |
| 배경지도 타일은 OpenFreeMap에서 받습니다(보는 지도 범위가 그 서버에 전달됨) | Basemap tiles are loaded from OpenFreeMap (the viewed map area is visible to that server) |

## 구성 · Structure
- `pipeline/` — 실록 원문 XML → 고을 사전 → 고을별 사건 DB → 웹 정적 데이터 (Python)
  Annals XML → county gazetteer → per-county event DB → static web data (Python)
- `web/` — Vite + TypeScript + MapLibre 웹앱, 정적 페이지 생성, Playwright 시험
  Vite + TypeScript + MapLibre app, static page generator, Playwright tests
- `docs/data-contract.md` — 파이프라인 → 웹앱 데이터 형식 · Data format between pipeline and app

## 데이터베이스 · Database
`db/`에 사건 DB(`events.jsonl.gz`, 87,168건)와 고을 사전(`gazetteer.json`)이 있습니다. 형식은 [db/README.md](db/README.md), 라이선스는 CC BY-NC 4.0입니다.
`db/` holds the event database (`events.jsonl.gz`, 87,168 entries) and the county gazetteer (`gazetteer.json`). See [db/README.md](db/README.md); licensed CC BY-NC 4.0.

## 빠르게 실행 · Quick start
```sh
cd web
npm install
npm run mock          # 목업 데이터 · mock data → web/public/data
npm run dev
```

GitHub Pages 같은 하위 경로 배포 · Building for a sub-path (e.g. GitHub Pages):
```sh
BASE_PATH=/sillok-atlas/ SITE_ORIGIN=https://<user>.github.io/sillok-atlas npm run build:all
```

## 실제 데이터 만들기 · Building the real data
원문 XML은 공공데이터포털 「국사편찬위원회_조선왕조실록 정보」에서 받아 `data/source/sillok/xml/`(파일명 `2nd_*.xml`)에 둡니다.
Download the Annals XML from the Korean Public Data Portal ("국사편찬위원회_조선왕조실록 정보") into `data/source/sillok/xml/` (`2nd_*.xml`).

```sh
python3 -m venv .venv && .venv/bin/pip install korean-lunar-calendar
P=.venv/bin/python
$P pipeline/parse_sillok.py                 # XML → articles
$P pipeline/gazetteer_v0.py                 # 세종실록지리지 + Wikidata · gazetteer seed
$P pipeline/placenames.py build             # 지명 목록 · place names
$P pipeline/placenames.py classify ...      # LLM 지명 분류 · place-name classification
$P pipeline/gazetteer.py                    # 고을 사전 · county gazetteer
$P pipeline/events.py assign                # 규칙 배정 + LLM 대기열 · rule assignment + LLM queue
$P pipeline/events.py resolve ...           # LLM 판정 · LLM judgments (per model)
$P pipeline/events.py merge                 # 교차 판정 합치기 · cross-model merge
$P pipeline/evaluate.py sample -n 300       # 표본 검수 · sample evaluation
$P pipeline/export_web.py --out web/public/data
```
LLM 호출은 `pipeline/llm.py`(CLI 또는 OpenAI 호환 HTTP)를 거치며, API 키는 환경변수로만 받습니다.
LLM calls go through `pipeline/llm.py` (CLI or OpenAI-compatible HTTP); API keys are read from environment variables only.

## 정확도 · Accuracy
- 「발생」은 두 모델이 모두 발생이라 판정하고 평균 신뢰도 0.8 이상일 때만 표시합니다.
  An event is placed in a county only when two models both judge it *occurred* there with mean confidence ≥ 0.8.
- 표본 300건 검수에서 발생 고을 판정 정확도 91.3%(세 모델 다수결).
  91.3% county accuracy on a 300-entry sample (majority of three judge models).
- 위치는 군현 치소 좌표와 추정 반경이며, 조선 군현 경계는 표시하지 않습니다.
  Locations are county-seat points with an estimated radius; Joseon county boundaries are not drawn.

## 웹 시험 · Tests
```sh
cd web
npm run build:all     # 앱 + 정적 페이지 + sitemap · app + static pages + sitemap
npm run e2e           # Playwright(외부 요청 0건 검사 포함, playwright 필요) · Playwright, incl. zero external requests
```

## 출처와 이용 조건 · Sources and terms
| 자료 · Source | 조건 · Terms |
|---|---|
| 조선왕조실록 원문 XML, 국사편찬위원회 · Annals XML, National Institute of Korean History | 공공누리 제1유형(출처표시) · KOGL Type 1 (attribution) |
| 국역문 · Korean translation | 싣지 않고 원문 누리집 링크만 · not included, linked only |
| 고을 좌표 일부 · Some county coordinates: Wikidata | CC0 |
| 지도 배경 · Basemap: OpenStreetMap 기여자, OpenFreeMap 타일 · OpenStreetMap contributors via OpenFreeMap | ODbL(출처 표시) · ODbL (attribution) |
| 오프라인 해안선·하천 · Offline coastline and rivers: Natural Earth | 퍼블릭 도메인 · Public domain |
| 글꼴 · Font: Pretendard | OFL-1.1 |
| 지도 엔진 · Map engine: MapLibre GL JS | BSD-3-Clause |

## 라이선스 · License
- 코드: MIT · Code: MIT
- DB(`db/`): CC BY-NC 4.0 — 상업적 이용은 이슈로 문의 · for commercial use, open an issue
- 원자료의 권리와 조건은 각 제공처를 따릅니다 · Source data remain subject to their providers' terms
