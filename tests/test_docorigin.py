"""12-28 업무 잇기 가11: 쪽지·공문으로 만든 한글 문서가 어느 자료의 일인지 판 기록에 번호로 남고, 다시 열거나 쪽지 창에서 이어짐 (가짜 자료)."""
import base64
from pathlib import Path
from unittest.mock import patch
from urllib.parse import quote

from desk import docwrite, hwpown
from tests.test_hwpedit_api import HwpEditBase


class DocOriginTests(HwpEditBase):
    def setUp(self):
        super().setUp()
        self.memo = self.item("cool", "가짜 자료 부탁", "12일까지 내 주세요.\n(보낸 사람: 박노을)")

    def item(self, source, title, body):
        return self.env.db.execute("INSERT INTO items(source, title, body, received_at, created_at, status) VALUES(?, ?, ?, '2026-12-10 09:00', 'x', 'new')",
                                   (source, title, body))

    def save(self, text, **kw):
        data = docwrite.hwpx_bytes(text, title="t")
        st, r = self.req("POST", "/api/hwpedit/save", {"data": base64.b64encode(data).decode(), "name": "가짜 회신.hwpx", **kw})
        self.assertEqual(st, 200, r)
        return r

    def docs(self, item):
        return self.req("GET", f"/api/items/{item}")[1]["docs"]

    def meta(self, doc):
        return (Path(self.env.config.data_dir) / "hwpedit_versions" / doc / "meta.json").read_text(encoding="utf-8")

    def test_saved_doc_remembers_its_memo(self):
        r = self.save("가짜 회신", item=self.memo)
        self.assertNotIn("부탁", self.meta(r["doc"]))   # 번호만, 쪽지 글은 안 남음
        st, v = self.req("GET", "/api/hwpedit/versions?output=" + quote(r["name"]))
        self.assertEqual((v["source"]["id"], v["source"]["who"]["name"], v["source"]["status"]), (self.memo, "박노을", "new"))   # 읽음 표시는 그대로
        self.assertNotIn("file_path", v["source"])
        self.assertEqual(self.docs(self.memo), [{"name": r["name"], "output": r["name"]}])
        # 이어 저장해도 한 번만, 다른 자료로 바뀌지 않음
        other = self.item("edufine", "가짜 공문", "글")
        self.save("가짜 회신 고침", doc=r["doc"], item=other)
        self.assertEqual((len(self.docs(self.memo)), self.docs(other)), (1, []))
        # 업무 폴더로 옮겨도 따라감 (넣을 곳 추천도 판 기록의 번호로)
        with patch("desk.attachsuggest.of_item", return_value={}) as of:
            self.req("POST", "/api/hwpedit/place-suggest", {"doc": r["doc"]})
        self.assertEqual(of.call_args.args[1], self.memo)
        st, p = self.req("POST", "/api/hwpedit/place", {"doc": r["doc"], "dir": "양식"})
        self.assertEqual(self.docs(self.memo), [{"name": p["name"], "path": p["path"]}])
        (self.root / p["path"]).unlink()
        self.assertEqual(self.docs(self.memo), [])   # 지운 문서는 안 보임

    def test_doc_without_or_with_gone_item(self):
        r = self.save("그냥 문서")
        self.assertIsNone(self.req("GET", "/api/hwpedit/versions?doc=" + r["doc"])[1].get("source"))
        for bad in (9999, "1", True):
            self.assertNotIn('"item"', self.meta(self.save("그냥 문서", item=bad)["doc"]))
        r = self.save("쪽지 문서", item=self.memo)
        self.env.db.execute("DELETE FROM items WHERE id = ?", (self.memo,))
        self.assertIsNone(self.req("GET", "/api/hwpedit/versions?output=" + quote(r["name"]))[1]["source"])

    def test_ai_written_doc_is_linked_before_any_save(self):
        out = Path(self.env.config.data_dir) / "documents"
        out.mkdir(parents=True, exist_ok=True)

        def write(*a, **k):
            (out / "가짜 결과 보고.hwpx").write_bytes(docwrite.hwpx_bytes("# 가짜 결과 보고", title="t"))
            return {"file": "가짜 결과 보고.hwpx", "title": "가짜 결과 보고", "text": "", "refs": [], "model": "M"}
        with patch("desk.docdraft.write", side_effect=write):
            st, _ = self.req("POST", "/api/docmake/write", {"task": "보고서", "src": {"kind": "쪽지", "title": "t", "body": "b", "id": self.memo}})
        self.assertEqual(st, 200)
        self.assertEqual(self.docs(self.memo), [{"name": "가짜 결과 보고.hwpx", "output": "가짜 결과 보고.hwpx"}])
        st, v = self.req("GET", "/api/hwpedit/versions?output=" + quote("가짜 결과 보고.hwpx"))
        self.assertEqual((len(v["versions"]), v["source"]["id"]), (1, self.memo))
        self.assertEqual(self.env.db.get_meta(hwpown.MADE_DOCS), {str(self.memo): [v["doc"]]})
