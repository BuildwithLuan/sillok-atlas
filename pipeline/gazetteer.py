"""고을 사전: 지리지 고을 + 계수관 + LLM이 찾은 후대 고을, 좌표, 지명→고을 대응표.

입력  data/interim/gazetteer_v0.json, data/interim/placenames_<tag>.jsonl (--tags)
출력  data/interim/gazetteer.json {provinces, counties, name_map, conflicts}
"""
import argparse
import collections
import json
import os
import re
import statistics as st
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gazetteer_v0 import ko, split_grade, strip_ko_grade  # noqa: E402
from placenames import haversine  # noqa: E402
from romanize import romanize  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAZ0 = os.path.join(ROOT, "data/interim/gazetteer_v0.json")
OUT = os.path.join(ROOT, "data/interim/gazetteer.json")
RENAMES = os.path.join(ROOT, "data/interim/renames.json")
ADJ = os.path.join(ROOT, "data/interim/adjudicated.jsonl")

# (id, 이름, 한자, 감영 좌표, 실록 표기)
PROVINCES = [
    ("p-gyeonggi", "경기", "京畿", 37.566, 126.968, ["京畿", "京畿道", "京畿左道", "京畿右道", "畿甸", "畿內"]),
    ("p-chungcheong", "충청도", "忠淸道", 36.455, 127.125, ["忠淸道", "忠淸", "公洪道", "洪忠道", "公淸道", "淸洪道", "湖西", "忠淸左道", "忠淸右道"]),
    ("p-gyeongsang", "경상도", "慶尙道", 35.870, 128.591, ["慶尙道", "慶尙", "慶尙左道", "慶尙右道", "嶺南"]),
    ("p-jeolla", "전라도", "全羅道", 35.818, 127.148, ["全羅道", "全羅", "全羅左道", "全羅右道", "湖南", "全南道", "光南道", "全光道"]),
    ("p-hwanghae", "황해도", "黃海道", 38.041, 125.712, ["黃海道", "黃海", "豐海道", "海西"]),
    ("p-gangwon", "강원도", "江原道", 37.351, 127.951, ["江原道", "江原", "交州道", "原襄道", "江襄道", "關東", "嶺東"]),
    ("p-pyeongan", "평안도", "平安道", 39.019, 125.753, ["平安道", "平安", "西北面", "關西", "平安左道", "平安右道", "西路"]),
    ("p-hamgyeong", "함경도", "咸鏡道", 39.918, 127.536, ["咸鏡道", "咸鏡", "咸吉道", "永安道", "東北面", "關北", "北道", "咸鏡南道", "咸鏡北道", "北關", "六鎭"]),
]
PROV_KO = {"경기": "p-gyeonggi", "경기도": "p-gyeonggi", "충청도": "p-chungcheong", "경상도": "p-gyeongsang",
           "전라도": "p-jeolla", "황해도": "p-hwanghae", "강원도": "p-gangwon", "평안도": "p-pyeongan",
           "함경도": "p-hamgyeong", "함길도": "p-hamgyeong", "영안도": "p-hamgyeong"}
GRADE_KO = {"縣": "현", "郡": "군", "府": "부", "牧": "목", "都護府": "도호부", "大都護府": "대도호부"}
DROP_KINDS = {"foreign_china", "foreign_japan", "foreign_other", "dynasty_or_country", "palace", "capital_area"}
CAPITAL = {"漢城", "漢陽", "京都", "京城", "都城", "漢城府"}
NEW_COUNTY_MIN = 10  # 지리지에 없는 고을로 인정할 최소 기사 수


def load_llm(tags):
    out = {}
    for t in tags:
        p = os.path.join(ROOT, f"data/interim/placenames_{t}.jsonl")
        if not os.path.exists(p):
            continue
        d = {}
        for line in open(p, encoding="utf-8"):
            it = json.loads(line)
            d[it["name"]] = it
        out[t] = d
    return out


def build(tags, coord_tags=()):
    g0 = json.load(open(GAZ0, encoding="utf-8"))
    llm = load_llm(tags)
    wd_by = collections.defaultdict(list)
    for w in g0["wikidata_only"]:
        for n in [w["name"]] + w["aliases"]:
            wd_by[strip_ko_grade(n)].append(w)

    counties = {}  # short_hanja -> dict

    def add(short, full, grade, prov_id, src, lat=None, lon=None, jid=None):
        if short in counties or short in CAPITAL:
            return
        counties[short] = {"short_hanja": short, "hanja": full, "grade": GRADE_KO.get(grade, ""),
                           "short": ko(short), "name": ko(short) + GRADE_KO.get(grade, ""), "province": prov_id,
                           "wd": (lat, lon) if lat else None, "src": src, "jiriji_id": jid}

    prov_of_jiriji = {"京畿": "p-gyeonggi", "忠淸道": "p-chungcheong", "慶尙道": "p-gyeongsang", "全羅道": "p-jeolla",
                      "黃海道": "p-hwanghae", "江原道": "p-gangwon", "平安道": "p-pyeongan", "咸吉道": "p-hamgyeong"}
    for r in g0["jiriji"]:
        short = split_grade(re.split(r"[·、,]", r["hanja"])[0])[0]
        add(short, r["hanja"], r["grade_hanja"], prov_of_jiriji[r["province_hanja"]], "jiriji",
            r.get("lat") if r.get("match") == "unique" else None, r.get("lon"), r["jiriji_id"])
    for r in g0["jiriji"]:
        p = r["parent_hanja"]
        if not p:
            continue
        short, grade = split_grade(p)
        pid = prov_of_jiriji[r["province_hanja"]]
        prov_ko = [x[1] for x in PROVINCES if x[0] == pid][0]
        cands = [w for w in wd_by.get(ko(short), []) if w["province"] in (prov_ko, "함길도" if pid == "p-hamgyeong" else prov_ko)]
        w = cands[0] if len(cands) == 1 and cands[0]["lat"] else None
        add(short, p, grade, pid, "jiriji-parent", w and w["lat"], w and w["lon"])

    # LLM 판정 모으기: 지명 -> 모델별 (kind, county_short, prov_id, conf, lat, lon, modern)
    votes = collections.defaultdict(dict)
    articles = {}
    for t, d in llm.items():
        for nm, it in d.items():
            cs, cg = split_grade(it.get("county_hanja") or "")
            votes[nm][t] = {"kind": it["kind"], "county": cs, "grade": cg, "prov": PROV_KO.get(it.get("province") or ""),
                            "conf": float(it.get("confidence") or 0), "lat": it.get("lat") or 0, "lon": it.get("lon") or 0,
                            "modern": it.get("modern") or ""}
            articles[nm] = it.get("articles") or 0

    if os.path.exists(ADJ):
        for line in open(ADJ, encoding="utf-8"):
            it = json.loads(line)
            cs, cg = split_grade(it.get("county_hanja") or "")
            old = next(iter(votes[it["name"]].values()), {}) if it["name"] in votes else {}
            votes[it["name"]] = {"adj": {"kind": it["kind"], "county": cs, "grade": cg,
                                         "prov": PROV_KO.get(it.get("province") or ""),
                                         "conf": float(it.get("confidence") or 0) * 0.9,
                                         "lat": old.get("lat", 0), "lon": old.get("lon", 0), "modern": old.get("modern", "")}}

    # 후대 고을: 모든 모델이 county로 보고 같은 고을을 가리키며 지리지에 없는 것.
    # 지리지 고을의 개칭·병합이면(renames.json) 별칭으로 합친다.
    renames = json.load(open(RENAMES, encoding="utf-8")) if os.path.exists(RENAMES) else {}
    alias = {}
    for nm, vs in sorted(votes.items(), key=lambda kv: -articles.get(kv[0], 0)):
        if articles.get(nm, 0) < NEW_COUNTY_MIN or len(vs) < len(llm) and "adj" not in vs:
            continue
        kinds = {v["kind"] for v in vs.values()}
        cs = {v["county"] for v in vs.values()}
        if kinds != {"county"} or len(cs) != 1:
            continue
        c = cs.pop()
        v = next(iter(vs.values()))
        if c != split_grade(nm)[0] or c in counties or not v["prov"]:
            continue
        if renames.get(c):
            alias[c] = renames[c]
        else:
            add(c, c + v["grade"], v["grade"], v["prov"], "llm")

    for t in coord_tags:
        for nm, it in load_llm([t]).get(t, {}).items():
            if nm in votes and it.get("lat"):
                votes[nm]["coord_" + t] = {"lat": it["lat"], "lon": it["lon"], "kind": it["kind"], "county": "",
                                           "grade": "", "prov": None, "conf": 0, "modern": it.get("modern") or "",
                                           "coord_only": True}

    # 좌표: Wikidata와 모델 판정들의 중앙값(Wikidata에도 이웃 고을 좌표가 잘못 들어간 경우가 있다)
    for short, c in counties.items():
        vs = votes.get(short, {})
        pts = [(v["lat"], v["lon"]) for v in vs.values() if v["lat"] and 32 < v["lat"] < 43.5]
        if c["wd"]:
            pts.append(c["wd"])
        mods = [v["modern"] for k, v in sorted(vs.items(), key=lambda kv: kv[0] != "coord_coord_opus") if v["modern"]]
        c["modern"] = mods[0] if mods else ""
        if pts:
            c["lat"], c["lon"] = round(st.median(p[0] for p in pts), 4), round(st.median(p[1] for p in pts), 4)
            c["coord_src"] = f"median{len(pts)}" + ("w" if c["wd"] else "")
        else:
            c["lat"] = c["lon"] = None
            c["coord_src"] = "none"

    # ID
    ids = collections.Counter(romanize(c["short"]) for c in counties.values())
    for c in counties.values():
        rid = romanize(c["short"])
        c["id"] = "c-" + rid + ("-" + c["province"][2:4] if ids[rid] > 1 else "")

    # 반경: 가장 가까운 고을까지 거리의 절반, 4~20km
    located = [c for c in counties.values() if c["lat"]]
    for c in located:
        d = min((haversine(c["lat"], c["lon"], o["lat"], o["lon"]) for o in located if o is not c), default=20)
        c["radius_km"] = round(min(20, max(4, d / 2)), 1)

    # 지명 -> 대상
    prov_alias = {a: p[0] for p in PROVINCES for a in p[5]}
    by_full = {c["hanja"]: s for s, c in counties.items()}
    name_map, conflicts = {}, []
    cprov = {c["id"]: c["province"] for c in counties.values()}
    for nm in set(votes) | set(prov_alias) | set(counties):
        if nm in prov_alias:
            name_map[nm] = {"target": prov_alias[nm], "kind": "province", "conf": 1.0, "how": "rule"}
            continue
        short = alias.get(split_grade(nm)[0], split_grade(nm)[0])
        if nm in alias:
            name_map[nm] = {"target": counties[alias[nm]]["id"], "kind": "county", "conf": 0.9, "how": "alias"}
            continue
        if nm in counties or nm in by_full or (short in counties and split_grade(nm)[1]):
            s = nm if nm in counties else by_full.get(nm, short)
            name_map[nm] = {"target": counties[s]["id"], "kind": "county", "conf": 1.0, "how": "rule"}
            continue
        vs = {k: v for k, v in votes.get(nm, {}).items() if not v.get("coord_only")}
        if not vs:
            continue
        picks = []
        for v in vs.values():
            v["county"] = alias.get(v["county"], v["county"])
            if v["kind"] in DROP_KINDS or v["county"] in CAPITAL:
                picks.append(("x", v["kind"], v["conf"]))
            elif v["county"] in counties:
                picks.append((counties[v["county"]]["id"], v["kind"], v["conf"]))
            elif v["prov"]:
                picks.append((v["prov"], v["kind"], v["conf"] * 0.6))
            else:
                picks.append(("", v["kind"], v["conf"]))
        targets = {p[0] for p in picks}
        kind = collections.Counter(p[1] for p in picks).most_common(1)[0][0]
        conf = sum(p[2] for p in picks) / len(picks)
        cty = {t for t in targets if t.startswith("c-")}
        prv = {t for t in targets if t.startswith("p-")}
        if len(targets) == 2 and len(cty) == 1 and prv == {cprov[next(iter(cty))]}:
            targets, conf = cty, conf * 0.7  # 한쪽은 고을, 한쪽은 같은 도까지만
        elif targets == prv | {""} and len(prv) == 1:
            targets, conf = prv, conf * 0.6  # 한쪽은 모름, 한쪽은 도
        elif targets == {"x", ""}:
            targets = {"x"}
        if len(targets) == 1:
            t = targets.pop()
            t = "" if t == "x" else t
            if len(picks) < len(llm) and "adj" not in vs:
                conf *= 0.8
            name_map[nm] = {"target": t, "kind": kind, "conf": round(min(conf, 0.95), 2), "how": "llm"}
        else:
            conflicts.append({"name": nm, "articles": articles.get(nm, 0), "votes": {t: vs[t] for t in vs}})
            name_map[nm] = {"target": None, "kind": kind, "conf": 0, "how": "conflict"}

    provinces = [{"id": p[0], "name": p[1], "hanja": p[2], "lat": p[3], "lon": p[4]} for p in PROVINCES]
    out = {"provinces": provinces, "aliases": alias, "counties": sorted(counties.values(), key=lambda c: (c["province"], c["short"])),
           "name_map": name_map, "conflicts": sorted(conflicts, key=lambda c: -c["articles"])}
    for c in out["counties"]:
        c.pop("wd", None)
    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    src = collections.Counter(c["src"] for c in counties.values())
    cs = collections.Counter(c["coord_src"][:4] for c in counties.values())
    how = collections.Counter(v["how"] for v in name_map.values())
    print(f"counties {len(counties)} {dict(src)} coords {dict(cs)} names {len(name_map)} {dict(how)} conflicts {len(conflicts)}")


RN_SCHEMA = {"type": "object", "properties": {"items": {"type": "array", "items": {"type": "object", "properties": {
    "name": {"type": "string"}, "same_as": {"type": "string"}, "note": {"type": "string"}},
    "required": ["name", "same_as", "note"]}}}, "required": ["items"]}
RN_SYSTEM = """너는 조선 역사지리 전문가다. 세종실록지리지(1454) 고을 목록과, 그 뒤 실록에 나오는 고을 이름 후보가 주어진다.
후보마다 지리지의 어느 고을이 이름만 바뀌었거나(개칭) 그 고을을 이어받은(병합 후 읍치 승계) 것인지 판정한다.
같은 고을이면 same_as에 지리지 고을 한자(목록 표기 그대로), 별개 고을(신설·분리·지리지 누락)이면 빈 문자열. note는 근거 한 줄."""


def adjudicate(backend, model, effort, batch=25, workers=5):
    import llm
    from placenames import SCHEMA, SYSTEM
    g = json.load(open(OUT, encoding="utf-8"))
    names = {json.loads(x)["name"]: json.loads(x) for x in open(os.path.join(ROOT, "data/interim/placenames.jsonl"), encoding="utf-8")}
    done = {json.loads(x)["name"] for x in open(ADJ, encoding="utf-8")} if os.path.exists(ADJ) else set()
    todo = [c for c in g["conflicts"] if c["name"] not in done]
    print(f"{len(todo)} conflicts", flush=True)
    sysmsg = SYSTEM + "\n두 판정자의 의견이 엇갈린 지명이다. 두 의견과 문맥을 검토해 최종 판정을 내린다."
    def work(b):
        lines = []
        for c in b:
            r = names.get(c["name"], {})
            ops = " / ".join(f"{v['kind']} {v['county']}{v['grade']} {v['prov'] or ''} ({v['modern'][:30]})" for v in c["votes"].values())
            lines.append(f"- {c['name']} | 등장 {c['articles']}건 | 함께 나온 도: {','.join(r.get('with_provinces', []))} | "
                         f"예시 기사: {' / '.join(r.get('examples', []))} | 판정자 의견: {ops}")
        res = llm.call(backend, model, sysmsg, "다음 지명을 판정하라.\n" + "\n".join(lines), SCHEMA, effort=effort, timeout=1500)
        want = {c["name"] for c in b}
        return [it for it in res["items"] if it["name"] in want]

    import concurrent.futures as cf
    with open(ADJ, "a", encoding="utf-8") as f, cf.ThreadPoolExecutor(workers) as ex:
        futs = [ex.submit(work, todo[i:i + batch]) for i in range(0, len(todo), batch)]
        for k, fu in enumerate(cf.as_completed(futs), 1):
            try:
                items = fu.result()
            except Exception as e:  # 실패한 묶음은 다음 실행에서 다시 한다
                print(f"batch failed: {str(e)[:200]}", flush=True)
                continue
            for it in items:
                f.write(json.dumps(it, ensure_ascii=False) + "\n")
            f.flush()
            print(f"[{k}/{len(futs)}] {len(items)}", flush=True)


def find_renames(backend, model, effort):
    import llm
    g = json.load(open(OUT, encoding="utf-8"))
    base = [c for c in g["counties"] if c["src"] != "llm"]
    new = [c for c in g["counties"] if c["src"] == "llm"]
    by_short = {c["short_hanja"]: c for c in base}
    out = {}
    for pid in sorted({c["province"] for c in new}):
        cands = sorted({c["short_hanja"] for c in new if c["province"] == pid})
        lst = " ".join(c["hanja"] for c in base if c["province"] == pid)
        user = f"도: {pid}\n지리지 고을: {lst}\n후보: {' '.join(cands)}"
        res = llm.call(backend, model, RN_SYSTEM, user, RN_SCHEMA, effort=effort)
        for it in res["items"]:
            same = split_grade(it["same_as"])[0] if it["same_as"] else ""
            if it["name"] in cands:
                out[it["name"]] = same if same in by_short else ""
                print(pid, it["name"], "->", same or "-", it["note"][:60], flush=True)
    json.dump(out, open(RENAMES, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--tags", default="astra_med,sonnet_low")
    ap.add_argument("--coord-tags", default="coord_neon,coord_opus", help="좌표 보강에만 쓰는 판정")
    ap.add_argument("--renames", action="store_true", help="개칭 판정을 LLM으로 만든다")
    ap.add_argument("--adjudicate", action="store_true", help="모델 불일치 지명을 상위 모델로 판정한다")
    a = ap.parse_args()
    if a.adjudicate:
        adjudicate("claude", "opus", "high")
    elif a.renames:
        find_renames("claude", "opus", "high")
    else:
        build(a.tags.split(","), [t for t in a.coord_tags.split(",") if t])
