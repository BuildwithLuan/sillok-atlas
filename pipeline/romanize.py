"""한글 → 국어의 로마자 표기법(자모 단순 치환, 주소용 ID 생성 전용)."""
CHO = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"]
JUNG = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu",
        "eu", "ui", "i"]
JONG = ["", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "l", "l", "l", "p", "l", "m", "p", "p", "t", "t",
        "ng", "t", "t", "k", "t", "p", "t"]


def romanize(s):
    out = []
    prev = None  # 앞 음절의 받침
    for ch in s:
        code = ord(ch) - 0xAC00
        if not 0 <= code < 11172:
            out.append(ch)
            prev = None
            continue
        cho, jung, jong = code // 588, (code % 588) // 28, code % 28
        c = CHO[cho]
        if cho == 5 and prev is not None:  # 초성 ㄹ
            if prev in ("l", "n"):
                c = "l"
                if prev == "n":
                    out[-1] = out[-1][:-1] + "l"
            elif prev:
                c = "n"
        out.append(c + JUNG[jung] + JONG[jong])
        prev = JONG[jong]
    return "".join(out)
