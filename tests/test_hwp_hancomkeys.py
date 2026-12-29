"""K1(2026-12-14) 선생님 "한컴 단축키만 써": 한글 편집기 단축키는 한컴 기본 단축키만.
앱에만 있던 Ctrl+M 표 만들기(한컴 Ctrl+M 은 글자 색)·F2 칸 고치기(한컴 F2 는 찾기)·Alt+Shift+N 형광펜(한컴은 자간 좁게)이
다시 들어오지 않게 지킴. 실제 누르기는 가짜 문서로 화면에서 확인(PR 캡처), 계산은 tests/hwp_hanops.test.mjs."""

import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


def read(rel):
    return (WEB / rel).read_text(encoding="utf-8")


class HancomKeysTests(unittest.TestCase):
    def test_app_only_keys_gone(self):
        keys = read("js/views/hwpkeys.js")
        self.assertNotIn("['Ctrl+M', '표 만들기']", keys)
        self.assertNotIn("c === 'KeyM' && !shift) return go(() => ed.tableDialog())", keys)
        self.assertNotIn("TT.highlight(ed))", keys)   # Alt+Shift+N 은 자간 좁게 (형광펜은 단추·오른쪽 클릭)
        for f in ("js/views/hwpbar.js", "js/views/hwpmenu.js"):
            self.assertNotIn("'Ctrl+M'", read(f), f)
            self.assertNotIn("'Alt+Shift+N'", read(f), f)

    def test_hancom_keys_wired(self):
        keys = read("js/views/hwpkeys.js")
        self.assertIn("if (c === 'KeyT') return ed.tableDialog();", keys)   # Ctrl+N,T 표 만들기
        self.assertIn("if (c === 'KeyI') return ed.pictureDialog();", keys)   # Ctrl+N,I 그림
        self.assertIn("if (c === 'KeyM') return EQV.open(ed);", keys)   # Ctrl+N,M 수식
        self.assertIn("HO.COLOR_KEYS[c]", keys)   # Ctrl+M 다음 글쇠 = 글자 색
        self.assertIn("if (c === 'F2' && !shift) return go(() => TT.findPanel(ed, false));", keys)
        self.assertIn("return go(() => TT.findPanel(ed, c !== 'KeyF'));", keys)   # Ctrl+F2·Ctrl+H 찾아 바꾸기
        self.assertIn("charStep(ed, 'spacing', c === 'KeyW' ? 1 : -1, g)", keys)
        self.assertIn("KeyT: 'distribute'", keys)   # Ctrl+Shift+T 배분 정렬
        self.assertIn("ed.afterCompose", keys)   # 한글 조합 중 단축키는 조합 뒤 한 번
        self.assertIn("replayKey(this);", read("js/views/hwpedit.js"))
        self.assertIn("this.history.at(-1)?.tag === tag", read("js/views/hwpedit.js"))   # 같은 글쇠 잇달아 = 되돌리기 한 번

    def test_control_codes_key(self):   # 12-22 선생님 "ctrl gc 버튼으로 조판부호 보게 하는것도 추가"
        keys = read("js/views/hwpkeys.js")
        self.assertIn("if (c === 'KeyC') return CODES.toggle(ed);", keys)
        self.assertIn("ed.desk.focus({ preventScroll: true });", keys)   # 한글 입력 상태에서도 다음 글쇠를 받게
        self.assertIn("CODES.apply(this);", read("js/views/hwpedit.js"))   # 판 되돌리기 뒤에도 켜진 그대로


if __name__ == "__main__":
    unittest.main()
