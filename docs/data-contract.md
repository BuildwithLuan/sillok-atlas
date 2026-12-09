# 데이터 계약 (파이프라인 → 웹앱)

웹앱은 `web/public/data/` 아래 정적 JSON만 읽는다. 서버·외부 API 호출 없음.
파이프라인 최종 단계(`pipeline/export_web.py`)가 이 형식으로 쓴다. 웹 개발 중에는 같은 형식의 목업(`web/scripts/make_mock.mjs`)을 쓴다.

## 1. `counties.json` — 고을 목록
```json
{
  "version": "2026-12-08",
  "counties": [
    {
      "id": "c-hoedeok",          // 고정 ID (영문 로마자 + 접두 c-)
      "name": "회덕현",            // 한글 이름(행정 등급 포함)
      "hanja": "懷德縣",
      "short": "회덕",             // 등급 뺀 이름(검색용)
      "grade": "현",               // 부·목·도호부·군·현 등
      "province": "충청도",
      "lat": 36.346, "lon": 127.416,
      "radius_km": 8,              // 추정 영역 표시 반경(점+반경)
      "modern": "대전광역시 대덕구 일대",
      "aliases": ["회덕"],          // 검색용 다른 이름(한글)
      "event_count": 37,
      "first_year": 1398, "last_year": 1862
    }
  ],
  "provinces": [
    {"id": "p-chungcheong", "name": "충청도", "hanja": "忠淸道", "lat": 36.5, "lon": 127.0, "event_count": 1200}
  ]
}
```

## 2. `county/<id>.json` — 고을별 사건 (연도 오름차순)
```json
{
  "id": "c-hoedeok",
  "events": [
    {
      "id": "waa_10202002_001",   // 실록 기사 ID (원문 w 접두)
      "date": "1393-02-02",        // 기록일(서기 연도 + 음력 월일, 실록 표기 그대로). 윤달이면 leap=true
      "leap": false,
      "solar": "1393-03-15",       // 양력 환산일(율리우스력 이전 구분 없이 그레고리력). 환산 불가면 ""
      "year": 1393,
      "king": "태조",
      "reign_year": 2,
      "title": "양광도 안렴사 조박에게 죄인의 정상을 살피게 하다",   // 데이터셋 제공 제목
      "summary": "",               // 선택. 우리가 만든 한국어 요약. 비어 있으면 표시하지 않는다
      "category": "사법",          // 아래 분류표
      "tags": ["역병"],            // 세부 태그(선택)
      "role": "occurred",          // occurred(이 고을에서 발생) | reported(보고·관련) | mentioned
      "confidence": 0.86,          // 0~1, 발생 고을 판정 신뢰도
      "place_text": "楊廣道",       // 근거가 된 원문 지명
      "url": "https://sillok.history.go.kr/id/kaa_10202002_001"   // 국역 화면(링크만)
    }
  ]
}
```

한 기사가 여러 고을에 걸치면 각 고을 파일에 따로 들어가며 role·confidence·place_text는 고을마다 다르다.

## 3. `province/<id>.json` — 도(道) 단위 사건(고을을 특정할 수 없는 광역 사건). 형식은 2와 같다.

## 3-1. `counts.json` — 지도 숫자용 집계(사건 파일을 미리 다 받지 않기 위함)
```json
{"cats": ["재해", "군사", …],            // 분류표 순서
 "c": {"c-hoedeok": [[1398, 0, 1, 2], …]},  // [연도, 분류 번호, occurred면 1 아니면 0, 건수]
 "p": {"p-chungcheong": [[1401, 6, 1, 1], …]}}
```

## 4. `today/<MM-DD>.json` — 오늘의 실록(양력 환산일 `solar`의 월-일 기준, 366개 파일)
```json
{"md": "02-02", "events": [ {…2의 이벤트 + "county_id": "c-…" 또는 "province_id"} ]}
```
최대 30건, confidence·흥미도 순.

## 5. `stats.json`
```json
{"by_year": {"1392": 120, ...}, "by_category": {"재해": 5000, ...}, "total_events": 50000, "kings": [{"name":"태조","start":1392,"end":1398}, ...]}
```

## 6. `search-index.json` — 고을 검색용(이름·한자·별칭·현대 지명 → id)
```json
{"items": [{"id": "c-hoedeok", "t": ["회덕현", "懷德縣", "회덕", "대전광역시 대덕구 일대"]}]}
```

## 7. 지도 배경
`geo/korea_peninsula.geojson`(Natural Earth, 퍼블릭 도메인), `geo/korea_rivers.geojson`.

## 분류표 (category)
재해 · 군사 · 사법 · 보건 · 경제 · 행정 · 천문 · 외교 · 생활 · 기타

## 원칙
- 국역문은 넣지 않는다(`title`은 데이터셋 제공분, `summary`는 우리가 생성).
- `province` 필드(고을)는 도 한글 이름, `county_id`/`province_id`는 today 파일에서만 쓴다.
- `url`은 국역 화면 링크(`k` 접두)로만.
