"""평가 홈 가짜 자료 채우기 (V1) — 가상 수업 점검(시뮬레이션)·화면 캡처용. 실제 학교 PC 자료에는 쓰지 않는다.

한 과목(통합과학1, 1학년 1~4반)·공동 교사(강이든)·내 몫 두 반(1~2반) 상황을 이 PC 의 data/desk.db 에 넣는다.
  - 지필 1차 30% : 공동 출제, 내 문항 1~13번
  - 지필 2차 30% : 강이든 선생님만(남의 몫 → 점선 카드)
  - 수행 A 20%  : 종이 · 학생 스스로 · 나 1~2반 / 강이든 3~4반 (평가 만들어 둠, 블록 있음)
  - 수행 B 20%  : 태블릿 · 교사 안내 · 조별 · 학생 AI(질문의 질) · 나 1~2반 (평가 만들어 둠)
  - 점수 없는 활동: 자기 평가서 1개, 계획서에 안 붙은 옛 평가 1개(--loose)
학생 이름은 넣지 않는다(명렬은 진행 화면에서 가짜 이름 김가온·이하늘로 따로).

쓰는 법(앱을 끈 채로, 개발용 data 폴더에):
    python tools/eval_demo_seed.py <data 폴더> [--year 2027 --term 1] [--loose]
"""

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from desk import evalplan, evalwb  # noqa: E402
from desk.db import DB  # noqa: E402

RUBRIC_B = [
    {"name": "측정", "levels": [{"lv": "상", "desc": "온도 변화를 빠짐없이 재고 표로 정리", "pts": 6}, {"lv": "중", "desc": "일부 빠짐", "pts": 4}, {"lv": "하", "desc": "측정값이 거의 없음", "pts": 2}]},
    {"name": "자료 해석", "levels": [{"lv": "상", "desc": "그래프로 중화점을 찾고 까닭을 자기 말로", "pts": 6}, {"lv": "중", "desc": "중화점만 찾음", "pts": 4}, {"lv": "하", "desc": "해석 없음", "pts": 2}]},
    {"name": "질문의 질", "levels": [{"lv": "상", "desc": "자기 측정값을 근거로 이어 물음", "pts": 4}, {"lv": "중", "desc": "목표에 맞지만 한 번 묻고 끝", "pts": 3}, {"lv": "하", "desc": "답을 통째로 달라고 함", "pts": 1}]},
    {"name": "결론", "levels": [{"lv": "상", "desc": "측정과 해석이 맞는 결론", "pts": 4}, {"lv": "중", "desc": "결론이 약함", "pts": 3}, {"lv": "하", "desc": "결론 없음", "pts": 1}]},
]
SHEET_B = {"v": 1, "title": "중화 반응 온도 실험", "subject": "산과 염기", "mode": "tablet",
           "intro": "모둠별로 온도를 재고, AI 에게 질문하며 까닭을 찾아 자기 말로 정리하세요.",
           "pages": [{"per": "1차시", "acts": [
               {"t": "1. 선생님 설명", "items": [{"id": "b1", "kind": "info", "text": "실험 순서와 안전 수칙"}]},
               {"t": "2. 측정 기록", "items": [{"id": "b2", "kind": "table", "ask": "넣은 양(mL)마다 온도(℃)", "cols": ["넣은 양", "온도"], "rows": 6, "el": [1]}]},
               {"t": "3. AI 에게 질문하며 까닭 찾기", "items": [{"id": "b3", "kind": "ai", "goal": "온도가 가장 높은 점이 왜 생기는지", "el": [3]}]},
               {"t": "4. 해석·결론", "items": [{"id": "b4", "kind": "lines", "ask": "그래프에서 찾은 것과 결론", "n": 6, "min": 200, "el": [2, 4]}]},
               {"t": "5. 제출", "items": [{"id": "b5", "kind": "submit"}]},
           ]}], "rubric": RUBRIC_B}
SHEET_A = {"v": 1, "title": "산과 염기 탐구 보고서", "subject": "산과 염기", "mode": "paper",
           "pages": [{"per": "", "acts": [
               {"t": "1. 탐구 계획", "items": [{"id": "a1", "kind": "lines", "ask": "알아볼 것과 방법", "n": 5, "el": [1]}]},
               {"t": "2. 결과와 결론", "items": [{"id": "a2", "kind": "lines", "ask": "결과와 결론", "n": 8, "el": [2]}]},
           ]}],
           "rubric": [{"name": "탐구 설계", "levels": [{"lv": "상", "pts": 10}, {"lv": "중", "pts": 7}, {"lv": "하", "pts": 4}]},
                      {"name": "결론", "levels": [{"lv": "상", "pts": 10}, {"lv": "중", "pts": 7}, {"lv": "하", "pts": 4}]}]}


def seed(data_dir, year=None, term=None, loose=False):
    data_dir = Path(data_dir)
    data_dir.mkdir(parents=True, exist_ok=True)
    db = DB(data_dir / "desk.db")
    try:
        if any(s["name"] == "통합과학1" for s in evalplan.list_subjects(db)):
            raise SystemExit("이미 '통합과학1' 가짜 과목이 있어요. 새 data 폴더에서 다시 하세요.")
        y0, t0 = evalplan.current_term()
        year, term = year or y0, term or t0
        s = evalplan.save_subject(db, None, {"name": "통합과학1", "grade": "1학년", "classes": "1~4반", "teachers": "강이든"})
        evalplan.save_subject(db, None, {"name": "물리학", "grade": "2학년", "classes": "1~2반"})
        plan = evalplan.get_plan(db, s["id"], year, term)
        evalplan.save_plan(db, plan["id"], {"status": "done", "note": "결시생은 인정점(같은 영역 평균의 80%)."})
        add = lambda **b: evalplan.add_area(db, plan["id"], b)   # noqa: E731
        add(kind="written", label="지필 1차", title="중간고사", ratio=30, when_text="4/28", method="선택형 20 · 서술형 5",
            owner="split", my_items="1~13번", teacher="강이든")
        add(kind="written", label="지필 2차", title="기말고사", ratio=30, when_text="7/6", method="선택형 20 · 서술형 5",
            owner="other", teacher="강이든")
        a = add(kind="perf", label="수행 A", title="산과 염기 탐구 보고서", ratio=20, when_text="5월 2주", method="종이 · 학생 스스로 · 개인",
                owner="split", my_classes="1~2반", teacher="강이든")
        b = add(kind="perf", label="수행 B", title="중화 반응 온도 실험", ratio=20, when_text="4월 3주",
                method="태블릿 · 교사 안내 · 조별 · 센서 실험 · 학생 AI", owner="split", my_classes="1~2반", teacher="강이든")
        evalwb.create_draft(db, "산과 염기 탐구 보고서", SHEET_A, "paper", "", a["id"], s["id"])
        evalwb.create_draft(db, "중화 반응 온도 실험", SHEET_B, "tablet", "", b["id"], s["id"])
        evalwb.create_draft(db, "1학기 자기 평가서", None, "self", "", None, s["id"])
        if loose:
            evalwb.create_draft(db, "작년 에너지 수행평가(옛 평가)", None, "tablet")
        return {"subject": s["id"], "plan": plan["id"], "year": year, "term": term}
    finally:
        db.close()


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("data_dir")
    ap.add_argument("--year", type=int)
    ap.add_argument("--term", type=int, choices=(1, 2))
    ap.add_argument("--loose", action="store_true", help="계획서에 안 붙은 옛 평가도 하나")
    a = ap.parse_args()
    r = seed(a.data_dir, a.year, a.term, a.loose)
    print(f"가짜 평가 자료를 넣었어요: {r['year']}년 {r['term']}학기 통합과학1(계획서 {r['plan']}번)")


if __name__ == "__main__":
    main()
