// 임시 저장: 평가·인증코드마다 따로, 이 기기(localStorage)에만. 클라우드 저장은 D2 에서 따로 붙인다.
// storage 를 바깥에서 받아 node 시험에서 가짜로 갈아 끼운다.

export const DRAFT_VERSION = 1;

export function normCode(code) {
    return String(code || '').replace(/[\s-]+/g, '').toUpperCase();
}

export function draftKey(evalId, code) {
    return `td-eval:v${DRAFT_VERSION}:${String(evalId || '')}:${normCode(code)}`;
}

function defaultStorage() {
    try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; }
}

export function createStore(evalId, code, storage) {
    const st = storage === undefined ? defaultStorage() : storage;
    const key = draftKey(evalId, code);
    const oldKey = `${key}:old`; // 있으면 마지막 임시 저장이 실패한 것 = 남은 글이 화면보다 옛 글(사진으로 공간이 찼을 때)
    return {
        key,
        // → {answers, submittedAt, savedAt, trace, claim, cloudAt, old} 또는 null(저장본 없음·깨짐). savedAt 은 기기 시각, claim·cloudAt 은 서버 시각
        load() {
            if (!st) return null;
            try {
                const raw = st.getItem(key);
                if (!raw) return null;
                const d = JSON.parse(raw);
                if (!d || d.v !== DRAFT_VERSION || typeof d.answers !== 'object' || d.answers === null) return null;
                return { answers: d.answers, submittedAt: d.submittedAt || 0, savedAt: d.savedAt || 0, trace: d.trace || null,
                    claim: d.claim || 0, cloudAt: d.cloudAt || 0, old: !!st.getItem(oldKey) };
            } catch (e) {
                return null;
            }
        },
        // → {ok:true, at} | {ok:false, reason:'nostorage'|'full'|'error'}
        save(answers, extra) {
            if (!st) return { ok: false, reason: 'nostorage' };
            const at = Date.now();
            try {
                st.setItem(key, JSON.stringify({ v: DRAFT_VERSION, answers, savedAt: at, submittedAt: (extra && extra.submittedAt) || 0, trace: (extra && extra.trace) || null,
                    claim: (extra && extra.claim) || 0, cloudAt: (extra && extra.cloudAt) || 0 }));
                st.removeItem(oldKey);
                return { ok: true, at };
            } catch (e) {
                try { st.setItem(oldKey, '1'); } catch (x) { /* 이것도 못 적으면 그만 */ }
                const full = e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014);
                return { ok: false, reason: full ? 'full' : 'error' };
            }
        },
        clear() {
            try { if (st) { st.removeItem(key); st.removeItem(oldKey); } } catch (e) { /* 없어도 그만 */ }
        },
    };
}

// 다시 들어왔을 때 어느 글로 이어 쓸지 → 'local' | 'cloud' | ''(둘 다 없음)
// 기기 시계는 틀릴 수 있어(느리면 마지막 전달 뒤 쓴 글이 사라졌음, 2026-12-25) 서버 시각끼리만 견줌.
//  - 자리에는 이 기기만 쓸 수 있으므로, 자리를 잡은 때(claim)가 같으면 이 기기 글이 늘 같거나 더 새 글
//  - 선생님이 자리를 비워 다른 기기에서 쓰고 돌아왔거나(claim 다름), 마지막 임시 저장이 실패했으면(old):
//    이 기기가 마지막으로 전달한 때(cloudAt)보다 클라우드가 새것일 때만 클라우드
//  - 예전 판이 남긴 임시 저장(claim 없음): 기기 시각을 지금 시계 차이(skew = 서버 - 기기)만큼 고쳐 견줌
export function pickDraft(local, cloud, skew = 0) {
    const hasCloud = !!(cloud && (cloud.savedAt || Object.keys(cloud.answers || {}).length));
    if (!local) return hasCloud ? 'cloud' : '';
    if (!hasCloud) return 'local';
    if (!local.claim) return local.savedAt + skew >= cloud.savedAt ? 'local' : 'cloud';
    if (local.claim === cloud.claim && !local.old) return 'local';
    return cloud.savedAt > local.cloudAt ? 'cloud' : 'local';
}
