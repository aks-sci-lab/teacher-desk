"""학생 AI 는 API 방식일 때만 (2026-12-29 선생님 "API 방식으로 사용하는 것 만 가능하게 하고 그게 아니면 AI 활용은 불가").

⚙ 설정 → AI 의 '업무자료 AI' 가 외부 API(OpenAI·Claude·Gemini·호환 주소)가 아니면(LM Studio·CLI·꺼짐·키 없음) 학생 질문을 받지 않는다.
- 평가를 올리기·열기(손으로·예약)·시간 늘리기·모두에게 질문 더 주기에서 클라우드 한도(evals/{평가}.ai)를 limits() 로 써 넣음:
  API 방식이 아니면 비움(None) → 클라우드 규칙이 질문을 막음(규칙은 안 바꿈).
- 열어 둔 사이 설정이 바뀌면 일꾼(studentai.Answerer)이 sync() 로 다시 맞추고, 답하기 바로 앞에서도 한 번 더 봄.
"""

import ipaddress
import json
import urllib.parse

from . import ai


def _local_host(base):
    """이 PC·학교 안 주소면 True(LM Studio 를 호환 주소로 넣은 것은 API 방식이 아님)."""
    host = (urllib.parse.urlsplit((base or "").strip()).hostname or "").rstrip(".").lower()
    if not host or host in ai.LOCAL_HOSTS or host.endswith((".local", ".localhost")) or ("." not in host and ":" not in host):
        return True
    try:
        return not ipaddress.ip_address(host).is_global
    except ValueError:
        return False


def why_not(config):
    """학생 AI 를 쓸 수 없는 까닭(쉬운 한 문장). 쓸 수 있으면 ''."""
    if not config["ai_enabled"]:
        return "데스크 AI 가 꺼져 있어요."
    provider = ai.work_provider(config)
    if provider not in ai.WORK_API:
        return f"지금 AI 는 {'이 PC 의 LM Studio' if provider == 'local' else 'CLI'} 방식이에요. 학생 AI 는 API 방식일 때만 쓸 수 있어요."
    if not config[f"ai_{provider}_key"]:
        return "AI API 키가 비어 있어요."
    if not config[f"ai_{provider}_model"]:
        return "AI 모델 이름이 비어 있어요."
    if provider == "compat" and _local_host(config["ai_compat_base"]):
        return "AI 호환 주소가 비었거나 이 PC·학교 안 주소예요. 학생 AI 는 외부 API 일 때만 쓸 수 있어요."
    return ""


def limits(config, ai_limits):
    """클라우드에 써 넣을 학생 AI 한도: API 방식이 아니면 None(질문 못 함)."""
    return None if why_not(config) else ai_limits


def open_fields(config, sheet_text):
    """평가를 열 때 같이 써 넣을 칸 {"ai": …}. AI 칸이 없는 평가면 {}."""
    from . import evalcloud
    try:
        lim = evalcloud.analyze_sheet(json.loads(sheet_text or "{}"))[2]
    except (ValueError, evalcloud.EvalCloudError):
        return {}
    return {"ai": limits(config, lim)} if lim else {}


def sync(cloud, eval_id, sheet_text):
    """열려 있는 평가의 한도를 지금 설정에 맞춤."""
    from .evalcloud import make_write
    f = open_fields(cloud.config, sheet_text)
    if f:
        cloud.commit([make_write(cloud._name(f"evals/{eval_id}"), f, merge=True)])
