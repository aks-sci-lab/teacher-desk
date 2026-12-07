"""에듀파인 공문 폴더 설정을 업무 폴더와 맞추기 (선생님 2026-12-07 "폴더 자동 정렬 시 공문 폴더와 일치화").

설정의 '에듀파인 공문 폴더'(edufine_folder)가 가리키는 폴더가 옮겨지거나 이름이 바뀌어 없어지면 수집할 때마다
"폴더를 찾을 수 없습니다" 오류가 났습니다. 교사가 설정을 고치지 않아도 되게, 수집 전에 스스로 맞춥니다.
1. 업무 폴더 안에서 같은 이름의 폴더가 하나뿐이면 그곳으로 (폴더를 업무 폴더 안으로 옮긴 경우).
2. 아니면 업무 폴더의 '에듀파인 받은 공문'(0.6.114 자동 분류 폴더)으로.
3. 업무 폴더가 없으면 그대로 둠(오류 안내도 그대로).
'오래된 문서' 폴더 안과 숨은 폴더는 찾지 않습니다.
"""

import os
from pathlib import Path

from .attachfile import EDU_DIR
from .foldersearch import OLD_DIR

MAX_DEPTH = 3   # 업무 폴더 아래 세 단계까지만 찾음(폴더가 많아도 빠르게)


def _same_name(root, name):
    found = []
    root = Path(root)
    for dirpath, dirs, _files in os.walk(root):
        depth = len(Path(dirpath).relative_to(root).parts)
        dirs[:] = [d for d in dirs if not d.startswith((".", "~")) and not OLD_DIR.match(d)] if depth < MAX_DEPTH else []
        found += [Path(dirpath) / d for d in dirs if d == name]
        if len(found) > 1:
            break
    return found


def edu_dir(config):
    root = config["folderdoc_folder"]
    return Path(root) / EDU_DIR if root else None


def is_edu_dir(config, folder):
    """이 폴더가 업무 폴더의 '에듀파인 받은 공문' 이면 True (그 폴더는 자동 분류가 따로 읽음)."""
    d = edu_dir(config)
    if not d or not folder:
        return False
    try:
        return Path(folder).resolve() == d.resolve()
    except OSError:
        return False


def heal(config):
    """설정된 공문 폴더가 없으면 업무 폴더 안 알맞은 폴더로 바꿈. 바꿨으면 (예전, 새) 경로, 아니면 None."""
    old = config["edufine_folder"]
    if not old or Path(old).is_dir():
        return None
    root = config["folderdoc_folder"]
    if not root or not Path(root).is_dir():
        return None
    same = _same_name(root, Path(old).name)
    if len(same) == 1:
        new = same[0]
    else:
        new = edu_dir(config)
        try:
            new.mkdir(exist_ok=True)   # 에듀파인 [PC 저장] 에서 고를 수 있게(자동 분류도 같은 폴더를 만듦)
        except OSError:
            return None
    config.set_value("edufine_folder", str(new))
    return old, str(new)
