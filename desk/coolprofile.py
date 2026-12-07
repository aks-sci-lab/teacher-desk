"""쿨메신저 버전별 창 번호 프로필 (0.6.106, 쿨메신저 중계기화 6장 '업데이트 대응').

쿨메신저에는 다른 프로그램이 쪽지를 보내게 하는 공개 기능이 없어 창을 대신 누릅니다(`coolsend.py`).
누를 단추는 '컨트롤 번호'(예: 보내기 3249)로 찾는데, 쿨메신저가 업데이트되면 이 번호가 바뀔 수 있습니다.
그래서 번호를 버전별 표로 두고, 누르기 전에 지금 창이 표와 같은 모양인지 확인합니다.

- 버전 알아내기(읽기만): 쿨메신저 실행 파일의 파일 버전 정보 → 없으면 설치 폴더 `UpdateList.ini` 의 첫 [버전] 줄.
- 표에 있는 버전(KNOWN)이면 그 번호를 그대로 씀. 5.75.80.2 는 학교 PC 에서 확인한 번호와 같음.
- 처음 보는 버전이면 가장 최근 번호로 시도하되(창 모양 점검은 그대로 함) **첫 보내기는 [보내기]를 누르기 직전에 멈추고**
  선생님이 PC 의 쪽지 창을 눈으로 확인하게 함 → 선생님이 `py tools\\cool_diag.py 확인` 을 실행하면
  `data/coolprofile_local.json`(업무 데스크 앱 폴더, 쿨메신저 폴더 아님)에 '확인한 버전'으로 적고 다음부터 자동.

지키는 것: 쿨메신저 설치 폴더·쪽지 파일(.udb)·레지스트리에는 **쓰지 않음**(읽기만). 이 파일이 쓰는 곳은
업무 데스크의 data 폴더 하나뿐이고, 그 경로가 쿨메신저 폴더 안이면 쓰지 않습니다.
번호·창 종류 이름은 설치 폴더 분석(2026-12-03, `docs/COOLMSG-ANALYSIS-5.75.80.2.md`)과 학교 PC 확인에서 온 것입니다.
"""

import json
import os
import re
import struct
from datetime import datetime
from pathlib import Path

EXE = "CoolMessenger.exe"
UPDATE_LIST = "UpdateList.ini"
FOLDER_NAMES = ("CoolMessenger Gentoo", "CoolMessenger")   # Program Files 아래 설치 폴더 이름 후보
LOCAL_NAME = "coolprofile_local.json"
BASELINE = "5.75.80.2"   # 학교 PC 에서 실제로 보내기를 확인한 버전 (2026-11-17~12-01)

# 버전별 컨트롤 번호. 'ids' 의 이름은 coolsend 가 부르는 이름, 'signature' 는 그 번호의 창 종류(클래스) 이름.
# 'extra' 는 아직 코드가 쓰지 않지만 중계기 기능(단체·첨부·답장)에 쓸 번호 (설치 폴더 분석으로 찾음, 학교 PC 확인 전).
KNOWN = {
    "5.75.80.2": {
        "date": "2026-08-20",
        "verified": True,
        "ids": {
            # 메인 창 (대화상자 206)
            "tree": 3013, "search": 1708, "manager_open": 3016,
            # 쪽지 쓰기 창 (대화상자 595)
            "send": 3249, "close": 1440, "title": 4362, "to_self": 1661, "chip_delete": 8010,
            # 메시지관리함 (대화상자 215)
            "list": 3195, "inbox": 4337, "save_all": 3320,
        },
        "extra": {
            "attach": 1449,          # 쓰기 창 [파일첨부]
            "reserve": 1660,         # 쓰기 창 예약전송 고르기 (날짜 칸 1711)
            "reserve_date": 1711,
            "capture": 3256, "emoticon": 1845, "chat": 4299, "phrases": 4365,
            "recv_folder_open": 3019,   # 메인 창 [받은 파일 폴더 열기]
            "reply": 3314, "reply_all": 1655, "forward": 3261,   # 메시지관리함 회신·전체 회신·전달
            "sent_box": 4338,        # 메시지관리함 [보낸메시지] (학교 PC 2026-12-07 확인: 누르면 보낸 목록, 4337 로 받은 목록)
            "file_list": 1533,       # 메시지관리함 첨부 목록 (SysListView32, 평소 숨김)
        },
        "body_class": "Chrome_RenderWidgetHostHWND",   # 크롬 에디터일 때 본문 칸 (나모 에디터면 'Internet Explorer_Server')
        "signature": {
            "main": {"tree": "SysTreeView32", "search": "Edit", "manager_open": "Button"},
            "compose": {"send": "Button", "close": "Button", "title": "Edit"},
            "manager": {"list": "SysListView32", "inbox": "Button", "save_all": "Button"},
        },
    },
}
PARTS = {"main": "메인 창", "compose": "쪽지 쓰기 창", "manager": "메시지관리함"}


def parse_version(text):
    """'5.75.80.2' → (5, 75, 80, 2). 'x, y, z, w' 모양도 받음. 아니면 None."""
    nums = re.findall(r"\d+", text or "")
    if len(nums) != 4:
        return None
    return tuple(int(n) for n in nums)


def version_text(v):
    return ".".join(str(n) for n in v) if v else ""


def latest_known():
    return max(KNOWN, key=parse_version)


# ---- 버전 읽기 (읽기만) ----
def pe_version(path):
    """윈도우 실행 파일의 '파일 버전'(VS_FIXEDFILEINFO) 을 표준 라이브러리로 읽음. 못 읽으면 ''.
    파일 머리말과 리소스 부분만 읽고 아무것도 쓰지 않음."""
    try:
        with open(path, "rb") as f:
            return _pe_version(f)
    except (OSError, ValueError, struct.error):
        return ""


def _pe_version(f):
    def at(off, n):
        f.seek(off)
        b = f.read(n)
        if len(b) != n:
            raise ValueError("짧음")
        return b

    if at(0, 2) != b"MZ":
        return ""
    pe = struct.unpack("<I", at(0x3C, 4))[0]
    if at(pe, 4) != b"PE\0\0":
        return ""
    n_sec, opt_size = struct.unpack("<H12xH", at(pe + 6, 16))
    opt = pe + 24
    magic = struct.unpack("<H", at(opt, 2))[0]
    dd = opt + (96 if magic == 0x10B else 112)   # 32비트 / 64비트 선택 머리말에서 데이터 목록 위치
    res_rva, res_size = struct.unpack("<II", at(dd + 2 * 8, 8))   # 2번 = 리소스
    if not res_rva:
        return ""
    secs = []
    for i in range(n_sec):
        _, vsize, vaddr, rsize, raw = struct.unpack("<8sIIII", at(opt + opt_size + 40 * i, 24))
        secs.append((vaddr, max(vsize, rsize), raw))

    def off_of(rva):
        for vaddr, size, raw in secs:
            if vaddr <= rva < vaddr + size:
                return raw + rva - vaddr
        raise ValueError("주소 밖")

    base = off_of(res_rva)

    def entries(dir_off):
        named, ids = struct.unpack("<HH", at(dir_off + 12, 4))
        for i in range(named + ids):
            name, target = struct.unpack("<II", at(dir_off + 16 + 8 * i, 8))
            yield name, target

    for name, target in entries(base):
        if name != 16 or not target & 0x80000000:   # RT_VERSION
            continue
        d1 = base + (target & 0x7FFFFFFF)
        for _, t2 in entries(d1):
            d2 = base + (t2 & 0x7FFFFFFF) if t2 & 0x80000000 else None
            leaves = list(entries(d2)) if d2 is not None else [(0, t2)]
            for _, t3 in leaves:
                data_rva, size = struct.unpack("<II", at(base + (t3 & 0x7FFFFFFF), 8))
                blob = at(off_of(data_rva), min(size, 4096))
                i = blob.find(b"\xbd\x04\xef\xfe")
                if i < 0:
                    continue
                ms, ls = struct.unpack("<II", blob[i + 8:i + 16])
                return version_text((ms >> 16, ms & 0xFFFF, ls >> 16, ls & 0xFFFF))
    return ""


def updatelist_version(folder):
    """설치 폴더 UpdateList.ini 의 첫 [버전] (설치된 버전의 변경 안내가 맨 위에 옴). 못 읽으면 ''."""
    try:
        with open(Path(folder) / UPDATE_LIST, "rb") as f:
            head = f.read(4096)
    except OSError:
        return ""
    m = re.search(rb"^\s*\[(\d+\.\d+\.\d+\.\d+)\]", head, re.M)
    return m.group(1).decode() if m else ""


def install_dirs(running=None):
    """쿨메신저 설치 폴더 후보 (실제로 CoolMessenger.exe 가 있는 것만, 중복 없이).
    running: 켜져 있는 쿨메신저 실행 파일 경로들 (coolsend 가 창에서 찾아 줌) — 가장 먼저 봄."""
    cands = [Path(p).parent for p in (running or []) if p]
    for env in ("PROGRAMFILES(X86)", "PROGRAMFILES"):
        root = os.environ.get(env)
        if root:
            cands += [Path(root) / name for name in FOLDER_NAMES]
    out = []
    for c in cands:
        try:
            if (c / EXE).is_file() and c not in out:
                out.append(c)
        except OSError:
            pass
    return out


def detect(folders):
    """{'version', 'source', 'folder'} — 실행 파일 버전 정보가 먼저, 없으면 UpdateList.ini. 못 찾으면 version ''."""
    for folder in folders:
        v = pe_version(Path(folder) / EXE)
        if v:
            return {"version": v, "source": "exe", "folder": str(folder)}
        v = updatelist_version(folder)
        if v:
            return {"version": v, "source": "UpdateList.ini", "folder": str(folder)}
    return {"version": "", "source": "", "folder": str(folders[0]) if folders else ""}


# ---- 선생님 PC 에서 확인한 버전 (data/coolprofile_local.json) ----
def default_local_path():
    from .config import APP_DIR
    return APP_DIR / "data" / LOCAL_NAME


def load_local(path=None):
    path = Path(path or default_local_path())
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data.get("versions", {}) if isinstance(data, dict) and isinstance(data.get("versions"), dict) else {}


def _is_cool_path(path):
    """쿨메신저 설치 폴더·쪽지 폴더 안이면 True (그런 곳에는 절대 쓰지 않음)."""
    p = str(Path(path).resolve()).lower().replace("/", "\\")
    return "coolmessenger" in p or p.endswith(".udb")


def save_confirmed(version, ids, path=None, now=None):
    """선생님이 확인한 버전을 업무 데스크 data 폴더에 적음. 적은 파일 경로."""
    if not parse_version(version):
        raise ValueError("버전 모양이 아닙니다: " + str(version))
    path = Path(path or default_local_path())
    if _is_cool_path(path):
        raise ValueError("쿨메신저 폴더에는 쓰지 않습니다.")
    versions = load_local(path)
    versions[version] = {"ids": {k: int(v) for k, v in ids.items()},
                         "confirmed_at": (now or datetime.now()).strftime("%Y-%m-%d %H:%M")}
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps({"versions": versions}, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, path)
    return path


# ---- 프로필 ----
class Profile:
    """한 버전의 번호 묶음. status: known(표에 있고 학교 PC 확인) · unverified(표에 있지만 설치 폴더 분석만 함) ·
    local(이 PC 에서 선생님이 확인함) · unread(버전을 못 읽음) · unknown(처음 보는 버전)."""

    def __init__(self, version, status, base):
        spec = KNOWN[base]
        self.version, self.status, self.base = version, status, base
        self.ids = dict(spec["ids"])
        self.extra = dict(spec.get("extra", {}))
        self.signature = {part: dict(v) for part, v in spec["signature"].items()}
        self.body_class = spec["body_class"]

    @property
    def needs_confirm(self):
        """처음 보는 버전: 첫 보내기는 [보내기] 직전에 멈추고 선생님 확인을 받음."""
        return self.status in ("unknown", "unverified")

    def describe(self):
        v = self.version or "알 수 없음"
        return {"known": f"쿨메신저 {v} (확인된 버전)", "unverified": f"쿨메신저 {v} (번호 표는 있지만 아직 PC 에서 확인 전)",
                "local": f"쿨메신저 {v} (이 PC 에서 선생님이 확인한 버전)",
                "unread": "쿨메신저 버전을 읽지 못함 (창 모양 점검만 함)",
                "unknown": f"쿨메신저 {v} (처음 보는 버전, {self.base} 번호로 시도)"}[self.status]


def profile_for(version, local=None):
    """버전 글자 → Profile. 표에 없으면 가장 최근 번호를 쓰되 status 'unknown'."""
    local = local or {}
    if version in KNOWN and KNOWN[version].get("verified"):
        return Profile(version, "known", version)
    base = version if version in KNOWN else latest_known()
    if not version:
        return Profile("", "unread", base)
    if version in local:
        p = Profile(version, "local", base)
        ids = local[version].get("ids") if isinstance(local[version], dict) else None
        if isinstance(ids, dict):
            p.ids.update({k: int(v) for k, v in ids.items() if k in p.ids and str(v).isdigit()})
        return p
    return Profile(version, "unverified" if version in KNOWN else "unknown", base)


def check(profile, part, lookup):
    """창 하나(part: main·compose·manager)가 프로필과 같은 모양인지 — 누르지 않고 읽기만.
    lookup(번호) → 그 번호 컨트롤의 창 종류 이름(없으면 None). 다른 점을 쉬운 말 목록으로 돌려줌 (빈 목록 = 통과)."""
    problems = []
    for role, want in profile.signature.get(part, {}).items():
        cid = profile.ids.get(role, profile.extra.get(role))
        got = lookup(cid)
        if got is None:
            problems.append(f"{PARTS.get(part, part)}에 {role}({cid}) 칸이 없음")
        elif got != want:
            problems.append(f"{PARTS.get(part, part)}의 {role}({cid}) 종류가 {want} 가 아니라 {got}")
    return problems


def signature(controls):
    """[(번호, 종류, 보임)] → 진단 파일에 넣을 모양 (번호·종류·보임만, 글자는 넣지 않음)."""
    seen, out = set(), []
    for cid, cls, vis in controls:
        if not isinstance(cid, int) or not 0 < cid < 65536 or (cid, cls) in seen:
            continue
        seen.add((cid, cls))
        out.append([cid, str(cls), bool(vis)])
    return sorted(out)


def guess_part(profile, lookup):
    """창이 메인·쓰기·관리함 중 무엇인지 번호로 짐작 (진단용). 모르면 'other'."""
    ids = profile.ids
    if lookup(ids["send"]):
        return "compose"
    if lookup(ids["list"]) == "SysListView32":
        return "manager"
    if lookup(ids["tree"]) == "SysTreeView32":
        return "main"
    return "other"
