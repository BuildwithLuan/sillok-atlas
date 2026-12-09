"""구조화 출력 LLM 호출기. 백엔드: claude·codex·agy(구독 CLI), opencode(Zen 무료 모델, 익명 CLI), hasa·openrouter(HTTP).

hasa·openrouter·vercel 키는 환경변수(HASA_API_KEY, OPENROUTER_API_KEY, AI_GATEWAY_API_KEY)로만 받는다. 코드·로그·명령행 인수에 넣지 않는다.
opencode는 이 프로젝트 전용 설정(data/interim/opencode, 도구 전부 거부·인증 없음)으로 돌고 이름이 -free로 끝나는 모델만 부른다.
"""
import contextlib
import fcntl
import json
import os
import subprocess
import tempfile
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOG = os.path.join(ROOT, "data/interim/llm_log.jsonl")
SCRATCH = os.path.join(ROOT, "data/interim/llm_scratch")
OPENCODE = os.path.expanduser("~/.opencode/bin/opencode")
OC_HOME = os.path.join(ROOT, "data/interim/opencode")

HTTP = {
    "hasa": ("https://open.hasa.re.kr/v1/chat/completions", "HASA_API_KEY"),
    "openrouter": ("https://openrouter.ai/api/v1/chat/completions", "OPENROUTER_API_KEY"),
    "vercel": ("https://ai-gateway.vercel.sh/v1/chat/completions", "AI_GATEWAY_API_KEY"),
}
_VERCEL_FREE = None


def vercel_free():
    """Vercel AI Gateway 공개 모델 목록에서 입력·출력 가격이 0원인 언어 모델."""
    global _VERCEL_FREE
    if _VERCEL_FREE is None:
        with urllib.request.urlopen("https://ai-gateway.vercel.sh/v1/models", timeout=30) as r:
            ms = json.loads(r.read())["data"]
        _VERCEL_FREE = {m["id"] for m in ms if m.get("type") == "language"
                        and (m.get("pricing") or {}).get("input") == "0" and (m.get("pricing") or {}).get("output") == "0"}
    return _VERCEL_FREE


# HASA는 동시 요청을 막는다(위반 시 경고 누적·차단). 프로세스 사이에도 한 번에 하나만 보낸다.
SERIAL = {"hasa"}
BLOCKED = set()


class LLMError(RuntimeError):
    pass


@contextlib.contextmanager
def _serial(backend):
    if backend not in SERIAL:
        yield
        return
    with open(os.path.join(ROOT, f"data/interim/{backend}.lock"), "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(f, fcntl.LOCK_UN)


def _log(rec):
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(json.dumps(rec, ensure_ascii=False) + "\n")


def _strict(schema):
    """codex·HTTP용: 모든 object에 additionalProperties=false, required=전체 키."""
    if isinstance(schema, dict):
        s = {k: _strict(v) for k, v in schema.items()}
        if s.get("type") == "object" and "properties" in s:
            s["additionalProperties"] = False
            s["required"] = list(s["properties"].keys())
        return s
    if isinstance(schema, list):
        return [_strict(x) for x in schema]
    return schema


def _parse_json(text):
    text = text.strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[1].rsplit("```", 1)[0]
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        i, j = text.find("{"), text.rfind("}")
        if i >= 0 and j > i:
            return json.loads(text[i:j + 1])
        raise


def _run(cmd, timeout, stdin=None, cwd=SCRATCH, env=None):
    os.makedirs(cwd, exist_ok=True)
    kw = {"input": stdin} if stdin is not None else {"stdin": subprocess.DEVNULL}
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout, env=env, **kw)
    if p.returncode != 0:
        raise LLMError(f"{cmd[0]} exit {p.returncode}: {p.stderr[-800:]}")
    return p.stdout


def call(backend, model, system, user, schema, effort=None, timeout=900):
    t0 = time.time()
    out = None
    try:
        if backend == "claude":
            cmd = ["claude", "-p", "--model", model, "--tools", "", "--no-session-persistence",
                   "--setting-sources", "", "--strict-mcp-config", "--system-prompt", system,
                   "--json-schema", json.dumps(schema, ensure_ascii=False), "--output-format", "json"]
            if effort:
                cmd += ["--effort", effort]
            res = json.loads(_run(cmd, timeout, stdin=user))
            if res.get("is_error"):
                raise LLMError(str(res.get("result"))[:500])
            out = res.get("structured_output") or _parse_json(res.get("result", ""))
        elif backend == "codex":
            with tempfile.TemporaryDirectory() as td:
                sp, op = os.path.join(td, "s.json"), os.path.join(td, "o.txt")
                json.dump(_strict(schema), open(sp, "w"))
                cmd = ["codex", "exec", "-m", model, "--sandbox", "read-only", "--skip-git-repo-check",
                       "--ephemeral", "--output-schema", sp, "-o", op]
                if effort:
                    cmd += ["-c", f"model_reasoning_effort={effort}"]
                _run(cmd + [system + "\n\n" + user], timeout)
                out = _parse_json(open(op, encoding="utf-8").read())
        elif backend == "agy":
            cmd = ["agy", "-p", system + "\n\n" + user, "--model", model, "--json-schema",
                   json.dumps(schema, ensure_ascii=False), "--output-format", "json", "--sandbox"]
            raw = _run(cmd, timeout)
            res = _parse_json(raw)
            if isinstance(res, dict) and isinstance(res.get("structured_output"), dict):
                out = res["structured_output"]
            elif isinstance(res, dict) and "result" in res and isinstance(res["result"], (str, dict)):
                r = res["result"]
                out = r if isinstance(r, dict) else _parse_json(r)
            else:
                out = res
        elif backend == "opencode":
            if not model.endswith("-free"):
                raise LLMError("opencode는 무료(-free) 모델만 쓴다")
            env = dict(os.environ, **{f"XDG_{k}_HOME": os.path.join(OC_HOME, k.lower())
                                      for k in ("DATA", "CONFIG", "STATE", "CACHE")})
            prompt = (system + "\n\n다음 JSON 스키마를 따르는 JSON 객체 하나만 출력한다. 다른 글은 쓰지 않는다.\n"
                      + json.dumps(schema, ensure_ascii=False) + "\n\n" + user)
            cmd = [OPENCODE, "run", "--pure", "--agent", "judge", "-m", "opencode/" + model, "--format", "json", prompt]
            try:
                raw = _run(cmd, timeout, cwd=os.path.join(OC_HOME, "work"), env=env)
            except subprocess.TimeoutExpired:
                raise LLMError("opencode 시간 초과(무료 한도 도달 시 재시도하며 멈춤)")
            texts = []
            for line in raw.splitlines():
                ev = json.loads(line)
                if ev.get("type") == "error":
                    raise LLMError("opencode " + json.dumps(ev.get("error"), ensure_ascii=False)[:300])
                part = ev.get("part") or {}
                if ev.get("type") == "text" and part.get("text"):
                    texts.append(part["text"])
                if ev.get("type") == "step_finish" and part.get("cost"):
                    raise LLMError(f"opencode 비용 발생 {part['cost']}")
            out = _parse_json("".join(texts))
        elif backend in HTTP:
            url, env = HTTP[backend]
            if backend == "openrouter" and not model.endswith(":free"):
                raise LLMError("openrouter는 무료(:free) 모델만 쓴다")
            if backend == "vercel" and model not in vercel_free():
                raise LLMError("vercel은 0원 모델만 쓴다")
            if backend in BLOCKED:
                raise LLMError(f"{backend} 보안 정책 경고를 받아 이 실행에서는 더 보내지 않음")
            key = os.environ.get(env)
            if not key:
                raise LLMError(f"{env} 없음 (환경변수로 넣어 실행)")
            if backend == "vercel":  # nemotron 등 일부는 response_format을 무시하므로 스키마를 글로도 준다
                system = (system + "\n\n다음 JSON 스키마를 따르는 JSON 객체 하나만 출력한다. 다른 글은 쓰지 않는다.\n"
                          + json.dumps(schema, ensure_ascii=False))
            body = {"model": model, "messages": [{"role": "system", "content": system},
                                                  {"role": "user", "content": user}],
                    "response_format": {"type": "json_schema",
                                        "json_schema": {"name": "out", "strict": True, "schema": _strict(schema)}}}
            req = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST",
                                         headers={"Content-Type": "application/json", "Authorization": "Bearer " + key})
            for attempt in range(6):
                try:
                    with _serial(backend), urllib.request.urlopen(req, timeout=timeout) as r:
                        res = json.loads(r.read())
                    break
                except urllib.error.HTTPError as e:
                    msg = e.read()[:300]
                    if b"security_policy" in msg:
                        BLOCKED.add(backend)
                    elif e.code in (429, 500, 502, 503, 529) and attempt < 5:
                        time.sleep(int(e.headers.get("retry-after") or 2 ** attempt * 3))
                        continue
                    raise LLMError(f"{backend} HTTP {e.code}: {msg!r}")
            out = _parse_json(res["choices"][0]["message"]["content"])
        else:
            raise LLMError(f"unknown backend {backend}")
        _log({"t": time.strftime("%F %T"), "backend": backend, "model": model, "sec": round(time.time() - t0, 1), "ok": True})
        return out
    except Exception as e:
        _log({"t": time.strftime("%F %T"), "backend": backend, "model": model, "sec": round(time.time() - t0, 1), "ok": False, "err": str(e)[:300]})
        raise
