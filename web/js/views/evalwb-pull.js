// 답 새로 받기 — [⬇ 답 받아 오기] 단추 대신 (2026-12-22 선생님 "답 받아오기 버튼은 없애고 학급을 클릭하면 바로 응답을 새로 받아 오도록").
// 진행 화면(자기 평가서 모아 보기·수행평가 자리표)이 그려질 때 그 반 답을 뒤에서 새로 받음. 받는 동안 먼저 받은 답은 그대로 보이고,
// 실패해도 지우지 않음. 반 칩을 누르면(이미 고른 반이어도) 다시 받음 → evalwb-classes.js 가 wantFresh 를 부름.
// 다른 일(이름 바꾸기·마감 등)로 화면을 새로 그릴 때 또 받지 않게 20초 안에 받은 반은 건너뜀.
import { el } from '../ui.js';

const last = new Map();   // eval_id → 마지막으로 받은 때(ms)
const GAP = 20_000;
const hm = ms => new Date(ms).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
export const localMs = at => (at ? new Date(String(at).replace(' ', 'T')).getTime() || 0 : 0);   // pulled_at 은 이 PC 시각(desk/evalcloud.py pull) — 세계 표준시로 읽어 9시간 늦게 나오던 것(점검 18)

export function wantFresh(evalId) { last.delete(evalId); }

// 한 줄 상태(받는 중·받은 때·실패 — 누르면 다시). doPull(): 받기 → {answers?} 를 돌려줌, 화면 다시 그리기는 doPull 안에서
export function pullLine(evalId, pulledAt, doPull) {
    const node = el('button.wb-pull', { type: 'button', title: '반 칩을 누르거나 여기를 누르면 학생 답을 새로 받아 와요' });
    const show = (text, st = '') => { node.textContent = text; node.dataset.st = st; };
    const at = localMs(pulledAt);
    show(at ? `${hm(at)}에 받은 답` : '아직 받은 답 없음');
    let busy = false;
    const run = async () => {
        if (busy) return;
        busy = true;
        show('⟳ 새 답 받는 중…', 'busy');
        try {
            const r = await doPull();
            last.set(evalId, Date.now());
            show(`${hm(Date.now())}에 새로 받음${r?.answers ? ` · 새 답 ${r.answers}개` : ''}`, 'ok');
        } catch (e) {
            show(/무료 사용량/.test(e?.message || '') ? '하루 무료 사용량이 찼어요 · 오후 5시쯤 풀려요' : '답을 받지 못했어요 · 눌러서 다시', 'err');
            node.title = `${e?.message || e} — 먼저 받은 답은 그대로예요`;
        } finally { busy = false; }
    };
    node.addEventListener('click', run);
    const t = last.get(evalId);
    if (!t || Date.now() - t > GAP) setTimeout(run, 0);
    return node;
}
