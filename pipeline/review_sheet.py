"""사용자 확인용 검토지: 검수 표본에서 50건을 골라 HTML 한 장으로 만든다.

  python pipeline/review_sheet.py [-n 50] → docs/review/review-50.html
결과는 브라우저 안에만 저장되고, 「결과 복사」로 JSON을 클립보드에 옮긴다.
"""
import argparse
import html
import json
import os
import random

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SAMPLE = os.path.join(ROOT, "data/interim/eval_sample.jsonl")
OUT = os.path.join(ROOT, "docs/review/review-50.html")

PAGE = """<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>실록지도 검토 50건</title>
<style>body{{font:15px/1.6 'Noto Serif KR',serif;background:#f3ead2;color:#3a3326;margin:0}}main{{max-width:760px;margin:0 auto;padding:16px}}
li{{border-top:1px solid #cdbf98;padding:10px 0;list-style:none}}ol{{padding:0}}.m{{font-size:13px;color:#6a604a}}.p{{color:#a8432f;font-weight:bold}}
label{{margin-right:12px}}button{{padding:6px 14px;border:1px solid #a8432f;border-radius:14px;background:#fff8e6}}#n{{margin-left:8px}}</style></head>
<body><main><h1>검토 {n}건</h1><p>지도가 표시한 고을에서 그 일이 있었는지 고릅니다.</p>
<button id="copy">결과 복사</button><span id="n"></span><ol>{items}</ol></main>
<script>
const K='sillok-review';const s=JSON.parse(localStorage.getItem(K)||'{{}}');
const upd=()=>{{document.getElementById('n').textContent=Object.keys(s).length+' / {n}'}};
document.querySelectorAll('input').forEach(i=>{{if(s[i.name]===i.value)i.checked=true;
i.onchange=()=>{{s[i.name]=i.value;localStorage.setItem(K,JSON.stringify(s));upd()}}}});
document.getElementById('copy').onclick=()=>navigator.clipboard.writeText(JSON.stringify(s));upd();
</script></body></html>"""


def main(n, seed):
    rows = [json.loads(x) for x in open(SAMPLE, encoding="utf-8")]
    random.Random(seed).shuffle(rows)
    items = []
    for i, r in enumerate(rows[:n], 1):
        key = html.escape(r["key"])
        url = "https://sillok.history.go.kr/id/k" + r["id"][1:]
        opts = "".join(f'<label><input type="radio" name="{key}" value="{v}">{t}</label>'
                       for v, t in (("ok", "맞음"), ("wrong", "틀림"), ("unsure", "모름")))
        items.append(f'<li><div class="m">{i}. {html.escape(r["id"])} · 원문 지명 {html.escape(r["place_text"])}</div>'
                     f'<div><b>{html.escape(r["title"])}</b></div>'
                     f'<div>지도 표시: <span class="p">{html.escape(r["place"])}</span></div>'
                     f'<div><a href="{url}" target="_blank" rel="noopener">국역 보기</a></div><div>{opts}</div></li>')
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    open(OUT, "w", encoding="utf-8").write(PAGE.format(n=len(items), items="".join(items)))
    print(OUT)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("-n", type=int, default=50)
    ap.add_argument("--seed", type=int, default=50)
    a = ap.parse_args()
    main(a.n, a.seed)
