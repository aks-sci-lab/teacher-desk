"""수행평가 채점 앱(EvalAI, aks-sci-lab/exam_manage)의 화면을 web/exam/ 에 가져오는 도구 (0.6.121).

사용법:
  python tools/sync_exam.py /경로/exam_manage

하는 일
  1. app/version.json 의 sha256 이 app/index.html 과 같은지 확인 (다르면 멈춤 — 서명 전 판이거나 받다가 깨짐)
  2. web/exam/index.html 로 복사하면서 데스크용으로 한 곳만 고침:
     앱 안의 보안 규칙(<meta Content-Security-Policy>)을 뺌 → 데스크 서버가 더 좁은 규칙(EXAM_CSP)을 머리글로 줌
     (채점 앱이 외부 AI·네이버 OCR·구글 Apps Script 로 직접 보내지 못하게). 고칠 자리를 못 찾으면 멈춤.
  3. web/exam/version.json 에 EvalAI 판·화면 지문·원본 커밋을 적음
원본 저장소는 읽기만 합니다.
"""

import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "web" / "exam"
CSP_META = re.compile(r'<meta http-equiv="Content-Security-Policy" content="[^"]*">\n?')
VER_META = re.compile(r'<meta name="evalai-ver" content="([\d.]+)"')


class SyncError(Exception):
    pass


def patch(html):
    """데스크 안에서 쓸 화면으로 고침. 고칠 자리가 하나가 아니면 SyncError."""
    found = CSP_META.findall(html)
    if len(found) != 1:
        raise SyncError(f"보안 규칙(<meta Content-Security-Policy>)을 {len(found)}곳에서 찾았습니다(1곳이어야 함). "
                        "EvalAI 가 바뀌었으니 tools/sync_exam.py 를 고쳐야 합니다.")
    html = CSP_META.sub("", html, count=1)
    return html


def sync(src, dest=DEST):
    src = Path(src)
    html_path, ver_path = src / "app" / "index.html", src / "app" / "version.json"
    if not html_path.is_file() or not ver_path.is_file():
        raise SyncError(f"{src} 에 app/index.html · app/version.json 이 없습니다(exam_manage 폴더를 주세요).")
    raw = html_path.read_bytes()
    ver = json.loads(ver_path.read_text(encoding="utf-8"))
    digest = hashlib.sha256(raw).hexdigest()
    if ver.get("sha256") != digest:
        raise SyncError("app/version.json 의 지문(sha256)이 app/index.html 과 다릅니다. "
                        "서명하기 전 판이거나 파일이 깨졌습니다 — 서명된 main 을 받아 다시 하세요.")
    html = raw.decode("utf-8")
    m = VER_META.search(html)
    if not m or m.group(1) != str(ver.get("app")):
        raise SyncError("화면 안 판 번호(evalai-ver)와 version.json 의 app 이 다릅니다.")
    out = patch(html)
    commit = ""
    try:
        commit = subprocess.run(["git", "-C", str(src), "rev-parse", "--short", "HEAD"],
                                capture_output=True, text=True, timeout=10).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        pass
    dest.mkdir(parents=True, exist_ok=True)
    (dest / "index.html").write_text(out, encoding="utf-8", newline="\n")
    info = {"evalai": m.group(1), "source_sha256": digest, "commit": commit,
            "sha256": hashlib.sha256(out.encode("utf-8")).hexdigest()}
    (dest / "version.json").write_text(json.dumps(info, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return info


def main(argv):
    if len(argv) != 2:
        print(__doc__)
        return 2
    try:
        info = sync(argv[1])
    except SyncError as e:
        print("멈춤:", e)
        return 1
    print(f"EvalAI {info['evalai']} 을(를) web/exam/ 에 넣었습니다 (원본 {info['commit'] or '커밋 모름'}).")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
