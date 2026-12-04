"""쿨메신저 쪽지 보내기 시험: 선생님 본인에게 시험 쪽지 한 통 (학교 PC 에서 손으로 실행).

    py tools\\coolsend_selftest.py            본인 이름(쿨메신저 쪽지 파일 이름)으로
    py tools\\coolsend_selftest.py 홍길동     다른 이름으로 (조직도에 보이는 이름)
    py tools\\coolsend_selftest.py 첨부       받은 쪽지 하나를 골라 첨부 받기 (모든파일 저장)
    py tools\\coolsend_selftest.py 첨부보내기 [이름]   💬 메신저 [보내기]와 같은 길로 시험 파일 하나를 붙여 보내고
                                                  보낸 쪽지 기록에서 받는 사람·첨부를 맞춰 봄 (0.6.134, 이름이 없으면 본인)
    py tools\\coolsend_selftest.py 잠금시험 [이름]     첨부보내기와 같되 20초 기다린 뒤 보냄 — 그사이 Win+L 로 화면을 잠가
                                                  잠긴 채로 보내지는지 봄 (0.6.135, 잠금은 풀지 않음)

받는 사람 후보를 보여 주고, y 를 입력해야만 보냅니다. 쿨메신저에 열린 쪽지 쓰기 창이 없어야 합니다.
"""

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from desk import coolmsg, coolsend, winui  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
TEST_FILE = "업무데스크_첨부시험.txt"
LOCK_WAIT = 20   # 잠금시험: 보내기 전에 기다리는 초 (그사이 Win+L)
WAIT_LOCK = 0


def attach():
    """받은메시지 목록에서 첨부가 있는 쪽지를 골라 업무 데스크와 같은 방법으로 받아 봄."""
    ui = coolsend.WinAttachUI()
    try:
        ui.require()
        manager = ui.manager_window(ui.main_window())
        ui.show_inbox(manager)
        rows = [(i, r) for i, r in enumerate(ui.rows(manager)) if (r[3] or "").strip()][:10]
    except coolsend.SendError as e:
        print("멈춤:", e)
        return 1
    if not rows:
        print("받은메시지 앞쪽에 첨부가 있는 쪽지가 없습니다.")
        return 1
    for n, (_, r) in enumerate(rows, 1):
        print(f"{n}. {r[2]}  {r[1]}  [{r[3]}]")
    answer = input(f"받아 볼 쪽지 번호 (1~{len(rows)}, 그만두려면 Enter): ").strip()
    if not answer.isdigit() or not 1 <= int(answer) <= len(rows):
        print("취소했습니다.")
        return 1
    r = rows[int(answer) - 1][1]
    when = coolmsg.parse_when(r[2])
    try:
        files = coolsend.fetch_attachments(r[1], when.strftime("%Y-%m-%d %H:%M:%S"), coolsend.clean_name(r[0]), ui=ui)
    except coolsend.SendError as e:
        print("받지 못했습니다:", e)
        return 1
    print(f"✅ 새 파일 {len(files)}개:", ", ".join(p.name for p in files))
    return 0


def my_name():
    files = sorted(Path(coolmsg.memo_dir()).glob("*.udb"))
    return files[0].stem if files else ""


def choose(name):
    """조직도에서 그 이름의 자리 하나를 고름 (여럿이면 번호를 물음). 못 고르면 None."""
    try:
        people = coolsend.find_people(name)
    except coolsend.SendError as e:
        print("멈춤:", e)
        return None
    if not people:
        print(f"조직도에서 '{name}' 을(를) 찾지 못했습니다.")
        return None
    for i, p in enumerate(people, 1):
        print(f"{i}. {p['label']}  ({p['dept']})")
    pick = 0
    if len(people) > 1:
        answer = input(f"보낼 사람 번호 (1~{len(people)}): ").strip()
        if not answer.isdigit() or not 1 <= int(answer) <= len(people):
            print("취소했습니다.")
            return None
        pick = int(answer) - 1
    return people[pick]


def send_with_file(name):
    """💬 메신저 [보내기]와 같은 길(coolcompose.fill, full=True)로 시험 파일 하나를 붙여 보내고,
    쿨메신저 보낸 쪽지 기록에서 받는 사람·첨부를 맞춰 봄 (0.6.134 선생님 "나에게 아무 파일첨부해서 보내봐")."""
    from desk import coolcompose, replyneed
    person = choose(name)
    if not person:
        return 1
    if input("이 사람에게 시험 파일을 붙인 쪽지 한 통을 보낼까요? (y 입력): ").strip().lower() != "y":
        print("취소했습니다. 보낸 것은 없습니다.")
        return 1
    f = ROOT / "data" / TEST_FILE
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text("업무 데스크 쿨메신저 첨부 보내기 시험 파일입니다. 지워도 됩니다.\n", encoding="utf-8")
    body = "업무 데스크 메신저 [보내기]와 같은 방법으로 보낸 시험 쪽지입니다. 첨부 파일 하나가 붙어 있어야 합니다. 지워도 됩니다."
    check = replyneed.SentCheck(my_name()).before()
    print("보내기 전 보낸 쪽지 기록 마지막 줄:", check.top)
    if WAIT_LOCK:   # 0.6.135 잠금 시험: 기다리는 동안 선생님이 Win+L 로 화면을 잠금
        print(f"{WAIT_LOCK}초 뒤 보냅니다. 지금 Win+L 로 화면을 잠가 주세요. (잠금은 풀지 않습니다)")
        time.sleep(WAIT_LOCK)
    print("화면 잠김(보내기 전):", "예" if coolsend.WinUI().is_locked() else "아니오", " PC 를 안 만진 초:",
          int(winui.idle_seconds()))
    try:
        got = coolcompose.fill(coolcompose.Draft(people=[person], title="[시험] 업무 데스크 첨부 보내기 시험", body=body,
                                                 files=[str(f)]), send=True, full=True, via="시험")
    except coolsend.SendError as e:
        print("보내지 못했습니다:", e, "(쓰던 쪽지 창은 열어 두었습니다)" if e.left_open else "")
        return 1
    print(got["message"], f"(받는 사람 {got['people']}명·첨부 {got['attached']}개)")
    for n in got["notes"]:
        print("  알림:", n)
    print("보낸 쪽지 기록 맞춰 보기:", check.after([person["name"]], [f.name], body))
    print("화면 잠김(보낸 뒤):", "예" if coolsend.WinUI().is_locked() else "아니오")
    return 0


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "첨부":
        return attach()
    if len(sys.argv) > 1 and sys.argv[1] in ("첨부보내기", "잠금시험"):
        global WAIT_LOCK
        if sys.argv[1] == "잠금시험":
            WAIT_LOCK = LOCK_WAIT
        name = sys.argv[2] if len(sys.argv) > 2 else my_name()
        if not name:
            print("쿨메신저 쪽지 파일을 찾지 못했습니다. 이름을 함께 적어 주세요: py tools\\coolsend_selftest.py 첨부보내기 홍길동")
            return 1
        return send_with_file(name)
    name = sys.argv[1] if len(sys.argv) > 1 else my_name()
    if not name:
        print("쿨메신저 쪽지 파일을 찾지 못했습니다. 이름을 함께 적어 주세요: py tools\\coolsend_selftest.py 홍길동")
        return 1
    person = choose(name)
    if not person:
        return 1
    if input("이 사람에게 시험 쪽지 한 통을 보낼까요? (y 입력): ").strip().lower() != "y":
        print("취소했습니다. 보낸 것은 없습니다.")
        return 1
    try:
        print(coolsend.send(person, "[시험] 업무 데스크 쿨메신저 보내기 시험",
                            "업무 데스크 코드로 보낸 시험 쪽지입니다. 지워도 됩니다."))
    except coolsend.SendError as e:
        print("보내지 못했습니다:", e, "(쓰던 쪽지 창은 열어 두었습니다)" if e.left_open else "")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
