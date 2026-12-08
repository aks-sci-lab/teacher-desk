"""2026-12-08 학교 PC '메시지관리함에서 그 쪽지를 고르지 못했습니다'(방금 온 쪽지 첨부 받기): 한 번 눌러 안 골라지면 다시 누름."""

import contextlib
import unittest
from types import SimpleNamespace
from unittest import mock

from desk import coolfetch, winui


class SelectRowTests(unittest.TestCase):
    def run_select(self, picks):
        """picks: 누를 때마다 그 뒤 골라진 줄 번호."""
        clicks, state = [], {"sel": -1}
        ui = coolfetch.WinAttachUI.__new__(coolfetch.WinAttachUI)
        ui.profile = lambda: SimpleNamespace(ids={"list": 3195})
        t = [0.0]
        with contextlib.ExitStack() as st:
            p = lambda name, fn: st.enter_context(mock.patch.object(winui, name, fn))   # noqa: E731
            p("item", lambda w, cid: 11)
            p("list_item_point", lambda lv, i: (5, 20 + i))
            p("post_click", lambda lv, x, y: clicks.append((x, y)) or state.__setitem__("sel", picks[len(clicks) - 1]))
            p("list_selected", lambda lv: state["sel"])
            st.enter_context(mock.patch.object(coolfetch, "time", SimpleNamespace(
                monotonic=lambda: t[0], sleep=lambda s: t.__setitem__(0, t[0] + s))))
            return ui.select_row(2, 3), clicks, ui

    def test_second_click_selects(self):
        ok, clicks, ui = self.run_select([-1, 3])
        self.assertTrue(ok)
        self.assertEqual(len(clicks), 2)
        self.assertEqual(ui.select_note, "")

    def test_gives_up_with_note(self):
        ok, clicks, ui = self.run_select([-1, 0, -1])
        self.assertFalse(ok)
        self.assertEqual(len(clicks), coolfetch.SELECT_TRIES)
        self.assertIn("찾은 줄 3, 골라진 줄 -1", ui.select_note)

    def test_first_click_is_enough(self):
        ok, clicks, _ = self.run_select([3])
        self.assertTrue(ok)
        self.assertEqual(len(clicks), 1)


if __name__ == "__main__":
    unittest.main()
