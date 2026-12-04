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
    return {
        key,
        // → {answers, submittedAt, savedAt, trace} 또는 null(저장본 없음·깨짐)
        load() {
            if (!st) return null;
            try {
                const raw = st.getItem(key);
                if (!raw) return null;
                const d = JSON.parse(raw);
                if (!d || d.v !== DRAFT_VERSION || typeof d.answers !== 'object' || d.answers === null) return null;
                return { answers: d.answers, submittedAt: d.submittedAt || 0, savedAt: d.savedAt || 0, trace: d.trace || null };
            } catch (e) {
                return null;
            }
        },
        // → {ok:true, at} | {ok:false, reason:'nostorage'|'full'|'error'}
        save(answers, extra) {
            if (!st) return { ok: false, reason: 'nostorage' };
            const at = Date.now();
            try {
                st.setItem(key, JSON.stringify({ v: DRAFT_VERSION, answers, savedAt: at, submittedAt: (extra && extra.submittedAt) || 0, trace: (extra && extra.trace) || null }));
                return { ok: true, at };
            } catch (e) {
                const full = e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014);
                return { ok: false, reason: full ? 'full' : 'error' };
            }
        },
        clear() {
            try { if (st) st.removeItem(key); } catch (e) { /* 없어도 그만 */ }
        },
    };
}
