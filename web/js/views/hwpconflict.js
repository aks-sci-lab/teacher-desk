// 📝 한글 편집기 — 연 뒤에 다른 창(또는 한컴)이 같은 파일을 고쳤으면 말없이 덮어쓰지 않고 물음 (2026-12-24 점검 C1, 엑셀 xlsxsave.js 와 같은 방식)
// 열 때 파일 지문(sha)을 재 두고 저장할 때 같이 보냄 → 서버(desk/api/hwpedit.py _check_base)가 디스크와 다르면 409 + changed.
import { el, modal, toast, guarded } from '../ui.js';

// 서버 _sha 와 같은 값 (sha256 앞 20자). 못 재는 브라우저면 '' → 서버가 확인을 건너뜀
export async function fileSha(bytes) {
    try {
        const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        return [...d].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 20);
    } catch { return ''; }
}

export const isConflict = e => e?.status === 409 && !!e?.data?.changed;

// 묻기 → 저장까지 끝났으면 true. 다시 열기는 reopen(자리) 이 함
export function askConflict(ed, reopen) {
    if (ed.conflictAsk) return ed.conflictAsk;
    ed.conflictAsk = new Promise(resolve => {
        let done = false;
        const finish = v => { if (!done) { done = true; ed.conflictAsk = null; resolve(v); } };
        const { close } = modal({
            title: '그 사이 파일이 바뀌었어요',
            onClose: () => finish(false),
            body: el('div', { style: 'padding: 12px 22px 16px' },
                el('p', { style: 'margin: 0 0 6px' }, `'${ed.savedName || ed.src.name}' 파일을 다른 창이나 한컴에서 고쳐 저장했어요. 그대로 저장하면 그 내용이 사라져서 멈췄어요.`),
                el('p.small.muted', { style: 'margin: 0' }, '지금 이 창의 내용은 아직 그대로 있어요.')),
            foot: [
                el('button.btn.small', { type: 'button', onclick: () => { finish(false); close(); } }, '그만두기'),
                el('button.btn.small', { type: 'button', onclick: guarded(async () => { finish(false); close(); await reopen(ed.placeRef()); }) }, '다시 열기 (내 고침 버림)'),
                el('button.btn.small.primary', { type: 'button', onclick: guarded(async () => {
                    const kept = [ed.docId, ed.baseSha];
                    [ed.docId, ed.baseSha] = [null, ''];   // 문서 번호 없이 저장 = 새 파일로
                    try { await ed.save(); finish(true); } catch (e) { [ed.docId, ed.baseSha] = kept; finish(false); throw e; } finally { close(); }
                }) }, '사본으로 저장'),
            ],
        });
    });
    return ed.conflictAsk;
}

// 자동 저장이 막혔을 때: 쓰는 중에 창이 끼어들지 않게 알림 한 번만, 고르면 창
export function noteConflict(ed) {
    if (ed.conflict) return;
    ed.conflict = true;   // 고를 때까지 자동 저장은 쉼
    toast('다른 창이나 한컴에서 이 파일을 고쳐서 자동 저장을 멈췄어요.', 'error', 15000, { action: { label: '어떻게 할지 고르기', onClick: () => guarded(() => ed.save())() } });
}
