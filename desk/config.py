"""설정 파일(config.json) 읽기·쓰기.

config.json 은 이 PC 에만 있는 파일입니다(텔레그램 토큰 같은 비밀값이 들어가므로 git 에 올리지 않음).
없으면 기본값으로 시작하고, 화면의 ⚙ 설정에서 저장하면 만들어집니다.
"""

import json
import os
import re
import threading
from datetime import datetime
from pathlib import Path

APP_DIR = Path(__file__).resolve().parents[1]

DEFAULTS = {
    "port": 8770,
    "data_dir": "data",
    # 학교·학급 정보 (조퇴증·외출증에 인쇄됨)
    "school_name": "",
    "grade": "",
    "class_no": "",
    "teacher_name": "",
    # 수집할 폴더
    "coolmessenger_name": "",      # 쿨메신저 쪽지 기록: %LOCALAPPDATA%\\CoolMessenger\\Memo\\<이름>.udb
    "coolmessenger_path": "",      # (선택) .udb 파일 경로를 직접 지정하면 이름보다 우선
    "coolmessenger_folder": "",    # (선택) 쿨메신저가 받은 파일을 저장하는 폴더
    "edufine_folder": "",
    "folderdoc_folder": "",        # 0.6.0 문서 작성: 색인할 업무 폴더 (12-09 처음 한 번은 저절로 읽음, folderauto.py)
    # 파일 정리 F4 (선생님 2026-12-08 "업무 폴더도 사용을 할지 말지 선택하게 하고 자료 정리 기능도 켜고 끌수 있게"):
    # ⚙ 설정 › 📂 업무 폴더의 큰 스위치 둘. 끄면 기능만 멈추고 폴더 경로·색인·기록은 그대로 둠.
    "folder_use": True,            # ① 업무 폴더 쓰기: 끄면 서버는 업무 폴더가 없는 것처럼 (아래 Config.__getitem__), 화면은 업무 폴더 창·추천·관련 자료를 숨김
    "tidy_use": False,             # ② 자료 정리: 쿨메신저 첨부·에듀파인 공문 파일·업무 폴더 새 파일을 학년도/분류 폴더로 (새 설치는 꺼 둠, 예전 스위치 셋을 합침)
    "tidy_recent_links": True,     # 12-16 업무 폴더 맨 위 '_최근 정리된 파일' 에 저절로 옮긴 파일 바로 가기 7일치 (desk/recentlinks.py, 자료 정리가 켜져 있을 때만)
    "fileorg_weekly": True,        # 0.6.35 → F3 매주 금요일 방과 후 '정리 기다리는 파일 N개' 알림을 텔레그램으로 (자료 정리가 켜져 있을 때만)
    # 실시간 감시 (쿨메신저 쪽지 파일·폴더가 바뀌면 바로 수집), 몇 초마다 살펴볼지
    "watch_enabled": True,
    "watch_interval": 20,
    # 업무 데스크를 주소창 없는 전용 창으로 열기 (끄면 기본 브라우저의 새 탭)
    "app_window": True,
    # 웹 게시 H4: 화면을 공식 웹 주소에서 받아 열기 (학생 기록은 그대로 이 PC). 웹에 이 판 화면이 없거나 인터넷이 안 되면 PC 화면
    "ui_web": True,
    # 수업 진도표 R2: 드라이브에서 자료 고르기(구글 고르기 창). 비우면 desk/lessondrive.py 의 기본값(선생님 구글 프로젝트)
    "lesson_drive_client_id": "",
    "lesson_drive_api_key": "",
    # 켤 때 새 버전 확인·자동 업데이트 (윈도우용 ZIP 설치본만)
    "auto_update": True,
    # 하루 수집 시각
    "collect_times": ["09:00", "12:00", "15:00"],
    # 학생 공유용 공개 페이지 주소 (저장소의 pass/ 폴더가 배포된 곳)
    "pass_page_url": "https://aks-sci-lab.github.io/teacher-desk/",
    # 나이스 학사일정 (open.neis.go.kr 인증키, 고른 학교 {name, atpt, code})
    "neis_key": "",
    "neis_school": {},
    "neis_api_base": "https://open.neis.go.kr/hub",
    # AI 쓰기(요약·AI 검색·문서 작성·채팅·파일 정리 AI 모두): 꺼 두면 아무 AI 도 부르지 않음
    "ai_enabled": False,
    "ai_auto_item": True,         # AI 가 켜져 있으면 새 수신 항목을 뒤에서 자동 요약 (업무자료 AI 로)
    # 0.5.98 자동 요약(누르지 않은 것)은 내 시간표의 수업 시간에만 (시간표가 없으면 언제든). 2026-12-25 설정 네 칸: 새 설치는 "auto" =
    # 이 PC 의 AI(LM Studio)를 쓸 때만 수업 시간에, 밖의 AI 는 받는 대로. 예전부터 저장된 True·False 는 그대로 따름(aiclass.class_only)
    "ai_auto_class_only": "auto",
    "ai_base": "http://127.0.0.1:1234/v1",
    "ai_model": "",                # LM Studio 모델 (비우면 불러온 첫 모델). 업무자료 AI 가 CLI 여도 사진 읽기·일반 질문 '로컬' 은 이것
    "ai_input_size": "normal",     # normal: 14000자 / short: 6000자 (짧으면 빠름)
    # 0.6.50 선생님 "기본은 로컬 ai 사용 안하게 하는거고 고급 사용자만 로컬 ai": 새로 설치하면 외부(CLI) 기본.
    # config.json 에 이미 저장된 값(예전 기본 local)은 그대로 둠 — 지금 LM Studio 를 쓰는 PC 는 바뀌지 않음.
    "ai_provider": "claude_cli",  # 일반 질문 전용 (업무자료는 아래 ai_work_provider)
    "ai_openai_model": "",
    "ai_anthropic_model": "",
    "ai_gemini_model": "",
    # 0.6.24 업무자료 AI(쪽지·공문 요약, AI 검색, 문서 작성, 사진 빼고)를 어디로: local = 이 PC 의 LM Studio,
    # 또는 claude_cli·gemini_cli·codex_cli·agy_cli (선생님이 2026-11-27 업무자료를 밖으로 보내는 것을 허용, 학생 이름은 그대로 가림)
    "ai_work_provider": "claude_cli",   # local(고급) · CLI · 0.6.50 API: openai·anthropic·gemini·compat (OpenAI 호환 주소)
    # 0.6.50 외부(CLI·API)로 보내기 전 이 PC 의 LM Studio 가 개인정보를 더 찾아 가림 (없거나 꺼져 있으면 규칙 가림만)
    "ai_external_ok": False,       # 0.6.161 일반 질문을 외부 AI 로 보내는 것에 처음 한 번 동의하면 True (설정에서 되돌림)
    # 공유 준비 ③(2026-12-07) 평가 채점 AI 는 학생 답안 그림을 가리지 않고 외부 AI 로 보냄(DESIGN '평가 AI 처음 쓸 때 동의').
    # 새로 설치하면 끔: [평가]를 처음 열 때 동의 팝업 한 번. 지금 쓰는 PC 는 아래 MIGRATIONS 가 켬(선생님 결정 2026-12-04 그대로)
    "exam_ai_ok": False,
    "ai_local_guard": False,       # 고급 사용자만 (노트북에 LM Studio 를 깐 경우)
    "ai_compat_base": "",          # 0.6.50 OpenAI 호환 주소 (https 만, 예: https://openrouter.ai/api/v1)
    "ai_compat_model": "",
    "ai_compat_key": "",
    "ai_chat_save": True,          # 0.6.38 오른쪽 AI 채팅창 대화를 이 PC(desk.db)에 저장해 이어 쓰기 (화면 글은 저장 안 함)
    "ai_claude_cli_model": "",    # 0.6.24 CLI 모델 (비우면 그 CLI 의 기본 모델). 일반 질문과 업무자료 AI 가 같이 씀
    "ai_gemini_cli_model": "",
    "ai_codex_cli_model": "",
    "ai_agy_cli_model": "",       # 2026-12-11 Antigravity CLI (구글 AI Pro 구독)
    "ai_openai_key": "",
    "ai_anthropic_key": "",
    "ai_gemini_key": "",
    # 브라우저 단축키로 화면 보내기 (설정에서 켜면 만들어지는 연결 키, 비어 있으면 꺼짐)
    "capture_key": "",
    "capture_auto": True,   # 2026-12-09 확장 자동 연결: 켜질 때 키를 만들고 확장 폴더에 desk-link.json (desk/extlink.py)
    # 텔레그램
    "telegram_token": "",
    "telegram_detail": "titles",  # counts: 개수만 / titles: 제목까지 / summary: 요약까지
    "telegram_api_base": "https://api.telegram.org",
    "telegram_photos": True,   # 새 쿨메신저 쪽지에 사진이 있으면 텔레그램으로도 보냄 (0.5.52)
    # 0.6.17 그림 파일(jpg 등)이 첨부된 새 쪽지는 쿨메신저 창으로 받아 그림만 보냄 (telegram_photos·telegram_cool_send 도 켜야).
    # 0.6.109 기본 끔 (선생님 2026-12-03 "쿨메신저 직접 봐야 읽음"): 받으려면 메시지관리함에서 그 쪽지를 눌러야 해서
    # 선생님이 보기도 전에 쿨메신저에서 '읽음'으로 바뀜. 예전 설치본은 아래 MIGRATIONS 가 한 번 끔
    "telegram_cool_photo_fetch": False,
    # 12-11 선생님 "쪽지 읽으면 쿨메신저에서 읽음으로": 데스크에서 받은 쪽지를 처음 열면 뒤에서 쿨메신저 메시지관리함의
    # 그 쪽지를 눌러 쿨메신저도 '읽음'으로 (coolread.py, .udb 는 고치지 않음). 위 0.6.109 와 달리 선생님이 연 쪽지만.
    "cool_mark_read": True,
    "telegram_cool_text": False,   # 새 쿨메신저 쪽지의 원문을 텔레그램으로도 보냄 (선생님이 켠 경우만, 0.5.61)
    "telegram_cool_summary": True,   # 새 쿨메신저 쪽지를 이 PC 의 AI 로 다섯 칸 요약해 텔레그램으로 (0.6.8 선생님 요청, AI 를 켠 경우만)
    "telegram_calllog": False,   # 통화·문자 기록 파일을 텔레그램으로 받아 상담 초안으로 (선생님이 켠 경우만, 0.5.84)
    "telegram_mask_names": False,   # 텔레그램 글의 학생 이름을 김○○ 로 가림 (0.5.93 선생님 결정: 본인 채팅이라 기본 끔)
    # 0.6.143 새로 설치하면 끔(선생님 "교사가 하는 설정 최소화·안전한 기본값"): 켜기 전엔 텔레그램으로 쿨메신저를 대신 누르지 않음.
    # 이미 config.json 에 저장된 값은 그대로(지금 쓰는 PC 는 바뀌지 않음). 메신저 화면의 [보내기]는 이 설정과 상관없이 누를 때만 보냄
    "telegram_cool_send": False,   # 텔레그램에서 쿨메신저 쪽지·답장 보내기 (0.6.5, [보내기]를 누른 것만, desk/coolsend.py)
    "telegram_remind": True,   # 다가오는 일정·할 일을 텔레그램으로 알림 (시각 있는 일 30분 전, 날짜만 있는 일 그날 아침, 선생님 2026-12-08)
    "telegram_docwrite": True,   # 텔레그램에서 문서 작성(/문서): 관련 파일 이름·만든 문서를 선생님 채팅으로 (0.6.3, 달라고 할 때만)
    # 사용 기록 파일 (0.6.15): 동작만(기능 이름·걸린 시간·오류) data/logs 에 남김, 내용·학생 이름은 남기지 않음 (desk/applog.py)
    "usage_log": True,
    # 앱이 켜져 있는 동안 PC 가 저절로 절전(대기)에 들어가지 않게 (0.6.28, 화면 꺼짐·잠금은 그대로, desk/power.py)
    "keep_awake": True,
    # 0.6.108 쿨메신저 자동 켜기·끄기 (선생님 요청 2026-12-03, 프로그램을 끄는 기능이라 새로 설치하면 끔, desk/coolpower.py)
    "cool_power": False,
    "cool_power_on": "07:30",        # 이 시각부터 끄는 시각 전까지, 꺼져 있으면 하루 한 번 켬
    "cool_power_off": "20:00",       # 이 시각부터 30분 안에, 켜져 있으면 하루 한 번 끔 (쿨메신저 [종료]와 같은 방법)
    "cool_power_skip_off_days": True, # 학교 쉬는 날(주말·학사일정의 휴업일·공휴일·방학)에는 켜지도 끄지도 않음 (선생님 2026-12-03)
    # 선생님 본인 구글 캘린더와 일정 공유 (0.5.91, 기본 끔, desk/gcal.py)
    "gcal_import": False,          # 구글 → 업무 데스크 (비공개 iCal 주소를 읽어 달력에 '구글' 표시)
    "gcal_ical_url": "",
    "gcal_import_minutes": 30,
    "gcal_push": False,            # 업무 데스크 → 구글 (선생님 계정의 Apps Script 웹 앱)
    "gcal_push_url": "",
    "gcal_push_key": "",           # 스크립트에 넣는 비밀 키 (설정에서 '스크립트 만들기'를 누르면 새로 만듦)
    "gcal_push_types": ["manual", "deadline", "school"],
    "gcal_mask": False,            # 올리는 제목·설명의 학생 이름 가리기 (선생님 허용으로 기본 끔)
    # 여러 PC 이어 쓰기: 선생님 본인 구글 드라이브의 숨은 앱 폴더에 암호화해 동기화 (0.5.96, 기본 끔, desk/cloudsync.py)
    "gdrive_enabled": False,
    "gdrive_client_id": "",        # 구글 로그인(OAuth '데스크톱 앱') 클라이언트 — 비어 있으면 desk/gdrive.py 의 기본값
    "gdrive_client_secret": "",
    "gdrive_token": "",            # 구글이 준 '다시 받기 토큰' (비밀값)
    "gdrive_passphrase": "",       # 복구 키(암호문) — 이 PC 에만, 잃으면 드라이브 자료를 풀 수 없음 (비밀값)
    "gdrive_pc_name": "",          # 다른 PC 에 보일 이 PC 이름 (비우면 컴퓨터 이름)
    "gdrive_auth_url": "https://accounts.google.com/o/oauth2/v2/auth",
    "gdrive_token_url": "https://oauth2.googleapis.com/token",
    "gdrive_revoke_url": "https://oauth2.googleapis.com/revoke",
    "gdrive_api_base": "https://www.googleapis.com",
    "gdrive_upload_base": "https://www.googleapis.com",
    # 0.6.137 수행평가 클라우드(평가용 Firebase, desk/evalcloud.py): 선생님 계정(이메일 로그인)으로 평가를 올리고 학생 답을 받아 옴. 기본 끔(연결하면 켜짐)
    "evalcloud_email": "",
    "evalcloud_uid": "",           # 선생님 계정 번호 — 보안 규칙에 들어가는 값
    "evalcloud_token": "",         # 로그인 유지 열쇠(비밀값). 비밀번호는 저장하지 않음
    "evalcloud_api_key": "AIzaSyDCmCPBUBi72Znbnd-ddeQhHLOPhf20Lgk",   # 웹에 공개되는 값(pass/eval/js/cloud/config.js 와 같음)
    "evalcloud_project": "td-eval-90696",
    "evalcloud_auth_base": "https://identitytoolkit.googleapis.com/v1",
    "evalcloud_token_base": "https://securetoken.googleapis.com/v1",
    "evalcloud_fs_base": "https://firestore.googleapis.com/v1",
    # 화면 배치 (🧩 화면 배치 모드에서 저장)
    "layout": {},
    # 첫 실행 설정 도우미 (0.5.79): '' 처음 · later 나중에 · done 마침 · notified 기존 사용자에게 한 번 안내함
    "setup_wizard": "",
    # 0.6.42 개발자 모드: 텔레그램·드라이브 상태, 아래 기록 칸, 화면 배치를 보임 (선생님 PC 에서만 켬, 화면에서는 버전 글자 7번)
    "dev_mode": False,
    "agent_use": False,            # 개발 중 기능: AI 채팅창에서 여러 일을 한 번에 맡기기 (에이전트 AG2, 개발자 모드에서만)
    # 0.6.109 한 번만 하는 설정 바꾸기를 이미 했다는 표시 (새로 만든 config.json 에는 처음부터 True → 다시 하지 않음)
    "cool_photo_fetch_off_done": True,
}

# 화면에 그대로 돌려주면 안 되는 값
SECRET_KEYS = {"gdrive_token", "gdrive_passphrase", "gdrive_client_secret", "gcal_ical_url", "gcal_push_url", "gcal_push_key", "capture_key", "telegram_token", "neis_key", "ai_openai_key", "ai_anthropic_key", "ai_gemini_key", "ai_compat_key", "evalcloud_token"}
# 화면에서 바꿀 수 있는 값 (port, data_dir, api_base 는 파일에서만)
EDITABLE_KEYS = {
    "school_name", "grade", "class_no", "teacher_name",
    "coolmessenger_name", "coolmessenger_path", "coolmessenger_folder", "edufine_folder", "folderdoc_folder", "folder_use", "tidy_use", "tidy_recent_links", "fileorg_weekly", "collect_times",
    "pass_page_url", "telegram_token", "telegram_detail", "telegram_photos", "telegram_cool_photo_fetch", "telegram_cool_text", "telegram_cool_summary", "telegram_calllog", "telegram_mask_names", "telegram_docwrite", "telegram_remind", "telegram_cool_send", "layout", "neis_key", "neis_school",
    "watch_enabled", "auto_update", "app_window", "ui_web", "ai_enabled", "ai_auto_item", "ai_auto_class_only", "ai_base", "ai_model", "ai_input_size",
    "ai_provider", "ai_openai_model", "ai_anthropic_model", "ai_gemini_model",
    "ai_claude_cli_model", "ai_gemini_cli_model", "ai_codex_cli_model", "ai_agy_cli_model", "ai_work_provider", "ai_chat_save",
    "ai_openai_key", "ai_anthropic_key", "ai_gemini_key", "ai_local_guard", "ai_external_ok", "exam_ai_ok", "ai_compat_base", "ai_compat_model", "ai_compat_key", "setup_wizard",
    "gcal_import", "gcal_ical_url", "gcal_push", "gcal_push_url", "gcal_push_types", "gcal_mask",
    "gdrive_enabled", "gdrive_client_id", "gdrive_client_secret", "gdrive_pc_name", "usage_log", "keep_awake", "dev_mode", "agent_use",
    "cool_power", "cool_power_on", "cool_power_off", "cool_power_skip_off_days",
}
SETUP_WIZARD_STATES = ("", "later", "done", "notified")
BOOL_KEYS = {"cool_power", "cool_power_skip_off_days", "folder_use", "tidy_use", "tidy_recent_links", "fileorg_weekly", "usage_log", "keep_awake", "gdrive_enabled", "gcal_import", "gcal_push", "gcal_mask", "telegram_photos", "telegram_cool_photo_fetch", "telegram_cool_text", "telegram_cool_summary", "telegram_calllog", "telegram_mask_names", "telegram_docwrite", "telegram_remind", "telegram_cool_send", "watch_enabled", "auto_update", "app_window", "ui_web", "ai_enabled", "ai_auto_item", "ai_auto_class_only", "ai_chat_save", "ai_local_guard", "ai_external_ok", "exam_ai_ok", "dev_mode", "agent_use"}


# 예전 기본값을 그대로 쓰던 설정은 새 기본값으로 (저장소를 옮기면서 주소가 바뀜)
OLD_DEFAULTS = {"pass_page_url": ["https://aks-sci-lab.web.app/pass/"]}

# 한 번만 하는 설정 바꾸기: {표시 키: (설정 키, 새 값, 기록에 남길 글)}.
# config.json 은 저장할 때 기본값까지 모두 적으므로 '선생님이 직접 켠 것'과 '기본값이라 켜져 있던 것'을 가릴 수 없음.
# 그래서 표시 키가 없는 예전 config.json 이면 한 번 새 값으로 바꾸고 표시를 남김 (그 뒤 선생님이 다시 켜면 그대로 둠).
MIGRATIONS = {
    "cool_photo_fetch_off_done": (
        "telegram_cool_photo_fetch", False,
        "설정 바꿈: '그림 첨부를 쿨메신저로 받아 보내기'를 껐습니다 (받으면 쿨메신저에서 쪽지가 '읽음'으로 바뀌어서, "
        "선생님 결정 2026-12-03). 필요하면 ⚙ 설정 → 텔레그램에서 다시 켤 수 있습니다."),
    # 공유 준비 ③: 새 설치는 평가 채점 AI 동의를 처음에 묻지만, 이미 쓰던 PC 는 선생님이 2026-12-04 에 허락했으므로 켜 둠
    "exam_ai_ok_done": (
        "exam_ai_ok", True, ""),   # 하는 일이 그대로라 기록 글은 남기지 않음
    # 파일 정리 F4: 예전 스위치 셋(첨부·공문 파일·새 파일 자동 정리) 중 하나라도 켜져 있던 PC 는 '자료 정리'를 켬 (하는 일 그대로)
    "tidy_use_done": (
        "tidy_use", lambda saved: any(saved.get(k, True) is not False for k in OLD_TIDY_KEYS), ""),
}
OLD_TIDY_KEYS = ("cool_attach_sort", "edufine_sort", "fileorg_auto")   # F4 전 스위치 (config.json 에 남아 있어도 읽지 않음)


class Config:
    def __init__(self, path=None):
        self.path = Path(path) if path else APP_DIR / "config.json"
        self._lock = threading.RLock()
        self.values = dict(DEFAULTS)
        self.notes = []   # 켤 때 바꾼 설정 (desk.py 가 기록에 남김)
        self.backup = self.path.with_name(f"{self.path.stem}.bak{self.path.suffix}")   # 마지막으로 잘 읽힌 설정 한 벌
        self.recovered = None   # 깨진 설정 파일을 옆으로 옮기고 켰으면 {moved, source} (desk/safestart.py 가 화면에 알림)
        saved = None
        if self.path.exists():
            try:
                saved = _read(self.path)
            except ValueError:   # 글자가 깨졌거나 JSON 이 아님 (못 여는 것(OSError)은 깨진 게 아니라 그대로 멈춤)
                saved = self._recover()
            else:
                self._keep_copy()
        if saved is not None:
            self.values.update(saved)
            for k, olds in OLD_DEFAULTS.items():
                if self.values.get(k) in olds:
                    self.values[k] = DEFAULTS[k]
            self._migrate(saved)
        else:
            # 새 설치: 옮기기(MIGRATIONS)는 예전 PC 용이므로 했다고 표시해 둠(처음 저장할 때 같이 적힘 — 새 기본값을 지킴)
            self.values.update({flag: True for flag in MIGRATIONS})

    def _migrate(self, saved):
        """MIGRATIONS 중 아직 안 한 것을 한 번만 (표시 키가 config.json 에 없을 때)."""
        done = False
        for flag, (key, value, note) in MIGRATIONS.items():
            if flag in saved:
                continue
            if callable(value):   # 예전 값을 보고 정하는 것 (예: tidy_use)
                value = bool(value(saved))
            if note and self.values.get(key) != value:
                self.notes.append(note)
            self.values[key] = value
            self.values[flag] = True
            done = True
        if done:
            try:
                self._write()   # 다음에 켤 때 다시 하지 않게 표시를 바로 저장
            except OSError:
                pass   # 못 쓰면 다음에 켤 때 다시 (값은 같으므로 해 없음)

    def __getitem__(self, key):
        with self._lock:
            if key == "folderdoc_folder" and not self.values.get("folder_use", True):
                return ""   # F4 ① 업무 폴더 쓰기 끔: 색인·추천·관련 자료·자동 정리가 모두 '폴더 없음'으로 멈춤 (경로는 그대로 남음)
            return self.values.get(key, DEFAULTS.get(key))

    def get(self, key, default=None):
        with self._lock:
            if key == "folderdoc_folder" and not self.values.get("folder_use", True):
                return ""
            return self.values.get(key, default)

    @property
    def data_dir(self):
        d = Path(self["data_dir"])
        if not d.is_absolute():
            d = self.path.parent / d
        d.mkdir(parents=True, exist_ok=True)
        return d

    def public(self):
        """화면에 보낼 설정: 비밀값은 '설정됨' 여부만."""
        with self._lock:
            out = {k: v for k, v in self.values.items() if k not in SECRET_KEYS}
            for k in SECRET_KEYS:
                out[k + "_set"] = bool(self.values.get(k))
            return out

    def update(self, changes):
        """화면에서 온 변경을 검사해 저장. 잘못된 값이면 ValueError."""
        clean = {}
        for k, v in changes.items():
            if k not in EDITABLE_KEYS:
                continue
            if k in BOOL_KEYS:
                if not isinstance(v, bool) and not (k == "ai_auto_class_only" and v == "auto"):
                    raise ValueError(f"{k} 는 켬/끔이어야 합니다")
                clean[k] = v
            elif k == "collect_times":
                clean[k] = normalize_times(v)
            elif k in ("cool_power_on", "cool_power_off"):
                times = normalize_times(v if isinstance(v, str) else "")
                if len(times) != 1:
                    raise ValueError("시각을 하나만 입력하세요 (예: 07:30)")
                clean[k] = times[0]
            elif k == "telegram_detail":
                if v not in ("counts", "titles", "summary"):
                    raise ValueError("telegram_detail 값이 잘못되었습니다")
                clean[k] = v
            elif k == "neis_school":
                if not (isinstance(v, dict) and all(isinstance(v.get(x, ""), str) for x in ("name", "atpt", "code"))):
                    raise ValueError("학교 정보가 잘못되었습니다")
                clean[k] = {x: v.get(x, "")[:80] for x in ("name", "atpt", "code", "office")}
            elif k == "ai_input_size":
                if v not in ("normal", "short"):
                    raise ValueError("보내는 양 값이 잘못되었습니다")
                clean[k] = v
            elif k == "ai_base":
                if not isinstance(v, str):
                    raise ValueError("AI 주소는 글자여야 합니다")
                from .ai import AIError, check_local
                try:
                    check_local(v.strip())
                except AIError as e:
                    raise ValueError(str(e))
                clean[k] = v.strip()
            elif k == "ai_work_provider":
                if v not in ("local", "claude_cli", "gemini_cli", "codex_cli", "agy_cli", "openai", "anthropic", "gemini", "compat"):
                    raise ValueError("AI 사용 방식이 잘못되었습니다")
                clean[k] = v
                if "ai_provider" not in changes:
                    clean["ai_provider"] = v
            elif k == "ai_provider":
                if v not in ("local", "browser", "openai", "anthropic", "gemini", "compat", "claude_cli", "gemini_cli", "codex_cli", "agy_cli"):
                    raise ValueError("AI 사용 방식이 잘못되었습니다")
                clean[k] = v
                if "ai_work_provider" not in changes and v != "browser":
                    clean["ai_work_provider"] = v
            elif k == "ai_compat_base":
                if not isinstance(v, str) or len(v) > 200:
                    raise ValueError("OpenAI 호환 주소가 잘못되었습니다")
                v = v.strip().rstrip("/")
                if v:
                    from .ai import AIError
                    from .providers import check_compat_base
                    try:
                        check_compat_base(v)
                    except AIError as e:
                        raise ValueError(str(e))
                clean[k] = v
            elif k in ("ai_openai_model", "ai_anthropic_model", "ai_gemini_model", "ai_compat_model",
                       "ai_claude_cli_model", "ai_gemini_cli_model", "ai_codex_cli_model", "ai_agy_cli_model"):
                if not isinstance(v, str) or (v.strip() and not re.fullmatch(r"[A-Za-z0-9._:/@-]{1,120}" if k == "ai_compat_model" else r"[A-Za-z0-9._:-]{1,120}", v.strip())):
                    raise ValueError("API 모델 이름은 영문·숫자·점·밑줄·하이픈·콜론 120자 이내로 입력하세요")
                clean[k] = v.strip()
            elif k in ("ai_openai_key", "ai_anthropic_key", "ai_gemini_key", "ai_compat_key"):
                if not isinstance(v, str) or len(v.strip()) > 512 or any(not 33 <= ord(c) <= 126 for c in v.strip()):
                    raise ValueError("API 키 형식이 잘못되었습니다")
                clean[k] = v.strip()
            elif k == "setup_wizard":
                if v not in SETUP_WIZARD_STATES:
                    raise ValueError("설정 도우미 상태 값이 잘못되었습니다")
                clean[k] = v
            elif k in ("gcal_ical_url", "gcal_push_url"):
                from .gcal import check_ical_url, check_push_url
                if not isinstance(v, str):
                    raise ValueError("주소는 글자여야 합니다")
                clean[k] = "" if not v.strip() else (check_ical_url if k == "gcal_ical_url" else check_push_url)(v)
            elif k == "gcal_push_types":
                from .gcal import TYPE_KEYS
                if not (isinstance(v, list) and all(x in TYPE_KEYS for x in v)):
                    raise ValueError("올릴 일정 종류가 잘못되었습니다")
                clean[k] = [x for x in TYPE_KEYS if x in v]
            elif k in ("gdrive_client_id", "gdrive_client_secret"):
                if not isinstance(v, str) or (v.strip() and not re.fullmatch(r"[A-Za-z0-9._\-]{8,200}", v.strip())):
                    raise ValueError("구글 로그인 클라이언트 값 형식이 잘못되었습니다")
                clean[k] = v.strip()
            elif k == "gdrive_pc_name":
                if not isinstance(v, str):
                    raise ValueError("PC 이름은 글자여야 합니다")
                clean[k] = re.sub(r"[\x00-\x1f]", "", v).strip()[:40]
            elif k == "layout":
                if not isinstance(v, dict):
                    raise ValueError("layout 은 객체여야 합니다")
                clean[k] = v
            else:
                if not isinstance(v, str):
                    raise ValueError(f"{k} 는 글자여야 합니다")
                clean[k] = v.strip()
        with self._lock:
            # 2026-12-25 구글 캘린더: 비어 있던 주소를 넣으면 그때 켬(스위치를 또 누르지 않게). 이미 주소가 있는데 꺼 둔 것은 그대로
            for url, on in (("gcal_ical_url", "gcal_import"), ("gcal_push_url", "gcal_push")):
                if clean.get(url) and not self.values.get(url):
                    clean.setdefault(on, True)
            self.values.update(clean)
            self._write()

    def set_value(self, key, value):
        """화면에서 직접 고치지 않는 값(연결 키 등)을 서버가 저장."""
        with self._lock:
            self.values[key] = value
            self._write()

    def _write(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        text = json.dumps(self.values, ensure_ascii=False, indent=2)
        _put(self.path, text)
        try:
            _put(self.backup, text)   # 방금 저장한 설정을 한 벌 더 (설정 파일이 깨지면 이것으로 켬)
        except OSError:
            pass

    def _keep_copy(self):
        """잘 읽힌 설정을 옆에 한 벌 남김 (손으로 고치다 깨뜨려도 직전 설정으로 켜지게). 못 남겨도 그냥 켬."""
        try:
            text = self.path.read_text(encoding="utf-8")
            if not self.backup.exists() or self.backup.read_text(encoding="utf-8") != text:
                _put(self.backup, text)
        except (OSError, ValueError):
            pass

    def _recover(self):
        """깨진 설정 파일을 지우지 않고 옆으로 옮긴 뒤, 남겨 둔 한 벌(없으면 기본값)로 켬. 읽은 설정(없으면 None)."""
        moved = self.path.with_name(f"{self.path.stem}.broken-{datetime.now():%Y%m%d-%H%M%S}{self.path.suffix}")
        os.replace(self.path, moved)   # 못 옮기면(OSError) 그대로 멈춤 — 깨진 파일을 덮어써 버리지 않게
        try:
            saved = _read(self.backup)
        except (OSError, ValueError):
            saved = None
        self.recovered = {"moved": moved.name, "source": "backup" if saved is not None else "defaults"}
        if saved is not None:
            try:
                _put(self.path, json.dumps(saved, ensure_ascii=False, indent=2))
            except OSError:
                pass   # 못 써도 읽은 설정으로 켬 (다음에 설정을 바꿀 때 다시 씀)
        return saved


def _read(path):
    """설정 파일을 읽음. 글자가 깨졌거나 JSON 이 아니거나 모양이 다르면 ValueError."""
    with open(path, encoding="utf-8-sig") as f:   # 메모장이 맨 앞에 붙이는 표시(BOM)는 깨진 것이 아님
        saved = json.load(f)
    if not isinstance(saved, dict):
        raise ValueError("설정 파일의 모양이 다릅니다")
    return saved


def _put(path, text):
    """다 쓰고 디스크에 내려 쓴 뒤에 이름을 바꿈 (쓰는 도중 꺼져도 반쯤 쓴 파일이 남지 않게)."""
    tmp = path.with_suffix(".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    tmp.replace(path)


def folder_on(config):
    """F4 ① 업무 폴더 쓰기가 켜져 있고 폴더를 골랐는지 (config 는 Config 또는 시험용 dict)."""
    return bool(config.get("folder_use", True) and config.get("folderdoc_folder"))


def tidy_on(config):
    """F4 ② 자료 정리: 업무 폴더를 쓰고 있고 자료 정리를 켰는지. 끄면 첨부·공문 파일·새 파일 자동 정리·금요일 미리보기가 멈춤
    (공문을 수신함에 읽어 오는 일은 그대로 — desk/collect.py)."""
    return bool(folder_on(config) and config.get("tidy_use", False))


def folder_off_text(config):
    """업무 폴더를 쓸 수 없을 때 알려 줄 한 줄 (텔레그램·서버 오류 글)."""
    if not config.get("folder_use", True):
        return "업무 폴더 쓰기가 꺼져 있습니다 (앱 ⚙ 설정 → 📂 업무 폴더에서 켜기)"
    if config.get("folderdoc_folder"):
        return "업무 폴더를 찾을 수 없습니다 (폴더가 옮겨졌으면 앱 ⚙ 설정 → 📂 업무 폴더에서 다시 고르기)"
    return "아직 업무 폴더를 고르지 않았습니다 (앱 ⚙ 설정 → 📂 업무 폴더 또는 왼쪽 아래 📂 업무 폴더에서 고르기)"


def normalize_times(value):
    """'9:00, 12:00' 또는 ['9:00'] → ['09:00', '12:00'] (정렬·중복 제거)."""
    if isinstance(value, str):
        value = [p for p in value.replace("，", ",").split(",")]
    if not isinstance(value, (list, tuple)):
        raise ValueError("수집 시각 형식이 잘못되었습니다 (예: 09:00, 12:00)")
    out = set()
    for t in value:
        t = str(t).strip()
        if not t:
            continue
        h, _, m = t.partition(":")
        try:
            h, m = int(h), int(m or 0)
        except ValueError:
            raise ValueError(f"시각이 잘못되었습니다: {t}")
        if not (0 <= h < 24 and 0 <= m < 60):
            raise ValueError(f"시각이 잘못되었습니다: {t}")
        out.add(f"{h:02d}:{m:02d}")
    return sorted(out)
