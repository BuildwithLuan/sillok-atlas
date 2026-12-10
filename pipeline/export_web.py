"""data/interim/{gazetteer,events}.json(l) → 웹 정적 데이터(docs/data-contract.md).

  python pipeline/export_web.py [--out web/public/data]
"""
import argparse
import collections
import datetime
import functools
import json
import os
import shutil
import sys

from korean_lunar_calendar import KoreanLunarCalendar

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from category import CATS  # noqa: E402
from gazetteer_v0 import ko  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAZ = os.path.join(ROOT, "data/interim/gazetteer.json")
EVENTS = os.path.join(ROOT, "data/interim/events.jsonl")
TODAY_MAX = 30
LIVELY = {"재해": 3, "군사": 3, "천문": 2, "보건": 2, "외교": 1, "생활": 1, "경제": 1, "사법": 1, "행정": 0, "기타": 0}


@functools.lru_cache(maxsize=None)
def solar(date, leap):
    try:
        y, m, d = map(int, date.split("-"))
    except ValueError:
        return ""
    c = KoreanLunarCalendar()
    return c.SolarIsoFormat() if c.setLunarDate(y, m, d, leap) else ""


def write(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))


def main(out):
    g = json.load(open(GAZ, encoding="utf-8"))
    pname = {p["id"]: p["name"] for p in g["provinces"]}
    counties = {c["id"]: c for c in g["counties"] if c.get("lat")}
    cprov = {c["id"]: c["province"] for c in g["counties"]}
    aliases = collections.defaultdict(set)
    for nm, m in g["name_map"].items():
        if m["target"] in counties and m["kind"] == "county":
            aliases[m["target"]].add(ko(nm))

    # 사건 요약(summarize.py). 같은 기사가 여럿이면 나중 것
    summ = {}
    sp = os.path.join(ROOT, "data/interim/summaries.jsonl")
    if os.path.exists(sp):
        for line in open(sp, encoding="utf-8"):
            try:  # 요약기가 돌고 있으면 마지막 줄이 쓰다 만 줄일 수 있다
                r = json.loads(line)
            except ValueError:
                continue
            summ[r["id"]] = r["summary"]

    files = collections.defaultdict(dict)  # target -> article id -> event
    for line in open(EVENTS, encoding="utf-8"):
        e = json.loads(line)
        base = {k: e[k] for k in ("id", "date", "leap", "year", "king", "reign_year", "title", "category", "tags", "url")}
        base["solar"] = solar(e["date"], e["leap"])
        base["summary"] = summ.get(e["id"]) or e.get("summary", "")
        for p in e["places"]:
            t, conf = p["target"], p["confidence"]
            if t.startswith("c-") and t not in counties:  # 좌표 없는 고을은 도로 올린다
                t, conf = cprov[t], round(conf * 0.8, 2)
            ev = dict(base, role=p["role"], confidence=conf, place_text=p["place_text"])
            old = files[t].get(e["id"])
            if not old or (old["role"] != "occurred" and ev["role"] == "occurred"):
                files[t][e["id"]] = ev

    if os.path.isdir(out):
        for sub in ("county", "province", "today"):
            shutil.rmtree(os.path.join(out, sub), ignore_errors=True)
    counts = {"cats": CATS, "c": {}, "p": {}}
    today = collections.defaultdict(list)
    by_year, by_cat, uniq, kings = collections.Counter(), collections.Counter(), set(), {}
    for t, evs in files.items():
        lst = sorted(evs.values(), key=lambda x: (x["date"], x["id"]))
        kind = "county" if t.startswith("c-") else "province"
        write(os.path.join(out, kind, f"{t}.json"), {"id": t, "events": lst})
        cnt = collections.Counter((x["year"], CATS.index(x["category"]), int(x["role"] == "occurred")) for x in lst)
        counts["c" if kind == "county" else "p"][t] = [[*k, n] for k, n in sorted(cnt.items())]
        occ = [x for x in lst if x["role"] == "occurred"]
        if kind == "county":
            c = counties[t]
            c["event_count"] = len(occ)
            c["first_year"] = occ[0]["year"] if occ else None
            c["last_year"] = occ[-1]["year"] if occ else None
        else:
            next(p for p in g["provinces"] if p["id"] == t)["event_count"] = len(occ)
        for x in occ:
            if x["id"] not in uniq:
                uniq.add(x["id"])
                by_year[x["year"]] += 1
                by_cat[x["category"]] += 1
            k = kings.setdefault(x["king"], [x["year"], x["year"]])
            k[0], k[1] = min(k[0], x["year"]), max(k[1], x["year"])
            if x["solar"] and x["confidence"] >= 0.6:
                today[x["solar"][5:]].append(dict(x, **{"county_id" if kind == "county" else "province_id": t}))

    for md in [(datetime.date(2024, 1, 1) + datetime.timedelta(i)).strftime("%m-%d") for i in range(366)]:
        seen, pick = set(), []
        cands = sorted(today.get(md, []), key=lambda x: (-(LIVELY[x["category"]] + x["confidence"] + ("county_id" in x)), x["id"]))
        per_cat = collections.Counter()
        for x in cands:
            if x["id"] in seen or per_cat[x["category"]] >= 6:
                continue
            seen.add(x["id"])
            per_cat[x["category"]] += 1
            pick.append(x)
            if len(pick) >= TODAY_MAX:
                break
        write(os.path.join(out, "today", f"{md}.json"), {"md": md, "events": sorted(pick, key=lambda x: x["date"])})

    clist = []
    for c in sorted(counties.values(), key=lambda c: (c["province"], c["short"])):
        clist.append({"id": c["id"], "name": c["name"], "hanja": c["hanja"], "short": c["short"], "grade": c["grade"],
                      "province": pname[c["province"]], "lat": round(c["lat"], 4), "lon": round(c["lon"], 4),
                      "radius_km": c["radius_km"], "modern": c.get("modern", ""),
                      "aliases": sorted(aliases[c["id"]] - {c["name"], c["short"]}),
                      "event_count": c.get("event_count", 0), "first_year": c.get("first_year"),
                      "last_year": c.get("last_year")})
    provs = [{k: p[k] for k in ("id", "name", "hanja", "lat", "lon")} | {"event_count": p.get("event_count", 0)}
             for p in g["provinces"]]
    version = datetime.date.today().isoformat()
    write(os.path.join(out, "counties.json"), {"version": version, "counties": clist, "provinces": provs})
    write(os.path.join(out, "counts.json"), counts)
    order = sorted(kings.items(), key=lambda kv: kv[1][0])
    write(os.path.join(out, "stats.json"), {
        "by_year": {str(y): n for y, n in sorted(by_year.items())}, "by_category": dict(by_cat),
        "total_events": len(uniq), "kings": [{"name": k, "start": v[0], "end": v[1]} for k, v in order]})
    write(os.path.join(out, "search-index.json"), {"items": [
        {"id": c["id"], "t": [c["name"], c["hanja"], c["short"], *c["aliases"], *([c["modern"]] if c["modern"] else [])]}
        for c in clist] + [{"id": p["id"], "t": [p["name"], p["hanja"]]} for p in provs]})
    print(f"counties {len(clist)} files {len(files)} unique occurred events {len(uniq)} today files 366")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(ROOT, "data/web"))
    main(ap.parse_args().out)
