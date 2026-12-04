"""쿨메신저 쪽지 창 본문(크롬 편집기) 다루기 — 접근성 기능(MSAA, oleacc)을 표준 라이브러리 ctypes 로 COM 호출 (0.6.110).

0.6.115 에 winui.py(600줄 넘음)에서 나눔. winui.web_focus·web_text·web_outline 이름으로도 그대로 부를 수 있음.
"""

import ctypes
import time

from .winui import IS_WINDOWS, class_name, need_windows, owner

if IS_WINDOWS:
    from ctypes import wintypes

OBJID_CLIENT, CHILDID_SELF, SELFLAG_TAKEFOCUS = -4, 0, 0x1
ROLE_DOCUMENT, ROLE_TEXT = 15, 41
VT_I4, VT_DISPATCH = 3, 9
EDITOR_DOC = "about:blank"   # 쿨메신저 편집기(coolmsgrichtext.html) 안 iframe 문서 = 본문 자리

if IS_WINDOWS:
    class GUID(ctypes.Structure):
        _fields_ = [("d1", ctypes.c_uint32), ("d2", ctypes.c_uint16), ("d3", ctypes.c_uint16),
                    ("d4", ctypes.c_ubyte * 8)]

    class _VARIANT_U(ctypes.Union):
        _fields_ = [("ll", ctypes.c_longlong), ("p", ctypes.c_void_p), ("l", ctypes.c_long),
                    ("pad", ctypes.c_void_p * 2)]

    class VARIANT(ctypes.Structure):
        _fields_ = [("vt", ctypes.c_ushort), ("r1", ctypes.c_ushort), ("r2", ctypes.c_ushort),
                    ("r3", ctypes.c_ushort), ("u", _VARIANT_U)]

    IID_IAccessible = GUID(0x618736E0, 0x3C3D, 0x11CF, (ctypes.c_ubyte * 8)(0x81, 0x0C, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71))
    IID_IServiceProvider = GUID(0x6D5140C1, 0x7436, 0x11CE, (ctypes.c_ubyte * 8)(0x80, 0x34, 0x00, 0xAA, 0x00, 0x60, 0x09, 0xFA))
    IID_IAccessible2 = GUID(0xE89F726E, 0xC4F4, 0x4C19, (ctypes.c_ubyte * 8)(0xBB, 0x19, 0xB6, 0x47, 0xD7, 0xFA, 0x84, 0x78))
    _HR = ctypes.c_long


def _com(ptr, index, *argtypes):
    """COM 객체 ptr 의 index 번째 메서드 (vtable). 돌려준 함수는 HRESULT 를 돌려줌."""
    vtbl = ctypes.cast(ptr, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p)))[0]
    fn = ctypes.WINFUNCTYPE(_HR, ctypes.c_void_p, *argtypes)(vtbl[index])
    return lambda *a: fn(ptr, *a)


def _release(ptr):
    if ptr:
        vtbl = ctypes.cast(ptr, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p)))[0]
        ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(vtbl[2])(ptr)


def _self():
    v = VARIANT()
    v.vt, v.u.l = VT_I4, CHILDID_SELF
    return v


class _Acc:
    """IAccessible 하나 (with 로 쓰면 끝에 놓아 줌). 메서드 번호: IDispatch 7개 뒤 get_accChildCount 8 …"""

    def __init__(self, ptr):
        self.ptr = ptr

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def close(self):
        _release(self.ptr)
        self.ptr = None

    def child_count(self):
        n = ctypes.c_long()
        _com(self.ptr, 8, ctypes.POINTER(ctypes.c_long))(ctypes.byref(n))
        return n.value

    def _bstr(self, index):
        b = ctypes.c_void_p()
        if _com(self.ptr, index, VARIANT, ctypes.POINTER(ctypes.c_void_p))(_self(), ctypes.byref(b)) != 0 or not b.value:
            return ""
        try:
            return ctypes.wstring_at(b.value)
        finally:
            ctypes.windll.oleaut32.SysFreeString(ctypes.c_void_p(b.value))

    def name(self):
        return self._bstr(10)

    def value(self):
        return self._bstr(11)

    def role(self):
        v = VARIANT()
        if _com(self.ptr, 13, VARIANT, ctypes.POINTER(VARIANT))(_self(), ctypes.byref(v)) != 0:
            return 0
        role = v.u.l if v.vt == VT_I4 else 0
        ctypes.windll.oleaut32.VariantClear(ctypes.byref(v))
        return role

    def take_focus(self):
        return self.take_focus_hr() == 0

    def ask_ia2(self):
        """크롬에 '화면 읽기 프로그램(IAccessible2)이 쓴다'고 알려 웹 내용 접근성 정보를 켜게 함 (0.6.115).
        크롬은 보통 창 접근성(MSAA)만 물으면 빈 문서만 주고, IAccessible2 를 찾으면 그때 본문 나무를 만듦.
        돌려줌: QueryService 의 HRESULT (0 = 됨), 서비스 제공자도 없으면 None."""
        sp = ctypes.c_void_p()
        if _com(self.ptr, 0, ctypes.POINTER(GUID), ctypes.POINTER(ctypes.c_void_p))(
                ctypes.byref(IID_IServiceProvider), ctypes.byref(sp)) != 0 or not sp.value:
            return None
        try:
            ia2 = ctypes.c_void_p()
            hr = _com(sp.value, 3, ctypes.POINTER(GUID), ctypes.POINTER(GUID), ctypes.POINTER(ctypes.c_void_p))(
                ctypes.byref(IID_IAccessible), ctypes.byref(IID_IAccessible2), ctypes.byref(ia2))
            _release(ia2.value)
            return hr
        finally:
            _release(sp.value)

    def take_focus_hr(self):
        return _com(self.ptr, 21, ctypes.c_long, VARIANT)(SELFLAG_TAKEFOCUS, _self())

    def children(self):
        """자식 객체들 [_Acc] (글자 조각처럼 객체가 아닌 자식은 뺌). 부르는 쪽이 close."""
        n = self.child_count()
        if n <= 0:
            return []
        arr = (VARIANT * n)()
        got = ctypes.c_long()
        if ctypes.windll.oleacc.AccessibleChildren(ctypes.c_void_p(self.ptr), 0, n, arr, ctypes.byref(got)) < 0:
            return []
        out = []
        for v in arr[:got.value]:
            if v.vt == VT_DISPATCH and v.u.p:
                acc = ctypes.c_void_p()
                if _com(v.u.p, 0, ctypes.POINTER(GUID), ctypes.POINTER(ctypes.c_void_p))(
                        ctypes.byref(IID_IAccessible), ctypes.byref(acc)) == 0 and acc.value:
                    out.append(_Acc(acc.value))
            ctypes.windll.oleaut32.VariantClear(ctypes.byref(v))
        return out


def _acc_window(hwnd):
    p = ctypes.c_void_p()
    hr = ctypes.windll.oleacc.AccessibleObjectFromWindow(wintypes.HWND(hwnd), wintypes.DWORD(OBJID_CLIENT & 0xFFFFFFFF),
                                                         ctypes.byref(IID_IAccessible), ctypes.byref(p))
    return _Acc(p.value) if hr == 0 and p.value else None


def _find_editor(acc, depth=0):
    """편집기 본문 문서(about:blank) 를 찾아 돌려줌 (나머지는 놓아 줌)."""
    if depth > 7:   # 0.6.115: 4 → 7 (학교 PC 에서 본문 문서를 못 찾음, 더 깊이 있을 수 있음)
        return None
    for c in acc.children():
        if c.role() == ROLE_DOCUMENT and c.value() == EDITOR_DOC:
            return c
        found = _find_editor(c, depth + 1)
        c.close()
        if found:
            return found
    return None


def _texts(acc, out, depth=0):
    if depth > 12:
        return
    for c in acc.children():
        with c:
            if c.role() == ROLE_TEXT:
                out.append(c.name())
            else:
                _texts(c, out, depth + 1)


class _ComThread:
    """이 일꾼 스레드에서 COM 을 잠깐 켬 (이미 켜져 있으면 그대로)."""

    def __enter__(self):
        hr = ctypes.windll.ole32.CoInitializeEx(None, 0x2)   # COINIT_APARTMENTTHREADED
        self.mine = hr in (0, 1)
        return self

    def __exit__(self, *exc):
        if self.mine:
            ctypes.windll.ole32.CoUninitialize()


WEB_ERROR = ""   # 마지막 web_focus 가 안 된 까닭 (점검 도구가 적음, 글자 없음)
WEB_IA2 = "안 함"   # 마지막으로 크롬에 접근성 켜기를 요청한 결과 (점검 도구가 적음)
WEB_WAKE = ""   # 마지막으로 '접근성 묻기' 신호를 보낸 창 종류들 (점검 도구가 적음, 창 제목 없음)


def _host_windows(hwnd, limit=8):
    """본문 크롬 칸 위의 창들: 부모를 따라 쪽지 창까지, 그리고 쪽지 창의 주인 창."""
    from .winui import user32
    out, h = [], user32.GetParent(hwnd)
    while h and len(out) < limit and h not in out:
        out.append(h)
        h = user32.GetParent(h)
    top = owner(out[-1]) if out else None
    if top and top not in out:
        out.append(top)
    return out


def _wake_hosts(hwnd):
    """본문 칸 위의 쿨메신저 창들에 '접근성 프로그램이 묻는다'(WM_GETOBJECT, OBJID_CLIENT)를 보냄 (0.6.115 8차 점검 뒤).
    쿨메신저 안 크롬(CEF 91)은 접근성이 기본으로 꺼져 있고, 바깥 앱이 SetAccessibilityState 로 켜야 함.
    CEF 예제 앱은 자기 창이 이 신호를 받을 때 켜므로, 쿨메신저도 그렇게 만들었다면 이 신호로 본문 나무가 생김.
    (8차 점검: 크롬 안쪽에 IAccessible2 요청은 '됨'이었지만 본문은 여전히 빈 문서 → 크롬 전체 켜기는 막혀 있음)
    묻기만 하는 신호라 쿨메신저 창·내용은 바뀌지 않음."""
    global WEB_WAKE
    names = []
    for h in _host_windows(hwnd):
        acc = _acc_window(h)
        if acc:
            acc.close()
        names.append(class_name(h)[:24])
    WEB_WAKE = " > ".join(names)


def _ask_ia2(root):
    """뿌리 문서에 IAccessible2 를 찾아 크롬이 본문 나무를 만들게 함. 결과 글을 WEB_IA2 에 남김."""
    global WEB_IA2
    try:
        hr = root.ask_ia2()
    except OSError as e:   # COM 호출이 깨져도 쿨메신저·앱은 그대로, 다음 방법으로
        WEB_IA2 = f"오류 {type(e).__name__}"
        return
    WEB_IA2 = "제공자 없음" if hr is None else ("됨" if hr == 0 else f"hr=0x{hr & 0xFFFFFFFF:08x}")


def _with_editor(hwnd, work, wait, again=None):
    """크롬 편집기 창(hwnd)의 본문 문서로 work(문서) 를 함. 접근성 정보는 처음 부르면 조금 뒤에 생겨서 wait 초까지 다시 봄.
    again(결과) 가 참이면 그 결과도 '아직 안 됨'으로 보고 다시 해 봄 (0.6.115: 커서 넣기가 처음엔 거절될 때)."""
    global WEB_ERROR
    need_windows()
    end = time.monotonic() + wait
    asked = False
    with _ComThread():
        while True:
            root = _acc_window(hwnd)
            got = None
            if root:
                with root:
                    doc = _find_editor(root)
                    if not doc and not asked:   # 0.6.115: 학교 PC 에서 빈 문서(자식 0)만 옴 → 접근성 켜기 요청 한 번
                        asked = True
                        _wake_hosts(hwnd)
                        _ask_ia2(root)
                if doc:
                    with doc:
                        got = work(doc)
                    if again is None or not again(got):
                        return got
                else:
                    WEB_ERROR = "본문 문서를 찾지 못함"
            else:
                WEB_ERROR = "본문 칸 접근성 정보 없음"
            if time.monotonic() >= end:
                return got if again is not None else None
            time.sleep(0.5)


def web_focus(hwnd, wait=20.0):
    """크롬 편집기 본문 안에 입력 자리(커서)를 넣음 — 화면 맨 앞 창은 그대로. 됐으면 True.
    쿨메신저를 켠 뒤 처음 부를 때는 크롬이 접근성 정보를 만드느라 몇 초(학교 PC 6초 넘게) 걸리고, 그 뒤로는 바로 됨.
    0.6.115: 커서 넣기를 거절하면(HRESULT ≠ 0) 기다리는 동안 다시 해 보고, 끝내 안 되면 까닭을 WEB_ERROR 에 남김."""
    global WEB_ERROR, WEB_IA2, WEB_WAKE
    WEB_ERROR, WEB_IA2, WEB_WAKE = "", "안 함", ""

    def refused(hr):
        global WEB_ERROR
        if hr is not None and hr != 0:
            WEB_ERROR = f"커서 넣기 거절 hr=0x{hr & 0xFFFFFFFF:08x}"
            return True
        return False
    return _with_editor(hwnd, lambda doc: doc.take_focus_hr(), wait, again=refused) == 0


def web_outline(hwnd, max_nodes=60, max_depth=7):
    """점검용: 크롬 창 접근성 나무의 모양 {뿌리 역할·자식 수, 마디 [[깊이, 역할 번호, 자식 수, 문서면 주소 40자]]}
    (글 조각 내용은 읽지 않음). 접근성 정보를 못 얻으면 None."""
    need_windows()
    out = []

    def walk(acc, depth):
        for c in acc.children():
            with c:
                if len(out) >= max_nodes:
                    return
                role = c.role()
                out.append([depth, role, c.child_count(), c.value()[:40] if role == ROLE_DOCUMENT else ""])
                if depth < max_depth:
                    walk(c, depth + 1)
    with _ComThread():
        root = _acc_window(hwnd)
        if not root:
            return None
        with root:
            info = {"root_role": root.role(), "root_children": root.child_count()}
            walk(root, 0)
    info["nodes"] = out
    return info


def web_text(hwnd, wait=3.0):
    """크롬 편집기 본문의 글 (줄 사이는 이어 붙임). 못 읽으면 None."""
    def read(doc):
        parts = []
        _texts(doc, parts)
        return "".join(parts)
    return _with_editor(hwnd, read, wait)
