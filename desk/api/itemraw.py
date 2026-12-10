"""서버 API: 받은 자료(공문·첨부)의 한글 원본을 앱 안 한글 창으로 열기 (선생님 12-08 "첨부파일 누르면 미리보기가 되는데 읽을 필요가 있을까").

- GET /api/items/<id>/raw : 원본이 한글(.hwp·.hwpx)이면 그 바이트(읽기만). 화면이 rhwp 한글 창으로 원본 모양 그대로 보여 줌.
  PDF 는 /api/items/<id>/file, 엑셀 등은 /api/items/<id>/preview (server.py).
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)

RAW_EXTS = (".hwp", ".hwpx")
RAW_MAX = 50 * 1024 * 1024


@api("GET", r"/api/items/(\d+)/raw")
def item_raw(app, q, body, item_id):
    it = app.db.one("SELECT file_path FROM items WHERE id = ?", (item_id,))
    need(it, "없는 항목입니다", 404)
    p = item_file(app.config, it["file_path"], app.db)   # 정리로 옮긴 원본도 따라감 (12-10 점검 고-4)
    need(p and p.suffix.lower() in RAW_EXTS, "한글 원본 파일을 찾을 수 없습니다 (폴더에서 옮겼거나 지워짐)", 404)
    need(p.stat().st_size <= RAW_MAX, "파일이 너무 큽니다", 413)
    ctype = "application/x-hwp" if p.suffix.lower() == ".hwp" else "application/hwp+zip"
    return 200, p.read_bytes(), ctype, {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
