"""시험용 가짜 차시 슬라이드 원고 (직접 지은 내용, 교과서 글 없음). 원고 묶음(ZIP)은 fake_bundle()."""
import base64
import copy
import io
import json
import zipfile

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")

SVG = """<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
<style>.ax{stroke:#4A5568;stroke-width:3} text{font-family:'Noto Sans KR';font-size:24px;fill:#14213D}</style>
<defs><marker id="a" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#B5651D"/></marker></defs>
<line class="ax" x1="40" y1="300" x2="600" y2="300"/><line class="ax" x1="40" y1="300" x2="40" y2="40"/>
<path d="M40,300 L560,80" stroke="#2B6CB0" stroke-width="5" fill="none" marker-end="url(#a)"/>
<text x="470" y="340">늘어난 길이</text><text x="54" y="58">힘</text></svg>"""

DECK = {
    "v": 1, "title": "가짜 용수철 수업", "rules": ["common", "formula"],
    "source": {"book": 1, "pages": [3, 4]},
    "symbols": [{"tex": "k", "mean": "용수철 상수", "unit": "N/m", "page": 3}],
    "skip": [{"page": 99, "no": "비밀후보7"}],
    "slides": [
        {"id": "s01", "kind": "cover", "eye": "가짜 단원 Ⅰ", "title": "용수철은 왜 되돌아올까", "cols": [], "note": "표지 메모비밀"},
        {"id": "s02", "kind": "ask", "eye": "생각 열기", "title": "볼펜 속 용수철", "note": "먼저 들어 본다. 답은 $F=kx$ 에서",
         "cols": [[{"id": "q1", "t": "card", "head": "질문", "text": "두 배로 누르면 힘도 두 배가 될까?", "step": 0}]]},
        {"id": "s03", "kind": "goal", "eye": "학습 목표", "title": "오늘 할 일", "note": "",
         "cols": [[{"id": "g1", "t": "card", "head": "목표 하나", "text": "늘어난 길이 $x$ 와 힘 $F$ 의 관계를 말한다.", "step": 0},
                   {"id": "g2", "t": "card", "head": "목표 둘", "text": "용수철에 저장된 에너지를 구한다.", "step": 1}],
                  [{"id": "g3", "t": "list", "items": ["힘과 길이 재기", "그래프로 나타내기", "넓이로 에너지 구하기"], "step": 2}]]},
        {"id": "s04", "kind": "explain", "eye": "힘과 길이", "title": "늘어난 만큼 당긴다", "note": "그래프는 직선이다.",
         "cols": [[{"id": "f1", "t": "fig", "src": "img:그래프.svg", "alt": "직선 그래프", "say": "늘어난 길이와 힘은 직선 관계", "step": 0}],
                  [{"id": "e1", "t": "text", "text": "용수철이 $x$ 만큼 늘어나면 되돌리려는 힘이 생긴다.", "step": 0},
                   {"id": "e2", "t": "eq", "tex": "\\vec F=-k\\vec x", "no": "(1-1)", "page": 3, "step": 1, "bubble": {"text": "늘어난 쪽과 반대 방향"}},
                   {"id": "e3", "t": "text", "text": "너무 많이 늘이면 이 관계가 깨진다.", "step": 2, "extra": True}]]},
        {"id": "s05", "kind": "derive", "eye": "에너지", "title": "저장된 에너지 구하기", "note": "한 줄씩 누른다.",
         "cols": [[{"id": "d1", "t": "label", "text": "힘을 조금씩 더한다", "step": 0},
                   {"id": "d2", "t": "eq", "tex": "U=\\int_0^x kx'\\,dx'", "step": 0},
                   {"id": "d3", "t": "label", "text": "$k$ 는 상수라 밖으로 나온다", "step": 1},
                   {"id": "d4", "t": "eq", "tex": "=k\\int_0^x x'\\,dx'", "step": 1},
                   {"id": "d5", "t": "label", "text": "적분한다", "step": 2},
                   {"id": "d6", "t": "eq", "tex": "=\\frac{1}{2}kx^2", "no": "(1-2)", "page": 4, "step": 2, "hl": True}],
                  [{"id": "d7", "t": "text", "text": "조건: 천천히 늘여서 빠르기가 생기지 않게 한다.", "step": 0},
                   {"id": "d8", "t": "card", "head": "뜻", "text": "그래프 아래 삼각형의 넓이와 같다.", "step": 3}]]},
        {"id": "s06", "kind": "example", "eye": "예제", "title": "얼마나 저장될까", "note": "단위를 맞춘다.",
         "cols": [[{"id": "x1", "t": "text", "text": "$k=200\\ \\text{N/m}$ 인 용수철을 $0.10\\ \\text{m}$ 늘였다. 저장된 에너지를 구한다.", "step": 0},
                   {"id": "x2", "t": "eq", "tex": "U=\\frac{1}{2}(200)(0.10)^2", "step": 1},
                   {"id": "x3", "t": "eq", "tex": "=1.0\\ \\text{J}", "step": 2, "answer": True, "calc": "계산비밀0.5*200*0.1^2", "unit": "J"}],
                  [{"id": "x4", "t": "fig", "page": 4, "ref": "그림 1-2", "say": "손으로 당긴 용수철", "step": 0}]]},
        {"id": "s07", "kind": "summary", "eye": "정리", "title": "세 용수철 견주기", "note": "",
         "cols": [[{"id": "t1", "t": "table", "head": ["용수철", "상수 $k$", "$0.10\\ \\text{m}$ 늘일 때 힘"],
                    "rows": [["볼펜", "$200\\ \\text{N/m}$", "$20\\ \\text{N}$"], ["저울", "$500\\ \\text{N/m}$", "$50\\ \\text{N}$"],
                             ["자전거", "$2000\\ \\text{N/m}$", "$200\\ \\text{N}$"]], "step": 0},
                   {"id": "t2", "t": "text", "text": "상수가 클수록 단단하다.", "step": 1}]]},
        {"id": "s08", "kind": "check", "eye": "개념 확인", "title": "맞으면 ○, 틀리면 ×", "note": "차례로 ○, ×.",
         "cols": [[{"id": "c1", "t": "text", "text": "1. 힘의 방향은 늘어난 쪽과 반대이다.", "step": 0}, {"id": "c2", "t": "text", "text": "○", "step": 1}],
                  [{"id": "c3", "t": "text", "text": "2. 두 배 늘이면 에너지도 두 배이다.", "step": 0}, {"id": "c4", "t": "text", "text": "× (네 배)", "step": 2}],
                  [{"id": "c5", "t": "text", "text": "3. 상수가 크면 잘 늘어난다.", "step": 0}, {"id": "c6", "t": "text", "text": "×", "step": 3}]]},
        {"id": "s09", "kind": "explain", "eye": "일부러 넘치게", "title": "넘치는 장", "note": "재기 시험용",
         "cols": [[{"id": f"o{n}", "t": "card", "head": f"상자 {n}", "text": "화면 아래로 넘치는지 보려고 일부러 많이 넣은 상자이다.", "step": n} for n in range(6)],
                  [{"id": "w1", "t": "eq", "tex": "a+b+c+d+e+f+g+h+i+j+k+l+m+n+o+p+q+r+s+t+u+v+w+x+y+z=A+B+C+D", "step": 0},
                   {"id": "w2", "t": "eq", "tex": "\\undefinedcmd{x}", "step": 0}]]},
    ],
}


def fake_deck(**top):
    return {**copy.deepcopy(DECK), **top}


def fake_bundle(deck=None, files=None, name="원고.json"):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr(name, json.dumps(deck or fake_deck(), ensure_ascii=False))
        for path, raw in ({"img/그래프.svg": SVG} if files is None else files).items():
            z.writestr(path, raw)
    return buf.getvalue()
