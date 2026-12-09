"""발생 고을 정확도 검수.

  sample : events.jsonl에서 지도 기본 표시(occurred) 배정을 무작위 추출 → data/interim/eval_sample.jsonl
  judge  : 상위 모델이 배정이 맞는지 판정 → data/interim/eval_<tag>.jsonl
  report : 판정 집계(모델 둘 이상이면 교차)
"""
import argparse
import concurrent.futures as cf
import json
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import llm  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART = os.path.join(ROOT, "data/interim/articles.jsonl")
GAZ = os.path.join(ROOT, "data/interim/gazetteer.json")
EVENTS = os.path.join(ROOT, "data/interim/events.jsonl")
SAMPLE = os.path.join(ROOT, "data/interim/eval_sample.jsonl")

SCHEMA = {"type": "object", "properties": {"items": {"type": "array", "items": {"type": "object", "properties": {
    "key": {"type": "string"},
    "verdict": {"type": "string", "enum": ["correct", "wrong_place", "not_an_event_there", "unclear"]},
    "correct_place": {"type": "string"},
    "note": {"type": "string"}},
    "required": ["key", "verdict", "correct_place", "note"]}}}, "required": ["items"]}

SYSTEM = """너는 조선왕조실록 전문 검수자다. 각 항목은 실록 기사와, 우리 지도가 그 기사를 표시한 장소(고을 또는 도)다.
지도는 「이 장소에서 이 일이 있었다」고 보여 준다. 판정:
- correct: 기사의 사건(또는 사건의 중요한 일부)이 실제로 그 장소(고을 관할 안, 도라면 도 안)에서 일어났다. 귀양지·행차지·보고된 재해 발생지 포함.
- wrong_place: 사건은 다른 고을·도에서 일어났다. correct_place에 맞는 곳(한글)을 쓴다.
- not_an_event_there: 그 장소는 관직명·봉작명·본관·단순 언급일 뿐 거기서 일어난 일이 아니다.
- unclear: 원문만으로 판단할 수 없다.
note는 한 문장. 모든 항목에 답한다."""


def sample(n, seed):
    g = json.load(open(GAZ, encoding="utf-8"))
    names = {c["id"]: f"{c['name']}({c['hanja']}, {c['modern']})" for c in g["counties"]}
    names.update({p["id"]: f"{p['name']}(도 전체)" for p in g["provinces"]})
    pool = []
    for line in open(EVENTS, encoding="utf-8"):
        e = json.loads(line)
        for p in e["places"]:
            if p["role"] == "occurred":
                pool.append((e["id"], e["title"], p["target"], p["confidence"], p["place_text"]))
    random.Random(seed).shuffle(pool)
    pick = pool[:n]
    ids = {x[0] for x in pick}
    text = {}
    for line in open(ART, encoding="utf-8"):
        a = json.loads(line)
        if a["id"] in ids:
            text[a["id"]] = a["text"][:1500]
    with open(SAMPLE, "w", encoding="utf-8") as f:
        for i, (aid, title, t, conf, pt) in enumerate(pick):
            f.write(json.dumps({"key": f"{aid}|{t}", "id": aid, "title": title, "target": t, "place": names[t],
                                "place_text": pt, "confidence": conf, "text": text[aid]}, ensure_ascii=False) + "\n")
    print(f"{len(pick)} of {len(pool)} -> {SAMPLE}")


def _prompt(b):
    return "\n\n".join(f"### k{i}\n지도 표시 장소: {r['place']} (기사 속 지명: {r['place_text']})\n"
                       f"제목: {r['title']}\n원문: {r['text']}" for i, r in enumerate(b))


def judge(backend, model, effort, tag, batch, workers, sample_path=SAMPLE):
    out = os.path.join(ROOT, f"data/interim/eval_{tag}.jsonl")
    done = set()
    if os.path.exists(out):
        done = {json.loads(x)["key"] for x in open(out, encoding="utf-8")}
    rows = [json.loads(x) for x in open(sample_path, encoding="utf-8")]
    todo = [r for r in rows if r["key"] not in done]
    batches = [todo[i:i + batch] for i in range(0, len(todo), batch)]
    print(f"{len(todo)} to judge in {len(batches)} batches ({backend}:{model})", flush=True)

    def work(b):
        keys = {f"k{i}": r["key"] for i, r in enumerate(b)}
        res = llm.call(backend, model, SYSTEM, _prompt(b), SCHEMA, effort=effort, timeout=1500)
        return [dict(it, key=keys[it["key"].strip("# ")]) for it in res.get("items", []) if it["key"].strip("# ") in keys]

    with cf.ThreadPoolExecutor(workers) as ex, open(out, "a", encoding="utf-8") as f:
        for fu in cf.as_completed([ex.submit(work, b) for b in batches]):
            try:
                items = fu.result()
            except Exception as e:
                print(f"batch failed: {str(e)[:200]}", flush=True)
                continue
            for it in items:
                f.write(json.dumps(it, ensure_ascii=False) + "\n")
            f.flush()
            print(f"judged {len(items)}", flush=True)


def report(tags):
    rows = {json.loads(x)["key"]: json.loads(x) for x in open(SAMPLE, encoding="utf-8")}
    v = {}
    for t in tags:
        p = os.path.join(ROOT, f"data/interim/eval_{t}.jsonl")
        v[t] = {json.loads(x)["key"]: json.loads(x) for x in open(p, encoding="utf-8")}
    for t in tags:
        vs = [v[t][k]["verdict"] for k in rows if k in v[t]]
        dec = [x for x in vs if x != "unclear"]
        print(f"{t}: n={len(vs)} correct={vs.count('correct')} acc(excl unclear)={vs.count('correct') / max(1, len(dec)):.1%} "
              f"wrong={vs.count('wrong_place')} not_there={vs.count('not_an_event_there')} unclear={vs.count('unclear')}")
    if len(tags) >= 2:
        both = [k for k in rows if all(k in v[t] for t in tags)]
        agree = [k for k in both if len({v[t][k]["verdict"] == "correct" for t in tags}) == 1]
        ok = [k for k in agree if v[tags[0]][k]["verdict"] == "correct"]
        print(f"cross: n={len(both)} agree={len(agree)} agreed-correct={len(ok)} "
              f"acc(agreed)={len(ok) / max(1, len(agree)):.1%} disputed={len(both) - len(agree)}")
        for k in both:
            if k not in agree:
                print("  DISPUTE", rows[k]["title"][:40], rows[k]["place"][:20], {t: v[t][k]["verdict"] for t in tags})
    bad = [k for k in rows if any(v[t].get(k, {}).get("verdict") in ("wrong_place", "not_an_event_there") for t in tags)]
    for k in bad[:40]:
        r = rows[k]
        print("  BAD", r["confidence"], r["title"][:50], "→", r["place"][:24], "|",
              "; ".join(f"{t}:{v[t][k]['verdict']}:{v[t][k]['correct_place']}:{v[t][k]['note'][:60]}" for t in tags if k in v[t]))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["sample", "judge", "report"])
    ap.add_argument("-n", type=int, default=300)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--backend")
    ap.add_argument("--model")
    ap.add_argument("--effort")
    ap.add_argument("--tag")
    ap.add_argument("--tags")
    ap.add_argument("--batch", type=int, default=15)
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--sample", default=SAMPLE, help="judge 대상 표본 파일")
    a = ap.parse_args()
    if a.cmd == "sample":
        sample(a.n, a.seed)
    elif a.cmd == "judge":
        judge(a.backend, a.model, a.effort, a.tag, a.batch, a.workers, a.sample)
    else:
        report(a.tags.split(","))


if __name__ == "__main__":
    main()
