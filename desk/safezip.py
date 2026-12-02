"""압축 풀기 크기 제한 (0.6.29 보안).

일부러 '풀면 엄청나게 커지게' 만든 파일(압축 폭탄)을 받아도 앱이 메모리를 다 써서 멈추지 않게,
한글(hwp) 본문·hwpx·docx·xlsx 안의 파일 하나를 풀 때 크기를 제한합니다.
"""

import io
import zlib

MAX_UNPACKED = 100 * 1024 * 1024   # 풀었을 때 파일(부분) 하나의 최대 크기


def inflate(raw, err=ValueError, limit=MAX_UNPACKED):
    """한글 문서 본문처럼 머리 없는 deflate 압축(raw, -15)을 풀되 limit 바이트까지만."""
    d = zlib.decompressobj(-15)
    out = d.decompress(raw, limit + 1)
    if len(out) > limit or d.unconsumed_tail:
        raise err("문서를 풀었더니 너무 큽니다 (100MB 초과)")
    if not d.eof:   # 예전 zlib.decompress 처럼 중간에 끊긴 압축은 오류
        raise zlib.error("incomplete or truncated stream")
    return out


def read(z, name, err=ValueError, limit=MAX_UNPACKED):
    """ZipFile 안의 파일 하나 (적힌 크기가 limit 를 넘으면 풀지 않음; zipfile 은 적힌 크기보다 더 풀지 않음)."""
    info = z.getinfo(name) if isinstance(name, str) else name
    if info.file_size > limit:
        raise err("문서 안의 파일이 너무 큽니다 (100MB 초과)")
    return z.read(info)


def as_file(data):
    """bytes 면 BytesIO 로, 이미 파일처럼 읽을 수 있는 것(mmap·열린 파일)이면 그대로 (0.6.60 큰 파일을 통째로 복사하지 않게)."""
    if hasattr(data, "seek"):
        data.seek(0)
        return data if hasattr(data, "seekable") else _Seekable(data)
    return io.BytesIO(data)


class _Seekable:
    """파이썬 3.12 이하 mmap 에는 seekable() 이 없어 zipfile 이 못 씀 → 덧붙여 넘김."""

    def __init__(self, f):
        self._f = f

    def seekable(self):
        return True

    def __getattr__(self, name):
        return getattr(self._f, name)
