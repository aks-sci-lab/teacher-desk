"""스캔한 PDF(글자 층이 없는 그림 PDF)를 AI 채팅창에서 읽기 (0.6.120).

선생님 요청(2026-12-04) "채팅창에서 스캔한 pdf도 읽을 수 있게".

- 이 PC 서버는 PDF 의 쪽마다 글자가 있는지만 봄(pypdf). 글자가 거의 없는 쪽이 절반 이상이면 '스캔 PDF' 로 알려 줌.
- 쪽을 그림으로 바꾸는 일은 화면(브라우저)의 pdf.js(web/vendor/pdfjs, 앱 안에 넣어 둠)가 함.
  쪽마다 그림(JPEG)을 /api/ai/chat/read-page 로 보내면 여기서 사진을 읽는 AI 로 글을 옮겨 적음.
- 사진을 읽는 AI: 설정의 업무자료 AI 를 그대로 씀
  · 외부 CLI(Claude Code·Gemini·Codex)·API 키(OpenAI·Claude·Gemini·OpenAI 호환): 그림을 그대로 보냄.
    그림 속 이름은 가릴 수 없음 — 선생님 허용(2026-12-04 "팀 플랜이라 학생 정보가 든 스캔본도 가리지 않고 보내도 됨").
  · 이 PC 의 LM Studio: 사진을 읽는 모델(예: Gemma 4)이어야 함.
- 그림·옮겨 적은 글은 디스크·DB·로그에 남기지 않음(사용 기록에는 쪽 번호·걸린 시간만).
"""

from . import ai, applog, docs, safezip

SCAN_MIN_CHARS = 15        # 한 쪽에 글자가 이보다 적으면 '그림 쪽'
MAX_SCAN_PAGES = 30        # 한 파일에서 AI 로 읽는 쪽 수 상한 (시간·이용 한도 아끼기)
MAX_IMAGE = 8 * 1024 * 1024
PAGE_TIMEOUT = 180

PAGE_SYSTEM = "너는 스캔한 문서 쪽 그림의 글자를 정확히 옮겨 적는 도우미다. 그림에 없는 내용은 쓰지 않는다."
PAGE_PROMPT = ("이 그림은 스캔한 문서의 한 쪽이다. 글을 위에서 아래로, 줄 바꿈을 살려 그대로 옮겨 적어 줘. "
               "표는 '| 칸 | 칸 |' 모양으로, 손글씨도 읽을 수 있으면 옮겨 적고 못 읽는 글자는 ■ 로. "
               "도장·서명·그림은 [도장] [서명] [그림] 처럼 짧게. 글이 전혀 없으면 '(글자 없음)' 한 줄만. 앞뒤 인사말 없이.")
PHOTO_SYSTEM = "너는 교사가 채팅창에 붙인 사진·캡처 그림을 보고 내용을 정확히 글로 옮기는 도우미다. 그림에 없는 내용은 쓰지 않는다."
PHOTO_PROMPT = ("이 그림은 교사가 AI 채팅창에 붙인 사진 또는 화면 캡처다. 먼저 한 줄로 무슨 그림인지 말하고, "
                "그림 속 글자는 줄 바꿈을 살려 그대로 옮겨 적고(표는 '| 칸 | 칸 |' 모양, 못 읽는 글자는 ■), "
                "글이 없으면 보이는 것을 짧게 설명해 줘. 앞뒤 인사말 없이.")


def pages_text(data, first=1, last=None):
    """PDF 쪽마다 뽑은 글 (first~last 쪽, 한 번에 docs.PDF_PAGES 쪽까지) 과 전체 쪽 수. 암호·깨진 파일은 DocError."""
    try:
        from pypdf import PdfReader
    except ImportError:
        raise docs.DocError("PDF 를 읽으려면 pypdf 를 설치하세요: 명령 프롬프트에서  pip install pypdf")
    try:
        reader = PdfReader(safezip.as_file(data))
        if reader.is_encrypted:
            raise docs.DocError("암호가 걸린 PDF 입니다")
        total = len(reader.pages)
        out = []
        start, end = docs.pdf_span(total, first, last)
        for page in reader.pages[start - 1:end]:
            try:
                out.append(docs.tidy(page.extract_text() or ""))
            except Exception:  # 한 쪽이 깨져도 나머지는 읽음 (그 쪽은 그림으로 읽게 빈 글)
                out.append("")
        return out, total
    except docs.DocError:
        raise
    except Exception as e:  # pypdf 내부 오류는 종류가 많아 한 번에 처리
        raise docs.DocError(f"PDF 를 읽을 수 없습니다 ({type(e).__name__})") from e


def partial_note(texts, total, limit):
    """글자 PDF 를 다 못 읽었을 때 선생님께 보일 한 줄. 다 읽었으면 ''. limit: 채팅창이 받는 글자 수."""
    length = 0
    for page, text in enumerate(texts, 1):
        if not text:
            continue
        length += len(text) + (2 if length else 0)   # 쪽 사이 빈 줄
        if length > limit:
            return f"전체 {total}쪽 중 {page}쪽 중간까지만 읽었어요"
    return f"전체 {total}쪽 중 앞 {len(texts)}쪽만 읽었어요" if total > len(texts) else ""


def inspect(name, data, limit):
    """채팅창에 붙인 PDF → 스캔 PDF 면 (화면이 쪽을 그림으로 읽을 정보, None, ''),
    글자 PDF 면 (None, 글, 다 못 읽었다는 알림)."""
    texts, total = pages_text(data)
    empty = [i + 1 for i, t in enumerate(texts) if len(t.replace(" ", "").replace("\n", "")) < SCAN_MIN_CHARS]
    if not empty or len(empty) * 2 < len(texts):
        return None, "\n\n".join(t for t in texts if t), partial_note(texts, total, limit)
    return {
        "name": name, "ext": ".pdf", "kind": "PDF", "scanned": True,
        "pages": total,
        "scan_pages": empty[:MAX_SCAN_PAGES],
        "skipped_pages": max(0, len(empty) - MAX_SCAN_PAGES) + max(0, total - len(texts)),
        "pages_text": texts,
        "chars": sum(len(t) for t in texts),
        "truncated": False,
        "text": "",
    }, None, ""


def check_image(data):
    if not data:
        raise ai.AIError("쪽 그림을 받지 못했습니다.")
    if len(data) > MAX_IMAGE:
        raise ai.AIError("쪽 그림이 너무 큽니다 (8MB 초과).")
    if not (data[:3] == b"\xff\xd8\xff" or data[:8] == b"\x89PNG\r\n\x1a\n"):
        raise ai.AIError("쪽 그림은 JPEG·PNG 만 받습니다.")


def read_page(db, config, data, page=0, photo=False):
    """쪽 그림 하나를 업무자료 AI(사진 읽기)로 옮겨 적은 글 → (글, 쓴 모델 이름)."""
    check_image(data)
    if not config["ai_enabled"]:
        raise ai.AIError("AI 가 꺼져 있어 그림을 읽을 수 없습니다. ⚙ 설정 → AI 에서 'AI 쓰기' 를 켜세요.")
    base = config["ai_base"]
    external = ai.work_provider(config) != "local"
    model = ai.vision_model(config)
    names = [s["name"] for s in db.students()]
    prompt, system = (PHOTO_PROMPT, PHOTO_SYSTEM) if photo else (PAGE_PROMPT, PAGE_SYSTEM)
    with applog.timed("ai", "채팅창 사진 읽기" if photo else "스캔 PDF 쪽 읽기", page=page or None, to=ai.model_label(model)):
        if external:
            text = ai.ask(base, model, prompt, timeout=PAGE_TIMEOUT, system=system,
                          max_tokens=3000, db=db, images=[data])
        else:
            text = ai.read_image(base, model, data, names=(), db=db, timeout=PAGE_TIMEOUT,
                                 prompt=prompt, system=system)
    text = docs.tidy(ai.unmask_names(text, names))
    if not text:
        raise ai.AIError("AI 가 이 쪽에서 글을 옮겨 적지 못했습니다.")
    return text, ai.model_label(model)
