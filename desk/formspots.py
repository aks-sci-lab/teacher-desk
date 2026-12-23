"""워드·hwpx 서식에서 채울 자리 찾기 (formfill.ZipForm 이 씀, 2026-12-24 2차 점검 B6).

예전에는 '이름 칸 옆 빈칸'만 이름으로 찾아, 표마다 있는 '1.'·'2.' 옆에 같은 글이 모두 들어가고 셋째 칸은 채울 수 없었음.
- 머리 줄(안건 | 협의 내용 | 결정 사항)이 있는 표: 칸마다 따로 '1. · 협의 내용', '1. · 결정 사항'. 번호만 든 칸도 자리('1. · 안건' → '1. 글').
- 그 밖(일시 | 빈칸): 전처럼 이름으로. 같은 이름이 또 있으면(신청서·확인서 두 장짜리) 같은 글을 넣음. 번호는 이름으로 보지 않고 자리마다 따로.
- 표 밖의 '작성자:' 처럼 콜론으로 끝나는 짧은 줄도 자리.
"""

import re

NUMBER = re.compile(r"\s*(?:\(?\d{1,2}[.)]|[가-하][.)]|[①-⑮]|\d{1,2})\s*$")
LINE = re.compile(r"\s*([^\s:：|][^:：|]{0,11}?)\s*[:：]\s*$")


class Spot:
    __slots__ = ("label", "kind", "cells", "lead")

    def __init__(self, label, kind, cells, lead=""):
        self.label, self.kind, self.cells, self.lead = label, kind, cells, lead   # cells: [(part, 칸 또는 문단)], lead: 앞에 남길 글


def _merged_below(tc):
    """워드의 세로로 합친 칸 가운데 아래쪽 껍데기 칸 (화면에 안 보임)."""
    return any(m.attrs.get("w:val", "continue") != "restart" for pr in tc.children if pr.tag == "tcPr" for m in pr.children if m.tag == "vMerge")


def _span(tc):
    for pr in tc.children:
        for x in ([pr] if pr.tag == "cellSpan" else pr.children if pr.tag == "tcPr" else []):
            v = x.attrs.get("colSpan") or (x.attrs.get("w:val") if x.tag == "gridSpan" else None)
            if v and v.isdigit():
                return int(v)
    return 1


def _column(tc, at):
    for x in tc.children:
        if x.tag == "cellAddr" and x.attrs.get("colAddr", "").isdigit():
            return int(x.attrs["colAddr"])
    return at


def _heads(rows, max_label):
    """머리 줄 {열: 이름}. 첫 줄이 짧은 이름으로 꽉 차고, 칸이 셋 이상이거나 첫 열이 번호인 표만."""
    if len(rows) < 2:
        return None
    first = rows[0]
    if len(first) < 2 or any(not t or len(re.sub(r"\s", "", t)) > max_label or NUMBER.match(t) for _, _, t in first):
        return None
    if len(first) == 2 and not any(r and NUMBER.match(r[0][2]) for r in rows[1:]):
        return None
    if max(len(r) for r in rows[1:]) > len(first):   # 큰 칸으로 묶인 머리 (이름이 열과 안 맞음)
        return None
    return {col: re.sub(r"\s+", " ", t) for col, _, t in first}


def find(form, label_key, max_label):
    """→ [Spot…] 문서에 나오는 차례대로."""
    out, by_name, used = [], {}, {}

    def add(label, kind, part, node, lead=""):
        n = used[label] = used.get(label, 0) + 1
        out.append(Spot(f"{label} ({n}번째)" if n > 1 else label, kind, [(part, node)], lead))

    for part, (_, root, _) in form.parts.items():
        for tbl in root.iter("tbl"):
            rows = []
            for tr in (c for c in tbl.children if c.tag == "tr"):
                at, row = 0, []
                for tc in (c for c in tr.children if c.tag == "tc"):
                    if not _merged_below(tc):
                        row.append((_column(tc, at), tc, form.cell_text(tc)))
                    at += _span(tc)
                rows.append(row)
            heads = _heads(rows, max_label)
            for r, row in enumerate(rows):
                for i, (col, tc, text) in enumerate(row):
                    if any(True for _ in tc.iter("tbl")):
                        continue
                    left = row[i - 1][2] if i else ""
                    if heads and r:
                        name = row[0][2]
                        if i == 0 and NUMBER.match(text) and col in heads:
                            add(f"{text} · {heads[col]}", "cell", part, tc, f"{text} ")
                        elif i and not text and name and len(label_key(name)) <= max_label and col in heads:
                            add(f"{' '.join(name.split())} · {heads[col]}", "cell", part, tc)
                        continue
                    if text or not 0 < len(label_key(left)) <= max_label:
                        continue
                    if NUMBER.match(left):
                        add(left, "cell", part, tc)
                        continue
                    key = label_key(left)
                    if key in by_name:
                        by_name[key].cells.append((part, tc))
                    else:
                        by_name[key] = Spot(left.strip(), "cell", [(part, tc)])
                        out.append(by_name[key])
        inside = {id(p) for t in root.iter("tbl") for p in t.iter("p")}
        for p in root.iter("p"):
            if id(p) in inside or any(True for _ in p.iter("tbl")):
                continue
            m = LINE.match(form.para_text(p))
            if m and "{{" not in m.group(0):
                add(m.group(1), "line", part, p, f"{m.group(0).rstrip()} ")
    return out
