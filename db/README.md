# 실록지도 DB · Sillok Atlas Database

조선왕조실록(태조~철종) 기사와 고을(군현)을 잇는 데이터입니다.
Links between *Annals of the Joseon Dynasty* entries (Taejo–Cheoljong) and Joseon counties.

| 파일 · File | 내용 · Contents |
|---|---|
| `events.jsonl.gz` | 기사 87,168건, 한 줄에 하나(JSON Lines, gzip) · 87,168 entries, one JSON object per line |
| `gazetteer.json` | 고을 352곳·도·옛 이름·지명 6,516개 대응표 · 352 counties, provinces, aliases, 6,516 place-name mappings |

## events.jsonl.gz
```json
{"id": "waa_10108029_001", "date": "1392-08-29", "leap": false, "year": 1392,
 "king": "태조", "reign_year": 1, "title": "…", "category": "외교", "tags": ["명"],
 "url": "https://sillok.history.go.kr/id/kaa_10108029_001", "summary": "…",
 "places": [{"target": "c-…|p-…", "role": "occurred|reported|mentioned",
             "confidence": 0.9, "place_text": "原文 지명"}]}
```
- `date`: 실록 표기 그대로(서기 연도 + 음력 월일), `leap`=윤달 · as recorded (CE year + lunar month/day), `leap` = leap month
- `role`
  - `occurred` 그 고을에서 일어난 일 · happened in that county
  - `reported` 그 고을의 일을 보고·언급 · reported about that county
  - `mentioned` 관직명·본관·단순 언급 · title, clan seat or passing mention
- `confidence`: 0~1. `occurred`는 두 모델이 모두 발생이라 판정하고 평균 0.8 이상일 때만 · `occurred` only when two models agree with mean ≥ 0.8
- `summary`: 한문 원문을 언어 모델이 한국어 한두 문장으로 요약한 것(검수 전, 오류 있을 수 있음). 아주 짧은 기사·미처리는 빈 문자열 · one- or two-sentence Korean summary written by a language model from the classical Chinese text (unreviewed, may contain errors); empty for very short or not-yet-processed entries
- `target`: `c-`로 시작하면 고을, `p-`는 도 전체 · `c-` county, `p-` whole province (ID는 `gazetteer.json`)

배치 수 · Placements: occurred 52,069 · reported 44,787 · mentioned 60,972.
표본 300건 검수에서 `occurred` 고을 정확도 91.3% · 91.3% accuracy for `occurred` on a 300-entry sample.

## gazetteer.json
- `counties[]`: `id`, `name`, `hanja`, `grade`(부·목·군·현 등), `province`, `lat`/`lon`(치소 · county seat), `radius_km`(추정 반경 · estimated radius), `modern`(현재 위치 · present-day location)
- `provinces[]`: 도 · provinces
- `aliases`: 옛 이름 → 기준 이름 · old name → canonical name
- `name_map`: 원문 지명 → `{target, kind, conf, how}` · source place name → target

국역문은 들어 있지 않습니다(요약은 원문에서 새로 쓴 것). 본문은 `url`의 원문 누리집에서 보세요.
No Korean translation text is included (summaries are written from the original text); follow `url` for the original entry.

라이선스 · License: [CC BY-NC 4.0](LICENSE)
