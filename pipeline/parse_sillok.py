"""실록 원문 XML(data.go.kr 15053647) → 기사 단위 JSONL.

출력 필드
  id        기사 ID (예: waa_10202002_001)
  reign     왕대 코드 (예: waa = 태조)
  king      실록명 (예: 太祖實錄)
  date      서기 날짜 문자열 (예: 1393-02-02), 윤달이면 leap=True
  title     한국어 기사 제목(데이터셋 제공)
  subjects  주제 분류 목록
  text      한문 본문(주석 제외, 색인 태그 제거)
  places    [{"name": 한자 지명, "sort": K/J/M}]  (본문 등장 순, 중복 유지)
  persons   [{"name": 한자 이름, "ref": 인물 ID}]
  source    태백산사고본 권·장
"""
import json
import sys
import glob
import os
import re
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data/source/sillok/xml")
OUT = os.path.join(ROOT, "data/interim/articles.jsonl")


def text_of(el, skip_annot=True):
    """본문 텍스트. annotation(원주·교감주)은 skip_annot이면 뺀다."""
    parts = []

    def walk(e):
        if skip_annot and e.tag == "annotation":
            if e.tail:
                parts.append(e.tail)
            return
        if e.text:
            parts.append(e.text)
        for c in e:
            walk(c)
        if e.tail:
            parts.append(e.tail)

    if el.text:
        parts.append(el.text)
    for c in el:
        walk(c)
    return "".join(parts).strip()


def _fix_charref(m):
    v = m.group(1)
    cp = int(v[1:], 16) if v[0] in "xX" else int(v)
    ok = cp in (0x9, 0xA, 0xD) or 0x20 <= cp <= 0xD7FF or 0xE000 <= cp <= 0xFFFD or 0x10000 <= cp <= 0x10FFFF
    return m.group(0) if ok else ""


def parse_file(path):
    raw = open(path, encoding="utf-8").read()
    # 일부 파일에 XML에서 허용되지 않는 문자 참조(&#x1; 등)가 있어 지운다.
    raw = re.sub(r"&#(x[0-9A-Fa-f]+|[0-9]+);", _fix_charref, raw)
    root = ET.fromstring(raw)
    king = None
    mt = root.find("./front/biblioData/title/mainTitle")
    if mt is not None and mt.text:
        king = mt.text.split()[0]
    reign = root.get("id", "")[:3]
    for l5 in root.iter("level5"):
        aid = l5.get("id")
        bd = l5.find("./front/biblioData")
        if bd is None:
            continue
        title = (bd.findtext("./title/mainTitle") or "").strip()
        d = bd.find("./date/dateOccured[@type='서기']")
        raw_date = d.get("date", "") if d is not None else ""
        date, leap = raw_date[:10], raw_date.endswith("L1")
        subjects = [s.text.strip() for s in bd.findall("subjectClass") if s.text]
        src = bd.find("./source/mainTitle[@type='태백산사고본']")
        page = bd.find("./source/page")
        source = ((src.text or "") if src is not None else "") + (
            " " + page.get("begin", "") if page is not None else "")
        content = l5.find("./text/content")
        if content is None:
            continue
        places, persons = [], []
        for idx in content.iter("index"):
            nm = "".join(idx.itertext()).strip()
            t = idx.get("type")
            if t == "지명":
                places.append({"name": nm, "sort": idx.get("sort", "")})
            elif t == "이름":
                persons.append({"name": nm, "ref": idx.get("ref", "")})
        paras = [text_of(p) for p in content.findall("paragraph")]
        text = "\n".join(p for p in paras if p)
        yield {
            "id": aid, "reign": reign, "king": king, "date": date, "leap": leap,
            "title": title, "subjects": subjects, "text": text,
            "places": places, "persons": persons, "source": source.strip(),
        }


def main():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    files = sorted(glob.glob(os.path.join(SRC, "2nd_*.xml")))
    n = 0
    with open(OUT, "w", encoding="utf-8") as fo:
        for f in files:
            try:
                for a in parse_file(f):
                    fo.write(json.dumps(a, ensure_ascii=False) + "\n")
                    n += 1
            except ET.ParseError as e:
                print(f"PARSE ERROR {os.path.basename(f)}: {e}", file=sys.stderr)
    print(f"{n} articles -> {OUT}")


if __name__ == "__main__":
    main()
