"""D-a(12-09 업무 흐름 검토 공통 규칙 3): 쪽지·공문에서 만든 문서 창 위 [↩ 쪽지로]·[↩ 공문으로]·[↩ 답장에 붙이기],
쪽지 쓰기 칸 위 '📎 열린 문서 붙이기', 만든 문서도 쪽지에 붙음. 화면 동작은 가짜 자료로 눌러 봄(PR 캡처) — 여기선 이어진 곳만 지킴."""

import unittest
from pathlib import Path

JS = Path(__file__).resolve().parent.parent / "web" / "js"


def read(rel):
    return (JS / rel).read_text(encoding="utf-8")


class DocBackTests(unittest.TestCase):
    def test_made_doc_gets_back_bar(self):
        back = read("docback.js")
        for word in ("'↩ 쪽지로'", "'↩ 공문으로'", "'↩ 답장에 붙이기'"):
            self.assertIn(word, back)
        # 답장은 쿨메신저로 받은 쪽지이고 보낸 분이 있을 때만
        self.assertIn("src.source === 'cool' && !!src.from", back)
        self.assertIn("offerBack(tab, src)", read("docmake.js"))
        # 쪽지 첨부를 연 창도 같은 줄 (예전 [↩ 이 파일 붙여 답장] 은 없어짐)
        att = read("views/msgattach.js")
        self.assertIn("offerBack(tab,", att)
        self.assertNotIn("'↩ 이 파일 붙여 답장'", att)
        # 쪽지에서 온 자료에는 돌아갈 번호가 붙음 (AI 로 가는 글 sourceText 에는 안 들어감)
        ctx = read("memoctx.js")
        self.assertIn("id: it?.id || null", ctx)
        self.assertNotIn("src.id", ctx[ctx.index("export function sourceText"):])

    def test_send_always_reply_only_from_memo(self):
        """선생님 12-09 "답장은 쪽지에서 열었을때만 그냥 보내기는 항상": 문서 창 머리 [✉ 보내기]는 업무 폴더 파일·편집기면
        늘, 답장 단추는 쪽지에서 온 창의 줄에만."""
        win = read("docwin.js")
        self.assertIn("'✉ 보내기'", win)
        self.assertIn("send: tab.file || typeof tab.spec.place === 'function' ? guardedSend(tab) : null", win)
        self.assertIn("clear(modeBtns, o.tool || null, sendBtn,", win)   # [✎ 고치기](미리보기) 다음
        back = read("docback.js")
        self.assertIn("export async function sendTab(tab)", back)
        self.assertNotIn("다른 분께'", back)
        self.assertIn("canReply(src) ? el(", back)
        self.assertIn("export async function attachToNew(tab)", read("views/msgattach.js"))

    def test_open_doc_chips_and_made_docs(self):
        att = read("views/msgattach.js")
        self.assertIn("setOpenDocs(openDocRow)", att)
        # 아무것도 안 쓴 빈 새 문서는 칩에서 뺌, 만든 문서({output})도 붙임
        self.assertIn("t.spec.place() || t.spec.unsaved?.()", att)
        self.assertIn("p.output ? { output: p.output } : { path: p.path }", att)
        self.assertIn("text.before(docs.node)", read("views/msgcompose.js"))
        self.assertIn("place: () => editors.get(id)?.placeRef() || null", read("views/hwpedit.js"))
        self.assertIn("writeWithFiles([{ output: o.name, name: o.name }])", read("views/hwpstart.js"))


if __name__ == "__main__":
    unittest.main()
