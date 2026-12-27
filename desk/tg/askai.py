"""텔레그램 봇: AI 질문 — 업무자료 AI 로 답 찾기·일반 질문(외부 AI 면 매번 동의)·고르기 단추.

menu.py 가 600줄을 넘어 나눔(텔레그램 개편 T5 앞). MenuMixin 이 이 클래스를 물려받아 씁니다 (desk/tg/menu.py).
"""

from .common import *  # noqa: F401,F403  명령 낱말·한도·도우미 함수


def plain(text):
    """AI 답의 마크다운 표시(**굵게**·### 제목·`코드`)를 뗌 — 텔레그램에는 글자 그대로 보임 (12-28 점검 TG14)."""
    text = re.sub(r"^\s*```.*$\n?", "", text, flags=re.M)
    text = re.sub(r"^#{1,6}\s+", "", text, flags=re.M)
    text = re.sub(r"\*\*(\S(?:.*?\S)?)\*\*", r"\1", text)
    text = re.sub(r"`([^`\n]+)`", r"\1", text)
    return re.sub(r"^(\s*)\*\s+", r"\1- ", text, flags=re.M)


class AskMixin:
    def offer_choices(self, cid, text):
        request_id = secrets.token_hex(6)
        self.choice_requests[request_id] = {"chat_id": cid, "text": text}
        while len(self.choice_requests) > 10:
            del self.choice_requests[next(iter(self.choice_requests))]
        options = [
            [("브리핑", "brief"), ("오늘", "today"), ("마감", "deadlines")],
            [("조퇴증 작성", "early"), ("외출증 작성", "out"), ("결석계 작성", "absence")],
            [("이 내용으로 AI 검색", "ai"), ("AI 없이 자료 검색", "search")],
        ]
        if not (str(self.config.get("grade") or "").strip() and str(self.config.get("class_no") or "").strip()):
            del options[1]   # 12-10 점검 부장 정할 것 가: 학년·반이 비면(부장·전담) 조퇴증·외출증·결석계 단추 빼기
        buttons = [[{"text": label, "callback_data": f"choice:{request_id}:{action}"}
                    for label, action in row] for row in options]
        # 12-09 예전엔 40줄 도움말을 통째 붙였음 → 단추와 한 줄 안내만 ('도움말' 로 전체)
        head = f"🔍 '{text.strip()}' — 찾은 자료가 없습니다." if self.wordish(text) else "입력한 내용을 명령어로 알아듣지 못했습니다."
        message = (head + "\n아래 단추를 고르거나, 전체 명령은 '도움말' 을 보내세요."
                   + "\n\nAI 검색은 방금 보낸 내용으로 이 PC의 자료를 찾습니다."
                   + ("" if self.config["ai_enabled"] else "\n현재 AI가 꺼져 있어 검색한 자료만 보여 드립니다."))
        self.send(message, cid, buttons)
        return message

    # ---- 질문에 답하기 (assist) ----
    def ask(self, cid, question):
        if not self.config["ai_enabled"]:
            return self.send_found(cid, question, "(AI 를 켜면 자료를 읽고 답해 드립니다: 업무 데스크 ⚙ 설정 → AI)")
        if self.asking:
            return self.reply(cid, f"앞 질문('{self.asking[:20]}')에 답하는 중입니다. 끝나면 다시 보내 주세요.")
        self.asking = question
        if self.sync:
            return self._ask(cid, question)
        self.send("🤔 자료를 찾아 읽는 중… (잠시 걸립니다)", cid)
        self.background(self._ask, (cid, question), "telegram-ask")
        return None

    def _ask(self, cid, question):
        try:
            text, ids, cited = assist.answer(self.db, self.config, question)
            text = self.mask(text)   # 0.6.50 답의 이름은 되돌려 오므로 텔레그램 '이름 가리기' 설정을 따름
            self.set_refs(ids)
            buttons = self.item_buttons(cited, ids)
            parts = chunks("💬 " + text + ("\n\n[번호] 자료: 아래 단추 또는 '원문 2'·'파일 2'" if ids else ""))
            for i, part in enumerate(parts):
                self.send(part, cid, buttons if i == len(parts) - 1 else None)
            return text
        except ai.AIError as e:
            return self.send_found(cid, question, f"(AI 답을 만들지 못했습니다: {e})")
        except Exception as e:   # 폴링이 멈추지 않게
            applog.exception("telegram", "텔레그램 질문 처리", e)
            self.db.log(f"텔레그램 질문 처리 오류: {type(e).__name__}", "error")
            return self.reply(cid, "답을 만들다가 오류가 났습니다. 잠시 뒤 다시 보내 주세요.")
        finally:
            self.asking = None

    def send_found(self, cid, question, note):
        """AI 없이: 질문에 맞게 찾은 자료·일정을 보여 줌."""
        found = assist.gather(self.db, question)
        ids = [it["id"] for it in found["items"]]
        self.set_refs(ids)
        if not ids and not found["events"]:
            return self.reply(cid, f"'{question[:30]}' 에 맞는 자료를 찾지 못했습니다.\n'도움말' 을 보내면 명령 안내를 볼 수 있습니다.")
        text = self.items_text(found["items"], found["events"], f"🔍 '{question[:30]}'") + "\n\n" + note
        parts = chunks(text)
        buttons = self.item_buttons(ids, ids)
        for i, part in enumerate(parts):
            self.send(part, cid, buttons if i == len(parts) - 1 else None)
        return text

    def offer_general(self, cid, question):
        try:
            question = providers.validate_question(question)
        except ai.AIError as e:
            return self.reply(cid, str(e))
        provider = self.config["ai_provider"]
        if provider == "browser":
            return self.reply(cid, "브라우저 내장 AI는 앱의 'AI 질문'에서만 실행할 수 있습니다. 텔레그램 일반 질문은 로컬 또는 외부 API를 선택하세요.")
        if provider not in providers.PROVIDERS:
            return self.reply(cid, "앱의 AI 질문 화면에서 사용 방식을 다시 저장하세요.")
        if provider == "local":
            return self.general_ask(cid, question, provider)
        request_id = secrets.token_hex(6)
        self.choice_requests[request_id] = {"chat_id": cid, "text": question, "provider": provider,
                                            "expires": time.monotonic() + DIALOG_TTL}
        while len(self.choice_requests) > 10:
            del self.choice_requests[next(iter(self.choice_requests))]
        cost = ("이 PC 에 로그인한 CLI 의 구독 이용 한도·보관 정책이" if provider in providers.CLI
                else "API 요금·보관 정책이")
        self.send(f"일반 질문을 {providers.label(provider)}로 전송할까요?\n"
                  "수신함 자료는 붙이지 않습니다. 학생 정보·비공개 자료를 입력하지 마세요.\n"
                  f"입력 내용이 외부 회사로 전송되고 {cost} 적용됩니다. 보조 검사는 모든 민감정보를 찾지 못합니다.",
                  cid, [[{"text": "공개 질문 · 전송 동의", "callback_data": f"general:{request_id}:send"},
                         {"text": "취소", "callback_data": f"general:{request_id}:cancel"}]])

    def general_ask(self, cid, question, provider):
        if self.asking:
            return self.reply(cid, "앞 질문에 답하는 중입니다. 끝나면 다시 보내 주세요.")
        self.asking = question
        if self.sync:
            return self._general_ask(cid, question, provider)
        self.send("일반 질문에 답하는 중… 업무자료는 찾아 붙이지 않습니다.", cid)
        self.background(self._general_ask, (cid, question, provider), "telegram-general")

    def _general_ask(self, cid, question, provider):
        try:
            answer = providers.ask(self.db, self.config, question, provider=provider, confirmed=True)
            answer = plain(ai.blank_names(answer, [s["name"] for s in self.db.students()]))
            for part in chunks("일반 질문 답변 (업무자료 검색 아님)\n" + answer):
                self.send(part, cid)
            return answer
        except ai.AIError as e:
            return self.reply(cid, str(e))
        except Exception as e:
            applog.exception("telegram", "텔레그램 일반 질문", e)
            self.db.log(f"텔레그램 일반 질문 오류: {type(e).__name__}", "error")
            return self.reply(cid, "일반 질문 처리 중 오류가 났습니다. 다시 시도하기 전에 서비스 이용 내역을 확인하세요.")
        finally:
            self.asking = None
