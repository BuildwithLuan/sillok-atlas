"""실록 분류(subjectClass)와 제목으로 앱 분류 10개 중 하나를 고른다."""
import re

CATS = ["재해", "군사", "사법", "보건", "경제", "행정", "천문", "외교", "생활", "기타"]

DISASTER = re.compile(r"지진|땅이 흔들|우박|홍수|수재|큰물|물이 넘|해일|가뭄|한재|기근|흉년|굶주|벼락|산사태|무너지|"
                      r"화재|불이 나|불이 붙|불타|서리가|황충|메뚜기|누리|폭풍|큰 바람|대풍|눈이 많이|폭설|역질|여역|전염|두창|"
                      r"기민|진휼|구휼")
HEALTH = re.compile(r"역질|여역|전염|두창|역병|돌림병|의원|약재|병을 치료")
INVASION = re.compile(r"왜적|왜구|왜선|적선|오랑캐|야인이 침|침입|노략|난리|반란|역적|전투|싸워|싸우")

PREFIX = [
    ("구휼", "재해"), ("과학-지학", "재해"),
    ("보건", "보건"), ("의약", "보건"),
    ("군사", "군사"), ("변란-민란", "군사"),
    ("외교", "외교"), ("무역", "외교"),
    ("과학-천기", "천문"), ("과학-역법", "천문"), ("과학", "천문"),
    ("사법", "사법"), ("변란", "사법"),
    ("재정", "경제"), ("농업", "경제"), ("상업", "경제"), ("공업", "경제"), ("광업", "경제"), ("수산업", "경제"),
    ("금융", "경제"), ("물가", "경제"), ("교통", "경제"), ("도량형", "경제"), ("호구", "경제"),
    ("행정", "행정"), ("인사", "행정"), ("정론", "행정"), ("향촌", "행정"),
    ("풍속", "생활"), ("의생활", "생활"), ("식생활", "생활"), ("주생활", "생활"), ("가족", "생활"), ("윤리", "생활"),
    ("신분", "생활"), ("사상", "생활"), ("교육", "생활"), ("예술", "생활"), ("어문학", "생활"), ("출판", "생활"),
    ("건설", "생활"),
]


def norm(subjects):
    out = []
    for s in subjects:
        for part in s.replace("【분류】", "").split(","):
            part = re.sub(r"\(.*?\)|\[.*?\]", "", part).strip()
            if part:
                out.append(part)
    return out


def category(subjects, title):
    subs = norm(subjects)
    t = title or ""
    if HEALTH.search(t):
        return "보건"
    if DISASTER.search(t):
        return "재해"
    if INVASION.search(t):
        return "군사"
    for pre, cat in PREFIX:
        if any(s == pre or s.startswith(pre + "-") for s in subs):
            return cat
    return "기타"


def tags(subjects):
    seen = []
    for s in norm(subjects):
        leaf = s.split("-")[-1]
        if leaf not in seen:
            seen.append(leaf)
    return seen[:4]
