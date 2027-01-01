"""텔레그램 봇: 수집 알림·쿨메신저 사진·AI 요약 보내기·이름 가리기·업데이트 알림.

Bot 이 이 클래스를 물려받아 씁니다 (desk/telegram.py).
"""

from .. import shortmemo
from .common import *  # noqa: F401,F403  명령 낱말·한도·도우미 함수
from .alert import RED, QUIET, BUNDLE, memo_level   # 알리기 한 곳·소리 규칙 (텔레그램 개편 T1)

UPDATE_NOTE_LOCK = threading.Lock()   # 새 버전 알림을 두 곳에서 동시에 보내지 않게


class NotifyMixin:
    def mask(self, text):
        """텔레그램으로 나가는 글의 학생 이름: 설정 '텔레그램에서 학생 이름 가리기' 를 켰을 때만 가림.
        0.5.93 선생님 결정(2026-11-11): 선생님 본인 채팅(연결된 chat_id 하나)이라 기본은 그대로 씀."""
        if not self.config["telegram_mask_names"]:
            return text or ""
        return self.mask_always(text)

    def mask_always(self, text):
        """설정과 관계없이 가림 — 기록(db.log)·오류 문구처럼 텔레그램 밖에도 남는 글."""
        return ai.blank_names(text or "", [s["name"] for s in self.db.students()])

    def student_name(self, name):
        """증 발급 답장의 학생 이름 (설정을 켜면 '김○○')."""
        return masked(name) if self.config["telegram_mask_names"] else (name or "").strip()

    def collect_message(self, stats, today=None, skip=()):
        """수집 결과 알림 (0.5.39). 새 자료가 없으면 None.
        적을 때는 마감이 있는 것·에듀파인 공문을 위에 두고 보낸 사람·무엇을 언제까지인지를 함께,
        많을 때(처음 연결 등)는 한 줄 요약과 가까운 마감만.

        skip: 뒤이어 AI 요약 글(🤖)로 따로 가는 쿨메신저 쪽지 (0.6.12). 같은 쪽지가 알림과 요약에 두 번 나와
        '비슷한 글이 두 번 온다'(선생님 2026-11-20)가 되지 않게 알림 목록에서 뺌. 다 빠지면 None.
        번호는 알림 목록 다음부터 이어 붙여 요약 글의 'n번'·'원문 n'·'답장 n' 이 그대로 통함."""
        if not stats.get("items"):
            return None
        today = today or date.today()
        detail = self.config["telegram_detail"]
        ids = list(stats.get("new_ids") or [])
        skip = [i for i in skip if i in ids]
        ids = [i for i in ids if i not in skip]
        n_all = stats["items"] - len(skip)
        if n_all <= 0 or (skip and not ids):
            self.set_refs(skip)
            return None
        head = f"📥 새 자료 {n_all}건"
        tail = f"\n🤖 쿨메신저 쪽지 {len(skip)}건은 아래 AI 요약으로 따로 보냅니다." if skip else ""
        if detail == "counts" or not ids:
            if skip:
                self.set_refs(skip)
            return head + (f" · ⏰ 마감 후보 {stats['deadlines']}건" if stats.get("deadlines") and not skip else "") + tail
        marks = ",".join("?" * len(ids))
        rows = self.db.query(f"SELECT id, source, title, body, received_at, summary FROM items WHERE id IN ({marks})", ids)
        by_src = {}
        for r in rows:
            by_src[r["source"]] = by_src.get(r["source"], 0) + 1
        if len(by_src) > 1 or n_all > BATCH_LIMIT:
            head += " (" + " · ".join(f"{SOURCE_NAMES.get(s, s)} {c}" for s, c in by_src.items()) + ")"
        soon = {}   # 자료별 가장 가까운 마감 (90일 안)
        for e in self.db.query(
                f"SELECT item_id, date, end_date, time, text FROM events WHERE item_id IN ({marks}) AND kind = 'deadline' "
                "AND done = 0 AND COALESCE(end_date, date) >= ? AND COALESCE(end_date, date) <= ? "
                "ORDER BY COALESCE(end_date, date), COALESCE(time, '99')",
                ids + [today.isoformat(), (today + timedelta(days=90)).isoformat()]):
            soon.setdefault(e["item_id"], e)
        rows.sort(key=lambda r: r["received_at"], reverse=True)
        rows.sort(key=lambda r: ((0, soon[r["id"]]["end_date"] or soon[r["id"]]["date"]) if r["id"] in soon
                                 else (1 if r["source"] == "edufine" else 2, "")))
        big = n_all > BATCH_LIMIT
        shown = [r for r in rows if r["id"] in soon][:3] if big else rows[:5]
        lines = [head]
        if big:
            lines.append("한꺼번에 많이 들어와 목록은 줄였습니다. 전부는 업무 데스크 받은 자료에서 보세요.")
            if shown:
                lines.append("\n⏰ 가까운 마감")
        for n, r in enumerate(shown, 1):
            sender = sender_of(r["body"])
            lines.append(f"{n}. [{SOURCE_NAMES.get(r['source'], r['source'])}] {cut(self.mask(r['title']), 40)}"
                         + (f" · {self.mask(sender)}" if sender else ""))
            e = soon.get(r["id"])
            if e:
                end = e["end_date"] or e["date"]
                days = (date.fromisoformat(end) - today).days
                what = cut(self.mask(e["text"]), 40)
                same = what.rstrip("…") in r["title"] or r["title"][:30] in what
                lines.append(f"   ⏰ {fmt_day(end, today)}{' ' + e['time'] if e['time'] else ''}"
                             + (f" (D-{days})" if days > 2 else "") + ("" if same else f" · {what}"))
            elif detail == "summary":
                summary = json.loads(r["summary"] or "[]")
                if summary:
                    lines.append("   " + cut(self.mask(summary[0]), 60))
        if len(rows) > len(shown) and not big:
            lines.append(f"그 외 {len(rows) - len(shown)}건")
        self.set_refs([r["id"] for r in shown] + skip)
        return "\n".join(lines) + tail

    def send_collect_photos(self, stats):
        """새 쿨메신저 쪽지에 든 사진을 텔레그램으로도 보냄 (사용자 요청 2026-11-02, 설정 telegram_photos).
        쪽지 안 그림·허용한 폴더의 PC 파일·인터넷 주소 사진(이 PC 가 내려받아 보냄, 0.6.2). 한 번에 최대 10장.
        이번에 새로 들어온 쪽지(new_ids)만, 그중 받은 지 PHOTO_DAYS 일 안의 것만 — 밀린 옛 사진이 한꺼번에 가지 않게 (12-25).
        못 보낸 사진이 있으면 몇 장인지 알려 줌 (예전에는 못 읽은 사진을 말없이 건너뜀)."""
        ids = list(stats.get("new_ids") or [])
        if not (ids and self.chat_id and self.read_image and self.config["telegram_photos"]):
            return 0
        rows = self.db.query(
            f"SELECT id, title, images, received_at FROM items WHERE source = 'cool' AND images IS NOT NULL AND id IN ({','.join('?' * len(ids))}) "
            "ORDER BY received_at", ids)
        sent = left = failed = old = 0
        since = (datetime.now() - timedelta(days=PHOTO_DAYS)).strftime("%Y-%m-%d %H:%M:%S")
        for r in rows:
            try:
                srcs = json.loads(r["images"] or "[]")
            except ValueError:
                continue
            if (r["received_at"] or "") < since:
                old += len(srcs)
                continue
            for i, src in enumerate(srcs, 1):
                if sent >= PHOTO_LIMIT:
                    left += 1
                    continue
                try:
                    found = self.read_image(src)
                    if not found:
                        failed += 1
                        continue
                    data, ctype = found
                    ext = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}.get(ctype)
                    caption = f"📷 {cut(self.mask(r['title']), 50)}" + (f" ({i}/{len(srcs)})" if len(srcs) > 1 else "")
                    if ext and len(data) <= 10 * 1024 * 1024:
                        try:
                            self.alert_file("쪽지 사진", f"photo{ext}", data, caption=caption, photo=True)
                        except (urllib.error.HTTPError, RuntimeError):   # 텔레그램이 사진으로 못 받는 그림(너무 길쭉함 등)은 파일로 다시
                            self.alert_file("쪽지 사진", f"photo{ext}", data, caption=caption)
                    else:   # gif·bmp·10MB 넘는 그림은 파일로
                        ext = ext or {"image/gif": ".gif", "image/bmp": ".bmp"}.get(ctype, ".bin")
                        self.alert_file("쪽지 사진", f"photo{ext}", data, caption=caption)
                    sent += 1
                except Exception as e:   # 하나가 실패해도 다음 사진은 보내고, 까닭은 기록에
                    failed += 1
                    self.note_error(e, "쪽지 사진 보내기")
        if failed or old:   # 제목·주소는 적지 않음 (개수만)
            self.db.log("텔레그램 쪽지 사진: " + ", ".join(
                ([f"{failed}장 보내지 못함"] if failed else []) + ([f"받은 지 {PHOTO_DAYS}일 넘은 {old}장은 보내지 않음"] if old else [])),
                "warn" if failed else "info")
        notes = []
        if left:
            notes.append(f"사진 {left}장은 한 번에 {PHOTO_LIMIT}장까지라 보내지 않았습니다")
        if failed:
            notes.append(f"사진 {failed}장은 읽지 못해 보내지 못했습니다")
        if notes:
            self.alert(QUIET, "사진 안내", "📷 " + ", ".join(notes) + ". 업무 데스크 받은 자료에서 보세요.")
        return sent

    def cool_photo_targets(self, stats):
        """그림 파일(jpg 등)이 첨부된 새 쿨메신저 쪽지 id (켜져 있지 않으면 [])."""
        ids = list(stats.get("new_ids") or [])
        if not (ids and self.chat_id and self.config["telegram_photos"] and self.config["telegram_cool_send"]
                and self.config["telegram_cool_photo_fetch"]):
            return []
        rows = self.db.query(f"SELECT id, body FROM items WHERE source = 'cool' AND id IN ({','.join('?' * len(ids))}) "
                             "ORDER BY received_at, id", ids)
        return [r["id"] for r in rows
                if any(Path(f).suffix.lower() in coolmsg.IMAGE_EXTS for f in coolmsg.files_in_text(r["body"]))]

    def send_cool_attached_photos(self, stats):
        """새 쪽지에 그림이 파일로 붙어 오면 이 PC 의 쿨메신저로 받아(메시지관리함 → 모든파일 저장) 그림만 보냄
        (선생님 2026-11-20 "여전히 그림이 전송이 안돼": 학교 쿨메신저는 그림을 쪽지 글이 아니라 첨부(FilePath)로 보냄.
        첨부는 이 PC 에 없고 쿨메신저로 받아야 생김). 사진 자동 전송(telegram_photos)의 연장이라 그림만 자동,
        hwp 등 다른 첨부는 받은 파일 폴더에만 두고 텔레그램에는 달라고 할 때만 (원본 규칙). 한 번에 쪽지 COOL_PHOTO_LIMIT 건.
        0.6.109 기본 끔 (선생님 2026-12-03 "쿨메신저 직접 봐야 읽음"): 받으려면 메시지관리함에서 그 쪽지를 눌러야 해서
        선생님이 보기 전에 '읽음'으로 바뀜. 끈 동안은 알림의 [📎 첨부 받기] 단추로 그때그때 받음."""
        picked = self.cool_photo_targets(stats)
        if not picked:
            return 0
        if self.sync:
            return self._cool_photos(picked)
        threading.Thread(target=self._cool_photos, args=(picked,), name="telegram-coolphotos", daemon=True).start()
        return len(picked[:COOL_PHOTO_LIMIT])

    def _cool_photos(self, ids):
        sent = 0
        for iid in ids[:COOL_PHOTO_LIMIT]:
            try:
                sent += self._cool_photo_one(iid)
            except Exception as e:   # 하나가 실패해도 다음 쪽지는
                self.note_error(e, "쪽지 그림 첨부")
        if len(ids) > COOL_PHOTO_LIMIT:
            self.alert(QUIET, "그림 첨부 안내", f"📷 그림이 붙은 쪽지 {len(ids) - COOL_PHOTO_LIMIT}건은 한 번에 {COOL_PHOTO_LIMIT}건까지라 받지 않았습니다. "
                      "'쪽지' 목록에서 '첨부 n' 으로 받을 수 있습니다.")
        return sent

    def _cool_photo_one(self, item_id):
        it = self.db.one("SELECT id, title, body, received_at FROM items WHERE id = ?", (item_id,))
        if not it:
            return 0
        m = P_COOL_SENDER.search(it["body"] or "")
        n = self.ref_number(item_id)
        label = f"{n}번 쪽지" if isinstance(n, int) else f"쪽지 '{cut(self.mask(it['title']), 30)}'"
        retry = [[{"text": "📎 첨부 받기", "callback_data": f"ca:{item_id}"}]]
        files = None
        # 다른 쿨메신저 창 조작(답장·첨부 받기)이 끝나거나 선생님 손이 잠깐 쉴 때까지 기다림.
        # 선생님이 시키지 않은 자동 받기라 auto=True: 타자 치는 중에는 창을 띄우지 않음 (0.6.109, 대기 쪽지와 같은 ready())
        for attempt in range(COOL_PHOTO_TRIES):
            try:
                files = coolsend.fetch_attachments(it["title"], it["received_at"], m.group(1) if m else "",
                                                   ui=self.cool_attach_ui, log=self.db.log,
                                                   names=coolmsg.files_in_text(it["body"]), auto=True)
                break
            except coolsend.SendError as e:
                waiting = isinstance(e, (coolsend.Busy, coolsend.Active))
                if waiting and attempt < COOL_PHOTO_TRIES - 1 and not self.stop_event.wait(0.01 if self.sync else 15):
                    continue
                if isinstance(e, coolsend.Active):
                    self.alert(QUIET, "그림 첨부 안내", f"📷 {label}에 그림 첨부가 있습니다. 선생님이 PC 를 쓰고 있어 저절로 받지 않았습니다. "
                              f"아래 단추로 받을 수 있습니다 ({COOL_READ_NOTE.rstrip('.')}).", buttons=retry)
                else:
                    self.alert(QUIET, "그림 첨부 안내", f"📷 {label}의 그림 첨부를 받지 못했습니다: {e}", buttons=retry)
                return 0
        if files is None:
            return 0
        files, where = self.sort_attachments(files, it)
        pics = [p for p in files if p.suffix.lower() in coolmsg.IMAGE_EXTS]
        others = len(files) - len(pics)
        sent = 0
        for i, p in enumerate(pics[:PHOTO_LIMIT], 1):
            try:
                data = p.read_bytes()
            except OSError:
                continue
            caption = f"📷 {cut(self.mask(it['title']), 50)}" + (f" ({i}/{len(pics)})" if len(pics) > 1 else "")
            ext = p.suffix.lower()
            try:
                if ext in (".jpg", ".jpeg", ".png", ".webp") and len(data) <= 10 * 1024 * 1024:
                    try:
                        self.alert_file("그림 첨부", p.name, data, caption=caption, photo=True)
                    except (urllib.error.HTTPError, RuntimeError):   # 사진으로 못 받는 그림은 파일로
                        self.alert_file("그림 첨부", p.name, data, caption=caption)
                elif len(data) <= FILE_LIMIT:
                    self.alert_file("그림 첨부", p.name, data, caption=caption)
                else:
                    continue
                sent += 1
            except (urllib.error.URLError, OSError, RuntimeError) as e:
                self.note_error(e, "쪽지 그림 보내기")
        notes = []
        if sent < len(pics):
            notes.append(f"그림 {len(pics) - sent}장은 보내지 못했습니다")
        if others and not where:
            notes.append(f"다른 첨부 {others}개는 PC 의 받은 파일 폴더에 받아 두었습니다")
        elif others:
            notes.append(f"다른 첨부 {others}개도 받았습니다")
        if notes or where:
            self.alert(QUIET, "그림 첨부 안내", f"📷 {label}: " + (", ".join(notes) + "." if notes else "그림을 보냈습니다.") + where, buttons=[[{"text": "📄 첨부 PDF 로 보기", "callback_data": f"pdf:{item_id}"},
                                {"text": "📎 첨부 받기", "callback_data": f"ca:{item_id}"}]] if others else None)
        return sent

    def send_collect_texts(self, stats, skip=()):
        """새 쿨메신저 쪽지의 원문을 텔레그램으로도 보냄 (선생님이 설정 telegram_cool_text 를 켠 경우만, 0.5.61).
        원문은 가리지 않고 그대로 (원문 규칙). 한 번에 최대 5건, 긴 글은 나눠 보냄.
        skip: AI 요약 글로 가는 쪽지 (0.6.14). 그 쪽지의 원문은 요약 글 아래에 붙여 한 글로 보냄 (따로 두 번 오지 않게)."""
        ids = [i for i in (stats.get("new_ids") or []) if i not in skip]
        if not (ids and self.chat_id and self.config["telegram_cool_text"]):
            return 0
        rows = self.db.query(
            f"SELECT id, title, body, received_at FROM items WHERE source = 'cool' AND id IN ({','.join('?' * len(ids))}) "
            "ORDER BY received_at", ids)
        sent = 0
        for r in rows[:5]:
            body = (r["body"] or "").strip()
            if not body:
                continue
            head = self.cool_text_head(r["title"], body)
            buttons = self.cool_reply_buttons({"id": r["id"], "source": "cool", "body": r["body"]})
            level, why = memo_level(self.db, r["id"])
            for k in range(0, len(body), 3500):
                text = AS_IS + (head + "\n\n" if k == 0 else "") + body[k:k + 3500]
                if k + 3500 >= len(body):   # 소리·단추는 마지막 조각에만
                    self.alert(level, "쪽지 원문", text, buttons=buttons, item_id=r["id"], why=why, again=True)
                else:
                    self.send(text, silent=True)
            sent += 1
        if len(rows) > 5:
            self.alert(QUIET, "쪽지 안내", f"📨 쪽지 {len(rows) - 5}건의 원문은 업무 데스크 받은 자료에서 보세요.")
        return sent

    def cool_text_head(self, title, body):
        """원문 전달 글의 머리줄. 제목이 쪽지 첫 줄과 같으면(쿨메신저는 첫 줄이 제목) 다시 쓰지 않음 (0.6.14)."""
        t = (title or "").strip().rstrip("…").strip()
        if not t or body.lstrip().startswith(t):
            return "📨 쿨메신저 쪽지 원문"
        return f"📨 쿨메신저 쪽지 · {self.mask(title)}"

    def send_cool_summaries(self, stats):
        """새 쿨메신저 쪽지를 이 PC 의 AI 로 다섯 칸(보낸 사람·업무 내용·마감 기한·첨부파일·긴급 여부) 요약해 보냄
        (선생님 요청 2026-11-17, 설정 telegram_cool_summary · AI 를 켠 경우만).

        - 요약은 화면과 같은 항목별 AI 대기열(ItemJob)로 만듦: LM Studio 는 한 번에 한 건, 만든 요약은 수신함에도 남음.
          선생님이 시킨 것과 같아 '수업 시간에만' 규칙과 관계없이 바로 만듦.
        - AI 에는 학생 이름을 가려 보내고(127.0.0.1 로만), 받은 요약에서도 가림 (ai.summarize_item).
        - 원문은 보내지 않음 (원문은 telegram_cool_text 를 켰거나 [원문] 단추를 누를 때만, 사용자 결정 2026-10-28).
        - 요약이 COOL_SUMMARY_WAIT 안에 안 끝나거나 실패하면 그 쪽지는 이유 한 줄과 [원문] 단추만 보냄.
          수집 알림·사진·원문 전달은 이것과 따로 먼저 나가므로 요약이 늦어도 막히지 않음.
        """
        picked = self.cool_summary_targets(stats)
        if not picked:
            return 0
        if self.sync:
            return self._cool_summaries(picked)
        threading.Thread(target=self._cool_summaries, args=(picked,), name="telegram-coolsummary", daemon=True).start()
        return len(picked[:COOL_SUMMARY_LIMIT])

    def cool_summary_targets(self, stats):
        """AI 요약 글로 보낼 새 쿨메신저 쪽지 (최신 것부터). 켜져 있지 않으면 []."""
        ids = list(stats.get("new_ids") or [])
        if not (ids and self.chat_id and self.item_ai and self.config["telegram_cool_summary"] and self.config["ai_enabled"]
                and self.config["telegram_detail"] != "counts"):
            return []
        rows = self.db.query(
            f"SELECT id FROM items WHERE source = 'cool' AND TRIM(body) != '' AND id IN ({','.join('?' * len(ids))}) "
            "ORDER BY received_at DESC, id DESC", ids)
        return [r["id"] for r in rows]

    def _cool_summaries(self, ids):
        try:
            return self._cool_summaries_run(ids)
        except Exception as e:   # 뒤에서 도는 일이 조용히 죽지 않게
            self.note_error(e, "쪽지 AI 요약")
            return 0

    def _cool_summaries_run(self, ids):
        more = len(ids) - COOL_SUMMARY_LIMIT
        ids = ids[:COOL_SUMMARY_LIMIT]
        sent = 0
        for iid in [i for i in ids if self.short_memo(i)]:   # 짧은 쪽지는 AI 를 부르지 않음 (원문은 켠 경우만)
            ids.remove(iid)
            sent += self._send_cool_short(iid)
        for iid in reversed(ids):   # 대기열 맨 앞에 하나씩 세우므로 거꾸로 넣어야 최신 쪽지가 먼저
            try:
                self.item_ai.start(iid)
            except ai.AIError:
                pass
        deadline = time.monotonic() + self.cool_summary_wait
        waiting = list(ids)
        while waiting:
            for iid in list(waiting):
                st = self.item_ai.status(iid)
                if st.get("running") or st.get("queued"):
                    continue
                waiting.remove(iid)
                sent += self._send_cool_summary(iid, st.get("error"))
            if not waiting or time.monotonic() >= deadline or self.stop_event.wait(0.05 if self.sync else 1):   # 시험(sync)은 촘촘히
                break
        for iid in waiting:   # 너무 늦음: 요약은 뒤에서 마저 만들어 수신함에 남음
            sent += self._send_cool_summary(iid, "요약이 늦어 기다리지 않았습니다 (PC 의 AI 가 바쁨)", late=True)
        if more > 0:
            self.alert(QUIET, "쪽지 안내", f"🤖 쪽지 {more}건은 한 번에 {COOL_SUMMARY_LIMIT}건까지라 요약해 보내지 않았습니다. 업무 데스크 받은 자료에서 보세요.")
        return sent

    @staticmethod
    def memo_text(body):
        """쪽지 글에서 끝의 '(보낸 사람: …)' 줄을 뺀 것과 보낸 사람 ('이름(이름)' 은 이름만)."""
        body = (body or "").strip()
        m = P_COOL_SENDER.search(body)
        if not m:
            return body, ""
        name = m.group(1).strip()
        same = re.fullmatch(r"(.+?)\s*\(\s*\1\s*\)", name)
        return body[:m.start()].strip(), (same.group(1) if same else name)

    def short_memo(self, item_id):
        it = self.db.one("SELECT source, body, file_path FROM items WHERE id = ?", (item_id,))
        return bool(it) and shortmemo.is_short(it["source"], it["body"], it["file_path"])

    def cool_buttons(self, item_id, body, original=True, files=False):
        """쪽지 글 아래 단추: [원문 보기] [↩ 답장 보내기] / [📄 첨부 PDF 로 보기] / [📅 일정 등록]."""
        row = [{"text": "원문 보기", "callback_data": f"o:{item_id}"}] if original else []
        reply = self.cool_reply_buttons({"id": item_id, "source": "cool", "body": body})
        if reply:
            row += reply[0]   # (0.6.9)
        buttons = [row] if row else []
        if files and self.config["telegram_cool_send"]:   # 첨부를 쿨메신저로 받아 PDF 로 (0.6.17)
            buttons.append([{"text": "📄 첨부 PDF 로 보기", "callback_data": f"pdf:{item_id}"},
                            {"text": "📎 첨부 받기", "callback_data": f"ca:{item_id}"}])
        if self.has_candidates(item_id):   # 알림 목록에서 빠지므로 [📅 일정 등록] 도 여기에 (0.6.12)
            buttons.append([{"text": "📅 일정 등록", "callback_data": f"rg:{item_id}"}])
        return buttons or None

    def _send_cool_short(self, item_id):
        """짧은 쪽지: 요약 대신 원문 한 글 (보낸 사람은 머리줄에 한 번만).
        원문 전달(telegram_cool_text)이 꺼져 있어도 보냄 (선생님 2026-12-23 "짧은 쪽지는 원문으로 보내도 되").
        그때는 '학생 이름 가리기' 설정을 요약처럼 따름."""
        it = self.db.one("SELECT id, body FROM items WHERE id = ?", (item_id,))
        if not it:
            return 0
        text, sender = self.memo_text(it["body"])
        n = self.ref_number(item_id)
        head = f"📨 쿨메신저 쪽지{' ' + str(n) + '번' if isinstance(n, int) else ''}" + (f" · 👤 {sender}" if sender else "")
        if not self.config["telegram_cool_text"]:
            text = self.mask(text)
        else:
            text = AS_IS + text
        level, why = memo_level(self.db, item_id)
        self.alert(level, "짧은 쪽지", f"{head}\n{text}", item_id=item_id, why=why, again=True,
                   buttons=self.cool_buttons(item_id, it["body"], original=False, files=bool(coolmsg.files_in_text(it["body"]))))
        return 1

    def _send_cool_summary(self, item_id, error=None, late=False):
        it = self.db.one("SELECT id, title, body, ai_summary, ai_summary_hash FROM items WHERE id = ?", (item_id,))
        if not it:
            return 0
        body = (it["body"] or "").strip()
        fresh = it["ai_summary"] and it["ai_summary_hash"] == ai.body_hash(it["body"])
        failed = bool(late or error or not fresh)
        # 요약이 가면 요약만 (원문은 [원문 보기] 단추로, 선생님 2026-11-20 "여전히 요약과 원문이 같이 와", 0.6.16).
        # 원문 전달(telegram_cool_text)을 켰어도 요약이 없을 때만 원문을 붙임
        with_text = bool(self.config["telegram_cool_text"] and body and failed)
        fields = None if failed else ai.cool_fields(it["ai_summary"], it["body"])
        has_files = bool(coolmsg.files_in_text(it["body"]) or (fields and fields["files"]))
        buttons = self.cool_buttons(item_id, it["body"], original=not with_text, files=has_files)
        original = f"{AS_IS}\n\n📨 원문\n{body}" if with_text else ""   # 원문은 가리지 않고 그대로 (원문 규칙), 긴 글은 send 가 나눔
        n = self.ref_number(item_id)
        head = f"🤖 쿨메신저 쪽지{' ' + str(n) + '번' if isinstance(n, int) else ''} · {cut(self.mask(it['title']), 40)}"
        level, why = memo_level(self.db, item_id, ai_text="" if failed else it["ai_summary"])   # 낱말 규칙 먼저, AI 는 올리기만
        if failed:
            reason = error or "요약을 만들지 못했습니다"
            self.alert(level, "쪽지 요약", f"{head}\n⚠ AI 요약 없음: {self.mask_always(reason)[:120]}"
                       + (original or "\n원문은 아래 단추로 받을 수 있습니다."), buttons=buttons, item_id=item_id, why=why, again=True)
            return 0
        if not fields:   # 모델이 다섯 칸 형식을 따르지 않음: 받은 요약을 그대로
            self.alert(level, "쪽지 요약", f"{head}\n{self.mask(it['ai_summary']).strip()[:900]}{original}",
                       buttons=buttons, item_id=item_id, why=why, again=True)
            return 1
        # 다섯 칸이 읽히면 머리줄에 제목(=쪽지 첫 줄)을 다시 쓰지 않음: 업무 내용과 겹침 (0.6.16)
        lines = [f"🤖 쿨메신저 쪽지{' ' + str(n) + '번' if isinstance(n, int) else ''}"]
        for key, label in COOL_SUMMARY_MARKS:
            value = fields[key] or ("모름" if key == "sender" else "없음")
            if key == "urgent":
                label = "🚨 긴급 여부" if value == "긴급" else "✅ 긴급 여부"
            lines.append(f"{label}: {cut(self.mask(value), 200)}")
        self.alert(level, "쪽지 요약", "\n".join(lines) + original, buttons=buttons, item_id=item_id, why=why, again=True)
        return 1

    def notify_collect(self, stats, reason):
        if self.config["telegram_detail"] == "counts":   # '개수만': 쪽지 요약·원문·사진도 보내지 않음 (12-28 점검 TG15)
            return self.notify_counts(stats, reason)
        try:
            skip = self.cool_summary_targets(stats)[:COOL_SUMMARY_LIMIT]   # AI 요약 글로 따로 가는 쪽지 (0.6.12)
        except Exception:
            skip = []
        try:
            self.send_collect_photos(stats)
        except Exception as e:   # 사진 전달이 실패해도 알림은 보냄
            self.note_error(e, "쪽지 사진 보내기")
        try:
            self.send_collect_texts(stats, skip=skip)
        except Exception:
            pass   # 원문 전달이 실패해도 알림은 보냄
        if reason != "telegram":   # 명령에 대한 답장이면 이미 보냄
            msg = self.collect_message(stats, skip=skip)
            if msg and self.chat_id:
                ids = self.db.get_meta("telegram_refs", []) if stats.get("new_ids") else []
                shown = [i for i in ids if i not in skip]   # 요약 글에 단추가 따로 붙음
                buttons = self.item_buttons(shown, ids) if self.config["telegram_detail"] != "counts" else None
                level, red_id, why = self.list_level(shown)
                self.alert(level, "새 자료 목록", msg, buttons=buttons, item_id=red_id, why=why, again=True)
        try:
            self.send_cool_summaries(stats)   # 알림 뒤에 뒤에서 (요약이 늦어도 알림은 먼저)
        except Exception as e:
            self.note_error(e, "쪽지 AI 요약")
        try:
            self.send_cool_attached_photos(stats)   # 그림 파일이 붙은 쪽지: 쿨메신저로 받아 그림만 (0.6.17, 뒤에서)
        except Exception as e:
            self.note_error(e, "쪽지 그림 첨부")

    def _refresh_text(self):
        stats = self.collector.run("telegram")
        if stats.get("busy"):
            return "이미 수집 중입니다. 잠시 뒤 다시 보내 주세요."
        skip = self.cool_summary_targets(stats)[:COOL_SUMMARY_LIMIT]
        return (self.collect_message(stats, skip=skip)
                or (f"🤖 새 쿨메신저 쪽지 {len(skip)}건은 AI 요약으로 곧 보냅니다." if skip and stats.get("items") else "")
                or "새로 들어온 자료가 없습니다.")

    def _refresh(self, cid):
        try:
            text = self._refresh_text()
        except Exception as e:   # 수집 오류가 폴링·알림을 멈추지 않게
            self.note_error(e, "수집")
            text = "수집하다가 오류가 났습니다. 업무 데스크의 '기록'에서 원인을 볼 수 있습니다."
        try:
            self.send(text, cid)
        except Exception as e:
            self.note_error(e, "수집 결과 보내기")

    def update_buttons(self, version):
        return [[{"text": "⬆ 지금 업데이트", "callback_data": f"up:{version}"}]] if self.updates else None

    def send_update_offer(self, cid):
        """'업데이트' 명령: 새 버전을 확인해 있으면 [지금 업데이트] 단추."""
        if not self.updates:
            return self.reply(cid, "업데이트 기능을 쓸 수 없습니다.")
        st = self.updates.check()
        if st["error"]:
            return self.reply(cid, st["error"])
        if not st["portable"]:
            return self.reply(cid, f"지금 {st['current']} · 개발용 폴더는 텔레그램에서 업데이트할 수 없습니다 (git 으로 받으세요).")
        if not st["available"]:
            return self.reply(cid, f"✅ 최신 버전입니다 ({st['current']}).")
        text = f"⬆ 새 버전 {st['latest']} 이 있습니다 (지금 {st['current']})."
        self.send(text, cid, self.update_buttons(st["latest"]))
        return text

    def update_button(self, cid, kind, version, message_id):
        """up: 확인 묻기 → ua: 바꾸기 → (수집·AI 요약 중이면) uf: 중단하고 바꾸기. uc: 취소."""
        if not self.updates:
            return self.show(cid, message_id, "업데이트 기능을 쓸 수 없습니다.", [])
        if kind == "uc":
            return self.show(cid, message_id, "업데이트를 취소했습니다. 바뀐 것은 없습니다.", [])
        st = self.updates.state()
        if not (st["available"] and st["portable"]) or str(st["latest"]) != version:
            return self.show(cid, message_id, "새 버전 정보가 바뀌었거나 이미 처리했습니다. '업데이트' 를 다시 보내 확인하세요.", [])
        if kind == "up":
            return self.show(cid, message_id,
                             f"⬆ {st['current']} → {version} 으로 업데이트할까요?\n업무 데스크가 꺼졌다가 1~2분 뒤 다시 켜지며, 그동안 텔레그램도 멈춥니다. "
                             "다시 켜지면 알려 드립니다. 자료·설정은 그대로입니다.",
                             [[{"text": "업데이트 시작", "callback_data": f"ua:{version}"},
                               {"text": "취소", "callback_data": "uc:0"}]])
        self.show(cid, message_id, f"⬆ {st['current']} → {version} 업데이트를 시작합니다. 다시 켜지면 알려 드립니다.", [])
        self.db.set_meta("telegram_update_pending", version)
        self.db.set_meta("telegram_update_msg", message_id)   # 다시 켜지면 이 메시지를 '다시 켜짐'으로 고침 (개편 T3a)
        try:
            self.updates.apply(kind == "uf")
        except Exception as e:
            self.db.set_meta("telegram_update_pending", None)
            status = getattr(e, "status", None)
            message = getattr(e, "message", None) or self.describe_error(e)   # ApiError 의 글은 고정 문구, 그 밖은 예외 이름만
            buttons = ([[{"text": "중단하고 업데이트", "callback_data": f"uf:{version}"},
                         {"text": "취소", "callback_data": "uc:0"}]] if status == 409 else None)
            return self.reply(cid, f"⚠ 업데이트를 시작하지 못했습니다: {message}") if not buttons else \
                self.show(cid, None, f"⚠ {message}\n끝난 뒤 다시 보내거나, 중단해도 되면 아래 단추를 누르세요.", buttons)
        return "업데이트 시작"

    def announce_update_result(self):
        """텔레그램으로 시작한 업데이트가 끝나 다시 켜졌을 때 알림 (밖에서 보고 있어도 끝난 줄 알도록)."""
        target = self.db.get_meta("telegram_update_pending")
        failed = self.update_failed   # 화면에서 누르거나 켤 때 저절로 시작한 업데이트의 실패 (desk.py 가 켤 때 넣음)
        self.update_failed = None
        if not self.chat_id:
            return False
        if not target:
            return bool(failed) and self.alert(RED, "업데이트 실패", f"⚠ 업무 데스크를 {failed['version']} 으로 바꾸지 못해 {VERSION} 으로 다시 켰습니다.\n"
                                               f"까닭: {failed['why']}\n자료와 설정은 그대로입니다.", buttons=self.update_buttons(failed["version"]))
        self.db.set_meta("telegram_update_pending", None)
        mid, done = self.db.get_meta("telegram_update_msg"), f"✅ 업무 데스크가 {VERSION} 으로 업데이트되어 다시 켜졌습니다."
        self.db.set_meta("telegram_update_msg", None)
        if VERSION == target and mid:   # 누른 메시지를 고침: 새 메시지가 따로 가지 않음 (개편 T3a)
            try:
                self.api("editMessageText", {"chat_id": self.chat_id, "message_id": mid, "text": done}, timeout=15)
                return done
            except (urllib.error.URLError, OSError, RuntimeError):
                pass
        if VERSION == target:
            return self.alert(QUIET, "업데이트 끝남", done)
        return self.alert(RED, "업데이트 실패", f"⚠ 업데이트가 끝나지 않은 것 같습니다 (목표 {target}, 지금 {VERSION})."
                          + (f"\n까닭: {failed['why']}" if failed else " PC 의 업데이트 창을 확인하세요."))

    def announce_menu(self):
        """메뉴(아래 단추 판·'/' 목록·☰ 메뉴)가 바뀐 버전으로 처음 켜지면 새 아래 단추 판을 보낼 차례로 적음 (0.6.10).
        텔레그램은 아래 단추 판을 새로 보내기 전까지 예전 것을 그대로 두므로 바꿔 줘야 함. 텔레그램 개편 T5: 따로 '메뉴 바뀜'
        알림(17일에 3통)을 보내지 않고, 단추 없는 다음 메시지에 실음(alert.send) — 옛 판의 단추도 그대로 되므로 그동안 막히지 않음."""
        if not self.chat_id or self.db.get_meta("telegram_menu_sig") == MENU_SIG:
            return False
        self.db.set_meta("telegram_menu_pending", True)
        self.db.set_meta("telegram_menu_sig", MENU_SIG)
        return True

    def notify_update(self, info):
        """새 버전이 나왔다고 텔레그램으로 한 번 알림 (같은 버전은 다시 보내지 않음). 바꾸는 것은 화면에서 직접 눌러야 함."""
        version = str(info.get("version", ""))[:20]
        # 뒤에서 도는 확인과 화면·텔레그램의 [새 버전 확인] 이 같은 순간에 겹치면 같은 알림이 1초 안에 두 번 갔음
        # (학교 PC 기록 12-01 22:36·23:20) → 확인·보내기·적기를 한 번에 하나만
        with UPDATE_NOTE_LOCK:
            if not version or not self.chat_id or self.db.get_meta("telegram_update_notified") == version:
                return False
            sent = self.alert(BUNDLE, "새 버전", f"⬆ 업무 데스크 새 버전 {version} 이 나왔습니다 (지금 {VERSION}).\n"
                             "직접 누르기 전에는 바뀌지 않습니다. 업무 데스크 PC 가 켜져 있을 때만 단추가 응답합니다.",
                             buttons=self.update_buttons(version))
            if sent:
                self.db.set_meta("telegram_update_notified", version)
            return sent
