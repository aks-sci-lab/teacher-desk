// 수행평가 치르는 방식: 📱 태블릿 / 📄 종이 활동지 (0.6.147, D3b — 선생님 2026-12-05 제안)
// - 새 평가를 만들 때 '어떻게 치를까요?' 팝업 한 번. 평가 이름 옆 칩 [📱 태블릿 ▾] 으로 나중에 바꿈.
// - 원본(블록 JSON)에 mode 한 칸(tablet·paper). 옛 평가는 tablet.
// - 종이면 '진행' 단계가 인쇄·시험·스캔 한 화면(실제 인쇄·스캔은 D7, 여기서는 자리와 안내만).
// - 종이에서 못 쓰는 블록(AI 대화·사진)은 지우지 않고 흐리게·알려만 줌.
import { el, modal } from '../ui.js';

export const MODES = {
    tablet: { ico: '📱', name: '태블릿', title: '태블릿으로', lead: '학생이 QR·인증코드로 들어와 태블릿에 답해요.',
        pros: ['AI 대화·사진·그리기 블록 모두', '답이 바로 모여서 스캔이 필요 없어요', ['진행에서 ', el('b', '학생용 페이지'), '가 만들어져요']] },
    paper: { ico: '📄', name: '종이', title: '종이 활동지로', lead: '활동지를 인쇄해 손으로 쓰고, 스캔해서 채점해요.',
        pros: ['학생마다 일련번호·QR 을 찍어 인쇄 (이름 칸은 스캔 때 덮음)', ['AI 대화·사진 블록은 못 써요', true], ['진행에 ', el('b', '인쇄·스캔·글 읽기(OCR)'), '가 생겨요']] },
    // 학생 자기 평가서(0.6.167): 점수 없이 돌아보기. 준비(채점 기준표)·채점 단계가 없음
    self: { ico: '📝', name: '자기 평가서', title: '학생 자기 평가서', lead: '점수 없이 학생이 스스로 돌아보는 글을 받아요.',
        pros: ['기본 틀(척도 5줄 + 글쓰기 3칸)로 바로 시작', 'QR·인증코드로 들어와 태블릿에 작성', ['채점 기준표·채점 단계는 없어요', true]] },
};
export const TABLET_ONLY = new Set(['ai', 'photo']);
export const modeOf = sheet => (sheet?.mode === 'paper' || sheet?.mode === 'self' ? sheet.mode : 'tablet');

// 평가 하나 4단계(V1): [id, 이름, 설명]. 자기 평가서는 만들기·진행 둘만
const STEP4 = [
    ['plan', '준비', '계획서 · 채점 기준표'],
    ['build', '만들기', '블록 고치기 · 미리보기'],
    ['run', '진행', '올리기 · 학생에게 열기 · 받은 답'],
    ['grade', '채점', '채점 앱(EvalAI)'],
];
const PAPER_RUN = ['run', '진행', '활동지 인쇄 · 시험 · 스캔'];
export const stepsFor = mode => (mode === 'self' ? STEP4.slice(1, 3) : mode === 'paper' ? [STEP4[0], STEP4[1], PAPER_RUN, STEP4[3]] : STEP4);

// '어떻게 치를까요?' 팝업 → Promise<'tablet'|'paper'|null>. cur 를 주면 그 방식이 눌린 채(바꾸기),
// docName 을 주면 '이 문서로 새 평가', noSelf 면 자기 평가서 카드 없이(계획서 영역 줄에서 만들 때). closeAs: 닫기(✕·Esc)를 누르면 돌려줄 값(처음 평가는 tablet, 나머지 null)
export function askMode({ cur = null, docName = '', conflicts = 0, closeAs = null, noSelf = false } = {}) {
    return new Promise(resolve => {
        let done = false;
        const finish = v => { if (done) return; done = true; resolve(v); };
        const card = key => {
            const m = MODES[key];
            const chips = stepsFor(key).map(([id, label]) => el(`span.wbm-chip${id === 'run' ? '.on' : ''}`, label));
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
            : '평가 이름 옆 [📱 방식: 태블릿 ▾] 에서 나중에 바꿀 수 있어요. 만든 블록은 그대로 남고, 못 쓰는 블록만 알려 드려요.' + (noSelf ? '' : ' 자기 평가서는 기본 틀로 시작해요.');
        const box = modal({
            title: cur ? '치르는 방식 바꾸기' : docName ? `📤 ${docName} — 어떻게 치를까요?` : '새로 만들기 — 무엇을 만들까요?',
            wide: true,
            onClose: () => finish(closeAs),
            body: el('div.wbm',
                el('p.wbm-lead', docName ? '고르면 새 평가가 열리고, AI 가 이 문서의 문항을 블록과 채점 기준표로 바꿔 오른쪽 AI 채팅창에 보여 드려요.'
                    : '한 번만 고르면 진행 단계가 그 방식에 맞게 바뀌어요.'),
                el('div.wbm-cards', card('tablet'), card('paper'), noSelf ? null : card('self')),
                el('p.small.muted.wbm-note', note)),
        });
    });
}

// 종이 활동지 '진행' 자리: 인쇄 → 시험 → 스캔 (실제 기능은 D7·V4). go(step) = 4단계 막대 옮기기
export function paperStep({ go, hasSrc, srcName }) {
    return el('div.wb-card-box.wbm-paper',
        el('div.wbm-paper-ico', '🖨'),
        el('h3', '종이 활동지 진행: 인쇄 → 시험 → 스캔'),
        el('p', '종이 평가는 여기서 열거나 마감할 것이 없어요. 시험을 본 뒤 스캔 파일로 바로 채점해요.'),
        el('p.wbm-soon', '① 활동지를 인쇄해 시험을 봐요  ② 반 전체를 한 파일로 스캔해요  ③ [채점으로 →]에서 채점 창을 열고 평가계획서와 스캔 파일을 함께 끌어 놓아요(다음 반부터는 스캔만). 학생마다 QR 을 찍어 인쇄하는 기능은 아직 만들고 있어요.'),
        hasSrc ? el('p.small.muted', `📎 원본 문서 '${srcName}' 이(가) 이 평가에 붙어 있어요 — 인쇄할 때 원본 한글 모양 그대로 써요.`) : null,
        el('div.row', el('button.btn', { type: 'button', onclick: () => go('build') }, '← 만들기'),
            el('button.btn.primary', { type: 'button', onclick: () => go('grade') }, '채점으로 →')));
}
