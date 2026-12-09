"""고을 사전 v0: 세종실록지리지(한자·등급·도) + Wikidata(한글 이름·좌표) 결합.

출력 data/interim/gazetteer_v0.json
"""
import json
import os
import re

import hanja

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART = os.path.join(ROOT, "data/interim/articles.jsonl")
WD = os.path.join(ROOT, "data/source/wikidata/joseon_divisions.json")
OUT = os.path.join(ROOT, "data/interim/gazetteer_v0.json")

GRADES = ["大都護府", "都護府", "牧", "府", "郡", "縣"]
PROV_KO = {"京畿": "경기", "忠淸道": "충청도", "慶尙道": "경상도", "全羅道": "전라도",
           "黃海道": "황해도", "江原道": "강원도", "平安道": "평안도", "咸吉道": "함길도"}
# Wikidata 영문 설명의 도 이름 → 한글 도
WD_PROV = {"Gyeonggi": "경기", "Chungcheong": "충청도", "Gyeongsang": "경상도", "Jeolla": "전라도",
           "Hwanghae": "황해도", "Gangwon": "강원도", "Pyeongan": "평안도", "Hamgyeong": "함길도"}


def split_grade(name):
    for g in GRADES:
        if name.endswith(g) and len(name) > len(g):
            return name[: -len(g)], g
    return name, ""


def ko(s):
    return hanja.translate(s, "substitution")


def load_jiriji():
    rows = []
    for line in open(ART, encoding="utf-8"):
        a = json.loads(line)
        if not (a["king"] or "").startswith("地理志"):
            continue
        parts = [p.strip() for p in a["title"].split("/")]
        if len(parts) < 3:
            continue
        prov = parts[1]
        full = parts[-1]
        parent = parts[-2] if len(parts) >= 4 else ""
        m = re.match(r"\s*◎\s*([^:：]+)[:：]", a["text"])
        head = m.group(1).strip() if m else ""
        short, grade = split_grade(full)
        if head and not head.endswith(tuple(GRADES)):
            short = head
        rows.append({
            "hanja": full, "short_hanja": short, "grade_hanja": grade,
            "province_hanja": prov, "parent_hanja": parent,
            "name": ko(full), "short": ko(short), "province": PROV_KO.get(prov, ko(prov)),
            "jiriji_id": a["id"],
        })
    return rows


def load_wikidata():
    out = []
    for b in json.load(open(WD, encoding="utf-8"))["results"]["bindings"]:
        g = lambda k: b.get(k, {}).get("value", "")
        name = g("ko")
        coord = g("coord")
        lat = lon = None
        m = re.match(r"Point\(([-\d.]+) ([-\d.]+)\)", coord)
        if m:
            lon, lat = float(m.group(1)), float(m.group(2))
        prov = ""
        for k, v in WD_PROV.items():
            if k in g("desc"):
                prov = v
        out.append({"qid": g("item").rsplit("/", 1)[-1], "name": name, "aliases": [x for x in g("aliases").split("|") if x],
                    "province": prov, "lat": lat, "lon": lon, "desc": g("desc")})
    return out


def strip_ko_grade(n):
    for g in ["대도호부", "도호부", "목", "부", "군", "현"]:
        if n.endswith(g) and len(n) > len(g):
            return n[: -len(g)]
    return n


def main():
    jr = load_jiriji()
    wd = load_wikidata()
    by_short = {}
    for w in wd:
        for n in [w["name"]] + w["aliases"]:
            by_short.setdefault(strip_ko_grade(n), []).append(w)
    matched = 0
    for r in jr:
        cands = by_short.get(r["short"], [])
        if len(cands) > 1:
            same = [c for c in cands if c["province"] == r["province"]]
            cands = same or cands
        if cands:
            c = cands[0]
            r.update({"qid": c["qid"], "wd_name": c["name"], "lat": c["lat"], "lon": c["lon"],
                      "match": "unique" if len(cands) == 1 else "ambiguous"})
            matched += 1
    used = {r.get("qid") for r in jr}
    wd_only = [w for w in wd if w["qid"] not in used]
    json.dump({"jiriji": jr, "wikidata_only": wd_only}, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    with_coord = sum(1 for r in jr if r.get("lat"))
    print(f"jiriji {len(jr)} matched {matched} with_coord {with_coord} wikidata_only {len(wd_only)}")


if __name__ == "__main__":
    main()
