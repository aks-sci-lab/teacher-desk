"""텔레그램 봇: 자료 번호('원문 n')·원문·원본 파일·PDF 보내기와 자료 단추·일정 등록.

menu.py 가 600줄을 넘어 나눔(텔레그램 개편 T5 앞). MenuMixin 이 이 클래스를 물려받아 씁니다 (desk/tg/menu.py).
"""

from .. import memodates
from .common import *  # noqa: F401,F403  명령 낱말·한도·도우미 함수


class ItemSendMixin:
    def item_buttons(self, show_ids, ids):
        """자료마다 [n 원문] [📎 n 첨부] 단추 (번호는 ids 안의 순서). 첨부가 있는 쿨메신저 쪽지는 [📎 n 첨부 받기] (0.6.109).
        단추 이름은 하는 일 그대로 (텔레그램 개편 T5: '원본 파일 받기' → '첨부', 'PDF' → 'PDF 로 보기')."""
        rows = []
        for iid in show_ids[:10]:
            n = ids.index(iid) + 1
            row = [{"text": f"{n} 원문", "callback_data": f"o:{iid}"}]
            fp = self.db.one("SELECT file_path FROM items WHERE id = ?", (iid,))
            if fp and item_file(self.config, fp["file_path"], self.db):
                row.append({"text": f"📎 {n} 첨부", "callback_data": f"f:{iid}"})
            if self.pdf_ready(iid):
                row.append({"text": f"📄 {n} PDF 로 보기", "callback_data": f"pdf:{iid}"})
            elif self.cool_has_files(iid):   # 0.6.109 그림 자동 받기가 기본 꺼짐 → 첨부는 이 단추로 (누르면 쿨메신저에서 읽음)
                row.append({"text": f"📎 {n} 첨부 받기", "callback_data": f"ca:{iid}"})
            if self.has_candidates(iid):
                row.append({"text": f"📅 {n} 일정 등록", "callback_data": f"rg:{iid}"})
            rows.append(row)
        return rows or None

    def has_candidates(self, iid):
        """아직 달력에 안 넣은 일정 후보가 남은 자료인지 (날짜 하나를 골라 넣은 것은 뺌)."""
        st = self.db.one("SELECT registered, (SELECT COUNT(*) FROM events e WHERE e.item_id = items.id AND e.done = 0 AND e.picked = 0) AS n "
                         "FROM items WHERE id = ?", (iid,))
        return bool(st and not st["registered"] and st["n"])

    def register_item(self, cid, item_id):
        """수신함에서 체크하는 것과 같음: 이 자료의 일정을 달력·브리핑에 넣음."""
        it = self.db.one("SELECT id, title, body, source, received_at, registered FROM items WHERE id = ?", (item_id,))
        if not it:
            return self.reply(cid, "없는 자료입니다.")
        if it["registered"]:
            return self.reply(cid, "이미 달력에 들어 있습니다.")
        if it["source"] == "cool":   # 쪽지는 날짜마다 그 일의 이름으로 (쪽지 제목 하나로 모두 똑같이 보였음, 12-28). 쪽지 창에서 날짜를 누른 것과 같은 이름
            for d in memodates.memo_dates(self.db, it):
                if d["candidate"] and not d["added"]:
                    self.db.execute("UPDATE events SET text = ?, time = COALESCE(time, ?), picked = 1 WHERE id = ? AND picked = 0",
                                    (d["text"], d["time"], d["candidate"]["id"]))
        self.db.execute("UPDATE items SET registered = 1 WHERE id = ?", (item_id,))
        n = self.db.one("SELECT COUNT(*) AS n FROM events WHERE item_id = ?", (item_id,))["n"]
        return self.reply(cid, f"📅 '{cut(self.mask(it['title']), 30)}' 일정 {n}건을 달력에 넣었습니다. (취소는 업무 데스크 달력에서 지우세요)")

    # ---- 원문·파일 (달라고 할 때만) ----
    def set_refs(self, ids):
        self.db.set_meta("telegram_refs", list(ids)[:100])

    def ref_number(self, item_id):
        ids = self.db.get_meta("telegram_refs") or []
        return ids.index(item_id) + 1 if item_id in ids else "번호"

    def ref_item(self, n):
        ids = self.db.get_meta("telegram_refs") or []
        return ids[n - 1] if 0 < n <= len(ids) else None

    def send_original(self, cid, item_id):
        it = self.db.one("SELECT id, title, body, source, received_at FROM items WHERE id = ?", (item_id,))
        if not it:
            return self.reply(cid, "없는 자료입니다.")
        head = f"📄 [{SOURCE_NAMES.get(it['source'], it['source'])}] {it['title']}\n{it['received_at'][:16]}\n\n"
        body = it["body"] or ""
        buttons = self.cool_reply_buttons(it)
        if self.pdf_ready(item_id):   # 글만으로 보기 힘든 hwp·pdf 는 PDF 로도 (0.6.17)
            buttons = (buttons or []) + [[{"text": "📄 PDF 로 보기", "callback_data": f"pdf:{item_id}"}]]
        if len(body) > TEXT_AS_FILE:   # 아주 길면 글 파일로
            name = re.sub(r'[\\/:*?"<>|]', "_", it["title"])[:60] + ".txt"
            self.send_file(cid, name, body.encode("utf-8"), caption=head.strip())
            if buttons:   # 파일에는 단추를 달 수 없어 짧은 글로
                self.send("아래 단추로 답장하거나 PDF 로 볼 수 있습니다." if self.pdf_ready(item_id)
                          else "이 쪽지에 답장하려면 아래 단추를 누르세요.", cid, buttons)
            return head + f"(원문 {len(body):,}자 — 글 파일로 보냄)"
        parts = [AS_IS + p for p in chunks(head + body)]   # 달라고 한 원문은 이름도 그대로
        for i, part in enumerate(parts):
            self.send(part, cid, buttons if i == len(parts) - 1 else None)   # 단추는 마지막 조각에만
        return head + body

    def send_item_file(self, cid, item_id):
        it = self.db.one("SELECT id, title, file_path FROM items WHERE id = ?", (item_id,))
        if not it:
            return self.reply(cid, "없는 자료입니다.")
        p = item_file(self.config, it["file_path"], self.db)
        if not p:
            hint = f" 쿨메신저 쪽지의 첨부는 '첨부 {self.ref_number(item_id)}'." if self.config["telegram_cool_send"] else ""
            return self.reply(cid, "원본 파일이 없습니다 (쿨메신저 쪽지이거나 폴더에서 옮겨짐). '원문' 으로 글을 받으세요." + hint)
        if p.stat().st_size > FILE_LIMIT:
            return self.reply(cid, "파일이 너무 커서 텔레그램으로 보낼 수 없습니다 (50MB).")
        self.send_file(cid, p.name, p.read_bytes(), caption=it["title"][:200])
        return f"📎 {p.name}"

    def cool_has_files(self, item_id):
        """[📎 첨부 받기] 단추를 달 자료인지: 첨부 파일이 있는 쿨메신저 쪽지이고 쿨메신저 창 조작이 켜져 있음 (0.6.109)."""
        if not self.config["telegram_cool_send"]:
            return False
        it = self.db.one("SELECT source, body FROM items WHERE id = ?", (item_id,))
        return bool(it) and it["source"] == "cool" and bool(coolmsg.files_in_text(it["body"]))

    def pdf_ready(self, item_id):
        """[📄 PDF] 단추를 달 자료인지: PDF·hwp·hwpx·xlsx 원본 파일이 있는 자료 (쿨메신저 쪽지는 cool_buttons 가 따로)."""
        fp = self.db.one("SELECT file_path FROM items WHERE id = ?", (item_id,))
        p = fp and item_file(self.config, fp["file_path"], self.db)
        return bool(p) and p.suffix.lower() in (".pdf",) + preview.EXTENSIONS

    def send_item_pdf(self, cid, item_id):
        """자료를 PDF 로 보냄 (선생님 요청 2026-11-20 "첨부파일에서 추출한 글자만 나와서 보기 힘들어 … pdf로 볼 수 있게").
        원본 파일 받기와 같이 누를 때만 보냄. PDF 는 그대로, hwp·hwpx·xlsx 는 이 PC 의 한글·엑셀로 바꿈(preview, 원본은 그대로).
        쿨메신저 쪽지는 첨부를 쿨메신저로 받아 바꿈 ('첨부 n' 과 같은 길)."""
        it = self.db.one("SELECT id, title, source, file_path FROM items WHERE id = ?", (item_id,))
        if not it:
            return self.reply(cid, "없는 자료입니다.")
        if it["source"] == "cool" and not item_file(self.config, it["file_path"], self.db):
            return self.begin_cool_attach(cid, item_id, pdf=True)
        p = item_file(self.config, it["file_path"], self.db)
        if not p:
            return self.reply(cid, "원본 파일이 없어 PDF 로 볼 수 없습니다. '원문' 으로 글을 받으세요.")
        ext = p.suffix.lower()
        if ext not in (".pdf",) + preview.EXTENSIONS:
            return self.reply(cid, f"{ext or '이'} 파일은 PDF 로 바꿀 수 없습니다 (hwp·hwpx·xlsx·pdf 만). "
                                   f"'파일 {self.ref_number(item_id)}' 로 원본을 받으세요.")
        if p.stat().st_size > FILE_LIMIT:
            return self.reply(cid, "파일이 너무 커서 텔레그램으로 보낼 수 없습니다 (50MB).")
        if ext == ".pdf":
            self.send_file(cid, p.name, p.read_bytes(), caption=it["title"][:200])
            return f"📄 {p.name}"
        self.reply(cid, "⏳ 이 PC 의 한글·엑셀로 PDF 로 바꾸는 중… (1분쯤 걸릴 수 있습니다)")
        if self.sync:
            return self._send_pdf(cid, p, it["title"])
        self.background(self._send_pdf, (cid, p, it["title"]), "telegram-pdf", action="upload_document")
        return "바꾸는 중"

    def _send_pdf(self, cid, p, title):
        try:
            data = self.to_pdf(p)
        except preview.PreviewError as e:
            return self.reply(cid, f"⚠ PDF 로 바꾸지 못했습니다: {e}\n'파일 n' 으로 원본을 받을 수 있습니다.")
        except Exception as e:
            applog.exception("telegram", "PDF 바꾸기", e)
            return self.reply(cid, "⚠ PDF 로 바꾸는 중 오류가 났습니다. '파일 n' 으로 원본을 받을 수 있습니다.")
        try:
            self.send_file(cid, Path(p.name).stem + ".pdf", data, caption=(title or "")[:200])
        except Exception as e:
            self.note_error(e, "PDF 보내기")
            return self.reply(cid, "⚠ PDF 를 텔레그램으로 보내지 못했습니다.")
        return f"📄 {Path(p.name).stem}.pdf"
