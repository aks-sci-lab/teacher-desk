"""업데이트 때 프로그램 파일 바꾸기: 바뀐 파일만, 쓰는 중이면 안 바꾸고, 실패하면 되돌림 (업데이트 창이 부름).

받은 새 버전 폴더 안의 python 이 이 파일 하나만 실행한다 → 표준 라이브러리만 쓰고 desk 의 다른 파일을 불러오지 않는다.

  python desk\\updapply.py apply <받은 새 버전 폴더> <앱 폴더> --log <앱 폴더>\\data\\update.log
  python -m desk.updapply restore        # 급할 때: 마지막 업데이트 바로 전 파일로 되돌리기(앱을 끈 뒤)

차례 (apply):
  ① 내용이 다른 파일만 고른다. 같은 파일은 건드리지 않아, 쓰는 중인 python.exe 도 안 바뀌었으면 걸리지 않는다.
  ② 바꿀 파일이 쓰는 중인지 먼저 본다. 하나라도 잠겨 있으면 아무것도 바꾸지 않는다.
  ③ 새 파일을 앱 폴더 안 .update/staging 에 다 받아 두고, 지금 파일은 .update/previous.new 에 한 벌 둔다(여기까지 앱은 그대로).
  ④ 하나씩 바꾼다. 중간에 실패하면 한 벌 둔 것으로 되돌린다.
  ⑤ 다 되면 바꾸기 전 파일 한 벌이 .update/previous 에 남는다(옛 판 한 개).
맨 위의 data 폴더와 config.json 은 건드리지 않는다. 앱 폴더의 파일은 지우지 않는다(되돌릴 때 이번에 새로 만든 파일만 지움).

끝 값: 0 다 바꿈 · 40 안 바꿈(앱은 그대로) · 41 바꾸다 멈췄고 되돌리지 못한 파일이 있음
       그 밖(3 등) 이 도구가 돌지 못함 — 아무것도 안 바뀌었고, 업데이트 창이 예전 방식(robocopy)으로 바꾼다.
"""

import argparse
import errno
import filecmp
import json
import os
import re
import shutil
import stat
import sys
import time
from datetime import datetime
from pathlib import Path

KEEP = ("data", "config.json")   # 맨 위의 이 이름은 건드리지 않음 (자료·설정)
WORK = ".update"                 # 앱 폴더 안 작업 자리: staging(새 파일 잠깐) · previous(바꾸기 전 한 벌)
DONE, UNCHANGED, MIXED, BROKEN = 0, 40, 41, 3
TRIES, WAIT = 3, 2.0             # 잠긴 파일은 2초 간격으로 세 번까지 (끝없이 기다리지 않음)


class Unchanged(Exception):
    """바꾸지 않았음 — 앱 폴더는 그대로(또는 되돌려 놓음)."""


class Mixed(Exception):
    """바꾸다 멈췄고 되돌리지 못한 파일이 있음."""


def log(path, msg):
    """업데이트 창과 같은 모양으로 update.log 에 한 줄 (못 써도 멈추지 않음)."""
    if not path:
        return
    try:
        with open(path, "a", encoding="utf-8") as f:
            f.write(f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}\n")
    except OSError:
        pass


def version(folder):
    """그 폴더에 든 업무 데스크 버전 (못 읽으면 '?')."""
    try:
        text = (Path(folder) / "desk" / "__init__.py").read_text(encoding="utf-8")
    except OSError:
        return "?"
    m = re.search(r'VERSION\s*=\s*"([^"]+)"', text)
    return m.group(1) if m else "?"


def alike(a, b):
    filecmp.clear_cache()   # 크기·시각이 같으면 앞서 견준 결과를 다시 내므로, 늘 내용을 새로 읽게 비움
    try:
        return filecmp.cmp(a, b, shallow=False)   # 시각이 아니라 내용으로 (배포마다 파일 시각은 다 바뀜)
    except OSError:
        return False


def plan(new, app):
    """(바꿀 파일, 새로 생길 파일, 내용이 같은 파일 수). 경로는 '/' 로 적은 상대 경로."""
    skip = {n.lower() for n in KEEP} | {WORK}
    replace, create, same = [], [], 0
    for root, dirs, files in os.walk(new):
        if Path(root) == new:   # 맨 위에서만 거름 — 아래 폴더의 같은 이름(data 등)은 프로그램 파일
            dirs[:] = [d for d in dirs if d.lower() not in skip]
            files = [f for f in files if f.lower() not in skip]
        dirs.sort()
        for name in sorted(files):
            src = Path(root) / name
            rel = src.relative_to(new).as_posix()
            dst = app / rel
            if dst.is_file():
                if alike(src, dst):
                    same += 1
                else:
                    replace.append(rel)
            elif dst.exists():
                raise ValueError(f"파일 자리에 폴더가 있습니다: {rel}")
            else:
                create.append(rel)
    return replace, create, same


def unlock(path):
    """읽기 전용 표시가 있으면 풂 (그대로 두면 덮어쓰지 못함)."""
    try:
        if not os.access(path, os.W_OK):
            os.chmod(path, os.stat(path).st_mode | stat.S_IWRITE)
    except OSError:
        pass


def wipe(folder):
    """작업 자리(.update 아래) 폴더 하나를 비움. 읽기 전용 파일이 섞여 있어도 지우고, 못 지운 것은 그냥 둠."""
    if WORK not in Path(folder).parts:   # 앱 파일을 지우는 데는 절대 쓰지 않음
        raise ValueError("작업 자리가 아닙니다")
    for root, dirs, files in os.walk(folder, topdown=False):
        for name in files:
            path = os.path.join(root, name)
            unlock(path)
            try:
                os.unlink(path)
            except OSError:
                pass
        for name in dirs:
            try:
                os.rmdir(os.path.join(root, name))
            except OSError:
                pass
    try:
        os.rmdir(folder)
    except OSError:
        pass


def writable(path, tries=TRIES, wait=WAIT):
    """지금 고쳐 쓸 수 있는 파일인지 (다른 프로그램이 쓰는 중이면 False)."""
    for n in range(tries):
        unlock(path)
        try:
            with open(path, "r+b"):
                return True
        except OSError:
            if n < tries - 1:
                time.sleep(wait)
    return False


def swap(src, dst, tries=TRIES, wait=WAIT):
    """src 를 dst 자리로 (한 번에 바뀜). 잠겨 있으면 몇 번 다시 해 보고 안 되면 예외."""
    for n in range(tries):
        unlock(dst)
        try:
            os.replace(src, dst)
            return
        except PermissionError:
            if n == tries - 1:
                raise
            time.sleep(wait)


def put(src, dst, tmp, tries=TRIES, wait=WAIT):
    """src 의 사본을 dst 자리에 (src 는 남김)."""
    tmp.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, tmp)
    dst.parent.mkdir(parents=True, exist_ok=True)
    swap(tmp, dst, tries, wait)


def copy(src, dst):
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)


def undo(app, backup, done, created, tries=TRIES, wait=WAIT):
    """되돌리기: 바꾼 파일은 한 벌 둔 것으로, 이번에 새로 만든 파일은 지움. 못 되돌린 파일 목록을 돌려줌."""
    left = []
    tmp = app / WORK / "undo.tmp"
    for rel in reversed(done):
        dst = app / rel
        try:
            if rel in created:
                dst.unlink()
            else:
                put(backup / rel, dst, tmp, tries, wait)
        except OSError:
            if rel not in created:   # 새 파일이 남는 것은 해가 없음(아무도 안 읽음)
                left.append(rel)
    try:
        tmp.unlink()
    except OSError:
        pass
    return left


def apply(new, app, log_path=None, tries=TRIES, wait=WAIT):
    """새 버전 폴더(new)의 프로그램 파일로 앱 폴더(app)를 바꿈. 바꾼 수를 돌려주고, 안 되면 Unchanged·Mixed."""
    new, app = Path(new), Path(app)
    if not (new / "desk.py").is_file() or not (app / "desk.py").is_file() or new.resolve() == app.resolve():
        raise ValueError("업무 데스크 폴더가 아닙니다")
    work = app / WORK
    staging, fresh, prev = work / "staging", work / "previous.new", work / "previous"
    # 지난번에 바꾸다 꺼진 흔적은 버림(그 뒤 손으로 고쳤을 수 있어 그것으로 되돌리지 않음). 지금 상태에서 새로 견줌.
    wipe(staging)
    wipe(fresh)
    replace, create, same = plan(new, app)
    info = {"from": version(app), "to": version(new), "at": f"{datetime.now():%Y-%m-%d %H:%M:%S}",
            "replaced": replace, "created": create}
    log(log_path, f"프로그램 파일 견주기: {info['from']} → {info['to']} "
                  f"(바뀐 파일 {len(replace)}개, 새 파일 {len(create)}개, 같은 파일 {same}개)")
    if not replace and not create:
        log(log_path, "프로그램 파일이 이미 새 버전과 같습니다.")
        return info
    busy = next((rel for rel in replace if not writable(app / rel, tries, wait)), None)
    if busy:
        raise Unchanged(f"쓰는 중인 파일이 있어 바꾸지 않았습니다: {busy}")
    try:
        for rel in replace + create:
            copy(new / rel, staging / rel)
        for rel in replace:
            copy(app / rel, fresh / rel)
        fresh.mkdir(parents=True, exist_ok=True)
        (fresh / "manifest.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    except OSError as e:   # 여기까지는 앱 파일을 하나도 안 건드림
        wipe(staging)
        wipe(fresh)
        if e.errno == errno.ENOSPC:
            raise Unchanged("디스크에 빈 곳이 모자라 바꾸지 않았습니다") from e
        raise
    done, made = [], set(create)
    try:
        for rel in replace + create:
            dst = app / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            swap(staging / rel, dst, tries, wait)
            done.append(rel)
    except BaseException as e:   # 창을 닫는 등 어떤 까닭이든 되돌려 놓고 알림
        rel = (replace + create)[len(done)]
        left = undo(app, fresh, done, made, tries, wait)
        wipe(staging)
        if left:
            raise Mixed(f"{rel} 에서 멈췄고 되돌리지 못한 파일이 {len(left)}개 있습니다: {', '.join(left[:5])}") from e
        wipe(fresh)
        raise Unchanged(f"{rel} 을(를) 바꾸지 못해 원래대로 되돌렸습니다 ({type(e).__name__})") from e
    wipe(staging)
    try:   # 옛 판은 한 개만 남김
        wipe(prev)
        os.replace(fresh, prev)
    except OSError:
        pass
    log(log_path, f"프로그램 파일 {len(done)}개를 바꿨습니다. 바꾸기 전 파일은 {WORK}/previous 에 한 벌 남겼습니다.")
    return info


def restore(app, log_path=None, tries=TRIES, wait=WAIT):
    """마지막 업데이트 바로 전 파일로 되돌림 (앱을 끈 뒤). 되돌린 파일 수, 못 하면 Unchanged·Mixed."""
    app = Path(app)
    prev = app / WORK / "previous"
    try:
        info = json.loads((prev / "manifest.json").read_text(encoding="utf-8"))
        replaced, created = list(info["replaced"]), list(info["created"])
    except (OSError, ValueError, KeyError, TypeError):
        raise Unchanged("되돌릴 옛 판이 없습니다") from None
    if info.get("to") != version(app):   # 그 뒤에 또 바뀌었으면 옛 파일이 지금 판과 안 맞음
        raise Unchanged(f"남겨 둔 옛 판({info.get('from')})은 지금 버전({version(app)}) 바로 전 것이 아니라 되돌리지 않았습니다")
    missing = [rel for rel in replaced if not (prev / rel).is_file()]
    if missing:
        raise Unchanged(f"남겨 둔 옛 판에 빠진 파일이 있어 되돌리지 않았습니다: {missing[0]}")
    left = undo(app, prev, replaced + created, set(created), tries, wait)
    if left:
        raise Mixed(f"되돌리지 못한 파일이 {len(left)}개 있습니다(앱을 끄고 다시 해 보세요): {', '.join(left[:5])}")
    log(log_path, f"옛 판으로 되돌렸습니다: {info.get('to')} → {info.get('from')} (파일 {len(replaced)}개)")
    return len(replaced)


def main(argv=None):
    ap = argparse.ArgumentParser(description="업데이트 때 프로그램 파일 바꾸기·되돌리기")
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("apply", help="받은 새 버전으로 바꾸기 (업데이트 창이 부름)")
    a.add_argument("new")
    a.add_argument("app")
    a.add_argument("--log")
    r = sub.add_parser("restore", help="마지막 업데이트 바로 전 파일로 되돌리기")
    r.add_argument("app", nargs="?", default=str(Path(__file__).resolve().parents[1]))
    r.add_argument("--log")
    args = ap.parse_args(argv)
    try:
        if args.cmd == "apply":
            apply(args.new, args.app, args.log)
        else:
            n = restore(args.app, args.log or str(Path(args.app) / "data" / "update.log"))
            print(f"파일 {n}개를 옛 판으로 되돌렸습니다. 그냥 켜면 다시 새 판으로 업데이트되니, "
                  "start-desk.bat --no-update-check 로 켜거나 설정에서 자동 업데이트를 꺼 주세요.")
        return DONE
    except Unchanged as e:
        log(getattr(args, "log", None), str(e))
        if args.cmd == "restore":
            print(e)
        return UNCHANGED
    except Mixed as e:
        log(getattr(args, "log", None), str(e))
        if args.cmd == "restore":
            print(e)
        return MIXED
    except Exception as e:   # 준비 단계의 뜻밖의 오류: 아무것도 안 바뀜 → 업데이트 창이 예전 방식으로
        log(getattr(args, "log", None), f"바꾸기 도구가 멈췄습니다 ({type(e).__name__}: {e})")
        return BROKEN


if __name__ == "__main__":
    sys.exit(main())
