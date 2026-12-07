// 수행평가 치르는 방식: 📱 태블릿 / 📄 종이 활동지 (0.6.147, D3b — 선생님 2026-12-05 제안)
// - 새 평가를 만들 때 '어떻게 치를까요?' 팝업 한 번. 평가 이름 옆 칩 [📱 태블릿 ▾] 으로 나중에 바꿈.
// - 원본(블록 JSON)에 mode 한 칸(tablet·paper). 옛 평가는 tablet.
// - 종이면 단계 띠가 ③ 인쇄 · ④ 스캔·글 읽기로 바뀜(실제 인쇄·스캔은 D7, 여기서는 자리와 안내만).
// - 종이에서 못 쓰는 블록(AI 대화·사진)은 지우지 않고 흐리게·알려만 줌.
import { el, modal } from '../ui.js';

export const MODES = {
    tablet: { ico: '📱', name: '태블릿', title: '태블릿으로', lead: '학생이 QR·인증코드로 들어와 태블릿에 답해요.',
        pros: ['AI 대화·사진·그리기 블록 모두', '답이 바로 모여서 스캔이 필요 없어요', ['③ 열기에서 ', el('b', '학생용 페이지'), '가 만들어져요']] },
    paper: { ico: '📄', name: '종이', title: '종이 활동지로', lead: '활동지를 인쇄해 손으로 쓰고, 스캔해서 채점해요.',
        pros: ['학생마다 일련번호·QR 을 찍어 인쇄 (이름 칸은 스캔 때 덮음)', ['AI 대화·사진 블록은 못 써요', true], ['④ 에 ', el('b', '스캔·글 읽기(OCR)'), ' 메뉴가 생겨요']] },
    // 학생 자기 평가서(0.6.167): 점수 없이 돌아보기. 채점 기준표·⑤ 채점·⑥ 세특 단계가 없음
    self: { ico: '📝', name: '자기 평가서', title: '학생 자기 평가서', lead: '점수 없이 학생이 스스로 돌아보는 글을 받아요.',
        pros: ['기본 틀(척도 5줄 + 글쓰기 3칸)로 바로 시작', 'QR·인증코드로 들어와 태블릿에 작성', ['채점 기준표·채점 단계는 없어요', true]] },
};
export const TABLET_ONLY = new Set(['ai', 'photo']);
export const modeOf = sheet => (sheet?.mode === 'paper' || sheet?.mode === 'self' ? sheet.mode : 'tablet');

// 단계 띠: [id, 이름, 설명] — ③④ 만 방식에 따라 다름
const COMMON_HEAD = [
    ['plan', '① 계획서', '평가계획서를 끌어 놓으면 AI 가 블록·채점 기준표 초안'],
    ['build', '② 만들기', '블록 고치기 · 미리보기'],
];
const COMMON_TAIL = [
    ['grade', '⑤ 채점', 'EvalAI 채점 앱'],
    ['setuk', '⑥ 세특', 'EvalAI 세특 작성'],
];
const MID = {
    tablet: [['open', '③ 열기', '평가 올리기 · 인증코드 · 학생에게 열기'], ['run', '④ 응시', '입장·제출 보기 · 답 받아 오기']],
    paper: [['open', '③ 인쇄', '학생마다 일련번호·QR 을 찍은 활동지 인쇄'], ['run', '④ 스캔·글 읽기', '반 스캔 PDF → 이름 칸 덮기 → 손글씨 읽기']],
};
const SELF_STEPS = [
    ['build', '① 문항', '척도·글쓰기 문항 고치기 · 미리보기'],
    ['open', '② 열기', '올리기 · 명렬·QR 쪽지 · 학생에게 열기'],
    ['run', '③ 받은 답', '입장·제출 보기 · 답 받아 오기 · 엑셀'],
];
export const stepsFor = mode => (mode === 'self' ? SELF_STEPS : [...COMMON_HEAD, ...(MID[mode] || MID.tablet), ...COMMON_TAIL]);

// '어떻게 치를까요?' 팝업 → Promise<'tablet'|'paper'|null>. cur 를 주면 그 방식이 눌린 채(바꾸기),
// docName 을 주면 '이 문서로 새 평가'. closeAs: 닫기(✕·Esc)를 누르면 돌려줄 값(처음 평가는 tablet, 나머지 null)
export function askMode({ cur = null, docName = '', conflicts = 0, closeAs = null } = {}) {
    return new Promise(resolve => {
        let done = false;
        const finish = v => { if (done) return; done = true; resolve(v); };
        const card = key => {
            const m = MODES[key];
            const chips = stepsFor(key).map(([id, label]) => el(`span.wbm-chip${['open', 'run'].includes(id) ? '.on' : ''}`, label));
            return el(`button.wbm-card${(cur || 'tablet') === key ? '.pick' : ''}`, { type: 'button', dataset: { mode: key },
                onclick: () => { finish(key); box.close(); } },
            el('div.wbm-ico', m.ico),
            el('h3', m.title),
            el('p', m.lead),
            el('ul', m.pros.map(p => (Array.isArray(p) && p[1] === true ? el('li.warn', p[0]) : el('li', Array.isArray(p) ? p : [p])))),
            el('div.wbm-chips', chips),
            cur === key ? el('div.wbm-now', '지금 방식') : null);
        };
        const note = cur
            ? (conflicts && cur === 'tablet' ? `종이로 바꾸면 AI 대화·사진 블록 ${conflicts}개는 흐리게 남아요(지우지 않음). 다시 태블릿으로 바꾸면 그대로 써요.` : '만든 블록은 그대로 남고, 그 방식에서 못 쓰는 블록만 알려 드려요.')
            : '평가 이름 옆 [📱 태블릿 ▾] 에서 나중에 바꿀 수 있어요. 만든 블록은 그대로 남고, 못 쓰는 블록만 알려 드려요. 자기 평가서는 기본 틀로 시작해요.';
        const box = modal({
            title: cur ? '치르는 방식 바꾸기' : docName ? `📤 ${docName} — 어떻게 치를까요?` : '새로 만들기 — 무엇을 만들까요?',
            wide: true,
            onClose: () => finish(closeAs),
            body: el('div.wbm',
                el('p.wbm-lead', docName ? '고르면 새 평가가 열리고, AI 가 이 문서의 문항을 블록과 채점 기준표로 바꿔 오른쪽 AI 채팅창에 보여 드려요.'
                    : '한 번만 고르면 단계 띠와 메뉴가 그 방식에 맞게 바뀌어요.'),
                el('div.wbm-cards', card('tablet'), card('paper'), card('self')),
                el('p.small.muted.wbm-note', note)),
        });
    });
}

// 종이 활동지 ③ 인쇄 · ④ 스캔·글 읽기 자리 (실제 기능은 D7). go(step) = 단계 띠 옮기기
export function paperStep(step, { go, hasSrc, srcName }) {
    const print = step === 'open';
    return el('div.wb-card-box.wbm-paper',
        el('div.wbm-paper-ico', print ? '🖨' : '🔍'),
        el('h3', print ? '③ 종이 활동지 인쇄' : '④ 스캔·글 읽기(OCR)'),
        el('p', print
            ? '학생마다 일련번호·QR 을 찍은 활동지(PDF·한글)를 인쇄하는 곳이에요. 첫 쪽 위에 학번·이름 칸과 맞춤 표시가 저절로 들어가요.'
            : '반 전체 스캔 PDF 를 끌어 놓으면 쪽을 바로 세우고, 이름 칸을 덮고, 손글씨를 데스크 AI 로 읽어 확인할 것만 보여 주는 곳이에요.'),
        el('p.wbm-soon', '🛠 이 칸은 다음 판에서 열려요. 지금은 ⑤ 채점(EvalAI)에서 스캔을 올려 채점해 주세요.'),
        print && hasSrc ? el('p.small.muted', `📎 원본 문서 '${srcName}' 이(가) 이 평가에 붙어 있어요 — 인쇄할 때 원본 한글 모양 그대로 써요.`) : null,
        el('div.row', el('button.btn.primary', { type: 'button', onclick: () => go('grade') }, '⑤ 채점으로 가기 →'),
            el('button.btn', { type: 'button', onclick: () => go('build') }, '← ② 만들기')));
}
