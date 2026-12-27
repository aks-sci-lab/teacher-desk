"""엑셀에서 복사해 붙여넣은 학급 명단 읽기 (server.py 에서 나눔, 2026-12-28)."""
import re

P_PHONE = re.compile(r"0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}")
# 명단 붙여넣기에서 찾는 전화번호: 010-…, 01012345678, +82 10-… (앞뒤가 숫자면 아님)
P_ROSTER_PHONE = re.compile(r"(?<![\d+])(?:\+\s?82[-. ]?\(?0?\)?|0)\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)")
P_ROSTER_NO = re.compile(r"(\d{1,3})[번.)]?")                       # '5'·'5번'·'5.'
P_ROSTER_TOTAL = re.compile(r"(?:합|소|총|누)?계|총|총원|인원|학생\s*수|평균|(?:총|합계|계)?\s*:?\s*\d+\s*명")   # 엑셀 맨 아래 합계 줄은 학생이 아님
P_ROSTER_HEAD = re.compile(r"이름|성명|학생명|학생\s*이름")
P_ROSTER_SIDE = re.compile(r"\d*\s*(?:학년|반)|남|여|남자|여자|성별|학번|학적|번호|이름|성명|학생명|연번|순번|비고")   # 이름이 아닌 칸


def clean_phone(value):
    """전화번호 한 개를 010-1234-5678 꼴로 ('+82 10-…' 은 010 으로). 아니면 None."""
    text = str(value or "").strip()
    if not P_ROSTER_PHONE.fullmatch(text):
        return None
    digits = re.sub(r"\D", "", text)
    if text.startswith("+"):
        digits = "0" + digits[2:].lstrip("0")
    if not P_PHONE.fullmatch(digits):
        return None
    return f"{digits[:3]}-{digits[3:-4]}-{digits[-4:]}" if len(digits) >= 10 else None


def parse_roster(text):
    """엑셀에서 복사한 '번호  이름  학부모 연락처(  연락처 2)' 줄들
    → [{number, name, parent_phone, parent_phone2, warning?}]. 번호가 없으면 순서대로.
    '학년·반·번호·이름·성별' 표는 머리줄의 자리로, 머리줄이 없으면 이름 바로 앞 숫자를 번호로 (12-28).
    한 칸에 번호가 둘이면('010-… / 010-…', 쉼표·슬래시·공백) 1·2칸에 나눔.
    번호처럼 보이는데 못 읽은 것이 있거나 셋 이상이면 조용히 버리지 않고 warning 에 적음."""
    rows, auto, spot = [], 0, None                    # spot: 머리줄에서 본 (번호 칸, 이름 칸)
    for line in text.splitlines():
        whole = [c.strip() for c in line.split("\t")]
        named = next((i for i, c in enumerate(whole) if P_ROSTER_HEAD.fullmatch(c)), None)
        if named is not None and "번호" in whole:
            spot = (whole.index("번호"), named)
            continue
        phones = [clean_phone(m.group()) for m in P_ROSTER_PHONE.finditer(line)]
        phones = [p for p in phones if p]
        rest = P_ROSTER_PHONE.sub("\t", line)          # 연락처를 빼고 번호·이름을 찾음
        cells = [c.strip() for c in re.split(r"[\t,/;]+|\s{2,}", rest.strip()) if c.strip()]
        if len(cells) == 1 and " " in cells[0]:
            cells = cells[0].split()
        if not cells:
            continue
        name = next((c for c in cells if re.search(r"[가-힣A-Za-z]", c) and not P_ROSTER_NO.fullmatch(c)
                     and not P_ROSTER_SIDE.fullmatch(c) and not re.search(r"연락처|전화|학부모|보호자", c)), None)
        nums = [(i, m) for i, m in enumerate(P_ROSTER_NO.fullmatch(c) for c in cells) if m]
        if spot and len(whole) > max(spot) and re.search(r"[가-힣A-Za-z]", whole[spot[1]]):
            name, nums = whole[spot[1]], [(0, m) for m in [P_ROSTER_NO.fullmatch(whole[spot[0]])] if m]
        before = [m for i, m in nums if name in cells and i < cells.index(name)]
        found = before[-1] if before else nums[0][1] if nums else None
        number = int(found[1]) if found else None
        if not name or P_ROSTER_TOTAL.fullmatch(name):
            continue
        auto += 1
        warnings = []
        leftover = [c for c in cells if c != name and (len(re.sub(r"\D", "", c)) >= 6 or "+82" in c)]
        if leftover:
            warnings.append(f"연락처로 읽지 못한 칸: {' '.join(leftover)[:40]}")
        if len(phones) > 2:
            warnings.append(f"연락처가 {len(phones)}개라 앞의 둘만 넣었습니다")
        row = {"number": number if number is not None else auto, "name": name[:20],
               "parent_phone": phones[0] if phones else None,
               "parent_phone2": phones[1] if len(phones) > 1 else None}
        if warnings:
            row["warning"] = " · ".join(warnings)
        rows.append(row)
    return rows
