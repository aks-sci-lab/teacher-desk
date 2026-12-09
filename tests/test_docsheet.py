"""D-b(선생님 12-09 "문서작성은 추천안으로 진행", 업무 흐름 검토 공통 규칙 12): 어디서 눌러도 📝 문서 만들기 한 장 하나.
화면 동작은 가짜 자료로 눌러 봄(PR 캡처) — 여기선 모든 단추가 docmake.js 한 함수로 가는지, 옛 이름이 남지 않았는지 지킴."""

import re
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
JS = WEB / "js"


def read(rel):
    return (JS / rel).read_text(encoding="utf-8")


class DocSheetTests(unittest.TestCase):
    def test_every_start_opens_the_one_sheet(self):
        self.assertIn("openDocMaker({ src: memoSource(it), task: reportTask(it), forms:", read("views/messenger.js"))
        self.assertIn("openDocMaker({ task: reportTask(it),", read("views/inbox.js"))
        self.assertIn("src: { kind: '공문', id: it.id", read("views/inbox.js"))
        mk = read("docmake.js")
        self.assertIn("makeDocLikeFile = f => openDocMaker({ model:", mk)
        self.assertIn("makeDocFromFolder = dir => openDocMaker({ refs:", mk)
        self.assertIn("onclick: () => maker({}) }, '📝 문서 만들기')", read("views/hwpstart.js"))
        # AI 채팅 카드(시안 ②)는 같은 칸(docForm)을 그리고 결과는 문서 창(makeDoc) — 서버 파일 만들기는 텔레그램만
        act = read("aidock-actions.js")
        self.assertIn("docForm({ task: plan.task }, { compact: true", act)
        self.assertNotIn("/api/folderdoc/draft", act)
        self.assertNotIn("'문서 작성 화면에서'", act)   # 옛 단추 (주석엔 남음)

    def test_old_button_names_gone(self):
        old = ("'📝 쪽지로 문서 만들기'", "'📝 보고서 초안'", "'📝 이 파일처럼 새로'", "'📝 이 폴더 자료로 문서 만들기'", "'✦ 초안 쓰기'", "'📄 문서 초안 만들기'")
        for f in JS.rglob("*.js"):
            text = f.read_text(encoding="utf-8")
            for name in old:
                self.assertNotIn(name, text, f"{f.name} 에 옛 이름 {name}")

    def test_sheet_rows_and_make(self):
        sheet = read("docsheet.js")
        for label in ("'무엇에 답하나요'", "'무엇을'", "'종류'", "'본뜰 것'", "'참고'"):
            self.assertIn(label, sheet)
        self.assertIn("await makeDoc(v)", sheet)
        # 참고 파일은 저절로 켜지 않음 (예전 '위 3개 자동 체크' 고침): 찾은 파일은 '＋' 칩
        self.assertIn("chip(`＋ ${nameOf(f.path)}`", sheet)
        mk = read("docmake.js")
        self.assertIn("copy: true, float: true, winMode: 'right'", mk)   # 양식은 복사본(원본 그대로)
        self.assertIn("return fillDocFrom({ tabId: tab?.id, req: what })", mk)
        self.assertIn('href="css/docsheet.css"', (WEB / "index.html").read_text(encoding="utf-8"))

    def test_guess_kind_skips_source_title(self):
        mk = read("docmake.js")
        self.assertIn("replace(/「[^」]*」/g, ' ')", mk)
        self.assertTrue(re.search(r"export const KINDS = \[[^\]]*'회의록'", mk))
        # [수업] L4 활동지 자리 (코디네이터 12-09 [수업] 계획): 종류 칩 + 종류별 만들기 걸이
        self.assertTrue(re.search(r"export const KINDS = \[[^\]]*'활동지'", mk))
        self.assertIn("if (kindMakers[kind]) return kindMakers[kind]", mk)


if __name__ == "__main__":
    unittest.main()
