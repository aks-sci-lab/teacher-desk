"""조직도에서 받는 사람 자리를 확인하지 못해 멈출 때 까닭 남기기 (2026-12-23 학교 PC: 같은 받는 사람인데 두 번 멈추고
세 번째에 보내짐 — 기록에 까닭이 없어 원인을 몰랐음).

- 멈춘 기록 끝에 [까닭: …] 이 붙고(조직도 칸 크기·보임, 쿨메신저 창 상태, 맞은 곳, 0.3초 뒤 다시 본 결과), 이름·글은 없음
- 선생님께 보이는 글에는 까닭 숫자가 없고 '보낸 것은 없습니다' 와 할 일이 있음
- 누르기 전 확인은 그대로: 자리를 확인하지 못하면 클릭 신호를 보내지 않음
진짜 창 대신 winui 함수를 가짜로 바꿈. 이름은 가짜(김가온·이하늘).
"""

import contextlib
import unittest
from types import SimpleNamespace
from unittest import mock

from desk import coolcompose, cooltree, coolwin, winui
from tests.test_coolcompose import GAON, FakeComposeUI

MAIN, TREE, ROOT_ITEM, WHO, OTHER = 1, 5, 70, 71, 72
ITEMS = [(ROOT_ITEM, "가짜고", 0), (WHO, "(김가온)1234", 1), (OTHER, "(이하늘)2345", 1)]


class Base(unittest.TestCase):
    def fake(self, **over):
        """winui 를 가짜로. over 로 바꿀 것만 줌."""
        self.looked = []
        fns = {
            "rect": lambda h: (100, 100, 400, 700),            # 조직도 칸 300×600
            "is_visible": lambda h: h == TREE,                 # 조직도 칸은 보임, 쿨메신저 창은 트레이에 숨음
            "user32": SimpleNamespace(IsIconic=lambda h: 0),
            "tree_items": lambda t, expand=False: list(ITEMS),
            "tree_item_point": lambda t, h, show=True: self.looked.append((h, show)) or None,
            "tree_hit": lambda t, pt: (0, 0x1),
            "tree_hit_point": lambda t, pt, h: False,
        }
        fns.update(over)
        st = contextlib.ExitStack()
        self.addCleanup(st.close)
        for name, fn in fns.items():
            st.enter_context(mock.patch.object(winui, name, fn, create=True))
        self.slept = []
        st.enter_context(mock.patch.object(cooltree, "time", SimpleNamespace(sleep=self.slept.append)))


class WhyLost(Base):
    def test_row_gone_is_not_asked_about_again(self):
        self.fake(tree_items=lambda t, expand=False: ITEMS[:1])
        text, detail = cooltree.why_lost(MAIN, TREE, WHO, None)
        self.assertEqual(text, cooltree.BASE + cooltree.LATER)
        self.assertIn("그 줄이 없어짐(지금 줄 1개)", detail)
        self.assertEqual((self.looked, self.slept), ([], []))   # 없어진 줄 번호를 쿨메신저에 다시 보내지 않음
        self.assertNotIn("다시 보니", detail)

    def test_only_that_row_has_no_place(self):
        self.fake(tree_item_point=lambda t, h, show=True: (9, 9) if h == ROOT_ITEM else None)
        text, detail = cooltree.why_lost(MAIN, TREE, WHO, None)
        self.assertEqual(text, cooltree.BASE + cooltree.UNFOLD)
        self.assertIn("그 줄만 자리를 못 읽음", detail)

    def test_whole_tree_gives_no_place_and_root_is_read_without_scrolling(self):
        self.fake()
        text, detail = cooltree.why_lost(MAIN, TREE, WHO, None)
        self.assertEqual(text, cooltree.BASE + cooltree.LATER)
        self.assertIn("조직도 전체가 자리를 안 알려 줌", detail)
        self.assertIn((ROOT_ITEM, False), self.looked)   # 맨 위 줄은 펼치거나 굴리지 않고 읽기만 (선생님 조직도 자리를 안 바꿈)

    def test_point_outside_the_tree_box(self):
        self.fake(tree_hit=lambda t, pt: (0, 0x200))   # TVHT_BELOW
        text, detail = cooltree.why_lost(MAIN, TREE, WHO, (57, 8))
        self.assertEqual(text, cooltree.BASE + cooltree.SHOW)
        self.assertIn("줄이 조직도 칸 밖 · 자리 (57,8) 맞은 곳 0x200", detail)

    def test_tree_box_folded_to_nothing(self):
        self.fake(rect=lambda h: (10, 10, 10, 10))
        text, detail = cooltree.why_lost(MAIN, TREE, WHO, (57, 8))
        self.assertEqual(text, cooltree.BASE + cooltree.SHOW)
        self.assertIn("조직도 칸 0×0 보임", detail)

    def test_other_row_empty_place_and_beside_the_label(self):
        for hit, want in (((OTHER, 0x4), "다른 줄이 맞음"), ((0, 0x1), "빈 곳이 맞음"), ((WHO, 0x20), "그 줄의 글자 밖이 맞음"),
                          ((WHO, 0x4), "다시 재니 그 줄이 맞음")):
            self.fake(tree_hit=lambda t, pt, hit=hit: hit)
            text, detail = cooltree.why_lost(MAIN, TREE, WHO, (57, 8))
            self.assertEqual(text, cooltree.BASE + cooltree.LATER)
            self.assertIn(want, detail)

    def test_window_state_is_written(self):
        self.fake(is_visible=lambda h: h == MAIN, user32=SimpleNamespace(IsIconic=lambda h: 1))
        _, detail = cooltree.why_lost(MAIN, TREE, WHO, None)
        self.assertIn("조직도 칸 300×600 숨음, 쿨메신저 창 보임·작게 접힘", detail)

    def test_second_look_is_recorded(self):
        self.fake()
        _, detail = cooltree.why_lost(MAIN, TREE, WHO, None)
        self.assertEqual(self.slept, [cooltree.AGAIN_WAIT])
        self.assertEqual(self.looked[-1], (WHO, True))
        self.assertTrue(detail.endswith("0.3초 뒤 다시 보니 같음]"))
        self.fake(tree_item_point=lambda t, h, show=True: (57, 8) if show else None, tree_hit_point=lambda t, pt, h: h == WHO)
        _, detail = cooltree.why_lost(MAIN, TREE, WHO, None)
        self.assertTrue(detail.endswith("0.3초 뒤 다시 보니 됨]"))

    def test_no_name_or_label_in_text_or_detail(self):
        for pt in (None, (57, 8)):
            self.fake()
            text, detail = cooltree.why_lost(MAIN, TREE, WHO, pt)
            for word in ("김가온", "이하늘", "가짜고", "1234"):
                self.assertNotIn(word, text + detail)

    def test_reading_state_never_hides_the_stop(self):
        def boom(*a, **k):
            raise OSError("창이 사라짐")
        self.fake(rect=boom, is_visible=boom, user32=SimpleNamespace(IsIconic=boom), tree_items=boom, tree_item_point=boom,
                  tree_hit=boom, tree_hit_point=boom)
        for pt in (None, (57, 8)):
            text, detail = cooltree.why_lost(MAIN, TREE, WHO, pt)
            self.assertTrue(text.startswith(cooltree.BASE))
            self.assertIn("[까닭: ", detail)


class OpenCompose(Base):
    def setUp(self):
        self.ui = coolwin.WinUI(profile=SimpleNamespace(ids={"tree": 3013}))
        self.ui.compose_windows = lambda: []
        self.clicks = []

    def test_stops_without_clicking_and_keeps_numbers_out_of_the_message(self):
        self.fake(item=lambda w, cid: TREE, post_click=lambda *a, **k: self.clicks.append(a) or True)
        with self.assertRaises(coolwin.SendError) as cm:
            self.ui.open_compose(MAIN, WHO, "(김가온)1234")
        e = cm.exception
        self.assertEqual(self.clicks, [])                      # 자리를 확인하지 못하면 누르지 않음
        self.assertIn("보낸 것은 없습니다", str(e))
        self.assertNotIn("까닭", str(e))                        # 숫자·상태는 선생님께 보이는 글에 안 넣음
        self.assertIn("[까닭: 조직도 전체가 자리를 안 알려 줌", e.detail)
        self.assertFalse(e.left_open)

    def test_hit_on_another_row_also_stops(self):
        self.fake(item=lambda w, cid: TREE, post_click=lambda *a, **k: self.clicks.append(a) or True,
                  tree_item_point=lambda t, h, show=True: (57, 8), tree_hit=lambda t, pt: (OTHER, 0x4))
        with self.assertRaises(coolwin.SendError) as cm:
            self.ui.open_compose(MAIN, WHO, "(김가온)1234")
        self.assertEqual(self.clicks, [])
        self.assertIn("다른 줄이 맞음", cm.exception.detail)


class HitPoint(unittest.TestCase):
    def test_same_answers_as_before(self):
        """tree_hit_point 를 tree_hit 위에 다시 지음 — 바로 그 줄의 글자·아이콘 위일 때만 참."""
        for hit, want in (((WHO, 0x4), True), ((WHO, 0x2), True), ((WHO, 0x20), False), ((OTHER, 0x4), False), ((0, 0x1), False)):
            with mock.patch.object(winui, "tree_hit", lambda t, pt, hit=hit: hit):
                self.assertIs(winui.tree_hit_point(TREE, (1, 1), WHO), want)


class FillLog(unittest.TestCase):
    def test_log_gets_the_reason_but_the_teacher_does_not(self):
        ui, logs = FakeComposeUI(), []

        def lost(main, handle, label):
            raise coolwin.SendError(cooltree.BASE + cooltree.LATER, detail=" [까닭: 그 줄이 없어짐(지금 줄 1개) · 조직도 칸 300×600 보임]")
        ui.open_compose = lost
        with self.assertRaises(coolwin.SendError) as cm:
            coolcompose.fill(coolcompose.Draft(people=[GAON], title="회의", body="내용"), ui=ui, send=True,
                             log=lambda t, level="info": logs.append((level, t)))
        self.assertNotIn("까닭", str(cm.exception))
        self.assertEqual(len(logs), 1)   # 창을 연 적이 없어 다시 해 보지 않음 (한 번만 기록)
        level, line = logs[0]
        self.assertEqual(level, "warn")
        self.assertIn("멈춤: " + cooltree.BASE + cooltree.LATER + " [까닭: 그 줄이 없어짐(지금 줄 1개)", line)
        self.assertNotIn("김가온", line)

    def test_other_stops_log_as_before(self):
        ui, logs = FakeComposeUI(), []
        ui.fail.add("front")
        with self.assertRaises(coolwin.SendError):
            coolcompose.fill(coolcompose.Draft(people=[GAON], title="회의", body="내용"), ui=ui, send=True,
                             log=lambda t, level="info": logs.append(t))
        self.assertIn("멈춤: 쿨메신저 창을 앞으로 가져오지 못했습니다. (걸린 초: ", logs[0])


if __name__ == "__main__":
    unittest.main()
