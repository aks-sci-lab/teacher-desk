"""쿨메신저 실행 파일(CoolMessenger.exe)을 읽기만 해서 버전·대화상자·툴팁 번호를 뽑는 도구.

스크래치 폴더의 가상환경에서만 씀 (pefile·capstone 필요, 업무 데스크 앱에는 넣지 않음).
결과에는 번호·창 종류·보임만 담고, 쿨메신저 원문을 저장소에 넣지 않는다.

    python -I cool_pe.py ver      <exe>
    python -I cool_pe.py dialogs  <exe> <out.json>          # 대화상자 + 문자열 표 (스크래치에만 저장)
    python -I cool_pe.py compare  <out.json> <repo 폴더>     # desk/coolprofile.py 최신 KNOWN 과 비교
    python -I cool_pe.py fixture  <out.json> <버전>           # tests/fixtures/cool_ui_<버전>.json 모양 (번호·종류·보임만)
    python -I cool_pe.py tips     <exe> <out.json> [함수주소,…]  # 단추 번호 ↔ 툴팁 글 (짝 찾기)
"""
import json
import re
import struct
import sys

import pefile

ORD = {0x80: "Button", 0x81: "Edit", 0x82: "Static", 0x83: "ListBox", 0x84: "ScrollBar", 0x85: "ComboBox"}
# 5.75.80.2 에서 확인한 대화상자 번호 (클래스 이름은 실행 코드의 로그 글로 짝지음)
PARTS = {"main": 206, "compose": 595, "manager": 215, "public": 226}


def ver(path):
    pe = pefile.PE(path, fast_load=False)
    f = pe.VS_FIXEDFILEINFO[0]
    v = (f.FileVersionMS >> 16, f.FileVersionMS & 0xFFFF, f.FileVersionLS >> 16, f.FileVersionLS & 0xFFFF)
    print("파일 버전", ".".join(map(str, v)), "machine", hex(pe.FILE_HEADER.Machine))
    for s in pe.sections:
        print("구역", s.Name.rstrip(b"\0").decode(), s.SizeOfRawData)


def _sz(b, o):
    w = struct.unpack_from("<H", b, o)[0]
    if w == 0:
        return "", o + 2
    if w == 0xFFFF:
        return "#%d" % struct.unpack_from("<H", b, o + 2)[0], o + 4
    e = o
    while struct.unpack_from("<H", b, e)[0]:
        e += 2
    return b[o:e].decode("utf-16-le", "replace"), e + 2


def _dialog(b):
    ex = struct.unpack_from("<HH", b, 0) == (1, 0xFFFF)
    if ex:
        style, n = struct.unpack_from("<I", b, 12)[0], struct.unpack_from("<H", b, 16)[0]
        o = 26
    else:
        style, _, n = struct.unpack_from("<IIH", b, 0)
        o = 18
    for _ in range(3):  # 메뉴·클래스·제목
        _, o = _sz(b, o)
    if style & 0x40:  # DS_SETFONT
        o += 6 if ex else 2
        _, o = _sz(b, o)
    items = []
    for _ in range(n):
        o = (o + 3) & ~3
        if ex:
            _, _, ist, _, _, _, _, iid = struct.unpack_from("<IIIhhhhI", b, o)
            o += 24
        else:
            ist, _, _, _, _, _, iid = struct.unpack_from("<IIhhhhH", b, o)
            o += 18
        cls, o = _sz(b, o)
        if cls.startswith("#"):
            cls = ORD.get(int(cls[1:]), cls)
        txt, o = _sz(b, o)
        o += 2 + struct.unpack_from("<H", b, o)[0]
        items.append({"id": -1 if iid in (0xFFFF, 0xFFFFFFFF) else iid, "class": cls, "text": txt,
                      "visible": bool(ist & 0x10000000)})
    return items


def dialogs(path, out):
    pe = pefile.PE(path)
    res = {"dialogs": {}, "strings": {}}
    for t in pe.DIRECTORY_ENTRY_RESOURCE.entries:
        for e in t.directory.entries:
            for leaf in e.directory.entries:
                d = leaf.data.struct
                b = pe.get_data(d.OffsetToData, d.Size)
                if t.id == pefile.RESOURCE_TYPE["RT_DIALOG"] and e.id is not None:
                    res["dialogs"][str(e.id)] = _dialog(b)
                elif t.id == pefile.RESOURCE_TYPE["RT_STRING"]:
                    o = 0
                    for i in range(16):
                        n = struct.unpack_from("<H", b, o)[0]
                        if n:
                            res["strings"][str((e.id - 1) * 16 + i)] = b[o + 2:o + 2 + 2 * n].decode("utf-16-le", "replace")
                        o += 2 + 2 * n
    with open(out, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
    print(len(res["dialogs"]), "대화상자,", len(res["strings"]), "문자열 →", out, "(스크래치에만, 커밋 금지)")


def _known(repo):
    sys.path.insert(0, repo)
    from desk import coolprofile  # noqa: E402  (표준 라이브러리만 쓰는 모듈)
    base = coolprofile.latest_known()
    return base, coolprofile.KNOWN[base]


def compare(dump, repo):
    data = json.load(open(dump, encoding="utf-8"))
    base, prof = _known(repo)
    print("비교 기준:", base)
    bad = 0
    for part, need in prof["signature"].items():
        items = {i["id"]: i["class"] for i in data["dialogs"].get(str(PARTS[part]), [])}
        if not items:
            print(f"  [{part}] 대화상자 {PARTS[part]} 없음 — 번호가 바뀌었을 수 있음(클래스 로그 글로 다시 짝짓기)")
            bad += 1
            continue
        for key, cls in need.items():
            cid = prof["ids"][key]
            got = items.get(cid)
            ok = got == cls
            bad += not ok
            print(f"  [{part}] {key:13} {cid:5} 기대 {cls:15} 실제 {got or '없음'} {'OK' if ok else '다름'}")
    for key, cid in sorted(prof.get("extra", {}).items()):
        where = [d for d, it in data["dialogs"].items() if any(i["id"] == cid for i in it)]
        print(f"  (추가) {key:16} {cid:5} 있는 대화상자 {where or '없음(실행 중 생성이거나 바뀜)'}")
    print("결과:", "같음" if not bad else f"다른 곳 {bad}개 → KNOWN 에 새 버전(verified False) 추가")


def fixture(dump, version):
    data = json.load(open(dump, encoding="utf-8"))
    out = {"version": version, "note": "번호·창 종류·보임만 (쿨메신저 글 없음)", "windows": {}}
    for part, did in PARTS.items():
        items = data["dialogs"].get(str(did), [])
        out["windows"][part] = {"dialog": did, "class": "#32770",
                                "controls": sorted({(i["id"], i["class"], i["visible"]) for i in items if 0 < i["id"] < 65536})}
    print(json.dumps(out, ensure_ascii=False))


def tips(path, dump, targets):
    """툴팁을 붙이는 함수 호출 앞의 push 값(단추 번호, 문자열 번호)을 모아 짝을 보여 줌.
    5.75.80.2: 0x444190(단추 번호, 문자열 번호, …), 0x4442d0(단추 번호, CString).
    새 버전에서 함수 주소 찾기: '전송 (Ctrl+Enter)' 의 문자열 번호를 strings 에서 찾고,
    `push 3249` 와 그 번호가 같이 나오는 call 의 대상 주소를 고른다(targets 없이 돌리면 후보를 보여 줌)."""
    import capstone
    pe = pefile.PE(path, fast_load=True)
    text = next(s for s in pe.sections if s.Name.startswith(b".text"))
    md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
    md.skipdata = True
    ins = list(md.disasm_lite(text.get_data(), pe.OPTIONAL_HEADER.ImageBase + text.VirtualAddress))
    strings = {int(k): v for k, v in json.load(open(dump, encoding="utf-8"))["strings"].items()}
    num = re.compile(r"(0x[0-9a-f]+|\d+)$")
    want = set(targets)
    cand = {}
    for i, (addr, _, mn, op) in enumerate(ins):
        if mn != "call":
            continue
        imms = []
        for _, _, m, o in reversed(ins[max(0, i - 10):i]):
            if m == "call" and "0x75135c" not in o:  # 앞 호출에서 멈춤 (문자열 읽기 LoadString 호출은 건너뜀)
                break
            if m == "push" and num.match(o):
                imms.append(int(o, 0))
        if want and op in want:
            ids = [x for x in imms if 1000 <= x <= 9999]
            sids = [x for x in imms if x in strings]
            print(hex(addr), "단추", ids, "툴팁", [strings[x][:30] for x in sids])
        elif not want and 3249 in imms and any(strings.get(x, "").startswith("전송") for x in imms):
            cand[op] = cand.get(op, 0) + 1
    if not want:
        print("툴팁 함수 후보:", cand or "없음(문자열이 CString 으로 넘어가는 모양일 수 있음)")


if __name__ == "__main__":
    cmd, args = sys.argv[1], sys.argv[2:]
    if cmd == "ver":
        ver(args[0])
    elif cmd == "dialogs":
        dialogs(args[0], args[1])
    elif cmd == "compare":
        compare(args[0], args[1])
    elif cmd == "fixture":
        fixture(args[0], args[1])
    elif cmd == "tips":
        tips(args[0], args[1], args[2].split(",") if len(args) > 2 else [])
    else:
        print(__doc__)
