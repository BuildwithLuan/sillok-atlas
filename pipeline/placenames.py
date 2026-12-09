"""실록 지명 사전 만들기.

  build   : 기사 3건 이상 등장 지명 + 문맥(제목 예시·함께 나온 도) → data/interim/placenames.jsonl
  classify: LLM으로 종류·소속 고을·도·현대 지명·좌표 부여 → data/interim/placenames_<tag>.jsonl
  calib   : 세종실록지리지 고을 중 Wikidata 좌표가 있는 것으로 모델 좌표 오차 측정
"""
import argparse
import collections
import concurrent.futures as cf
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import llm  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART = os.path.join(ROOT, "data/interim/articles.jsonl")
NAMES = os.path.join(ROOT, "data/interim/placenames.jsonl")
GAZ0 = os.path.join(ROOT, "data/interim/gazetteer_v0.json")

PROVINCES = {"京畿", "忠淸道", "慶尙道", "全羅道", "黃海道", "江原道", "平安道", "咸吉道", "咸鏡道", "永安道",
             "忠淸", "慶尙", "全羅", "黃海", "江原", "平安", "咸鏡", "楊廣道", "交州道", "西海道", "東北面", "西北面"}
SKIP_KING = ("五禮", "樂譜", "七政算", "地理志")

KINDS = ["province", "county", "garrison", "station", "mountain", "river", "island", "port", "fortress",
         "temple", "palace", "tomb", "capital_area", "region", "foreign_china", "foreign_japan",
         "foreign_other", "dynasty_or_country", "other"]

SCHEMA = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "kind": {"type": "string", "enum": KINDS},
                    "county": {"type": "string"},
                    "county_hanja": {"type": "string"},
                    "province": {"type": "string"},
                    "modern": {"type": "string"},
                    "lat": {"type": "number"},
                    "lon": {"type": "number"},
                    "confidence": {"type": "number"},
                },
                "required": ["name", "kind", "county", "county_hanja", "province", "modern", "lat", "lon", "confidence"],
            },
        }
    },
    "required": ["items"],
}

SYSTEM = """너는 조선시대(1392~1863) 역사지리 전문가다. 조선왕조실록 원문의 지명(한자)을 받아 각각 판정한다.
- kind: province(도·면 등 광역), county(조선의 부·목·군·현 등 고을 자체 또는 그 약칭), garrison(진·보·영·첨사진 등 군사 거점), station(역·원), mountain(산·고개), river(강·하천·바다 구역), island(섬), port(포구·나루·포), fortress(성·산성·읍성), temple(사찰), palace(궁궐·전각·관청·문 등 도성 시설), tomb(능·원·묘), capital_area(한양 도성 안팎 지명), region(여러 고을에 걸친 지역명·옛 국명 지역), foreign_china, foreign_japan, foreign_other(여진·유구·대마도 외 외국), dynasty_or_country(왕조·나라 이름), other.
- county: 그 장소가 속한 조선 고을의 한글 이름(등급 포함, 예: 회덕현, 공주목). 고을 자체면 자기 이름. 조선 밖이거나 광역·도성 시설이면 빈 문자열.
- county_hanja: 그 고을의 한자(예: 懷德縣). 없으면 빈 문자열.
- province: 조선 8도 한글(경기·충청도·경상도·전라도·황해도·강원도·평안도·함경도). 해당 없으면 빈 문자열.
- modern: 현재 대략 위치(예: 대전광역시 대덕구 회덕동). 모르면 빈 문자열.
- lat/lon: 그 장소(고을이면 읍치) 좌표, 소수 3자리. 조선 밖·모름이면 0.
- confidence: 판정 전체에 대한 확신 0~1. 지명이 여러 곳일 수 있으면 실록 문맥(예시 제목·함께 나온 도)으로 가장 가능성 높은 곳을 고르고 confidence를 낮춘다.
입력 순서대로 모든 지명을 빠짐없이 답한다. name은 입력 한자 그대로."""


def build():
    cnt = collections.Counter()
    sorts = collections.defaultdict(collections.Counter)
    titles = collections.defaultdict(list)
    provs = collections.defaultdict(collections.Counter)
    for line in open(ART, encoding="utf-8"):
        a = json.loads(line)
        if (a["king"] or "").startswith(SKIP_KING):
            continue
        names = {(p["name"], p["sort"]) for p in a["places"]}
        pv = {p["name"] for p in a["places"]} & PROVINCES
        for nm, s in names:
            cnt[nm] += 1
            sorts[nm][s] += 1
            if len(titles[nm]) < 3 and a["title"]:
                titles[nm].append(a["title"])
            for p in pv:
                if p != nm:
                    provs[nm][p] += 1
    n = 0
    with open(NAMES, "w", encoding="utf-8") as f:
        for nm, c in cnt.most_common():
            if c < 3:
                break
            f.write(json.dumps({"name": nm, "articles": c, "sort": dict(sorts[nm]),
                                "examples": titles[nm], "with_provinces": [p for p, _ in provs[nm].most_common(3)]},
                               ensure_ascii=False) + "\n")
            n += 1
    print(f"{n} names -> {NAMES}")


def _prompt(batch):
    lines = []
    for r in batch:
        ctx = " / ".join(r.get("examples", [])[:3])
        pv = ",".join(r.get("with_provinces", []))
        lines.append(f"- {r['name']} | 등장 {r.get('articles', '?')}건 | 함께 나온 도: {pv or '없음'} | 예시 기사: {ctx}")
    return "다음 지명을 판정하라.\n" + "\n".join(lines)


def classify(rows, backend, model, effort, out, batch=60, workers=3):
    done = set()
    if os.path.exists(out):
        for line in open(out, encoding="utf-8"):
            done.add(json.loads(line)["name"])
    todo = [r for r in rows if r["name"] not in done]
    batches = [todo[i:i + batch] for i in range(0, len(todo), batch)]
    print(f"{len(todo)} to do in {len(batches)} batches ({backend}:{model})", flush=True)

    def work(b):
        res = llm.call(backend, model, SYSTEM, _prompt(b), SCHEMA, effort=effort, timeout=1500)
        got = {it["name"]: it for it in res.get("items", [])}
        return [dict(got[r["name"]], articles=r.get("articles")) for r in b if r["name"] in got], len(b)

    with cf.ThreadPoolExecutor(workers) as ex, open(out, "a", encoding="utf-8") as f:
        futs = [ex.submit(work, b) for b in batches]
        for i, fu in enumerate(cf.as_completed(futs), 1):
            try:
                items, asked = fu.result()
            except Exception as e:  # 실패한 묶음은 다음 실행에서 다시 한다
                print(f"batch failed: {str(e)[:200]}", flush=True)
                continue
            for it in items:
                f.write(json.dumps(it, ensure_ascii=False) + "\n")
            f.flush()
            print(f"[{i}/{len(batches)}] {len(items)}/{asked}", flush=True)


def haversine(a, b, c, d):
    r = math.pi / 180
    x = math.sin((c - a) * r / 2) ** 2 + math.cos(a * r) * math.cos(c * r) * math.sin((d - b) * r / 2) ** 2
    return 12742 * math.asin(math.sqrt(x))


def calib_rows():
    g = json.load(open(GAZ0, encoding="utf-8"))["jiriji"]
    return [{"name": r["short_hanja"], "truth": (r["lat"], r["lon"]), "ko": r["name"]}
            for r in g if r.get("lat") and r.get("match") == "unique"]


def calib_report(out):
    truth = {r["name"]: r for r in calib_rows()}
    errs = []
    for line in open(out, encoding="utf-8"):
        it = json.loads(line)
        t = truth.get(it["name"])
        if t and it.get("lat"):
            errs.append((haversine(t["truth"][0], t["truth"][1], it["lat"], it["lon"]), it["name"], t["ko"]))
    errs.sort()
    if not errs:
        print("no results")
        return
    k = len(errs)
    med = errs[k // 2][0]
    print(f"{os.path.basename(out)}: n={k}/{len(truth)} median={med:.1f}km p80={errs[int(k * .8)][0]:.1f}km "
          f"<=10km {sum(e[0] <= 10 for e in errs) / k:.0%} >30km {sum(e[0] > 30 for e in errs)}")
    print("  worst:", [(round(e[0]), e[1], e[2]) for e in errs[-6:]])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["build", "classify", "calib", "calib-report"])
    ap.add_argument("--backend")
    ap.add_argument("--model")
    ap.add_argument("--effort")
    ap.add_argument("--tag")
    ap.add_argument("--batch", type=int, default=60)
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--limit", type=int)
    a = ap.parse_args()
    if a.cmd == "build":
        build()
    elif a.cmd == "calib":
        out = os.path.join(ROOT, f"data/interim/calib_{a.tag}.jsonl")
        classify(calib_rows(), a.backend, a.model, a.effort, out, a.batch, a.workers)
        calib_report(out)
    elif a.cmd == "calib-report":
        calib_report(os.path.join(ROOT, f"data/interim/calib_{a.tag}.jsonl"))
    else:
        rows = [json.loads(x) for x in open(NAMES, encoding="utf-8")]
        if a.limit:
            rows = rows[: a.limit]
        classify(rows, a.backend, a.model, a.effort, os.path.join(ROOT, f"data/interim/placenames_{a.tag}.jsonl"),
                 a.batch, a.workers)


if __name__ == "__main__":
    main()
