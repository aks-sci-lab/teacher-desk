"""동기화 폴더 알아보기 (0.6.36): 열면 내려받기가 시작되는 폴더인지.

선생님 2026-12-01 "시놀로지는 사용 안하고 구글 드라이브에 동기화 될거야".

- Synology Drive·OneDrive 처럼 윈도우 '클라우드 파일' 방식은 파일마다 특성(RECALL_ON_DATA_ACCESS 등)으로
  '이름만 있는 파일'을 알 수 있음 (collect.cloud_only).
- 데스크톱용 Google Drive 의 **스트리밍** 모드(G: 같은 가상 드라이브의 '내 드라이브'·'공유 드라이브')는
  그 특성을 믿을 수 없어, 파일을 열면 그때 내려받는다고 보고 **폴더 위치로** 알아봄.
  경로 글자만 보고 판단하므로 드라이브에 접속하지 않음.
- **미러** 모드(C:\\Users\\…\\My Drive 처럼 드라이브 맨 위가 아닌 곳)는 파일이 모두 이 PC 에 있어 읽어도 내려받지 않음.
"""

from pathlib import PureWindowsPath

STREAM_ROOTS = {"내 드라이브", "my drive", "공유 드라이브", "shared drives", "다른 컴퓨터", "computers",
                ".shortcut-targets-by-id"}


def _parts(path):
    p = PureWindowsPath(str(path))
    return p.anchor, list(p.parts[1:] if p.anchor else p.parts)


def is_stream(path):
    """데스크톱용 Google Drive 스트리밍 드라이브(예: G:\\내 드라이브\\…) 안인지."""
    anchor, parts = _parts(path)
    if not anchor or not parts:
        return False
    return parts[0].lower() in STREAM_ROOTS


def is_drive_top(path):
    """'G:\\내 드라이브' 처럼 구글 드라이브 맨 위 폴더 자체 (드라이브 전체)."""
    anchor, parts = _parts(path)
    return bool(anchor) and len(parts) == 1 and parts[0].lower() in STREAM_ROOTS


def needs_download(st, stream):
    """이 파일을 열면 내려받기가 일어날 수 있는지: 클라우드 파일 특성이 있거나 스트리밍 드라이브 안."""
    from .collect import cloud_only
    return stream or cloud_only(st)
