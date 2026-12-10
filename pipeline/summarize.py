"""사건 요약: 실록 원문(한문)에서 한국어 한두 문장 요약을 만든다.

여러 모델(레인)이 대기열 하나를 나눠 처리한다. 결과는 data/interim/summaries.jsonl에 쌓이고
(이미 한 기사는 건너뜀) export_web.py가 사건 요약으로 쓴다. 국역문은 쓰지 않는다(원문에서 직접 요약).

  python3 pipeline/summarize.py run --lane codex:gpt-6.2-astra:low:4 --lane openrouter:nvidia/x:free::1
  python3 pipeline/summarize.py pilot --lane ... -n 20      # 같은 기사로 레인별 비교 → summaries_pilot_<레인>.jsonl

레인 = 백엔드:모델:노력:동시수[:묶음]. codex는 호출마다 고정 입력이 커서 큰 묶음(40)이 효율적. codex 레인은 Codex 주간 사용률이 --codex-stop(%) 이상이면 멈춘다.
"""
import argparse
import json
import os
import queue
import random
import re
import subprocess
import sys
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import llm  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART = os.path.join(ROOT, "data/interim/articles.jsonl")
EVENTS = os.path.join(ROOT, "data/interim/events.jsonl")
OUT = os.path.join(ROOT, "data/interim/summaries.jsonl")
MAXTEXT = 1800

SCHEMA = {"type": "object", "properties": {"items": {"type": "array", "items": {"type": "object", "properties": {
    "id": {"type": "string"}, "summary": {"type": "string"}}, "required": ["id", "summary"]}}}, "required": ["items"]}

SYSTEM = """너는 조선왕조실록 원문(한문)을 읽고 한국어로 짧게 요약한다. 각 기사마다:
- 원문에서 직접, 누가·무엇을·어디서·어떻게 되었는지를 한두 문장, 80자 이내 현대 한국어 평서문(~했다)으로 쓴다.
- 제목을 되풀이하지 말고 제목에 없는 핵심(이유·결과·숫자·결정)을 담는다.
- 원문에 없는 내용은 추측하지 않는다. 기존 번역문을 옮겨 쓰지 않는다.
- 인명·지명·관직은 한글로 쓴다(한자 병기 없음).
- 제목만으로 충분한 아주 짧은 기사는 summary를 빈 문자열로 둔다.
모든 기사에 답하고 id는 그대로 쓴다."""


def _prompt(batch):
    return "\n\n".join(f"### {a['id']}\n제목: {a['title']}\n원문: {a['text'][:MAXTEXT]}" for a in batch)


def load_targets():
    """요약 대상: 지도에 나오는 사건. 발생 장소가 있는 사건 먼저, 각 묶음 안은 무작위."""
    occ, rest = [], []
    for line in open(EVENTS, encoding="utf-8"):
        e = json.loads(line)
        (occ if any(p["role"] == "occurred" for p in e["places"]) else rest).append(e["id"])
    rng = random.Random(11)
    rng.shuffle(occ)
    rng.shuffle(rest)
    return occ + rest


def load_articles(ids):
    want = set(ids)
    arts = {}
    for line in open(ART, encoding="utf-8"):
        a = json.loads(line)
        if a["id"] in want:
            arts[a["id"]] = {"id": a["id"], "title": a["title"], "text": a["text"]}
    return arts


HANGUL = re.compile(r"[가-힣]")


def clean(s, title):
    s = " ".join((s or "").split())
    if not s or not HANGUL.search(s) or s == title or len(s) > 160:
        return ""
    return s


# Codex 주간 사용률(%) — codex app-server에 묻는다. 실패하면 None
def codex_used():
    try:
        p = subprocess.Popen(["codex", "app-server"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                             stderr=subprocess.DEVNULL, text=True, cwd="/tmp")
        p.stdin.write(json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"clientInfo": {"name": "sillok", "version": "0"}}}) + "\n")
        p.stdin.write(json.dumps({"jsonrpc": "2.0", "method": "initialized"}) + "\n")
        p.stdin.write(json.dumps({"jsonrpc": "2.0", "id": 2, "method": "account/rateLimits/read"}) + "\n")
        p.stdin.flush()
        t = time.time()
        while time.time() - t < 30:
            line = p.stdout.readline()
            if not line:
                break
            d = json.loads(line)
            if d.get("id") == 2:
                p.kill()
                prim = d["result"]["rateLimits"]["primary"]
                sec = d["result"]["rateLimits"].get("secondary") or {}
                return max(prim.get("usedPercent", 0), sec.get("usedPercent", 0))
        p.kill()
    except Exception:
        pass
    return None


class Lane:
    def __init__(self, spec):
        parts = spec.split(":")
        self.batch = None
        if spec.count(":") >= 4 and parts[-1].isdigit() and parts[-2].isdigit():  # 끝에 묶음 크기
            self.batch = int(parts.pop())
        self.backend, self.effort, self.n = parts[0], parts[-2] or None, int(parts[-1] or 1)
        self.model = ":".join(parts[1:-2])
        self.name = f"{self.backend}:{self.model}" + (f":{self.effort}" if self.effort else "")
        self.done = self.fail = self.streak = 0
        self.stopped = None

    def tag(self):
        return re.sub(r"[^a-zA-Z0-9]+", "_", self.name).strip("_")


def run(lanes, ids, arts, out, batch, codex_stop, log=print):
    q = queue.Queue()  # 기사 단위. 레인마다 자기 묶음 크기만큼 꺼낸다
    for x in ids:
        if x in arts:
            q.put(arts[x])
    lock = threading.Lock()
    usage = {"pct": codex_used(), "t": time.time()}
    log(f"대상 {len(ids)}건, , codex 사용률 {usage['pct']}%")
    f = open(out, "a", encoding="utf-8")

    def codex_ok(lane):
        with lock:
            if time.time() - usage["t"] > 180:
                v = codex_used()
                if v is not None:
                    usage["pct"] = v
                usage["t"] = time.time()
            if usage["pct"] is None:
                lane.stopped = "사용률 확인 불가"
            elif usage["pct"] >= codex_stop:
                lane.stopped = f"사용률 {usage['pct']}% ≥ {codex_stop}%"
            return not lane.stopped

    def worker(lane):
        while not lane.stopped:
            if lane.backend == "codex" and not codex_ok(lane):
                break
            b = []
            while len(b) < (lane.batch or batch):
                try:
                    b.append(q.get_nowait())
                except queue.Empty:
                    break
            if not b:
                return
            try:
                res = llm.call(lane.backend, lane.model, SYSTEM, _prompt(b), SCHEMA, effort=lane.effort, timeout=900)
                got = {it["id"]: it.get("summary", "") for it in res.get("items", []) if isinstance(it, dict)}
                miss = [a for a in b if a["id"] not in got]
                with lock:
                    for a in b:
                        if a["id"] in got:
                            f.write(json.dumps({"id": a["id"], "summary": clean(got[a["id"]], a["title"]), "by": lane.name}, ensure_ascii=False) + "\n")
                    f.flush()
                    lane.done += len(b) - len(miss)
                    lane.streak = 0
                for a in miss:
                    q.put(a)
            except Exception as e:
                for a in b:
                    q.put(a)
                with lock:
                    lane.fail += 1
                    lane.streak += 1
                    log(f"{lane.name} 실패 {lane.streak}회: {str(e)[:160]}")
                    if lane.streak >= 5:
                        lane.stopped = "연속 실패 5회"
                time.sleep(min(600, 30 * lane.streak))

    threads = [threading.Thread(target=worker, args=(ln,), daemon=True) for ln in lanes for _ in range(ln.n)]
    for t in threads:
        t.start()
    last = 0
    while any(t.is_alive() for t in threads):
        time.sleep(5)
        if time.time() - last > 300:
            last = time.time()
            log(" | ".join(f"{ln.name} {ln.done}건 실패{ln.fail}" + (f" 멈춤({ln.stopped})" if ln.stopped else "") for ln in lanes)
                + f" | 남은 {q.qsize()}건 | codex {usage['pct']}%")
    f.close()
    log("끝: " + " | ".join(f"{ln.name} {ln.done}건" + (f" 멈춤({ln.stopped})" if ln.stopped else "") for ln in lanes) + f" | 남은 {q.qsize()}건")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["run", "pilot"])
    ap.add_argument("--lane", action="append", required=True)
    ap.add_argument("--batch", type=int, default=20)
    ap.add_argument("-n", type=int, default=20)
    ap.add_argument("--codex-stop", type=float, default=40.0, help="codex 주간 사용률이 이 %% 이상이면 codex 레인 멈춤")
    a = ap.parse_args()
    lanes = [Lane(s) for s in a.lane]
    logp = os.path.join(ROOT, "data/interim/logs/summarize.log")

    def log(msg):
        line = time.strftime("%F %T ") + msg
        print(line, flush=True)
        open(logp, "a", encoding="utf-8").write(line + "\n")

    ids = load_targets()
    if a.cmd == "pilot":
        ids = ids[:a.n]
        arts = load_articles(ids)
        for ln in lanes:
            out = os.path.join(ROOT, f"data/interim/summaries_pilot_{ln.tag()}.jsonl")
            open(out, "w").close()
            run([ln], ids, arts, out, a.batch, a.codex_stop, log)
        return
    done = set()
    if os.path.exists(OUT):
        done = {json.loads(x)["id"] for x in open(OUT, encoding="utf-8")}
    ids = [x for x in ids if x not in done]
    arts = load_articles(ids)
    run(lanes, ids, arts, OUT, a.batch, a.codex_stop, log)


if __name__ == "__main__":
    main()
