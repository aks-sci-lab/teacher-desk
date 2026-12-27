// 태블릿 답 → 채점으로 넘기기 (평가 앱 옮기기 M4-3, 2026-12-25). 학교 태블릿 확인 전이라 개발자 모드에서만 보임.
// ③ 진행의 [📥 채점으로 넘기기]와 ④ 채점의 안내 칸·[📥 다시 넘기기] 가 같은 길(handOver)을 씀:
// 마감한 반 답을 새로 받고(POST …/take, desk/evalhand.py) → ④ 채점으로 옮겨 → 채점 앱이 답을 받아 감(exam.js side.take → #take=).
// 받은 수·결시 후보는 채점 앱이 요약 창으로 보여 주므로 여기서는 넘길 수 없을 때만 멈추고 알림.
import { api } from '../api.js';
import { el, clear, toast, guarded, askConfirm } from '../ui.js';
import { IS_WEB } from '../desk-link.js';

export const takeOn = () => document.body.classList.contains('dev');

const LABEL = '📥 채점으로 넘기기';
const url = wb => `/api/evalwb/${wb.cur.id}/take`;

// 지금 넘길 수 없는 까닭(없으면 null): { msg, go: [단추 글, 갈 단계] }
export function blocked(info) {
    if (info.why === 'norubric') return { msg: '채점 기준표가 비어 있어요. 기준표를 채우면 넘길 수 있어요.', go: ['① 준비에서 채우기', 'plan'] };
    if (info.why === 'noclass') return { msg: '아직 학생에게 연 반이 없어요. ③ 진행에서 반을 열어 답을 받은 뒤 넘겨요.', go: ['③ 진행으로', 'run'] };
    if (info.why) return { msg: info.msg || '이 평가는 넘길 수 없어요.', go: null };
    if (info.classes.every(c => c.state === 'open')) return { msg: '학생이 아직 쓰고 있어요. 마감한 반부터 넘길 수 있어요.', go: ['③ 진행에서 마감하기', 'run'] };
    if (!info.ok && !info.none && !info.absent) return { msg: '마감한 반에 넘길 학생이 없어요.', go: ['③ 진행으로', 'run'] };
    return null;
}

// 넘길 것 한 줄: '답 낸 학생 3명(제출 안 누름 1명) · 답 없음 1명 · 결시 후보 1명'
export function countLine(info) {
    return [`답 낸 학생 ${info.ok}명${info.nosub ? `(제출 안 누름 ${info.nosub}명)` : ''}`,
        info.none ? `들어왔지만 답 없음 ${info.none}명` : '', info.absent ? `결시 후보 ${info.absent}명` : ''].filter(Boolean).join(' · ');
}

const handOver = guarded(async (wb, side, btn) => {
    const id = wb.cur.id;
    const text = btn.textContent;
    btn.disabled = true;
    btn.textContent = '답을 새로 받는 중…';
    try {
        await wb.flush();   // 방금 고친 채점 기준표까지 저장한 뒤
        const info = await api.post(url(wb), {});
        if (wb.cur?.id !== id || !btn.isConnected) return;   // 기다리는 사이 다른 화면으로 갔으면 끌고 오지 않음
        const no = blocked(info);
        if (no) { toast(no.msg, 'warn', 7000, no.go ? { action: { label: no.go[0], onClick: () => wb.go(no.go[1]) } } : undefined); return; }
        if (info.other) {
            if (!await askConfirm({ title: '채점 평가를 바꿔 이을까요?', ok: '바꿔 잇고 넘기기',
                message: `이 평가에는 다른 채점 평가 '${info.other}' 이(가) 이어져 있어요.\n넘기면 태블릿 답을 받은 채점 평가로 바꿔 이어요. 예전 것은 지우지 않고 채점 목록에 그대로 있어요.` })) return;
            await api.put('/api/evaldash/link', { area_id: wb.cur.area_id, ws: '' });
        } else if (IS_WEB && !await askConfirm({ title: '채점 창으로 넘기기', message: countLine(info), ok: '채점 창 열기' })) return;   // 웹 화면은 새 창이라 방금 누른 단추가 있어야 열림
        if (wb.cur?.id !== id) return;
        if (info.failed?.length) toast(`${info.failed.join(', ')} 답은 새로 받지 못해 이 PC 에 있던 답으로 넘겨요.`, 'warn', 7000);
        wb.go('grade', true);
        side.take(id);
    } finally {
        btn.disabled = false;
        btn.textContent = text;
    }
});

export function takeButton(wb, side, { label = LABEL, primary = false } = {}) {
    const b = el(`button.btn${primary ? '.primary' : ''}`, { type: 'button', title: '마감한 반의 태블릿 답을 채점 화면으로 보내요. 다시 눌러도 이미 매긴 점수는 남아요.', onclick: () => handOver(wb, side, b) }, label);
    return b;
}

function panel(wb, side, info) {
    const no = blocked(info);
    const open = info.classes.filter(c => c.state === 'open').map(c => c.name || '이 반');
    return el('div.wb-scroll', el('div.wb-card-box.wb-take',
        el('h3', '📥 태블릿 답을 채점으로 넘겨요'),
        no ? el('p', no.msg) : el('p', countLine(info)),
        !no && open.length ? el('p.small.muted', `${open.join(', ')} 은(는) 아직 열려 있어 빠져요. 마감한 뒤 다시 넘기면 이어서 붙어요.`) : null,
        !no && !info.ready ? el('p.small.wb-warn-line', '채점 기준표에 점수가 빈 수준이 있어요. 넘길 수는 있지만 점수를 채워야 채점할 수 있어요.') : null,
        el('div.row',
            no ? (no.go ? el('button.btn.primary', { type: 'button', onclick: () => wb.go(no.go[1]) }, no.go[0]) : null) : takeButton(wb, side, { primary: true }),
            el('button.btn', { type: 'button', title: '종이 답안을 스캔해 채점하거나 다른 채점 평가를 볼 때', onclick: () => { wb.taking = true; wb.render(); side.load(''); } }, '채점 첫 화면 열기'))));
}

// ④ 채점(태블릿 평가): 넘긴 적 있으면 그 채점 평가를 열고 새 답 수를 알림, 없으면 넘기기 안내 칸.
// wb.taking = 방금 넘겼거나 첫 화면을 고른 동안(채점 앱이 하는 일을 다시 여는 것으로 끊지 않게)
let turn = 0;
export async function gradeStep(wb, side, body) {
    const my = ++turn, id = wb.cur.id;
    const showApp = () => { body.hidden = true; side.box.hidden = false; };
    if (wb.taking) { side.setTake(null); showApp(); return; }
    side.box.hidden = true;
    let info = null;
    try { info = await api.get(url(wb)); } catch (e) { toast(e.message || String(e), 'warn'); }
    if (my !== turn || wb.cur?.id !== id || wb.step !== 'grade') return;
    const ws = info ? info.ws : wb.cur.ws;
    if (ws || !info) {
        showApp();
        side.setTake(info && !blocked(info) ? takeButton(wb, side, { primary: info.fresh > 0,
            label: info.fresh ? `📥 새 답 ${info.fresh}명 넘기기` : '📥 다시 넘기기' }) : null);
        side.load(ws || '', wb.takeCls?.(), wb.cur.sheet?.mode === 'paper' ? { draft: id, area: wb.cur.area_id } : null);
        return;
    }
    clear(body, panel(wb, side, info));
    body.hidden = false;
}
