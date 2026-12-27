"""쪽지 글의 첨부 이름 줄 나누기 (coolmsg.py·collect.py 가 같이 씀, 12-28 점검 M6)."""
import re

P_EXT = re.compile(r"\.(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{1,5}$")


def split_names(s):
    """'가.hwp, 나, 최종.xlsx' → ['가.hwp', '나, 최종.xlsx']. 확장자 뒤의 쉼표에서만 나눔: 이름 안에 쉼표가 든 파일이 여러 개로 쪼개지지 않게."""
    out, cur = [], ""
    for part in (s or "").split(", "):
        cur = f"{cur}, {part}" if cur else part
        if P_EXT.search(cur.strip()):
            out.append(cur.strip())
            cur = ""
    if cur.strip():
        out.append(cur.strip())
    return out
