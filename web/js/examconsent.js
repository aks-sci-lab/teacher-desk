// 평가 채점 AI 처음 쓸 때 동의 (공유 준비 ③, 2026-12-07): [평가] 채점 앱의 AI 는 학생 답안 그림을 외부 AI 로 보냅니다.
// 새로 설치한 PC 는 exam_ai_ok 가 꺼져 있어 [평가]를 처음 열 때 이 팝업을 한 번 띄웁니다. 거절하면 이번에 켠 동안은 다시 묻지 않습니다.
// (서버 desk/examai.py 도 동의 전엔 보내지 않음.) 평가 화면 파일(exam.js)은 건드리지 않고, ⑤ 채점·⑥ 세특에서 채점 앱(/exam/ iframe)이
// 화면에 붙는 순간을 지켜봅니다(①~④만 쓰는 날엔 묻지 않음).
import { askConfirm, toast } from './ui.js';
import { store, saveSettings } from './store.js';

let asked = false;

export async function askExamAi() {
    const s = store.settings || {};
    if (asked || !s.ai_enabled || s.exam_ai_ok) return;
    asked = true;
    const ok = await askConfirm({
        title: '평가 채점에 AI 를 쓸까요?',
        message: '채점 앱의 AI 채점·세특 쓰기는 학생 답안 그림을 이 PC 에 연결한 외부 AI(Claude·Gemini·Codex·API)로 보냅니다.\n'
            + '활동지 이름 칸은 흰색과 번호 도장으로 가려 보내지만, 답안 안에 쓴 글은 그대로 갑니다. 학교 지침을 확인하고 동의해 주세요.\n'
            + '동의하지 않아도 채점 앱은 쓸 수 있고, AI 채점만 멈춥니다. ⚙ 설정 › 밖으로 보내는 자료에서 언제든 바꿀 수 있어요.',
        ok: '동의하고 AI 채점 쓰기', cancel: '지금은 안 함',
    });
    if (!ok) return;
    try {
        await saveSettings({ exam_ai_ok: true });
        toast('평가 채점 AI 를 켰어요.', 'info');
    } catch (e) {
        toast(`저장하지 못했어요: ${e.message}`, 'error');
    }
}

const isExamFrame = n => n.nodeType === 1 && (n.matches?.('iframe[src*="/exam/"]') || n.querySelector?.('iframe[src*="/exam/"]'));
new MutationObserver(list => {
    if (asked) return;
    if (list.some(m => [...m.addedNodes].some(isExamFrame))) setTimeout(askExamAi, 300);
}).observe(document.body, { childList: true, subtree: true });
