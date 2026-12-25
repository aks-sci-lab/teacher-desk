"""텔레그램 봇이 함께 쓰는 값(명령 낱말·메뉴·한도)과 작은 도우미 함수."""

import calendar
import hashlib
import http.client
import io
import json
import re
import secrets
import ssl
import threading
import time
import uuid
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta
from pathlib import Path

from .. import VERSION, absence, ai, register, applog, calllog, assist, coolmsg, coolpower, coolsend, docs, fileorg, folderdoc, formfill, holidays, passlink, passtext, preview, printing, providers, queries, timetable, weekplan
from ..collect import SOURCE_NAMES, item_file
from ..config import folder_on, folder_off_text, tidy_on

HELP = (
    "📋 업무 데스크 명령\n"
    "아래 단추 판이나 '☰ 메뉴' 의 단추로 대부분 글 없이 할 수 있습니다.\n"
    "\n📋 브리핑 — 오늘 + 지난 접속 이후 AI 요약\n"
    "🗓 주간 — 이번 주 날짜별 일정·마감·할 일 (다음 주 단추)\n"
    "\n📥 수신함\n"
    "안 읽은 자료 · 요약(최근 받은 자료) · 새로고침(지금 수집) · 쪽지 — 최근 쿨메신저 쪽지 (번호로 답장·첨부)\n"
    "낱말만 보내면 메시지·공문 검색 · 원문 2 · 파일 2 — 2번 자료\n"
    "답장 2 내용 — 2번 쿨메신저 쪽지에 답장 · 쪽지 김철수 내용 — 새 쪽지 (확인 뒤 [보내기])\n"
    "쿨메신저 쪽지 원문·요약 아래 [↩ 답장 보내기] 를 눌러도 답장 (내용을 보내면 확인 뒤 [보내기])\n"
    "쿨메신저가 '접근성 옵션' 없이 켜져 본문을 못 넣으면 업무 데스크가 알아서 옵션으로 다시 켜고 보냄 (1~2분)\n"
    "첨부 2 — 2번 쿨메신저 쪽지의 첨부 파일을 이 PC 의 쿨메신저로 받아 보냄\n"
    "PDF 2 — 2번 자료(쪽지면 첨부)를 이 PC 의 한글·엑셀로 PDF 로 바꿔 보냄 (자료 아래 [📄 PDF] 단추도 됨)\n"
    "\n📅 달력\n"
    "오늘 — 오늘 일정·오늘 마감·외출 인원 · 마감 — 7일 안의 마감 · 할 일 — 꼭 할 일 (앱 브리핑 '할 일' 칸과 같음)\n"
    "알림 — 다가오는 일 알림 (시각이 정해진 일정·마감·할 일은 30분 전, 날짜만 있는 일은 그날 아침 7:30 에 한 번) 보기·켜고 끄기\n"
    "일정 추가 (일정 등록·새 일정도 됨) — 달력에서 날짜를 누르고 내용을 보내면 등록 (등록 직후 취소 가능)\n"
    "\n▦ 시간표\n"
    "내 수업 · 내일 수업 · 금요일 시간표 — 내 수업 · 우리 반 시간표\n"
    "2-3 시간표 · 2-3 내일 · 2학년 3반 목요일 — 그 학급 시간표(과목·선생님)\n"
    "2-3 지금 — 지금(쉬는 시간이면 다음) 그 반 수업\n"
    "진도 · 3반 진도 · 2-3 진도 — 반별 다음 차시와 자료 이름 (앱 [수업] 메뉴와 같음)\n"
    "전자칠판 QR — 칠판에 뜬 QR 을 휴대폰 카메라로 찍고 텔레그램 [시작]을 누르면 칠판이 열림\n"
    "빈 시간 김철수 이영희 [다음주] — 나와 같이 비는 시간 ('빈 시간' 만 보내면 이름을 물음)\n"
    "빈 시간 과학과 협의회 — 앱 시간표 → 같이 비는 시간에서 저장한 모임 이름으로\n"
    "\n☑ 출결\n"
    "조퇴 7 [13:30] · 외출 7 [13:30] [14:30] — 사유는 단추로, 발급 뒤 인쇄·웹 링크 선택\n"
    "결석계 이름 번호 종류 기간 — 예: 결석계 김가온 7 병결 10/29~11/3\n"
    "종류: 병결·인정결·기타결·미인정결 (주말·학사일정 공휴일·휴업일 제외, 앱에 저장만)\n"
    "통계 — 이번 달 학급 합계 (건수만)\n"
    "\n🔍 검색 — 자료 검색 (AI 없이) · AI 검색 질문 — 이 PC 의 자료를 AI 가 읽고 답함 (명령 낱말이 들어 있어도 됨)\n"
    "🤖 AI 질문 — /ask 질문 (일반 질문 AI, 업무자료는 붙이지 않음)\n"
    "📝 문서 작성 — /문서 2학기 과학과 협의회 회의록 → 관련 파일 고르기 → 새 docx, 또는 서식(hwp·hwpx·docx)을 보내면 그 칸에 채움\n"
    "   참고자료 — 문서 작성 중에 파일(hwp·hwpx·docx·pdf·xlsx·txt)·사진을 보내거나 '참고 내용' 을 보내면 함께 참고\n"
    "   /색인 — 업무 폴더 색인을 지금 만들기 (보낼 때만 돎, '/색인 AI' 는 AI 요약도)\n"
    "📂 파일 정리 — /정리 → 🤖 AI 로 나눠 보기 → 미리보기 → [옮기기] (업무 폴더 안에서 옮기기만, 지우지 않음)\n"
    "   매주 금요일 방과 후 '정리 기다리는 파일' 이 있으면 몇 개인지 알림이 옵니다 (옮기기는 앱 📂 업무 폴더 창 [🧹 정리], 설정에서 끔)\n"
    "   /정리 되돌리기 — 마지막 정리를 제자리로\n"
    "   쿨메신저 첨부는 받으면 업무 폴더로 옮겨 둡니다. 비슷한 파일·AI 로만 고른 자리는 '정리 기다리는 파일' — 앱 📂 업무 폴더 창 [🧹 정리] 에서 [옮기기]\n"
    "   업무 폴더·자료 정리는 앱 ⚙ 설정에서 켜고 끕니다 (끄면 /정리·/문서 의 폴더 찾기도 쉼)\n"
    "📎 파일 보내기 — 문서 작성 중이면 서식(칸 채우기) 또는 참고자료 · 통화·문자 기록 파일은 업무 데스크에 저장 (설정에서 켠 경우)\n"
    "\n⚙ 기타: 메뉴 · 도움말 · 취소 · 상태 · 업데이트(새 버전 확인·바꾸기)\n"
    "로그 — 사용 기록 파일 받기 (최근 3일, '로그 7'·'로그 전체'). 이름·내용 없이 동작만 담겨 점검을 맡길 때 씀\n"
    "알림 소리: 답장할 쪽지·긴급·오늘 마감만 소리 (PC 앞이면 소리 없이, 안 보면 10분 뒤 한 번) · "
    "예전처럼 받기 — 모두 바로 소리 나게 · 새 방식으로 받기 — 되돌리기\n"
    "모아 보내기: 수업 중에 온 것은 수업이 끝날 때, 밤·주말 것은 학교 날 아침 7:30, 새 공문 목록·새 버전은 퇴근 16:40 에 한 통 "
    "(급한 것이 있으면 그 한 통만 소리, 번호를 누르면 그 알림)\n"
    "조퇴증·외출증·결석계·자료 검색만 보내면 단계별로 안내합니다. 목록에 없는 말은 AI 검색 여부를 먼저 묻습니다."
)
COMMANDS = {
    "오늘": "today", "/today": "today",
    "마감": "deadlines", "/deadlines": "deadlines",
    "할 일": "todos", "할일": "todos", "꼭 할 일": "todos", "/todo": "todos",   # 12-09 가상 교사 점검 2차
    "알림": "remind", "/remind": "remind", "다가오는 일": "remind", "할 일 알림": "remind",
    "새로고침": "refresh", "/refresh": "refresh", "수집": "refresh",
    "요약": "summary", "/summary": "summary",
    "브리핑": "brief", "/brief": "brief",
    "도움말": "help", "/help": "help", "/start": "help",
    "메뉴": "menu", "/menu": "menu",
    "취소": "cancel", "/cancel": "cancel",
    "상태": "status", "/status": "status",
    "업데이트": "update", "/update": "update",
    "자료 검색": "guided-search", "내 수업": "lessons", "/lessons": "lessons",
    # 0.5.78 웹 화면 메뉴와 맞춘 명령 (아래 MENU_COMMANDS 가 처리)
    "주간": "week", "주간 계획": "week", "/week": "week",
    "수신함": "g-inbox", "/inbox": "g-inbox", "안 읽은 자료": "unread", "안읽은 자료": "unread", "/unread": "unread",
    "달력": "g-calendar", "/calendar": "g-calendar",
    "시간표": "g-timetable", "/timetable": "g-timetable", "내일 수업": "tomorrow", "/tomorrow": "tomorrow",
    "우리 반 시간표": "myclass", "우리반 시간표": "myclass", "/myclass": "myclass",
    "출결": "g-attendance", "/attendance": "g-attendance",
    "통계": "stats", "출결 통계": "stats", "이번 달 통계": "stats", "/stats": "stats",
    "AI 질문": "ai-dialog", "/ai": "ai-dialog",
    # 0.6.10 메뉴 현행화: 쿨메신저 쪽지(0.6.5)·같이 비는 시간을 단추·'/' 메뉴에서 바로 (뒤에 말이 붙으면 예전처럼 쪽지·답장 명령)
    "쪽지": "cool-hub", "쪽지함": "cool-hub", "쿨메신저": "cool-hub", "쿨메신저 쪽지": "cool-hub", "/cool": "cool-hub",
    "답장": "cool-hub", "/reply": "cool-hub", "/답장": "cool-hub",
    "쪽지 보내기": "cool-memo", "새 쪽지": "cool-memo", "/memo": "cool-memo", "/쪽지": "cool-memo",
    "빈 시간": "free-dialog", "같이 비는 시간": "free-dialog", "/free": "free-dialog",
    "검색 메뉴": "g-search",
}
MENU_COMMANDS = {"week", "unread", "tomorrow", "myclass", "stats", "ai-dialog", "cool-hub", "cool-memo", "free-dialog",
                 "g-inbox", "g-calendar", "g-timetable", "g-attendance", "g-search", "g-more"}
# 뒤에 낱말이 붙는 명령
ARG_COMMANDS = {
    "검색": "search", "/search": "search", "찾기": "search",
    "원문": "text", "/text": "text",
    "파일": "file", "/file": "file",
    "첨부": "attach", "/attach": "attach", "첨부파일": "attach",
    "pdf": "pdf", "/pdf": "pdf", "피디에프": "pdf",
    "조퇴": "early", "/early": "early", "조퇴증": "early",
    "외출": "out", "/out": "out", "외출증": "out",
    "결석계": "absence", "결석": "absence", "/absence": "absence",
    "/ask": "general",
}
# 명령 뒤에 붙어도 같은 명령으로 보는 말 ('브리핑 보여줘'·'오늘 일정'). 그 밖의 낱말이 붙으면 명령이 아니라 검색·질문
POLITE_TAILS = {"보여줘", "알려줘", "보내줘", "해줘", "줘", "좀", "주세요", "보여주세요", "알려주세요", "부탁", "부탁해", "부탁해요", "요"}
COMMAND_TAILS = {"today": {"일정", "업무"}, "deadlines": {"일정"}}
P_ARG_NUMBER = re.compile(r"^\d")   # 숫자로 시작하면 명령 ('1시' 같은 잘못된 번호는 명령이 안내)
# '/' 봇 명령 메뉴: 웹 화면 왼쪽 메뉴 순서(main.js orderViews) → 자주 쓰는 바로가기 → 기타
BOT_MENU = [
    {"command": "brief", "description": "📋 브리핑 (오늘 + AI 요약)"},
    {"command": "week", "description": "🗓 주간 계획 (이번 주)"},
    {"command": "inbox", "description": "📥 수신함 (안 읽은 자료·쿨메신저 쪽지·수집)"},
    {"command": "calendar", "description": "📅 달력 (오늘·마감·일정 추가)"},
    {"command": "timetable", "description": "▦ 시간표 (내 수업·우리 반·같이 비는 시간)"},
    {"command": "attendance", "description": "☑ 출결 (조퇴·외출·결석계·통계)"},
    {"command": "search", "description": "🔍 자료 검색 (AI 없이): /search 낱말"},
    {"command": "aisearch", "description": "🧠 AI 검색 (이 PC 자료를 이 PC 의 AI 가 읽고 답함)"},
    {"command": "ask", "description": "🤖 AI 질문 (일반 질문, 업무자료 제외)"},
    {"command": "doc", "description": "📝 문서 작성: /doc 할 작업 (참고자료 파일·사진도 보내기)"},
    {"command": "cool", "description": "💬 최근 쿨메신저 쪽지 (답장·첨부 받기)"},
    {"command": "memo", "description": "✉ 쿨메신저 새 쪽지 보내기"},
    {"command": "menu", "description": "☰ 메뉴 단추"},
    {"command": "today", "description": "오늘 일정·마감"},
    {"command": "deadlines", "description": "7일 안의 마감"},
    {"command": "todo", "description": "✅ 꼭 할 일 (앱 브리핑 '할 일' 칸과 같음)"},
    {"command": "remind", "description": "🔔 다가오는 일 알림 (보기·켜고 끄기)"},
    {"command": "addevent", "description": "일정 추가 (달력에서 날짜)"},
    {"command": "lessons", "description": "오늘 내 수업"},
    {"command": "tomorrow", "description": "내일 내 수업"},
    {"command": "myclass", "description": "우리 반 오늘 시간표"},
    {"command": "progress", "description": "📘 반별 수업 진도: /progress 2-3"},
    {"command": "free", "description": "같이 비는 시간 (선생님 이름)"},
    {"command": "early", "description": "조퇴증: /early 번호 [시각]"},
    {"command": "out", "description": "외출증: /out 번호 [나감] [복귀]"},
    {"command": "absence", "description": "결석계: /absence 이름 번호 병결 10/29~11/3"},
    {"command": "stats", "description": "이번 달 출결 통계 (건수만)"},
    {"command": "unread", "description": "안 읽은 자료"},
    {"command": "reply", "description": "쪽지 답장: /reply 번호 내용"},
    {"command": "attach", "description": "쪽지 첨부 받기: /attach 번호"},
    {"command": "pdf", "description": "📄 자료·쪽지 첨부를 PDF 로 보기: /pdf 번호"},
    {"command": "refresh", "description": "지금 수집"},
    {"command": "index", "description": "문서 작성용 폴더 색인 만들기"},
    {"command": "tidy", "description": "📂 업무 폴더 파일 정리 (미리보기 뒤 옮기기·되돌리기)"},
    {"command": "status", "description": "준비 상태"},
    {"command": "log", "description": "🧾 사용 기록 파일 받기 (/log 7 = 최근 7일)"},
    {"command": "update", "description": "새 버전 확인·업데이트"},
    {"command": "cancel", "description": "진행 중인 입력 취소"},
    {"command": "help", "description": "도움말 (전체 명령)"},
]
# 화면(passes.js)의 사유 단추와 같음
REASONS = {
    "early": ["병원 진료", "몸이 아픔 (보건실 확인)", "가정 사정", "학교 대표 활동"],
    "out": ["병원 진료", "개인 용무", "가정 사정", "학교 행사 준비"],
}
KIND = {"early": "조퇴", "out": "외출"}
P_TIME = re.compile(r"^(\d{1,2})(?::|시\s*)?(\d{2})?분?$")
TEXT_LIMIT = 3800       # 텔레그램 한 번에 4096자
TEXT_AS_FILE = 3 * TEXT_LIMIT
FILE_LIMIT = 45 * 1024 * 1024   # 봇이 보낼 수 있는 파일은 50MB 까지
WD = "월화수목금토일"
DIALOG_TTL = 10 * 60
# 아래 단추 판 (0.5.78): 웹 화면 왼쪽 메뉴와 같은 순서·묶음, 폰 한 화면에 3줄 × 3
KEYBOARD = [["📋 브리핑", "🗓 주간", "📥 수신함"], ["📅 달력", "▦ 시간표", "☑ 출결"], ["🔍 검색", "🤖 AI 질문", "☰ 메뉴"]]
KEY_TEXT = {"📋 브리핑": "브리핑", "🗓 주간": "주간", "📥 수신함": "수신함", "📅 달력": "달력", "▦ 시간표": "시간표",
            "☑ 출결": "출결", "🔍 검색": "검색 메뉴", "🤖 AI 질문": "AI 질문", "☰ 메뉴": "메뉴"}
# 인라인 메뉴 단추 `mn:<이름>` → 같은 뜻의 글 명령 (여기 있는 이름만 받음)
MENU_ACTIONS = {
    "brief": "브리핑", "week": "주간", "unread": "안 읽은 자료", "summary": "요약", "refresh": "새로고침",
    "today": "오늘", "deadlines": "마감", "todos": "할 일", "addevent": "일정 추가", "remind": "알림",
    "lessons": "내 수업", "tomorrow": "내일 수업", "myclass": "우리 반 시간표", "progress": "진도",
    "early": "조퇴증", "out": "외출증", "absence": "결석계", "stats": "통계",
    "search": "자료 검색", "aisearch": "AI 검색", "ai": "AI 질문",
    "cool": "쪽지", "memo": "쪽지 보내기", "free": "빈 시간", "doc": "/문서", "index": "/색인", "tidy": "/정리", "log": "로그", "status": "상태", "update": "업데이트", "help": "도움말", "cancel": "취소",
}
MAIN_MENU = [[("📋 브리핑", "brief"), ("🗓 주간", "week"), ("📥 수신함", "g:inbox")],
             [("📅 달력", "g:calendar"), ("▦ 시간표", "g:timetable"), ("☑ 출결", "g:attendance")],
             [("🔍 검색", "g:search"), ("🤖 AI 질문", "ai"), ("⚙ 기타", "g:more")]]
SUBMENUS = {
    "inbox": ("📥 수신함", [[("🆕 안 읽은 자료", "unread"), ("📨 최근 받은 자료", "summary")],
                         [("💬 쿨메신저 쪽지", "cool"), ("✉ 쪽지 보내기", "memo")], [("🔄 지금 수집", "refresh")]]),
    "calendar": ("📅 달력", [[("📅 오늘", "today"), ("⏰ 마감 7일", "deadlines")], [("✅ 꼭 할 일", "todos")],
                         [("➕ 일정 추가", "addevent"), ("🔔 다가오는 일 알림", "remind")]]),
    "timetable": ("▦ 시간표", [[("📚 오늘 내 수업", "lessons"), ("📚 내일 수업", "tomorrow")], [("🏫 우리 반 시간표", "myclass"), ("👥 같이 비는 시간", "free")],
                         [("📘 반별 수업 진도", "progress")]]),
    "attendance": ("☑ 출결", [[("🏃 조퇴증", "early"), ("🚶 외출증", "out")], [("📝 결석계", "absence"), ("📊 이번 달 통계", "stats")]]),
    "search": ("🔍 검색", [[("🔍 자료 검색 (AI 없이)", "search")], [("🧠 AI 검색 (이 PC 자료로 답)", "aisearch")]]),
    "more": ("⚙ 기타", [[("📝 문서 작성", "doc"), ("📚 색인 만들기", "index")], [("📂 파일 정리", "tidy")],
                       [("⚙ 상태", "status"), ("⬆ 업데이트", "update")],
                       [("🧾 사용 기록 받기", "log")], [("❓ 도움말", "help"), ("✖ 취소", "cancel")]]),
}
GROUP_HINT = {
    "inbox": "낱말만 보내면 자료 검색 · '원문 2'·'파일 2'·'PDF 2' · 쿨메신저 쪽지는 '답장 2 내용'·'첨부 2'",
    "calendar": "🔔 시각이 정해진 일은 30분 전, 날짜만 있는 일은 그날 아침에 저절로 알려 드립니다 ('알림' 으로 켜고 끄기)",
    "timetable": "학급은 '2-3 시간표'·'2-3 지금', 같이 비는 시간은 '빈 시간 이름', 진도는 '3반 진도'",
    "attendance": "글로도: 조퇴 7 13:30 · 외출 7 13:30 14:30",
    "search": "자료 검색은 제목·내용의 낱말로, AI 검색은 이 PC 의 AI 가 자료를 읽고 답합니다 ('AI 검색 질문' 으로 바로도)",
    "more": "🧾 사용 기록: 무엇을 언제 했는지(내용·이름 없이)를 파일로 받아 점검을 맡길 수 있습니다",
}
# 0.6.10 단추·'/' 메뉴로 시작하는 입력 대화의 첫 안내
DIALOG_PROMPTS = {
    "coolmemo": "✉ 쿨메신저 새 쪽지 — 받는 사람 이름과 내용을 띄어 보내세요.\n예: 김철수 내일 협의회는 3시입니다\n"
                "보내기 전에 받는 사람·내용을 보여 드리고, [보내기]를 눌러야 갑니다.",
    "replynum": "↩ {n}번 쪽지에 보낼 답장 내용을 보내세요. 보내기 전에 받는 사람·내용을 보여 드립니다.",
    "freenames": "👥 같이 비는 시간을 볼 선생님 이름을 보내세요. 예: 김철수 이영희 (나는 자동으로 들어갑니다, 다음 주는 끝에 '다음주')",
}
# 메뉴가 바뀌었는지 알아보는 표시: 이것이 달라진 버전으로 처음 켜지면 아래 단추 판을 새로 보냄 (Bot.announce_menu)
MENU_SIG = hashlib.sha1(json.dumps([BOT_MENU, KEYBOARD, MAIN_MENU, SUBMENUS], ensure_ascii=False).encode()).hexdigest()[:12]
# 예전 '그 밖의 명령' 메시지(0.5.39~0.5.77)의 단추도 계속 받음
MENU_MORE = ("자료 검색", "일정 추가", "요약", "새로고침", "상태", "취소")
UNREAD_PAGE = 10
COOL_LIST = 8   # '쪽지' 목록에 보이는 최근 쿨메신저 쪽지 (원문 단추가 8개까지라 같게)
# 일정 추가 시작 말 (0.5.87: '일정 추가' 만 알아듣던 것을 넓힘). 문장 맨 앞이 명령 모양일 때만 — 다른 말의 '일정' 은 가로채지 않음
_EV_NOUN = r"(?:새\s*)?(?:일정|스케줄|스케쥴)"
_EV_VERB = r"(?:추가|등록|입력|만들기|넣기|넣어)"
_EV_TAIL = r"(?:하기|해|해\s*줘|해\s*주세요|해\s*주라|해요|할게|할래|\s*줘|\s*주세요)?"
P_ADD_EVENT = re.compile(rf"^(?:/addevent(?:@\S+)?|{_EV_NOUN}\s*{_EV_VERB}{_EV_TAIL})(?:\s+(.*))?$", re.S)
P_ADD_EVENT_BARE = re.compile(rf"^(?:새\s*(?:일정|스케줄|스케쥴)|등록)(?:\s*(?:할게|할래|해\s*줘|하기|해요))?[.!~]*$")   # 뒤에 내용 없이만
P_EVENT_QUESTION = re.compile(r"[?？]\s*$|방법|어떻게|언제|어디|뭐야|뭐지|무엇")   # 내용 자리가 질문이면 명령이 아님
EVENT_TEXT_LIMIT = 100
# 문서 작성 (0.6.3): '/문서 할 작업'·'/doc'·'문서 작성 …'·'문서 만들기 …', 색인은 '/색인'·'/index'·'색인 만들기' (보낼 때만 돎)
P_DOC = re.compile(r"^(?:/doc(?:@\S+)?|/문서(?:\s*작성)?|문서\s*(?:작성|만들기)(?:\s*(?:하기|해\s*줘|해\s*주세요))?)(?:\s+(.*))?$", re.S)
# 0.6.32 파일 정리: '/정리'·'/tidy'·'파일 정리', 뒤에 '되돌리기'·'취소' 면 마지막 정리를 되돌림
P_TIDY = re.compile(r"^(?:/tidy(?:@\S+)?|/정리|파일\s*정리(?:\s*해\s*줘)?)(?:\s+(.*))?$", re.S)
P_INDEX = re.compile(r"^(?:/index(?:@\S+)?|/색인|색인\s*(?:만들기|다시\s*만들기|해\s*줘))(?:\s+(.*))?$", re.S)
DOC_CANDIDATES = 5     # 후보 파일 (폰 한 화면)
# 텔레그램 참고자료 (0.6.11, 선생님 요청 2026-11-18 "문서 작업 할 때 텔레그램으로 참고자료 보낼 수 있게")
DOC_REFS = 5                       # 한 문서에 받는 참고자료 수
DOC_REF_CHARS = 20000              # 참고자료 하나에서 기억해 두는 글 (AI 에는 이 가운데 관계있는 줄만)
DOC_REF_BYTES = 10 * 1024 * 1024   # 받는 파일 크기 (서식과 같음)
IMAGE_EXT = (".jpg", ".jpeg", ".png", ".webp")
# '참고 내용'·'참고: 내용'·'참고자료 내용' — 문서 작성 중에 보낸 글을 참고자료로
P_DOC_REF = re.compile(r"^(?:/ref(?:@\S+)?|참고(?:\s*자료|\s*내용)?)(?:\s*[:：]\s*|\s+)(\S.*)$", re.S)
DOC_REF_HINT = "참고자료: 파일(hwp·hwpx·docx·pdf·xlsx·txt)·사진을 보내거나 '참고 내용' 을 보내면 함께 참고합니다."
# 쿨메신저 쪽지 보내기 (0.6.5): '쪽지 김철수 내용'·'/쪽지 …', 답장은 '답장 3 내용'·'3번 답장 내용'·'/답장 …'
P_COOL_MEMO = re.compile(r"^(?:/memo(?:@\S+)?|/쪽지|쪽지(?:\s*보내기)?)\s+(\S+?)(?:\s*(?:선생님|샘|쌤|님))?\s*[:：]?\s+(\S.*)$", re.S)
P_COOL_REPLY = re.compile(r"^(?:(?:/reply(?:@\S+)?|/답장|답장(?:\s*하기)?)\s+(\d+)\s*번?|(\d+)\s*번?\s*답장)\s*[:：]?\s+(\S.*)$", re.S)
# 0.6.6: 명령 낱말이 들어 있어도 묻는 말·부탁이면 명령으로 바로 실행하지 않음 ('쪽지 보내는 방법 알려줘'·'7번 조퇴 관련 공문 있어?')
P_ASKING = re.compile(r"[?？]\s*$|방법|어떻게|어디|언제|뭐야|뭐지|뭔지|무엇|알려\s*(?:줘|주세요)|찾아\s*(?:줘|주세요)|"
                      r"검색해|요약해|정리해|있어|있나|있는지|있을까|관련|규정")
# 쪽지 받는 사람 자리에 이런 말이 오면 사람 이름이 아님 ('쪽지 보내는 방법'·'쪽지 내용 요약해줘')
P_NOT_NAME = re.compile(r"(?:보내|보낸|받은|받는|오는|어떻게|어디|언제|무엇|방법|기능|관련|목록|내용|확인|검색|요약|정리|"
                        r"하는|쓰는|답장|첨부)\S*|온|뭐\S*|왜|좀|다|전부|모든")
# 'AI 검색 질문' — 이 PC 의 자료로 AI 검색 (명령 낱말보다 먼저)
P_AI_SEARCH = re.compile(r"^(?:/aisearch(?:@\S+)?|ai\s*검색)\s*[:：]?(?:\s+(\S.*))?$", re.S | re.I)
# 0.6.15 사용 기록 파일 받기: '로그'·'/log'·'로그 7'(최근 7일)·'로그 전체'·'사용 기록 보내줘'
P_LOG = re.compile(r"^(?:/log(?:@\S+)?|/로그|로그(?:\s*파일)?|사용\s*기록(?:\s*파일)?)(?:\s+(\d{1,2}|전체|오늘)\s*일?)?"
                   r"(?:\s*(?:보내\s*줘|보내\s*주세요|줘|주세요))?$")
LOG_DAYS = 3
# 0.6.16: 쿨메신저 이름은 '민서현(민서현)' 처럼 괄호가 붙어 와서 예전 식([^)]+)으로는 못 읽어 [↩ 답장] 단추가 안 나왔음
P_COOL_SENDER = re.compile(r"\(보낸 사람:\s*([^\n]+?)\)\s*$")
COOL_PREVIEW = 600
COOL_QUEUE_LIMIT = 5      # 화면 잠금 중 [보내기]를 누른 쪽지: 보낼 대기 최대 통수 (0.6.28)
COOL_QUEUE_EVERY = 5      # 대기 쪽지가 있을 때 잠금이 풀렸는지 보는 간격 (초)
COOL_AWAY_RETRY, COOL_AWAY_TRIES = 60, 10   # 쿨메신저 창을 앞으로 못 올린 쪽지: 1분마다, 10번까지 다시 (0.6.28)
EVENT_WEEK_HEAD = ("🔴일", "월", "화", "수", "목", "금", "🔵토")   # 일정 추가 달력의 요일 머리줄 (주말 색은 여기만)


STALE_AFTER = 600    # PC 가 꺼져 있던 동안 쌓인 명령은 이보다 오래되면 실행하지 않음 (초)
WATCH_EVERY = 30     # 폴링 스레드가 죽었는지 살펴 되살리는 간격 (초)
# 메시지를 화면·텔레그램·기록에 그대로 보여 줘도 되는 오류 (연결·응답 오류). 그 밖의 오류는 이름만
# 다시 쓴 연결이 이미 닫혀 있을 때 나는 오류 (RemoteDisconnected 는 ConnectionResetError 의 한 종류)
STALE_ERRORS = (ConnectionError, http.client.RemoteDisconnected, http.client.CannotSendRequest)
SAFE_ERRORS = (OSError, http.client.IncompleteRead, http.client.RemoteDisconnected)
PAIR_LOCK_MIN = 10   # 연결 코드를 5번 틀리면 이만큼(분) 연결을 받지 않음 (0.6.29)
P_BOT_TOKEN = re.compile(r"/bot[^/\s]*")          # URL 속 '/bot<번호>:<토큰>'
P_TOKEN_LIKE = re.compile(r"\d{5,}:[A-Za-z0-9_-]{10,}")   # 토큰 모양 (번호:글자)
SEND_WRAPPERS = {"api", "_api", "send", "reply", "show", "send_file", "alert", "alert_file",
                 "<lambda>", "<genexpr>", "<listcomp>"}   # 0.6.15 기록의 from= (알리기 한 곳 alert 은 건너뛰고 부른 곳을 적음)
POLL_BACKOFF = 5     # 오류 뒤 다시 시도하기까지 처음 기다리는 초 (실패가 이어지면 두 배씩, 최대 300초)
PHOTO_LIMIT = 10     # 한 번 수집에서 텔레그램으로 보내는 쿨메신저 사진 최대
PHOTO_DAYS = 3       # 받은 지 이보다 오래된 쪽지 사진은 저절로 보내지 않음 (오래 꺼 두었다 켜거나 새 PC 에서 옛 쪽지를 한꺼번에 읽을 때)
COOL_PHOTO_LIMIT = 3   # 0.6.17 그림 첨부를 쿨메신저 창으로 받는 쪽지 최대 (한 번 수집에서)
COOL_PHOTO_TRIES = 8   # 0.6.109 그림 자동 받기: 창 조작이 바쁘거나 선생님이 PC 를 쓰는 중이면 15초씩 다시 (약 2분)
# 0.6.109 선생님 2026-12-03 "쿨메신저 직접 봐야 읽음": 첨부를 받으려면 메시지관리함에서 그 쪽지를 눌러야 해서 읽음으로 바뀜
COOL_READ_NOTE = "받으면 쿨메신저에서 이 쪽지가 '읽음'으로 바뀝니다."
BATCH_LIMIT = 10   # 새 자료가 이보다 많으면 알림에 목록을 싣지 않고 요약만
COOL_SUMMARY_LIMIT = 3    # 0.6.8 한 번 수집에서 AI 로 요약해 보내는 쿨메신저 쪽지 최대 (작은 PC 의 LM Studio 가 오래 바쁘지 않게)
COOL_SUMMARY_WAIT = 180   # 요약을 기다리는 최대 시간(초). 넘으면 [원문] 단추만 보내고, 요약은 뒤에서 마저 만들어 수신함에 남음
COOL_SUMMARY_MARKS = (("sender", "👤 보낸 사람"), ("task", "📝 업무 내용"), ("due", "⏰ 마감 기한"),
                      ("files", "📎 첨부파일"), ("urgent", "긴급 여부"))


def cut(text, n=40):
    """n 글자 안으로 줄바꿈 없이, 단어 중간이 아니라 띄어쓰기에서 끊고 …"""
    text = " ".join((text or "").split())
    if len(text) <= n:
        return text
    head = text[:n]
    if " " in head and len(head) - head.rfind(" ") < 12:
        head = head[:head.rfind(" ")]
    return head.rstrip(" ,.·-:~") + "…"


P_SENDER = re.compile(r"\(보낸 사람:\s*(.+?)\)\s*$")


def sender_of(body):
    """쿨메신저 쪽지 끝의 '(보낸 사람: 이름)' → 이름 ('이도윤(이도윤)' 은 한 번만)."""
    m = P_SENDER.search(body or "")
    if not m:
        return ""
    name = m.group(1).strip()
    same = re.fullmatch(r"(.+?)\s*\(\s*\1\s*\)", name)
    return (same.group(1) if same else name)[:20]


def fmt_day(iso, today):
    d = date.fromisoformat(iso)
    rel = {0: "오늘", 1: "내일", 2: "모레"}.get((d - today).days)
    label = f"{d.month}/{d.day}({WD[d.weekday()]})"
    return f"{label} {rel}" if rel else label


def fmt_range(start, end):
    a, b = date.fromisoformat(start), date.fromisoformat(end)
    return f"{a.month}/{a.day}" if a == b else f"{a.month}/{a.day}~{b.month}/{b.day}"


def masked(name):
    """'김민준' → '김○○' (설정 '텔레그램에서 학생 이름 가리기' 를 켰을 때)."""
    name = (name or "").strip()
    return name[:1] + "○" * max(len(name) - 1, 1) if name else "○○"


def parse_time(word):
    m = P_TIME.match(word.strip())
    if not m:
        return None
    h, mi = int(m.group(1)), int(m.group(2) or 0)
    return f"{h:02d}:{mi:02d}" if h < 24 and mi < 60 else None


def rounded_now(now=None):
    """지금 시각을 5분 단위로 올림 (화면과 같음)."""
    now = now or datetime.now()
    total = -(-(now.hour * 60 + now.minute) // 5) * 5
    return f"{total // 60 % 24:02d}:{total % 60:02d}"


def plus_hour(t):
    h, m = map(int, t.split(":"))
    return f"{min(h + 1, 23):02d}:{m:02d}"


def chunks(text, size=TEXT_LIMIT):
    """긴 글을 줄 단위로 나눔."""
    out, cur = [], ""
    for line in text.splitlines():
        while len(line) > size:
            if cur:
                out.append(cur)
                cur = ""
            out.append(line[:size])
            line = line[size:]
        if len(cur) + len(line) + 1 > size:
            out.append(cur)
            cur = ""
        cur += line + "\n"
    if cur.strip():
        out.append(cur)
    return out or [""]


def lesson_line(lessons):
    if not lessons:
        return "📚 내 수업 없음"
    return f"📚 내 수업 {len(lessons)}시간: " + " · ".join(
        f"{l['p']}교시 {l['cls'] or l['subj']}" + ("(교체)" if l.get("moved") else "") + queries.note_text(l) for l in lessons)


def fmt_event(e, today, detail):
    when = fmt_day(e["date"], today) + (f" {e['time']}" if e.get("time") else "")
    mark = "⏰" if e["kind"] == "deadline" else "•"
    if detail == "counts":
        return f"{mark} {when} {e['category'] or ''}".rstrip()
    title = e.get("item_title") or e["text"]
    return f"{mark} {when} {title[:50]}"
