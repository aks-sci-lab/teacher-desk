"""서버 API: 받은 자료(공문·첨부)의 한글 원본을 앱 안 한글 창으로 열기 (선생님 12-08 "첨부파일 누르면 미리보기가 되는데 읽을 필요가 있을까").

- GET /api/items/<id>/raw : 원본이 한글(.hwp·.hwpx)이나 엑셀(.xlsx)이면 그 바이트(읽기만). 화면이 앱 안 한글·엑셀 창으로 보여 줌.
  엑셀은 예전에 이 PC 의 엑셀로 PDF 로 바꿔 보였는데 큰 파일이면 엑셀의 '게시 중' 창이 떴음(12-28) → 엑셀 프로그램을 켜지 않음.
  PDF 는 /api/items/<id>/file (server.py).
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)

RAW_TYPES = {".hwp": "application/x-hwp", ".hwpx": "application/hwp+zip",
             ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}
RAW_MAX = 50 * 1024 * 1024


@api("GET", r"/api/items/(\d+)/raw")
def item_raw(app, q, body, item_id):
    it = app.db.one("SELECT file_path FROM items WHERE id = ?", (item_id,))
    need(it, "없는 항목입니다", 404)
    p = item_file(app.config, it["file_path"], app.db)   # 정리로 옮긴 원본도 따라감 (12-10 점검 고-4)
    need(p and p.suffix.lower() in RAW_TYPES, "한글·엑셀 원본 파일을 찾을 수 없습니다 (폴더에서 옮겼거나 지워짐)", 404)
    need(p.stat().st_size <= RAW_MAX, "파일이 너무 큽니다", 413)
    return 200, p.read_bytes(), RAW_TYPES[p.suffix.lower()], {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
