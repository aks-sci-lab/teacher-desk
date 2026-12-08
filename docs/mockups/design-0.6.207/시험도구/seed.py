# 화면 점검용 가짜 자료 (가짜 이름만)
import sys, json, random
sys.path.insert(0, "/home/user/teacher-desk")
exec(open("/tmp/tdui/patchdate.py").read())
from pathlib import Path
from desk.db import DB
from desk.collect import add_text_item
from desk import queries, timetable, absence
from tests.xlsx_fixture import build_xlsx

random.seed(7)
db = DB(Path("/tmp/tdui/ui/data/desk.db"))
fam = "김이박최정강조윤장임한오서신권황안송류홍"
given = ["가온", "하늘", "다온", "서윤", "도윤", "하준", "지우", "예린", "시우", "은호", "나래", "보람", "새봄", "누리", "한별",
         "다인", "라온", "로운", "솔", "아라", "온유", "유나", "이든", "주원", "채원"]
names = [("김가온" if i == 0 else "이하늘" if i == 1 else fam[i % len(fam)] + given[i]) for i in range(25)]
db.replace_students([{"number": i + 1, "name": n} for i, n in enumerate(names)])

# 시간표: 교사 10명, 7교시, 월~금
DAYS = ["월", "화", "수", "목", "금"]
head, per = ["이름", "교과"], ["", ""]
for d in DAYS:
    head += [d] + [""] * 6; per += list(range(1, 8))
rows, merges = [head, per], []
teachers = [("정한결", "과학"), ("김바다", "국어"), ("박노을", "영어"), ("최하람", "수학"), ("윤가람", "사회"),
            ("장새벽", "체육"), ("임보라", "음악"), ("한누리", "미술"), ("오다솜", "정보"), ("서마루", "한문")]
for ti, (name, subj) in enumerate(teachers):
    r1 = [name, subj] + [""] * 35; r2 = ["", ""] + [""] * 35
    for di in range(5):
        for p in range(1, 8):
            if random.random() < (0.55 if ti == 0 else 0.6):
                c = 2 + di * 7 + (p - 1)
                cls = f"2-{random.randint(1, 6)}"
                r1[c], r2[c] = cls, ("자율" if (di == 4 and p == 7) else subj)
    rows += [r1, r2]
    top = 3 + ti * 2
    merges += [f"A{top}:A{top + 1}", f"B{top}:B{top + 1}"]
data = build_xlsx([("2학기 시간표", rows, merges, {})])
tt, sheets = timetable.parse_file(data)
tt.update(file="2학기 시간표.xlsx", sheets=sheets, at="2026-12-01 08:00:00", lock_words=timetable.LOCK_WORDS)
db.set_meta("timetable", tt)
me = timetable.find_teacher(tt, "정한결")
db.set_meta("timetable_me", me)

# 쿨메신저 쪽지 · 에듀파인 공문
cool = [
    ("이하람", "2학년 기말고사 감독 배정표 안내", "2학년 담임 선생님들께\n12월 14일(월)~16일(수) 기말고사 감독 배정표를 첨부합니다.\n12월 9일(수)까지 바꾸실 분은 교무부로 알려 주세요.\n(첨부 파일: 기말고사_감독배정표.hwp)", "2026-12-04 08:41:00"),
    ("윤가람", "학급별 겨울방학 계획서 제출 요청", "담임 선생님께\n학급별 겨울방학 생활 계획서를 12월 11일(금)까지 학년부로 제출해 주세요.\n양식은 첨부와 같습니다.\n(첨부 파일: 겨울방학_계획서_양식.hwpx)", "2026-12-04 09:12:00"),
    ("김바다", "교과협의회 회의 일정", "과학과 선생님들 안녕하세요.\n다음 주 화요일(12/8) 7교시 후 과학실에서 교과협의회가 있습니다.\n2027 교육과정 편성안을 보고 오세요.", "2026-12-03 15:20:00"),
    ("박노을", "독서 축제 부스 도우미 요청", "12월 18일(금) 독서 축제 때 2학년 부스 도우미 학생 2명을 추천해 주세요.\n12월 10일(목)까지 회신 부탁드립니다.", "2026-12-03 11:05:00"),
    ("최하람", "[회신] 수학 보충 명단", "보충 명단 받았습니다. 감사합니다.", "2026-12-02 16:40:00"),
    ("장새벽", "체육대회 사진 공유", "체육대회 사진을 공유 폴더에 올렸습니다. 학급 홍보물에 쓰셔도 됩니다.\n(첨부 파일: 체육대회_2반.zip)", "2026-12-02 10:15:00"),
    ("임보라", "음악실 대여 안내", "12월 둘째 주 음악실 사용 신청을 받습니다. 학급 행사로 쓰실 분은 표에 적어 주세요.", "2026-12-01 13:30:00"),
    ("서마루", "교원 연수 이수 확인 요청", "2학기 의무 연수(학교폭력 예방·장애 이해) 이수 여부를 12월 15일까지 확인해 주세요.", "2026-11-30 09:00:00"),
]
for i, (who, title, body, at) in enumerate(cool):
    add_text_item(db, "cool", body + f"\n\n(보낸 사람: {who})", title=title, received_at=at, file_path=f"C:\\가짜.udb#{i + 1}")
add_text_item(db, "cool_sent", "보충 명단 보내 드립니다.\n(첨부 파일: 보충명단.xlsx)\n\n(받는 사람: 최하람)", title="수학 보충 명단", received_at="2026-12-02 15:10:00", file_path="C:\\가짜.udb#sent:1")
edu = [
    ("2026학년도 학교생활기록부 기재 점검 안내", "가짜교육청 교육과정과\n수신 가짜고등학교장\n제목 2026학년도 학교생활기록부 기재 점검 안내\n1. 관련: 교육과정과-1234(2026.11.20.)\n2. 학교생활기록부 기재 점검을 다음과 같이 실시하오니 12월 18일(금)까지 점검 결과를 제출하여 주시기 바랍니다.", "2026-12-03 10:00:00"),
    ("겨울방학 학생 안전교육 실시 계획", "가짜교육청 학생생활과\n제목 겨울방학 학생 안전교육 실시 계획\n방학식 전(12월 22일까지) 학급별 안전교육을 실시하고 결과를 등록하여 주시기 바랍니다.", "2026-12-02 14:00:00"),
    ("2027학년도 교육과정 편성 협의 안내", "가짜고등학교 교무부\n제목 2027학년도 교육과정 편성 협의\n12월 9일(수) 15:30 회의실에서 교육과정위원회를 엽니다.", "2026-12-01 09:30:00"),
]
for i, (title, body, at) in enumerate(edu):
    add_text_item(db, "edufine", body, title=title, received_at=at, file_path=f"/tmp/tdui/ui/work/공문{i}.odt")

# 조퇴·외출 · 결석계 · 일정 · 할 일
for f in [
    {"kind": "early", "student_name": names[4], "student_number": 5, "date": "2026-12-04", "time_out": "11:30", "reason": "병원 진료", "guardian_ok": 1},
    {"kind": "out", "student_name": names[9], "student_number": 10, "date": "2026-12-04", "time_out": "13:00", "time_return": "14:30", "reason": "치과", "guardian_ok": 1},
    {"kind": "early", "student_name": names[1], "student_number": 2, "date": "2026-12-02", "time_out": "14:10", "reason": "두통", "guardian_ok": 1},
]:
    queries.issue_pass(db, f)
for f in [
    {"student_name": names[0], "student_number": 1, "start_date": "2026-12-01", "end_date": "2026-12-01", "absence_type": "질병", "reason": "감기", "status": "done"},
    {"student_name": names[6], "student_number": 7, "start_date": "2026-11-27", "end_date": "2026-11-27", "absence_type": "출석인정", "reason": "대회 참가", "status": "done"},
]:
    try:
        absence.save(db, f)
    except Exception as e:
        print("absence", e)
for f in [
    {"date": "2026-12-04", "time": "15:30", "kind": "event", "category": "회의", "text": "학년 협의회"},
    {"date": "2026-12-08", "time": "16:30", "kind": "event", "category": "회의", "text": "과학과 교과협의회"},
    {"date": "2026-12-09", "kind": "deadline", "category": "제출·마감", "text": "감독 바꾸기 신청"},
    {"date": "2026-12-11", "kind": "deadline", "category": "제출·마감", "text": "겨울방학 계획서 제출"},
    {"date": "2026-12-14", "end_date": "2026-12-16", "kind": "event", "category": "학사", "text": "2학기 기말고사"},
    {"date": "2026-12-23", "kind": "event", "category": "학사", "text": "겨울방학식"},
    {"date": "2026-12-25", "kind": "event", "category": "학사", "text": "성탄절"},
]:
    queries.insert_event(db, f)
now = "2026-12-04 08:00:00"
for t, d in [("수행평가 채점 마감 확인", "2026-12-04"), ("상담 일지 정리", None), ("학급 게시판 바꾸기", "2026-12-07")]:
    db.execute("INSERT INTO todos(text, date, origin, created_at) VALUES(?,?,?,?)", (t, d, "manual", now))
# 조직도
people = [("교무부", n) for n in ["이하람", "서마루", "김도담"]] + [("학년부", n) for n in ["윤가람", "정한결", "최하람", "박노을"]] + [("과학과", n) for n in ["김바다", "장새벽", "임보라"]]
for i, (dept, n) in enumerate(people):
    db.execute("INSERT INTO cool_people(pos, label, dept, name) VALUES(?,?,?,?)", (i, n, dept, n))
print("ok", len(names))
