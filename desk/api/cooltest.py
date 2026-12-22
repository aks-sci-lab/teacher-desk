"""서버 API: 개발 중 기능 '쿨메신저 보내기 시험' (2026-12-22).

쪽지 쓰기 창을 선생님 본인에게 '채우기만'(보내지 않음) 하고 단계별 걸린 초를 돌려줍니다.
선생님이 창이 매끄럽게 뜨는지 눈으로 보고 '지금 방식(화면 자동화)'을 다른 길과 견주려는 것
(비교: docs/COOLMSG-DIRECT-COMPARE-2026-12-22.md). 개발자 모드·윈도우에서만. 화면은 web/js/views/cooltest.js.
desk/api/ai.py 가 600줄 한도라 따로 나눔(뼈대 S2a — desk/api/__init__.py MODULES 에 한 줄).
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError·text_field·os·applog 등)


@api("POST", "/api/cool/fill-test")
def cool_fill_test(app, q, body):
    """쪽지 쓰기 창을 채우기만(보내지 않음) 하고 단계별 걸린 초를 돌려줌. 본인에게, 보내지 않음."""
    need(bool(app.config.get("dev_mode")), "개발 중 기능이에요. 설정 '지금 버전' 7번에서 '개발 중 기능'을 켜 주세요.")
    from .. import coolsend
    need(os.name == "nt", "쿨메신저 쪽지 창 시험은 학교 PC(윈도우)에서만 됩니다")
    name = (app.config.get("teacher_name") or "").strip()
    need(name, "설정에 선생님 이름이 없어 본인에게 시험할 수 없어요. 설정에서 이름을 넣어 주세요.")
    title = text_field(body.get("title"), "제목", coolsend.TITLE_LIMIT) or "보내기 시험(안 보냄)"
    text = text_field(body.get("body"), "내용", coolsend.BODY_LIMIT) or "쿨메신저 창 시험입니다. 보내지 않습니다."
    try:   # 조직도에서 본인을 찾음 (읽기만, 누르지 않음)
        found = coolsend.find_people(name)
    except coolsend.SendError as e:
        raise ApiError(400, str(e)) from e
    except Exception as e:
        applog.exception("server", "쿨메신저 조직도 읽기 실패", e)
        raise ApiError(400, "쿨메신저 조직도를 읽지 못했어요. 쿨메신저가 켜져 있는지 확인해 주세요.") from e
    need(found, f"조직도에서 '{name}' 을(를) 찾지 못했어요. 쿨메신저가 켜져 있는지 확인해 주세요.")
    lines = []
    try:   # 채우기만 (send=False) — [보내기]는 누르지 않음
        res = coolsend.fill(coolsend.Draft(people=[found[0]], title=title, body=text),
                            send=False, log=lambda m, lv="info": lines.append(m), via="보내기 시험")
    except coolsend.SendError as e:
        raise ApiError(400, str(e) + (" (쓰던 쪽지 창은 PC 에 열려 있어요. 보내지는 않았습니다.)"
                                      if getattr(e, "left_open", False) else "")) from e
    return {"ok": True, "message": res["message"], "steps": res.get("steps", []),
            "people": res["people"], "notes": res["notes"], "log": lines}
