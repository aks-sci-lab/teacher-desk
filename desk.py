"""교사 업무 데스크 실행 파일.

  python desk.py                 업무 데스크 켜기 (브라우저가 자동으로 열림)
  python desk.py --no-browser    브라우저를 열지 않고 켜기
  python desk.py --collect       지금 한 번 수집하고 끝내기
  python desk.py --diagnose cool 쿨메신저 폴더 구조 진단 (결과는 data/diagnose-cool.json)
  python desk.py --check         실행 환경 확인만 하고 끝내기 (윈도우용 ZIP 시험에 씀)
"""

import argparse
import importlib.util
import json
import os
import sys
import types
from contextlib import nullcontext

from desk import VERSION, applog, background, closing, examgate, fileorg, fullbackup, safestart, updater, visits
from desk.collect import SOURCES, Collector, diagnose
from desk.config import APP_DIR, Config
from desk.db import DB
from desk.bell import LessonBell
from desk.scheduler import Scheduler
from desk.power import KeepAwake
from desk.coolpower import CoolPower, queue_busy, school_off
from desk.server import App, apply_update, read_item_image, serve
from desk.telegram import Bot
from desk.watcher import Watcher


def main(argv=None):
    for stream in (sys.stdout, sys.stderr):  # 윈도우 명령 창·파일 출력에서 한글 깨짐 방지
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    p = argparse.ArgumentParser(description="교사 업무 데스크")
    p.add_argument("--config", help="설정 파일 경로 (기본: config.json)")
    p.add_argument("--no-browser", action="store_true")
    p.add_argument("--collect", action="store_true", help="한 번 수집하고 끝내기")
    p.add_argument("--diagnose", choices=sorted(SOURCES), help="폴더 구조 진단")
    p.add_argument("--check", action="store_true", help="실행 환경 확인만 하고 끝내기")
    p.add_argument("--no-update-check", action="store_true", help="켤 때 새 버전 확인하지 않기")
    p.add_argument("--background", action="store_true", help="명령 창 없이 백그라운드에서 켜기 (Windows)")
    args = p.parse_args(argv)

    if args.check:
        pdf = importlib.util.find_spec("pypdf") is not None
        print(f"업무 데스크 {VERSION} · Python {sys.version.split()[0]} ({sys.executable})")
        print(f"PDF 읽기(pypdf): {'준비됨' if pdf else '없음'}")
        return 0

    # 파일을 바꾸는 중에 한 번 더 켜면 물러남 (업데이트 창이 곧 켬 — 그때는 --no-update-check 라 여기서 막히지 않음)
    if not (args.no_update_check or args.collect or args.diagnose) and updater.under_way():
        print("새 버전으로 바꾸는 중입니다. 끝나면 저절로 켜집니다.")
        return 0 if args.background else updater.EXIT_UPDATING

    # 코드 분석 리포트 ④: 설정·자료 파일이 깨져 있어도 켜지게 (깨진 파일은 옆으로 옮기고 백업으로 — desk/safestart.py)
    try:
        config = Config(args.config)
        safestart.note_config(config)
    except OSError as e:
        return cannot_open(e)
    busy = lambda: background.is_running(config["port"])
    def rescue():
        fullbackup.finish_interrupted(config, busy)   # 되살리는 사이 꺼졌으면 바꾸기 전으로 (DB 를 열기 전에)
        safestart.rescue_db(config, busy)
    if args.background and not (args.collect or args.diagnose):
        try:
            return background.launch(config, list(argv if argv is not None else sys.argv[1:]), prepare=rescue)
        except background.BackgroundError as e:
            print(f"[오류] {e}")
            return 1
    try:
        rescue()
    except OSError as e:
        return cannot_open(e)
    db = DB(config.data_dir / "desk.db")
    ending = closing.Closing(updater.LOG_FILE)   # 업데이트하려고 끌 때 꼭 꺼지게
    try:
        lock = nullcontext(True) if args.collect or args.diagnose else background.single_instance(config["port"])
        with lock as first:
            if not first:
                if not args.no_browser:   # 열려 있는 창이 있으면 그 창을 앞으로, 없으면 전용 창을 새로
                    from desk import window
                    window.show_ui(config["port"], config.data_dir, config["app_window"], config.get("ui_web", True))
                print("업무 데스크가 이미 실행 중입니다.")
                return 0
            return run(args, config, db, ending)
    finally:
        applog.shutdown()   # 사용 기록 파일을 닫음 (업데이트로 일찍 끝날 때도 — 윈도우는 열린 파일을 못 지움)
        ending.step("자료 파일 닫기")
        db.close()  # 업데이트 창이 프로그램 파일을 바꾸기 전에 자료 파일을 닫아 둠
        ending.closed()


def cannot_open(error):
    """설정·자료 파일을 못 읽거나 못 옮김(잠김·권한·디스크): 까닭을 그대로 보여 주고 멈춤 (창 없이 켤 때는 켜는 창이 이 줄을 보여 줌)."""
    print(f"[오류] 설정·자료 파일을 열지 못했습니다: {error}", file=sys.stderr)
    return 1


def run(args, config, db, ending):

    if args.diagnose:
        folder = config[SOURCES[args.diagnose]]
        if not folder:
            print("⚙ 설정에서 폴더를 먼저 지정하세요.")
            return 1
        result = diagnose(folder)
        out = config.data_dir / f"diagnose-{args.diagnose}.json"
        out.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"진단 결과를 저장했습니다: {out}")
        print("이 파일에는 메시지 내용이 없고 파일 이름·형식만 있습니다. 개발 담당에게 전달하세요.")
        return 0

    if not args.collect:   # 0.6.13 사용 기록 파일 (data/logs, 내용·이름 없이 동작만)
        applog.setup(config.data_dir / "logs", names=lambda: [s["name"] for s in db.students()],
                     enabled=lambda: config["usage_log"])
        applog.install_hooks()
        applog.start_line(VERSION, config)

    # 켤 때 새 버전 확인 (윈도우용 ZIP 설치본만, 몇 초 안에 답이 없으면 그냥 켬)
    plain_start = not (args.collect or args.no_update_check)
    if plain_start and config["auto_update"] and (updater.is_portable(APP_DIR) or os.environ.get("DESK_UPDATE_JSON")):
        print("새 버전이 있는지 확인하는 중…")
        latest = updater.check(VERSION)
        if latest:
            print(f"새 버전 {latest['version']} 이 있습니다 (지금 {VERSION}). 업데이트 창이 열리고, 끝나면 다시 켜집니다.")
            db.log(f"자동 업데이트 시작: {VERSION} → {latest['version']}")
            try:
                updater.start_update(APP_DIR)
                updater.remember(db, latest["version"])
                return updater.EXIT_UPDATING
            except (updater.updsig.SignatureError, OSError, ValueError) as e:   # 0.6.158: 서명이 안 맞으면 지금 버전으로 그냥 켬
                print(f"업데이트하지 않고 지금 버전으로 켭니다: {e}")
                db.log(f"자동 업데이트 취소: {type(e).__name__}")
        print("최신 버전입니다.")

    bot = Bot(db, config)
    collector = Collector(db, config, notify=bot.notify_collect)
    bot.collector = collector

    if args.collect:
        stats = collector.run("manual")
        print(json.dumps({k: v for k, v in stats.items() if k != "new_ids"}, ensure_ascii=False, indent=2))
        return 0

    app = App(db, config, collector, bot)
    # 여러 PC 이어 쓰기 (0.5.96, 켠 경우만): 앱이 자료를 쓰기 전에 드라이브의 최신 자료를 받음. 늦으면 뒤에서 이어 함
    cloud = app.cloud
    if not cloud.ready():
        print("드라이브에서 최신 자료를 확인하는 중…")
        cloud.on_mode = lambda mode, msg: print(f"드라이브: {mode} {msg}")
        mode = cloud.startup()
        if mode == "readonly":
            print(f"다른 PC 가 쓰는 중이라 이 PC 는 읽기 전용입니다: {cloud.message}")
        elif mode == "conflict":
            print("드라이브 자료와 이 PC 자료가 둘 다 바뀌었습니다. 화면의 설정 → 드라이브에서 고르세요.")
    cloud.on_mode = lambda mode, msg: db.log(f"드라이브: {mode} {msg}".strip())
    visits.app_started(db)   # 꺼져 있던 동안은 쓰지 않았음 → 브리핑 '마지막으로 닫은 이후' 기준
    bot.read_image = lambda src: read_item_image(app, src)   # 새 쿨메신저 사진을 텔레그램으로 보낼 때
    bot.item_ai = app.item_ai   # 0.6.8 새 쿨메신저 쪽지 AI 요약도 화면과 같은 대기열로 (LM Studio 는 한 번에 한 건)
    bot.folderdoc = app.folderdoc   # 텔레그램 '/문서'·'/색인' 도 화면과 같은 작업(한 번에 하나)으로
    bot.fileorg = app.fileorg       # 0.6.32 텔레그램 '/정리' 도 화면과 같은 미리보기·되돌리기 기록
    bot.lessonboard, bot.evalcloud = app.lessonboard, app.evalcloud   # 12-15 전자칠판 휴대폰 QR 로 열기
    bot.digest_on = True   # 텔레그램 개편 T3a: 수업 중·밤·주말에 온 알림을 모아 한 통으로 (시험은 모으는 시험만 켬)
    try:
        httpd = serve(app, open_browser=not args.no_browser)
    except OSError:
        print(f"{config['port']}번 포트를 쓸 수 없습니다. 업무 데스크가 이미 켜져 있는지 확인하세요.")
        return 1
    app.shutdown = httpd.shutdown
    exam_httpd = examgate.start(config["port"], log=db.log, config=config, db=db)   # 0.6.124 평가 앱 전용 두 번째 문(포트+1), 0.6.122 AI 연결
    app.update_checker = updater.Checker(VERSION, APP_DIR, on_new=bot.notify_update)
    app.update_checker.failed = bot.update_failed = updater.settle(db)   # 지난 업데이트가 안 됐으면 알림
    app.closing = ending
    bot.updates = types.SimpleNamespace(   # 텔레그램에서 새 버전 확인·업데이트 (같은 검사·같은 순서)
        state=app.update_checker.state, check=app.update_checker.check,
        apply=lambda force: apply_update(app, force, via="텔레그램"))
    app.update_checker.start()
    app.item_ai.start_auto()   # AI 가 켜져 있으면 새 수신 항목을 뒤에서 자동 요약
    scheduler = Scheduler(db, config, collector)
    scheduler.start()
    watcher = Watcher(db, config, collector, hold=lambda: app.fileorg.running)   # 0.6.39 파일 옮기는 동안 쉼
    watcher.start()
    app.watcher = watcher
    bot.start()
    bell = LessonBell(db, config, bot)   # 수업 시작 알림 (시간표의 교시 시간)
    bell.start()
    weekly_tidy = fileorg.WeeklyTidy(db, config, app.fileorg, bot, auto=app.auto_tidy)   # F3 금요일 방과 후 '정리 기다리는 파일 N개' → 텔레그램
    weekly_tidy.start()
    app.attach_filer.start()   # 0.6.37 선생님이 쿨메신저에서 직접 저장한 첨부도 1분 안에 분류
    bot.attach_filer = app.attach_filer
    app.auto_tidy.start()      # 0.6.43 업무 폴더에 새로 생긴 파일도 1분 안에 학년도/분류 폴더로
    from desk.folderauto import AutoIndex   # 12-09 결정 라: 업무 폴더를 정하면 읽기를 저절로 (AI 요약 없이)
    auto_index = AutoIndex(db, config, app.folderdoc, hold=lambda: app.fileorg.running)
    auto_index.start()
    app.studentai.start()   # 0.6.150 수행평가가 열려 있으면 학생 AI 질문에 데스크 AI 가 답함(D5)
    app.lessonboard.start()   # 수업 진도표 R3: 전자칠판 체크 읽기·진도표 올리기(링크가 있을 때만)
    app.gcal.start()   # 선생님 구글 캘린더 가져오기·올리기 (설정에서 켠 경우만 실제로 보냄)
    cloud.start()      # 드라이브: 5분마다 잠금 표시·10분마다 바뀐 것 올림 (켠 경우만)
    awake = KeepAwake(config)   # 앱이 켜진 동안 PC 가 저절로 절전에 들어가지 않게 (설정 keep_awake, 0.6.28)
    awake.start()
    from desk.cloudsync import paused
    cool_power = CoolPower(   # 0.6.108 쿨메신저 자동 켜기·끄기 (설정 cool_power, 기본 끔). 이 PC 의 쿨메신저라 읽기 전용 중에도 함
        config, busy=lambda: queue_busy(bot), log=db.log, day_off=lambda day: school_off(db, day),
        notify=lambda text: None if paused() else bot.send(text))   # 못 했을 때만 텔레그램 (연결한 경우)
    cool_power.start_loop()
    db.log("업무 데스크 시작")
    for note in (*config.notes, *safestart.log_lines(config.data_dir)):   # 켤 때 바꾼 설정(0.6.109)·되살린 파일
        db.log(note)
    background.startup_done()   # 창 없이 켜진 경우: 다 켜졌으니 '켜다 멈춘 까닭'을 받던 오류 파일을 놓아 줌
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        ending.step("뒤에서 도는 일 멈추기")
        app.item_ai.stop()
        awake.stop()
        cool_power.stop_loop()
        scheduler.stop()
        watcher.stop()
        bot.stop()
        bell.stop()
        weekly_tidy.stop()
        app.attach_filer.stop()
        app.auto_tidy.stop()
        auto_index.stop()
        app.fileorg.stop()
        app.gcal.stop()
        app.studentai.stop()
        app.update_checker.stop()
        httpd.server_close()
        if exam_httpd:
            exam_httpd.shutdown()
            exam_httpd.server_close()
        db.log("업무 데스크 종료")
        ending.step("드라이브에 마지막 자료 올리기")
        closing.cloud_later(cloud) if ending.updating else cloud.shutdown()   # 마지막 기록까지 올리고 잠금을 풂 (켠 경우만, 못 올리면 다음에 켤 때 올림)
    return 0


if __name__ == "__main__":
    sys.exit(main())
