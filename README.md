# 실록지도 (Sillok Atlas)

조선왕조실록(태조~철종) 기사를 고을 단위로 지도에 보여 주는 여행자용 웹앱(PWA)입니다. 고을을 고르면 그곳에서 있었던 일을 연도순으로 보여 주고, 국사편찬위원회 조선왕조실록 누리집의 해당 기사로 연결합니다.

![지도](web/test-shots/desktop-map.png)

## 기능
- 고을 지도(치소 점 + 추정 반경), 연도 범위·분류 필터, 고을 검색
- 오늘의 실록(양력 날짜 기준)
- 고을·사건별 정적 페이지, 원문 누리집 링크
- 오프라인 동작(PWA)
- 위치 기능은 기본 꺼짐(`VITE_GEO=1`로 빌드할 때만 켜짐, 위치는 기기 안에서 고을 판정에만 쓰고 저장·전송하지 않음)

## 구성
- `pipeline/` — 실록 원문 XML → 고을 사전 → 고을별 사건 DB → 웹 정적 데이터 (Python)
- `web/` — Vite + TypeScript + MapLibre 웹앱, 정적 페이지 생성, Playwright 시험
- `docs/data-contract.md` — 파이프라인 → 웹앱 데이터 형식

## 데이터
이 저장소에는 가공 DB(고을 사전·사건 DB·웹 데이터)가 들어 있지 않습니다. 웹앱만 볼 때는 목업 데이터를 쓰고, 실제 데이터는 파이프라인으로 직접 만듭니다.

```sh
cd web
npm install
npm run mock          # 목업 데이터 → web/public/data
npm run dev
```

### 파이프라인
원문 XML은 공공데이터포털 「국사편찬위원회_조선왕조실록 정보」에서 받아 `data/source/sillok/xml/`(파일명 `2nd_*.xml`)에 둡니다.

```sh
python3 -m venv .venv && .venv/bin/pip install korean-lunar-calendar
P=.venv/bin/python
$P pipeline/parse_sillok.py                 # XML → data/interim/articles.jsonl
$P pipeline/gazetteer_v0.py                 # 세종실록지리지 + Wikidata 대조
$P pipeline/placenames.py build             # 지명 목록
$P pipeline/placenames.py classify ...      # LLM 지명 분류(두 모델)
$P pipeline/gazetteer.py                    # 고을 사전
$P pipeline/events.py assign                # 규칙 배정 + LLM 대기열
$P pipeline/events.py resolve ...           # LLM 판정(모델별)
$P pipeline/events.py merge                 # 두 모델 모두 「발생」·신뢰도 0.8 이상일 때만 발생
$P pipeline/evaluate.py sample -n 300       # 표본 검수
$P pipeline/export_web.py --out web/public/data
```
LLM 호출은 `pipeline/llm.py`(CLI 또는 OpenAI 호환 HTTP)를 거칩니다. API 키는 환경변수로만 받습니다.

### 정확도
표본 300건 검수에서 발생 고을 판정 정확도 91.3%(세 모델 다수결)였습니다. 위치는 군현 치소 좌표와 추정 반경이며, 조선 군현 경계는 표시하지 않습니다.

## 웹 시험
```sh
cd web
npm run build:all     # 앱 + 정적 고을·사건 페이지 + sitemap
npm run e2e           # Playwright 시험(외부 요청 0건 검사 포함, playwright 설치 필요)
```

## 출처와 이용 조건
- 조선왕조실록 원문 XML: 국사편찬위원회, 공공데이터포털(공공누리 제1유형: 출처표시). 국역문은 싣지 않고 원문 누리집 링크만 겁니다.
- 고을 좌표 일부: Wikidata(CC0)
- 지도 배경: Natural Earth(퍼블릭 도메인)
- 지도 엔진: MapLibre GL JS(BSD-3-Clause)

## 라이선스
코드는 MIT 라이선스입니다. 위 원자료의 권리와 조건은 각 제공처를 따릅니다.
