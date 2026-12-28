"""텔레그램 봇: 문서 작성(/문서)·색인·파일 정리·통화 기록 파일 받기.

Bot 이 이 클래스를 물려받아 씁니다 (desk/telegram.py).
"""

from .. import folderfresh, refpick
from .common import *  # noqa: F401,F403  명령 낱말·한도·도우미 함수


class DocsMixin:
    # ---- 문서 작성 (0.6.3): 화면 '문서 작성'과 같은 색인·찾기·문서 만들기(folderdoc.Job)를 텔레그램에서 ----
    # 흐름: '/문서 할 작업' → 관련 파일 후보(번호 단추로 넣고 빼기) → [📄 새 문서] 또는 서식 파일을 보냄 → 만든 파일을 돌려받음.
    # AI 는 화면과 같이 설정의 '업무자료 AI'(ai.ask 한 곳: 이름 가림·외부면 개인정보 가림, 답은 이 PC 에서 되돌림), 사진 읽기만 늘 LM Studio. 색인은 '/색인' 을 보낼 때만.
    # 만든 문서는 달라고 할 때만 선생님 채팅으로 (원본 파일 받기와 같은 범위, 설정 telegram_docwrite 로 끔).
    # 서식에 원래 있던 글처럼 AI 가 가리지 못한 곳에 학생 이름이 있으면 보내지 않고 PC 에서 받으라고 안내.
    DOC_PC = "업무 데스크 → 문서 작성 → 만든 문서"

    def doc_ready(self):
        if not self.config["telegram_docwrite"]:
            return ("텔레그램 문서 작성이 꺼져 있습니다. 업무 데스크 ⚙ 설정 → 텔레그램에서 "
                    "'텔레그램에서 문서 작성 쓰기'를 켜세요.")
        if not self.folderdoc:
            return "문서 작성은 업무 데스크 앱이 켜져 있을 때만 됩니다."
        return None

    def wait_job(self):
        """시험(sync)에서는 뒤에서 도는 문서 작업이 끝날 때까지 기다림."""
        if self.sync and self.folderdoc and self.folderdoc.thread:
            self.folderdoc.thread.join(60)

    def begin_doc(self, cid, task):
        err = self.doc_ready()
        if err:
            return self.reply(cid, err)
        if task:
            return self.doc_task(cid, task)
        self.dialog = {"id": secrets.token_hex(6), "kind": "doc", "step": "task", "refs": [],
                       "expires": time.monotonic() + DIALOG_TTL}
        prompt = ("📝 만들 문서(할 작업)를 보내세요. 예: 2학기 과학과 협의회 회의록\n"
                  "업무 폴더 색인에서 관련 파일을 찾아 보여 드립니다.\n" + DOC_REF_HINT +
                  "\n10분 안에 입력하세요. 그만하려면 '취소'.")
        self.send(prompt, cid, keyboard=True)
        return prompt

    def doc_task(self, cid, task):
        err = self.doc_ready()
        if err:
            return self.reply(cid, err)
        if len(task) > 300 or len(folderdoc.norm(task)) < 2:
            return self.reply(cid, "할 작업을 2~300자로 보내 주세요. 예: 2학기 과학과 협의회 회의록")
        # 앞에서 보낸 텔레그램 참고자료는 할 작업을 다시 보내도 그대로 둠 (0.6.11)
        refs = self.dialog.get("refs", []) if self.dialog and self.dialog.get("kind") == "doc" else []
        note, found = "", []
        if not folder_on(self.config):   # F4: 업무 폴더 쓰기를 끄면 색인이 남아 있어도 찾지 않음
            note = folder_off_text(self.config) + "."
        elif not folderdoc.counts(self.db)["files"]:
            note = "아직 폴더 색인이 없습니다 ('/색인' 을 보내면 지금 만듭니다, 파일 수에 따라 몇 분)."
        else:
            folderfresh.before_search(self.db, self.config, task)
            names = [s["name"] for s in self.db.students()]   # 앱 AI 채팅과 같은 추천 부품: 학생 자료·관계없는 파일은 미리 체크하지 않음 (12-24)
            found = refpick.suggest(self.db, self.config["folderdoc_folder"], task, names=names, make=True)["files"]
            found = [f for f in found if not f.get("empty")][:DOC_CANDIDATES]
            for f in found:
                f["summary"] = (self.db.one("SELECT summary FROM folder_files WHERE path = ?", (f["path"],)) or {"summary": ""})["summary"]
            if not found:
                note = f"'{cut(task, 30)}' 와 관계있는 파일을 찾지 못했습니다 (낱말을 바꿔 보내거나 '/색인' 으로 색인을 새로)."
        sel = [i for i, f in enumerate(found) if f["preset"]]
        self.dialog = {"id": secrets.token_hex(6), "kind": "doc", "step": "pick", "task": task, "found": found,
                       "sel": set(sel), "refs": refs, "note": note, "expires": time.monotonic() + DIALOG_TTL}
        return self.show(cid, None, *self.doc_view(self.dialog))

    def doc_view(self, dialog):
        did, sel = dialog["id"], dialog["sel"]
        counts = self.config["telegram_detail"] == "counts"
        lines = [f"📝 {cut(dialog['task'], 40)}"]
        if dialog.get("note"):
            lines.append(dialog["note"])
        if dialog["found"]:
            lines.append("관련 파일 (✅ 표시한 파일을 참고해 만듭니다)" if sel else "관련 파일 (참고할 파일을 번호 단추로 골라 주세요)")
        for i, f in enumerate(dialog["found"]):
            lines.append(f"{'✅' if i in sel else '▫️'} {i + 1}. {cut(self.mask_always(f['path']), 60)}" + (" · 학생 자료" if "학생 자료" in f["why"] else ""))
            if f.get("summary") and not counts:
                lines.append(f"     {cut(self.mask_always(f['summary']), 50)}")
        refs = dialog.get("refs") or []
        if refs:
            lines.append(f"📎 텔레그램 참고자료 {len(refs)}개 (모두 참고)")
            lines += [f"   📎 {cut(self.mask_always(r['name']), 40)} · {len(r['text']):,}자" for r in refs]
        if dialog["found"]:
            lines.append("\n번호 단추로 넣고 빼세요. 학교 서식에 채우려면 서식 파일(hwp·hwpx·docx)을 이 대화에 보내세요.")
        else:
            lines.append("\n학교 서식에 채우려면 서식 파일(hwp·hwpx·docx)을 이 대화에 보내세요.")
        lines.append(DOC_REF_HINT)
        buttons = []
        if dialog["found"]:
            buttons.append([{"text": ("✅" if i in sel else "") + str(i + 1), "callback_data": f"dlg:{did}:dt:{i}"}
                            for i in range(len(dialog["found"]))])
        row = [{"text": "📄 새 문서(한글)로 만들기", "callback_data": f"dlg:{did}:dn"}]
        form = folderdoc.saved_form(self.db, self.folderdoc.out_dir) if self.folderdoc else None
        if form:
            row.append({"text": f"🖥 PC 서식에 채우기 ({cut(form[0], 14)})", "callback_data": f"dlg:{did}:dp"})
        last = [{"text": "✖ 취소", "callback_data": f"dlg:{did}:cancel"}]
        if refs:
            last.insert(0, {"text": "🗑 참고자료 비우기", "callback_data": f"dlg:{did}:dx"})
        buttons += [row, last]
        return "\n".join(lines), buttons

    def doc_action(self, cid, dialog, action, message_id):
        if dialog["step"] != "pick":
            return self.reply(cid, "할 작업을 글로 보내 주세요. 그만하려면 '취소'.")
        if action == "dx":
            dialog["refs"] = []
            return self.show(cid, message_id, *self.doc_view(dialog))
        if action in ("pf", "pr"):   # 서식으로 쓸지 참고자료로 쓸지 물은 파일 (0.6.11)
            pending = dialog.pop("pending", None)
            if not pending:
                return self.reply(cid, "이미 처리한 파일입니다. 다시 보내 주세요.")
            name, raw, n = pending
            if action == "pf":
                return self.doc_run(cid, dialog, (name, raw), f"서식 '{cut(self.mask_always(name), 30)}'의 칸 {n}개를 채우는")
            try:
                text = folderdoc.read_bytes(name, raw)
            except Exception as e:
                return self.reply(cid, f"참고자료로 읽지 못했습니다: {self.doc_error(e)}")
            return self.doc_add_ref(cid, dialog, name, text)
        if action.startswith("dt:") and action[3:].isdigit() and int(action[3:]) < len(dialog["found"]):
            dialog["sel"] ^= {int(action[3:])}
            return self.show(cid, message_id, *self.doc_view(dialog))
        if action == "dn":
            return self.doc_run(cid, dialog, None, "새 문서(한글)")
        if action == "dp":
            form = folderdoc.saved_form(self.db, self.folderdoc.out_dir)
            if not form:
                return self.reply(cid, "PC 에 올려 둔 서식이 없습니다. 서식 파일을 이 대화에 보내 주세요.")
            return self.doc_run(cid, dialog, form, f"PC 서식 '{cut(form[0], 30)}'")
        return self.reply(cid, "현재 단계의 단추를 사용해 주세요. 그만하려면 '취소'.")

    def doc_open(self):
        d = self.dialog
        return bool(d and d.get("kind") == "doc" and d.get("step") in ("task", "pick"))

    @staticmethod
    def doc_error(e):
        """파일 읽기 오류 → 보여 줄 글 (우리 오류 글은 그대로, 그 밖에는 종류만)."""
        if isinstance(e, (ValueError, formfill.FormError, docs.DocError, folderdoc.FolderDocError, ai.AIError)):
            return str(e)
        return f"읽을 수 없는 파일입니다 ({type(e).__name__})"

    def handle_form_file(self, msg):
        """문서 작성 중에 보낸 파일·사진 (메모리에서만 읽고 디스크에 따로 두지 않음).
        서식(hwp·hwpx·docx 의 빈칸)이면 그 서식에 채우고(0.6.3), 그 밖에는 참고자료로 (0.6.11).
        설명(캡션)에 '참고' 가 있으면 참고자료, '서식' 이 있으면 서식. 둘 다 될 수 있는 파일은 단추로 물음."""
        chat = msg.get("chat") or {}
        cid = chat.get("id")
        if chat.get("type") != "private" or cid is None or cid != self.chat_id:
            return None   # 연결된 선생님이 아닌 사람의 파일은 받지도, 답하지도 않음
        err = self.doc_ready()
        if err:
            return self.reply(cid, "파일은 받지 않았습니다. " + err)
        dialog = self.dialog
        if not self.doc_open():
            return self.reply(cid, "서식은 받지 않았습니다. 먼저 '/문서 할 작업' 을 보내 참고할 파일을 고른 뒤 서식을 보내 주세요.")
        if time.monotonic() > dialog["expires"]:
            self.dialog = None
            return self.reply(cid, "입력 시간이 10분을 넘었습니다. '/문서 할 작업' 부터 다시 해 주세요.")
        caption = (msg.get("caption") or "").strip()
        doc = msg.get("document") or {}
        name = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', "_", doc.get("file_name") or "")[-100:]
        ext = Path(name).suffix.lower()
        if msg.get("photo") or ext in IMAGE_EXT or (doc.get("mime_type") or "").startswith("image/"):
            return self.doc_photo(cid, dialog, msg)
        if ext not in folderdoc.SUPPORTED:
            return self.reply(cid, f"'{cut(self.mask_always(name or '파일'), 30)}' 은 참고자료로 읽지 못하는 형식입니다. "
                                   "hwp·hwpx·docx·pdf·xlsx·txt·html 파일이나 사진을 보내 주세요.")
        if len(dialog.get("refs") or []) >= DOC_REFS and "서식" not in caption:
            return self.reply(cid, f"참고자료는 {DOC_REFS}개까지 받습니다. [🗑 참고자료 비우기] 뒤 다시 보내 주세요.")
        try:
            if (doc.get("file_size") or 0) > DOC_REF_BYTES:
                raise ValueError("파일이 너무 큽니다 (10MB 이하)")
            info = self.api("getFile", {"file_id": doc.get("file_id")}, timeout=30)
            raw = self.download_file(info["file_path"], DOC_REF_BYTES, "파일이 너무 큽니다 (10MB 이하)")
        except ValueError as e:
            return self.reply(cid, f"파일을 받지 못했습니다: {e}")
        except Exception as e:
            applog.exception("telegram", "텔레그램 문서 작성 파일 받기", e)
            self.db.log(f"텔레그램 문서 작성 파일 받기 오류: {type(e).__name__}", "error")
            return self.reply(cid, "파일을 받지 못했습니다. 잠시 뒤 다시 보내 주세요.")
        want_ref = "참고" in caption or dialog["step"] == "task"   # 할 작업 전에 보낸 파일은 참고자료
        fields, form_err = None, None
        if ext in formfill.SUPPORTED and not want_ref:
            try:
                fields = formfill.Form(name, raw).fields()
            except Exception as e:   # 서식으로 못 읽으면 참고자료로 읽어 봄
                form_err = e
        if fields and "서식" in caption:
            return self.doc_run(cid, dialog, (name, raw), f"서식 '{cut(self.mask_always(name), 30)}'의 칸 {len(fields)}개를 채우는")
        if fields:   # 빈칸이 있는 hwp·hwpx·docx: 서식인지 참고자료인지 물음 (공문의 빈 표 칸도 칸으로 잡히므로)
            dialog["pending"] = (name, raw, len(fields))
            did = dialog["id"]
            text = (f"📄 '{cut(self.mask_always(name), 30)}' 에 채울 수 있는 칸이 {len(fields)}개 있습니다. 어떻게 쓸까요?\n"
                    "(다음부터는 파일 설명에 '서식' 또는 '참고' 를 적으면 묻지 않습니다)")
            buttons = [[{"text": "🧾 이 서식에 채우기", "callback_data": f"dlg:{did}:pf"},
                        {"text": "📎 참고자료로 쓰기", "callback_data": f"dlg:{did}:pr"}]]
            self.send(text, cid, buttons)
            return text
        try:
            text = folderdoc.read_bytes(name, raw)
        except Exception as e:
            if "서식" in caption and form_err:
                return self.reply(cid, f"서식을 읽지 못했습니다: {self.doc_error(form_err)}")
            return self.reply(cid, f"파일을 읽지 못했습니다: {self.doc_error(e)}")
        if "서식" in caption:
            self.reply(cid, "이 파일에서 채울 칸을 찾지 못해 참고자료로 씁니다 (서식은 표의 이름 칸 옆 빈칸이나 {{자리표시}} 가 필요합니다).")
        return self.doc_add_ref(cid, dialog, name, text)

    def doc_ref_text(self, cid, text):
        """문서 작성 중에 보낸 글 ('참고 내용'·전달한 글·긴 글)을 참고자료로."""
        dialog = self.dialog
        if time.monotonic() > dialog["expires"]:
            self.dialog = None
            return self.reply(cid, "입력 시간이 10분을 넘었습니다. '/문서 할 작업' 부터 다시 해 주세요.")
        n = sum(1 for r in dialog.get("refs") or [] if r["name"].startswith("텔레그램 글")) + 1
        return self.doc_add_ref(cid, dialog, f"텔레그램 글 {n}", text)

    def doc_add_ref(self, cid, dialog, name, text):
        text = (text or "").strip()
        if not text:
            return self.reply(cid, f"'{cut(self.mask_always(name), 30)}' 에서 글을 찾지 못했습니다. "
                                   "스캔한 PDF·그림 파일이면 사진으로 보내 주세요 (AI 가 글을 읽습니다).")
        refs = dialog.setdefault("refs", [])
        if len(refs) >= DOC_REFS:
            return self.reply(cid, f"참고자료는 {DOC_REFS}개까지 받습니다. [🗑 참고자료 비우기] 뒤 다시 보내 주세요.")
        refs.append({"name": name, "text": text[:DOC_REF_CHARS]})   # 이 PC 메모리에만 (디스크·기록에 남기지 않음)
        dialog["expires"] = time.monotonic() + DIALOG_TTL
        if dialog["step"] == "pick":
            return self.show(cid, None, *self.doc_view(dialog))
        return self.reply(cid, f"📎 참고자료 {len(refs)}개를 받았습니다 ({cut(self.mask_always(name), 30)}). "
                               "더 보내거나, 만들 문서(할 작업)를 보내세요.")

    def doc_photo(self, cid, dialog, msg):
        """사진(또는 그림 파일) 속 글을 이 PC 의 AI(LM Studio)로 옮겨 적어 참고자료로. 사진은 메모리에서만."""
        if not self.config["ai_enabled"]:
            return self.reply(cid, "AI 가 꺼져 있어 사진을 읽을 수 없습니다. 사진 속 글을 '참고 내용' 으로 보내 주세요.")
        if len(dialog.get("refs") or []) >= DOC_REFS:
            return self.reply(cid, f"참고자료는 {DOC_REFS}개까지 받습니다. [🗑 참고자료 비우기] 뒤 다시 보내 주세요.")
        if dialog.get("reading"):
            return self.reply(cid, "앞에 보낸 사진을 읽는 중입니다. 끝나면 다시 보내 주세요.")
        f = (msg.get("photo") or [None])[-1] or msg.get("document") or {}
        try:
            if (f.get("file_size") or 0) > DOC_REF_BYTES:
                raise ValueError("사진이 너무 큽니다 (10MB 이하)")
            info = self.api("getFile", {"file_id": f.get("file_id")}, timeout=30)
            raw = self.download_file(info["file_path"], DOC_REF_BYTES, "사진이 너무 큽니다 (10MB 이하)")
        except ValueError as e:
            return self.reply(cid, f"사진을 받지 못했습니다: {e}")
        except Exception as e:
            applog.exception("telegram", "텔레그램 참고 사진 받기", e)
            self.db.log(f"텔레그램 참고 사진 받기 오류: {type(e).__name__}", "error")
            return self.reply(cid, "사진을 받지 못했습니다. 잠시 뒤 다시 보내 주세요.")
        n = sum(1 for r in dialog.get("refs") or [] if r["name"].startswith("사진")) + 1
        dialog["reading"] = True
        if self.sync:
            return self._doc_photo(cid, dialog, raw, f"사진 {n}")
        self.send("🔎 사진 속 글을 AI 로 읽는 중… (1분쯤 걸립니다)", cid)
        self.background(self._doc_photo, (cid, dialog, raw, f"사진 {n}"), "telegram-docphoto")
        return None

    def _doc_photo(self, cid, dialog, raw, name):
        try:
            base = self.config["ai_base"]
            names = [s["name"] for s in self.db.students()]
            text = ai.read_image(base, ai.vision_model(self.config), raw, names, db=self.db)
        except ai.AIError as e:
            return self.reply(cid, f"사진을 읽지 못했습니다: {e}. 사진 속 글을 '참고 내용' 으로 보내 주세요.")
        except Exception as e:   # 폴링이 멈추지 않게
            applog.exception("telegram", "텔레그램 참고 사진 읽기", e)
            self.db.log(f"텔레그램 참고 사진 읽기 오류: {type(e).__name__}", "error")
            return self.reply(cid, "사진을 읽다가 오류가 났습니다. 잠시 뒤 다시 보내 주세요.")
        finally:
            dialog.pop("reading", None)
        if self.dialog is not dialog:
            return self.reply(cid, "사진을 읽었지만 그사이 문서 작성이 끝나거나 바뀌어 쓰지 않았습니다.")
        return self.doc_add_ref(cid, dialog, name, text)

    def doc_run(self, cid, dialog, form, what):
        paths = [dialog["found"][i]["path"] for i in sorted(dialog["sel"])]
        refs = list(dialog.get("refs") or [])
        if not paths and not refs:
            return self.reply(cid, "참고할 파일을 하나 이상 고르거나 (번호 단추) 참고자료를 보내 주세요.")
        if dialog.get("reading"):
            return self.reply(cid, "보낸 사진을 읽는 중입니다. 다 읽으면 다시 눌러 주세요.")
        task = dialog["task"]
        try:
            self.folderdoc.start_draft(task, paths, form, "hwpx",
                                       on_done=lambda res, err: self.doc_done(cid, task, res, err), extras=refs)
        except (folderdoc.FolderDocError, ai.AIError) as e:
            return self.reply(cid, f"문서를 만들 수 없습니다: {e}")
        self.dialog = None
        text = (f"✍ {what} 문서를 만드는 중… 참고 파일 {len(paths)}개" + (f" · 참고자료 {len(refs)}개" if refs else "") + "\n"
                "1~3분 걸립니다. 다 되면 파일을 보내 드립니다.")
        self.reply(cid, text)
        self.wait_job()
        return text

    def doc_done(self, cid, task, res, err):
        if err:
            return self.reply(cid, f"⚠ 문서를 만들지 못했습니다: {self.mask_always(err)}")
        p = self.folderdoc.out_dir / res["file"]
        shown = self.mask_always(res["file"])
        found = folderdoc.names_in_file(p, [s["name"] for s in self.db.students()])
        if found is None:
            return self.reply(cid, f"📄 '{shown}' 을 만들었지만 내용을 확인하지 못해 텔레그램으로 보내지 않았습니다. {self.DOC_PC}에서 받으세요.")
        if found:
            return self.reply(cid, f"📄 '{shown}' 을 만들었습니다. 학생 이름 {found}명이 들어 있어 텔레그램으로 보내지 않았습니다. "
                                   f"{self.DOC_PC}에서 받아 확인하세요.")
        if p.stat().st_size > FILE_LIMIT:
            return self.reply(cid, f"📄 '{shown}' 이 너무 커서 텔레그램으로 보낼 수 없습니다. {self.DOC_PC}에서 받으세요.")
        lines = [f"📄 {cut(task, 40)}"]
        if "filled" in res:
            lines.append(f"채운 칸 {len(res['filled'])}개" + (f" · 빈 채로 둔 칸: {', '.join(res['not_filled'][:5])}"
                                                            if res.get("not_filled") else ""))
        lines.append(f"참고 파일 {len(res['files'])}개" + (f" · 텔레그램 참고자료 {len(res['extras'])}개" if res.get("extras") else "")
                     + " · 날짜·숫자·이름은 원본과 꼭 맞춰 보세요.")
        caption = self.mask_always("\n".join(lines))
        try:
            self.send_file(cid, shown, p.read_bytes(), caption=caption)
        except (urllib.error.URLError, OSError, RuntimeError):
            return self.reply(cid, f"📄 '{shown}' 을 만들었지만 텔레그램으로 보내지 못했습니다. {self.DOC_PC}에서 받으세요.")
        return caption

    def start_index(self, cid, arg):
        err = self.doc_ready()
        if err:
            return self.reply(cid, err)
        with_ai = "ai" in arg.lower() or "요약" in arg
        try:
            self.folderdoc.start_index(with_ai, on_done=lambda res, e: self.index_done(cid, res, e),
                                       confirm="확인" in arg)
        except folderdoc.NeedConfirm as e:   # 0.6.99 유료 API 로 많은 파일: 한 번 더 물어봄
            return self.reply(cid, f"{e}\n계속하려면 '색인 만들기 AI 확인' 이라고 보내 주세요.")
        except (folderdoc.FolderDocError, ai.AIError) as e:
            hint = " (업무 데스크 → 문서 작성에서 고릅니다)" if "폴더" in str(e) else ""
            return self.reply(cid, f"색인을 시작하지 못했습니다: {e}{hint}")
        text = ("📚 업무 폴더 색인을 만드는 중… " + ("AI 요약도 함께라 파일마다 수십 초 걸릴 수 있습니다." if with_ai else
                                              "파일 수에 따라 몇 분 걸립니다.") + " 끝나면 알려 드립니다.")
        self.reply(cid, text)
        self.wait_job()
        return text

    # ---- 파일 정리 (0.6.32): 미리보기 → [옮기기] → [되돌리기]
    def tidy_command(self, cid, arg):
        if not self.fileorg:
            return self.reply(cid, "파일 정리는 업무 데스크 앱이 켜져 있을 때만 됩니다.")
        if not tidy_on(self.config):   # F4 ⚙ 설정 › 📂 업무 폴더의 '자료 정리'를 끔
            return self.reply(cid, (folder_off_text(self.config) if not folder_on(self.config)
                                    else "자료 정리가 꺼져 있습니다 (앱 ⚙ 설정 → 📂 업무 폴더에서 켜기)") + ".")
        if arg in ("되돌리기", "되돌려", "되돌려줘", "취소", "undo"):
            hist = [h for h in self.fileorg.history(5) if not h["undone"]]
            if not hist:
                return self.reply(cid, "되돌릴 파일 정리 기록이 없습니다.")
            h = hist[0]
            text = f"↩ {h['at']} {h['mode']} 정리 ({h['moved']}개)를 제자리로 되돌릴까요?"
            self.send(text, cid, [[{"text": "↩ 되돌리기", "callback_data": f"fo:u:{h['id']}"},
                               {"text": "취소", "callback_data": "fo:x"}]])
            return text
        # F2 정할 것 ②(12-08): 종류·연월·주제로 나누기는 숨김 — 단추·낱말은 AI 분류만 (예전 단추 fo:p:type 등은 그대로 돎)
        mode = {"ai": "ai", "AI": "ai", "에이아이": "ai", "AI 분류": "ai", "자동": "ai"}.get(arg)
        if mode:
            return self.tidy_preview(cid, mode)
        folder = self.config["folderdoc_folder"] or "(아직 없음 — 앱 왼쪽 아래 📂 업무 폴더에서 고르세요)"
        text = (f"📂 파일 정리 — 업무 폴더: {folder}\n🤖 AI 분류 — 파일 이름과 색인 요약만 보고 분류 폴더 목록 안에서 나눠 봅니다 "
                "(폴더 목록은 앱 📂 업무 폴더 창 → 🧹 정리 › 더 보기). 먼저 미리보기만 보여 드리고, "
                "[옮기기]를 눌러야 옮깁니다. 지우거나 덮어쓰지 않습니다.\n"
                "새로 들어온 파일은 자료 정리가 비슷한 파일·전에 둔 곳을 보고 알아서 정리합니다.")
        from .. import tidywait   # F3: 정리 기다리는 파일 수 (AI·업무 폴더 전체 훑기 없음, 앱 [🧹 정리 N] 과 같은 셈)
        try:
            waiting = tidywait.count(self.db, self.fileorg, None)
        except Exception as e:   # 숫자를 못 세도 /정리 는 그대로
            self.db.log(f"정리 기다리는 파일 세기 오류: {type(e).__name__}", "warn")
            waiting = {"n": 0}
        if waiting["n"]:
            text += f"\n🧹 정리 기다리는 파일 {waiting['n']}개 — 앱 📂 업무 폴더 창 [🧹 정리] 에서 추천 폴더로 옮기거나 그대로 둡니다."
        self.send(text, cid, [[{"text": "🤖 AI 로 나눠 보기 (미리보기)", "callback_data": "fo:p:ai"}],
                          [{"text": "↩ 마지막 정리 되돌리기", "callback_data": "fo:ul"}, {"text": "취소", "callback_data": "fo:x"}]])
        return text

    def tidy_preview(self, cid, mode, message_id=None):
        if mode == "ai":   # 0.6.35 AI 를 여러 번 부르므로 뒤에서 만들고, 끝나면 미리보기를 보냄
            try:
                self.fileorg.start_ai_preview(on_done=lambda plan, err: self.tidy_ai_done(cid, plan, err))
            except Exception as e:   # OrgError · AI 가 꺼져 있음 등
                return self.reply(cid, f"AI 분류 미리보기를 만들지 못했습니다: {self.mask_always(str(e))}")
            return self.show(cid, message_id, "🤖 AI 가 파일 이름과 색인 요약만 보고 나누는 중입니다 (파일은 열지 않음). "
                             "끝나면 미리보기를 보내 드립니다.", [])
        try:
            plan = self.fileorg.preview(mode)
        except fileorg.OrgError as e:
            return self.reply(cid, f"정리 미리보기를 만들지 못했습니다: {e}")
        return self.tidy_send_plan(cid, plan, message_id)

    def tidy_ai_done(self, cid, plan, err):
        if err:
            return self.reply(cid, f"⚠ AI 분류 미리보기를 만들지 못했습니다: {self.mask_always(err)}")
        return self.tidy_send_plan(cid, plan)

    def tidy_send_plan(self, cid, plan, message_id=None, weekly=False):
        """미리보기와 [옮기기] 단추 (금요일 자동 미리보기도, 0.6.35)."""
        text = self.mask(fileorg.summary_text(plan))
        if weekly:
            text = "🗓 금요일 업무 폴더 정리 제안 (아직 아무것도 옮기지 않았습니다)\n" + text
        if not plan["moves"]:
            return self.show(cid, message_id, text, []) if cid else None
        ttl = plan.get("ttl", fileorg.PLAN_TTL)
        when = "30분 안에" if ttl <= fileorg.PLAN_TTL else "하루 안에" if ttl <= fileorg.AI_PLAN_TTL else "월요일까지"
        buttons = [[{"text": f"✅ {len(plan['moves'])}개 옮기기", "callback_data": f"fo:a:{plan['id']}"},
                    {"text": "취소", "callback_data": "fo:x"}]]
        text += f"\n\n옮길까요? ({when}, 그사이 바뀐 파일은 건너뜀)"
        if cid is None:
            return self.send(text, None, buttons)
        return self.show(cid, message_id, text, buttons)

    def tidy_button(self, cid, rest, message_id):
        if not self.fileorg:
            return self.reply(cid, "파일 정리는 업무 데스크 앱이 켜져 있을 때만 됩니다.")
        action, _, arg = rest.partition(":")
        try:
            if action == "p" and arg in fileorg.MODES:
                return self.tidy_preview(cid, arg, message_id)
            if action == "a":
                r = self.fileorg.apply(arg)
                text = f"✅ 파일 {r['moved']}개를 옮겼습니다." + (f" 건너뜀 {r['skipped_count']}개 (열려 있거나 그사이 바뀐 파일)."
                                                              if r["skipped_count"] else "")
                buttons = [[{"text": "↩ 되돌리기", "callback_data": f"fo:u:{r['record']}"}]] if r["record"] else None
                return self.show(cid, message_id, text, buttons)
            if action == "ul":
                return self.tidy_command(cid, "되돌리기")
            if action == "u":
                r = self.fileorg.undo(arg or None)
                return self.show(cid, message_id, f"↩ 파일 {r['restored']}개를 제자리로 돌려놓았습니다."
                                 + (f" 건너뜀 {r['skipped_count']}개." if r["skipped_count"] else ""), [])
            if action == "x":
                return self.show(cid, message_id, "파일 정리를 취소했습니다. 아무 파일도 옮기지 않았습니다.", [])
        except fileorg.OrgError as e:
            return self.reply(cid, f"⚠ {e}")
        return self.reply(cid, "알 수 없는 선택입니다.")

    def index_done(self, cid, st, err):
        if err:
            return self.reply(cid, f"⚠ 색인을 만들지 못했습니다: {self.mask_always(err)}")
        text = (f"📚 색인 완료: 파일 {st['files']}개 (새로 읽음 {st['new']} · 그대로 {st['unchanged']} · 못 읽음 {st['errors']}"
                + (f" · AI 요약 {st['summarized']}" if st.get("summarized") else "") + ")")
        if st.get("stopped"):
            text += "\n중간에 멈췄습니다. 다시 보내면 이어서 합니다."
        if st.get("limit"):
            text += f"\n파일이 많아 {folderdoc.MAX_FILES}개까지만 했습니다."
        if st.get("cloud_later"):
            text += f"\n동기화 폴더라 {st['cloud_later']}개는 다음에 읽습니다 (한 번에 {folderdoc.STREAM_READS_PER_INDEX}개씩, 다시 보내면 이어서)."
        return self.reply(cid, text + "\n이제 '/문서 할 작업' 을 보내세요.")

    # ---- 통화·문자 기록 파일 받기 (0.5.84, 사용자 결정 2026-11-10 예외: 기본 끔, 선생님 채팅만, 처리 후 삭제, 답은 건수만) ----
    def handle_calllog_file(self, msg):
        chat = msg.get("chat") or {}
        cid = chat.get("id")
        if chat.get("type") != "private" or cid is None or cid != self.chat_id:
            return None   # 연결된 선생님이 아닌 사람의 파일은 받지도, 답하지도 않음
        if not self.config["telegram_calllog"]:
            return self.reply(cid, "파일은 받지 않았습니다. 통화·문자 기록 파일을 받으려면 업무 데스크 설정 → 텔레그램에서 "
                                   "'통화·문자 기록 파일을 텔레그램으로 받기'를 켜세요.")
        doc = msg["document"]
        try:
            if (doc.get("file_size") or 0) > calllog.MAX_TOTAL:
                raise ValueError("파일이 너무 큽니다 (14MB 이하)")
            info = self.api("getFile", {"file_id": doc.get("file_id")}, timeout=30)
            raw = self.download_file(info["file_path"])   # 메모리에서만 읽음 (디스크에 쓰지 않음)
            r = calllog.receive_file(self.db, raw)
            extra = [f"학부모 번호와 맞지 않아 버림 {r['discarded']}건"]
            if r["already"]:
                extra.append(f"이미 저장한 것 {r['already']}건")
            if r["old"]:
                extra.append(f"{calllog.TELEGRAM_SINCE_DAYS}일보다 오래된 것 {r['old']}건")
            text = (f"📱 통화·문자 기록에서 상담 초안 {r['drafts']}건을 만들었습니다 ({', '.join(extra)}).\n"
                    f"업무 데스크 → 학급 → 상담 화면에서 확인해 저장하세요. 확인하지 않은 초안은 {calllog.PENDING_DAYS}일 뒤 지워집니다.")
        except ValueError as e:   # 파일 형식 문제 (안내 글에는 파일 내용·이름이 들어가지 않음)
            text = f"파일을 읽지 못했습니다: {e}"
        except Exception as e:
            applog.exception("telegram", "텔레그램 통화·문자 파일 받기", e)
            self.db.log(f"텔레그램 통화·문자 파일 받기 오류: {type(e).__name__}", "error")
            text = "파일을 받지 못했습니다. 잠시 뒤 다시 보내거나 업무 데스크에서 직접 불러오세요."
        try:
            self.api("deleteMessage", {"chat_id": cid, "message_id": msg.get("message_id")}, timeout=15)
        except Exception:
            text += "\n⚠ 보낸 파일 메시지를 지우지 못했습니다. 텔레그램 대화에서 직접 지워 주세요."
        return self.reply(cid, text)

    def download_file(self, file_path, limit=calllog.MAX_TOTAL, too_big="파일이 너무 큽니다 (14MB 이하)"):
        url = f"{self.config['telegram_api_base'].rstrip('/')}/file/bot{self.token}/{file_path}"
        with urllib.request.urlopen(url, timeout=60) as r:
            raw = r.read(limit + 1)
        if len(raw) > limit:
            raise ValueError(too_big)
        return raw
