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


class UnreadableFile(OSError):
    """업무 폴더 파일을 읽지 못함. 글(str)은 까닭과 할 일 → desk/webguard.py 가 화면에 그대로 보냄."""


def read_bytes(path):
    """업무 폴더 파일 읽기. 못 읽으면 'OSError' 대신 까닭과 할 일을 담은 UnreadableFile
    (12-22 작년 계획서 [이걸로 시작]: 지운 Synology 가 남긴 이름만 있는 파일 → 윈도우가 'Invalid argument')."""
    try:
        return path.read_bytes()
    except OSError as e:
        raise UnreadableFile(why_unreadable(path, e)) from e


def why_unreadable(path, err):
    from .collect import cloud_only
    try:
        cloud = cloud_only(path.stat())
    except OSError:
        cloud = False
    if cloud or err.errno == 22:   # 파이썬은 윈도우 클라우드 파일 오류를 모두 22(Invalid argument)로 알려 줌
        return (f"'{path.name}' 파일은 이름만 있고 내용이 이 PC 에 없어요. 예전 동기화 프로그램이 남긴 빈 파일일 수 있어요. "
                "원본을 다시 받아 업무 폴더에 넣거나 그 파일을 바로 끌어 놓아 주세요.")
    if isinstance(err, FileNotFoundError):
        return f"'{path.name}' 파일이 그 자리에 없어요. 옮겼거나 이름을 바꿨는지 봐 주세요."
    if isinstance(err, PermissionError):
        return f"'{path.name}' 파일을 다른 프로그램이 쓰고 있거나 잠겨 있어 읽지 못했어요. 그 프로그램에서 닫고 다시 해 주세요."
    return f"'{path.name}' 파일을 읽지 못했어요. 파일 탐색기에서 열리는지 먼저 봐 주세요."
