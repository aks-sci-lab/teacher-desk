"""선생님 12-09 "미리보기에서는 편집창 안띄우기 / 색인 없애기": [열기]로 띄운 한글 문서 창은 보기 상태(view)로 —
편집 칸 숨김·글쇠 막음·머리 [✎ 고치기]. 화면 동작은 가짜 자료로 눌러 봄(PR 캡처), 여기선 길이 이어졌는지 지킴."""

import re
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


def read(rel):
    return (WEB / rel).read_text(encoding="utf-8")


class DocPreviewTests(unittest.TestCase):
    def test_open_document_is_preview(self):
        fv = read("js/views/fileview.js")
        self.assertIn("view: float", fv)
        self.assertIn("trackPreview(tab)", fv)   # 12-11 새 미리보기가 앞 미리보기를 닫음
        self.assertIn("this.viewing = !!src.view", read("js/views/xlsxedit.js"))   # 엑셀도 미리보기
        # 처음부터 고치려고 여는 곳(문서 작성 목록·양식 채우기)은 view 를 넘기지 않음
        self.assertNotIn("view: true", read("js/views/hwpstart.js"))
        write, fill = read("js/docmake.js").split("export async function fillForm", 1)
        self.assertNotIn("view: true", fill)
        self.assertIn("winMode: 'right', view: true", write)   # 12-28 AI 가 다 쓴 새 문서는 쓴 글부터 한눈에

    def test_view_mode_wiring(self):
        ed = read("js/views/hwpedit.js")
        self.assertIn("this.viewing = !!src.view", ed)
        # 단축키는 hwpkeys.js (K0 에서 hwpedit.js 의 key() 를 옮김)
        self.assertIn("if (ed.viewing && !typing && !viewKeyOk(e) && !(ed.dirty && ctrlS(e))) return viewHint(e);", read("js/views/hwpkeys.js"))
        self.assertIn("this.ime.readOnly = this.viewing", ed)
        self.assertIn("if (this.viewing) { e.preventDefault(); return; }", ed)   # 붙여 넣기 막음
        self.assertIn("if (!this.viewing) this.deleteSel();", ed)                 # 잘라 내기는 복사만
        self.assertIn("if (this.viewing && key) return;", ed)                     # 그림 옮기기 없음
        self.assertIn("ed.viewing) return;", read("js/views/hwpmenu.js"))         # 그림 끌어 넣기 없음
        win = read("js/docwin.js")
        self.assertIn("clear(modeBtns, o.tool || null, sendBtn,", win)
        self.assertIn("tool: tab.spec.headTool?.() || null", win)
        self.assertIn("tab.spec.onUnfloat?.()", win)
        css = read("css/editor.css")   # D1: 한글 편집기 모양은 editor.css 로 옮김
        self.assertTrue(re.search(r"\.hwp-wrap\.viewing \.hwp-panel,[^{]*\{ display: none; \}", css))

    def test_view_keys(self):
        vm = read("js/hwp/viewmode.js")
        for k in ("'KeyC'", "'KeyA'", "'KeyF'", "'KeyL'", "'F2'", "'F3'", "'PageDown'"):   # K1: 찾기 F2·다시 찾기 Ctrl+L·블록 F3 도
            self.assertIn(k, vm)
        for k in ("'KeyV'", "'KeyZ'", "'KeyY'", "'KeyT'"):   # 붙이기·되돌리기·지우기 단축키는 막힘
            self.assertNotIn(k, vm)

    def test_failed_file_cannot_switch_to_edit(self):
        # 못 연 파일은 고칠 글이 없으므로 [고치기] 를 막음 (빈 편집 칸으로 바뀌던 것)
        self.assertIn("b.disabled = failed;", read("js/hwp/viewmode.js"))
        ed = read("js/views/hwpedit.js")
        self.assertIn("this.markFailed(true);", ed)
        self.assertIn("this.markFailed(false);", ed)   # [다시 시도] 하면 다시 누를 수 있음
        self.assertIn("if (this.failed) return;", ed)
        self.assertIn("drawViewButton(this.tab.spec?.viewBtn, this.viewing, true);", read("js/views/xlsxedit.js"))

    def test_index_list_gone(self):
        ed = read("js/views/hwpedit.js")
        self.assertNotIn("el('details.hwp-slots'", ed)
        self.assertNotIn("누르면 그 자리로", ed)


if __name__ == "__main__":
    unittest.main()
