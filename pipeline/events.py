"""기사 → 고을 사건.

  assign : 지명 대응표로 기사마다 고을·도를 찾는다. 고을이 걸리면 LLM 대기열, 도만 걸리면 규칙으로 정한다.
           → data/interim/events_rule.jsonl, data/interim/events_pending.jsonl
  resolve: 대기열을 LLM으로 판정 → data/interim/events_llm_<tag>.jsonl
  merge  : 규칙 + LLM 결과 → data/interim/events.jsonl
"""
import argparse
import collections
import concurrent.futures as cf
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import llm  # noqa: E402
from category import category, tags  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART = os.path.join(ROOT, "data/interim/articles.jsonl")
GAZ = os.path.join(ROOT, "data/interim/gazetteer.json")
RULE = os.path.join(ROOT, "data/interim/events_rule.jsonl")
PEND = os.path.join(ROOT, "data/interim/events_pending.jsonl")
MERGED = os.path.join(ROOT, "data/interim/events.jsonl")

KING_KO = {"太祖": "태조", "定宗": "정종", "太宗": "태종", "世宗": "세종", "文宗": "문종", "端宗": "단종", "世祖": "세조",
           "睿宗": "예종", "成宗": "성종", "燕山君": "연산군", "中宗": "중종", "仁宗": "인종", "明宗": "명종", "宣祖": "선조",
           "光海": "광해군", "仁祖": "인조", "孝宗": "효종", "顯宗": "현종", "肅宗": "숙종", "景宗": "경종", "英祖": "영조",
           "正祖": "정조", "純祖": "순조", "憲宗": "헌종", "哲宗": "철종"}
OCCURRED_MIN = 0.8  # 300건 검수: 신뢰도 0.8 미만은 정확도 81%라 「관련」으로 내린다
SKIP = ("五禮", "樂譜", "七政算", "地理志")
# 「황해·평안도 도체찰사」「전라도 도절제사」처럼 도 이름을 잇거나 「도 」가 끼어도 관직명으로 본다(50건 검토)
PROV_OFFICE = r"[^ ·]{0,3}(?:[·、][^ ·]{1,4})*\s*도?(관찰사|감사|병사|수사|도사|절제사|체찰사|순찰사|암행|어사|방어사|병마|수군|도원수|순무|도신|처치사|평사|순문사|안무사|경력|도회)"
APPOINT = re.compile(r"(으로|로) 삼|제수|임명|에 보임|를 삼|을 삼|사은하")


def king_ko(k):
    for h, v in KING_KO.items():
        if k.startswith(h):
            return v
    return ""


def keep(a):
    k = a["king"] or ""
    if k.startswith(SKIP) or any(x in k for x in ("修正", "改修", "補闕")) or a["reign"] == "wob":
        return False
    return bool(a["date"])


def base(a):
    y = int(a["date"][:4])
    return {"id": a["id"], "date": a["date"][:10], "leap": a["leap"], "year": y, "king": king_ko(a["king"]),
            "reign_year": int(a["id"][5:7]), "title": a["title"], "category": category(a["subjects"], a["title"]),
            "tags": tags(a["subjects"]), "url": "https://sillok.history.go.kr/id/k" + a["id"][1:]}


def assign():
    g = json.load(open(GAZ, encoding="utf-8"))
    nm = g["name_map"]
    pshort = {p["id"]: p["name"][:2] for p in g["provinces"]}
    stat = collections.Counter()
    with open(RULE, "w", encoding="utf-8") as fr, open(PEND, "w", encoding="utf-8") as fp:
        for line in open(ART, encoding="utf-8"):
            a = json.loads(line)
            if not keep(a):
                continue
            hits = collections.defaultdict(list)  # target -> [(name, conf)]
            for p in a["places"]:
                if p["sort"] != "K":
                    continue
                m = nm.get(p["name"])
                if m and m["target"]:
                    hits[m["target"]].append((p["name"], m["conf"]))
            cs = [t for t in hits if t.startswith("c-")]
            ps = [t for t in hits if t.startswith("p-")]
            if not cs and not ps:
                continue
            ev = base(a)
            title = a["title"] or ""
            if cs:  # 고을이 걸린 기사는 모두 LLM 교차 판정(관직명·봉작명 언급이 많다)
                stat["pending"] += 1
                fp.write(json.dumps({**ev, "text": a["text"][:900], "cands": cs,
                                     "names": {c: [n for n, _ in hits[c]] for c in cs}}, ensure_ascii=False) + "\n")
                continue
            role = "mentioned" if APPOINT.search(title) else "occurred"
            def prole(p):  # 도 이름이 제목에 있되 관직명의 일부(충청도 관찰사 등)가 아니어야 발생
                if pshort[p] not in title or "졸기" in title or re.search(re.escape(pshort[p]) + PROV_OFFICE, title):
                    return "mentioned"
                return role
            places = [{"target": p, "role": prole(p),
                       "confidence": 0.6 if len(ps) == 1 else 0.5, "place_text": "·".join(n for n, _ in hits[p])}
                      for p in ps]
            stat["province-" + places[0]["role"]] += 1
            fr.write(json.dumps({**ev, "places": places}, ensure_ascii=False) + "\n")
    print(dict(stat))


SCHEMA = {
    "type": "object",
    "properties": {"items": {"type": "array", "items": {"type": "object", "properties": {
        "id": {"type": "string"},
        "places": {"type": "array", "items": {"type": "object", "properties": {
            "county_id": {"type": "string"},
            "role": {"type": "string", "enum": ["occurred", "reported", "mentioned"]},
            "confidence": {"type": "number"}},
            "required": ["county_id", "role", "confidence"]}}},
        "required": ["id", "places"]}}},
    "required": ["items"],
}

SYSTEM = """너는 조선왕조실록 기사에서 사건이 일어난 고을을 판정한다. 기사마다 후보 고을(county_id와 기사 속 지명)이 주어진다.
후보 각각에 대해 role을 정한다.
- occurred: 기사의 사건(재해·전투·범죄·행차·건설·이변·민원 등)이 실제로 그 고을에서 일어났다. 귀양·유배지도 occurred.
- reported: 그 고을 수령·관원이 보고·상소했을 뿐 사건 장소는 따로 있거나 불분명하다.
- mentioned: 관직명·봉작명(예: 한산군 이색)·본관·경유지·비교 대상 등 단순 언급.
사건이 여러 고을에서 함께 일어났으면 그 고을 모두 occurred. 후보에 없는 고을은 쓰지 않는다. 중요하지 않은 mentioned는 생략해도 된다.
confidence는 판정 확신 0~1. 입력 순서대로 모든 기사를 답한다."""


def _prompt(batch):
    out = []
    for e in batch:
        cands = "; ".join(f"{c}({','.join(e['names'][c])})" for c in e["cands"])
        out.append(f"### {e['id']} | {e['date']} | 제목: {e['title']}\n후보: {cands}\n원문: {e['text']}")
    return "\n\n".join(out)


def resolve(backend, model, effort, tag, batch, workers, limit=None, src=PEND, reverse=False, skip_tags=()):
    out = os.path.join(ROOT, f"data/interim/events_llm_{tag}.jsonl")
    done = {}
    if os.path.exists(out):
        for x in open(out, encoding="utf-8"):
            it = json.loads(x)
            done[it["id"]] = it.get("cands")
    rows = [json.loads(x) for x in open(src, encoding="utf-8")]
    if reverse:
        rows.reverse()
    if limit:
        rows = rows[:limit]
    for t in skip_tags:  # 다른 모델이 이미 같은 후보로 판정한 기사는 건너뛴다
        p = os.path.join(ROOT, f"data/interim/events_llm_{t}.jsonl")
        if os.path.exists(p):
            for x in open(p, encoding="utf-8"):
                it = json.loads(x)
                done.setdefault(it["id"], it.get("cands"))
    todo = [r for r in rows if done.get(r["id"], 0) != sorted(r["cands"])]
    batches = [todo[i:i + batch] for i in range(0, len(todo), batch)]
    print(f"{len(todo)} to do in {len(batches)} batches ({backend}:{model})", flush=True)

    def work(b):
        res = llm.call(backend, model, SYSTEM, _prompt(b), SCHEMA, effort=effort, timeout=1500)
        ok = {e["id"]: set(e["cands"]) for e in b}
        items = []
        for it in res.get("items", []):
            if it["id"] in ok:
                it["places"] = [p for p in it["places"] if p["county_id"] in ok[it["id"]]]
                it["cands"] = sorted(ok[it["id"]])
                items.append(it)
        return items, len(b)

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


# 옮긴 능: (음력 이장 시점, 이전 고을, 이후 고을). 50건 검토에서 장릉(1731 파주→교하) 오류를 보고 추가
MOVED_TOMBS = {
    "英陵": ("1469-03", "c-gwangju", "c-yeoheung"),
    "禧陵": ("1537-09", "c-gwangju", "c-goyang"),
    "靖陵": ("1562-09", "c-goyang", "c-gwangju"),
    "寧陵": ("1673-10", "c-yangju", "c-yeoheung"),
    "長陵": ("1731-08", "c-wonpyeong", "c-gyoha"),
    "仁陵": ("1856-10", "c-gyoha", "c-gwangju"),
}
DEATH = r"(卒|死|歿|卒逝)(于|於)\s*"


def fix_places(e, places):
    """규칙 보정: 옮긴 능은 날짜로 고을을 고르고, 졸기의 고을은 숨진 곳만 남긴다."""
    out = []
    for p in places:
        names = p["place_text"].split("·")
        tomb = next((n for n in names if n in MOVED_TOMBS), None)
        if tomb:
            when, before, after = MOVED_TOMBS[tomb]
            t = before if e["date"][:7] < when else after
            if t != p["target"]:
                rest = [n for n in names if n not in MOVED_TOMBS]
                if rest:  # 능 말고 다른 지명도 있으면 원래 고을은 「관련」으로 남긴다
                    out.append({**p, "role": "mentioned", "confidence": round(p["confidence"] * 0.6, 2),
                                "place_text": "·".join(rest)})
                p = {**p, "target": t, "place_text": tomb}
        if "졸기" in e["title"] and p["role"] == "occurred" and not any(
                re.search(DEATH + re.escape(n), e["text"]) for n in p["place_text"].split("·")):
            p = {**p, "role": "mentioned", "confidence": round(p["confidence"] * 0.6, 2)}
        out.append(p)
    merged = {}
    for p in out:  # 같은 고을이 두 번 나오면 강한 쪽
        q = merged.get(p["target"])
        if not q or (q["role"] != "occurred" and p["role"] == "occurred"):
            merged[p["target"]] = p
    return list(merged.values())


def merge(tags):
    """여러 모델 판정을 합친다. 모든 모델이 occurred라고 한 고을만 occurred."""
    def load(t):
        d = {}
        p = os.path.join(ROOT, f"data/interim/events_llm_{t}.jsonl")
        for line in open(p, encoding="utf-8") if os.path.exists(p) else []:
            it = json.loads(line)
            d[it["id"]] = it
        return d

    # "astra|neon" = astra 판정이 있으면 그것, 없으면 neon
    res = [[load(t) for t in spec.split("|")] for spec in tags]

    def pick(alts, e):
        for d in alts:
            r = d.get(e["id"])
            if r and r.get("cands") == sorted(e["cands"]):
                return r
        return None
    n = collections.Counter()
    with open(MERGED, "w", encoding="utf-8") as f:
        for line in open(RULE, encoding="utf-8"):
            f.write(line)
            n["rule"] += 1
        for line in open(PEND, encoding="utf-8"):
            e = json.loads(line)
            rs = [pick(alts, e) for alts in res]
            if any(r is None for r in rs):
                n["missing"] += 1
                continue
            places = []
            for c in e["cands"]:
                said = [next((p for p in r["places"] if p["county_id"] == c), None) for r in rs]
                roles = [p["role"] for p in said if p]
                if not roles:
                    continue
                conf = sum(p["confidence"] for p in said if p) / len(said)
                if roles.count("occurred") == len(tags) and conf >= OCCURRED_MIN:
                    role = "occurred"
                    conf = min(conf, 0.95)
                else:
                    role = "reported" if {"occurred", "reported"} & set(roles) else "mentioned"
                    conf *= 0.6
                places.append({"target": c, "role": role, "confidence": round(conf, 2),
                               "place_text": "·".join(e["names"][c])})
            fixed = fix_places(e, places)
            n["fixed"] += fixed != places
            places = fixed
            if not places:
                n["empty"] += 1
                continue
            for k in ("text", "cands", "names"):
                e.pop(k)
            f.write(json.dumps({**e, "places": places}, ensure_ascii=False) + "\n")
            n["llm"] += 1
            n["llm-occurred"] += any(p["role"] == "occurred" for p in places)
    print(dict(n))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["assign", "resolve", "merge"])
    ap.add_argument("--backend")
    ap.add_argument("--model")
    ap.add_argument("--effort")
    ap.add_argument("--tag")
    ap.add_argument("--tags", default="haiku,astra|neon|sonnet|hasa")
    ap.add_argument("--batch", type=int, default=20)
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--limit", type=int)
    ap.add_argument("--src", default=PEND)
    ap.add_argument("--reverse", action="store_true")
    ap.add_argument("--skip-tags", default="", help="이 모델들이 이미 판정한 기사는 건너뜀")
    a = ap.parse_args()
    if a.cmd == "assign":
        assign()
    elif a.cmd == "resolve":
        resolve(a.backend, a.model, a.effort, a.tag, a.batch, a.workers, a.limit, a.src, a.reverse,
                [t for t in a.skip_tags.split(",") if t])
    else:
        merge(a.tags.split(","))


if __name__ == "__main__":
    main()
