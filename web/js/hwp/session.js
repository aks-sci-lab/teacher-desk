// 한글 편집기 열린 문서 기억 (0.6.77): 앱·브라우저를 다시 열어도 기존에 열어 둔 문서 탭을 그대로 복원.
// 이 PC 브라우저의 localStorage 에만 저장 (외부 전송·로그 기록 없음).

export const SESSION_KEY = 'desk.hwp.session.v1';
export const MAX_SAVED_TABS = 15;

// 편집기 소스 → 저장할 항목 (디스크에서 다시 열 수 있는 업무 폴더 파일·만든 문서만)
export function toSessionEntry(src) {
    if (!src || typeof src !== 'object') return null;
    if (src.path) {
        const path = String(src.path).trim();
        if (!path) return null;
        const name = String(src.name || path.split('/').pop() || '').trim();
        return { kind: 'path', path, name: name || path, copy: !!src.copy };
    }
    if (src.output) {
        const output = String(src.output).trim();
        if (!output) return null;
        const name = String(src.name || output).trim();
        return { kind: 'output', output, name: name || output };
    }
    return null;
}

// 저장 항목 → hwpedit.js openIds 와 같은 고유 키
export function entryKey(entry) {
    if (!entry) return null;
    if (entry.kind === 'path' && entry.path) return `p:${entry.path}:${!!entry.copy}`;
    if (entry.kind === 'output' && entry.output) return `o:${entry.output}`;
    return null;
}

// 저장 항목 → openHwpEditor 가 받는 src 모양
export function entryToSrc(entry) {
    if (!entry) return null;
    if (entry.kind === 'path' && entry.path) {
        return { path: entry.path, name: entry.name || entry.path.split('/').pop(), copy: !!entry.copy };
    }
    if (entry.kind === 'output' && entry.output) {
        return { output: entry.output, name: entry.name || entry.output };
    }
    return null;
}

// 저장(save API 응답) 뒤 새 파일 위치로 항목 갱신 (원본 대신 저장된 _고침·만든 문서를 다시 열도록)
export function entryAfterSave(result) {
    if (!result || typeof result !== 'object') return null;
    if (result.where === 'folder' && result.path) {
        const path = String(result.path).trim();
        if (!path) return null;
        return { kind: 'path', path, name: String(result.name || path.split('/').pop()), copy: false };
    }
    if (result.where === 'outputs' && result.name) {
        const name = String(result.name).trim();
        if (!name) return null;
        return { kind: 'output', output: name, name };
    }
    return null;
}

// localStorage 에서 읽기 (깨진 JSON·빈 항목·중복 키 안전하게 거름)
export function loadSession(storage) {
    try {
        const raw = storage?.getItem(SESSION_KEY);
        if (!raw) return { tabs: [], active: null };
        const data = JSON.parse(raw);
        if (!data || !Array.isArray(data.tabs)) return { tabs: [], active: null };
        const seen = new Set();
        const tabs = [];
        for (const item of data.tabs) {
            const norm = toSessionEntry(item);
            const k = entryKey(norm);
            if (!norm || !k || seen.has(k)) continue;
            seen.add(k);
            tabs.push(norm);
            if (tabs.length >= MAX_SAVED_TABS) break;
        }
        const active = typeof data.active === 'string' && seen.has(data.active) ? data.active : null;
        return { tabs, active };
    } catch {
        return { tabs: [], active: null };
    }
}

// localStorage 에 저장 (빈 목록이면 깔끔히 지움)
export function saveSession(storage, entries, activeKey) {
    try {
        if (!storage) return;
        const seen = new Set();
        const tabs = [];
        for (const item of entries || []) {
            const norm = toSessionEntry(item);
            const k = entryKey(norm);
            if (!norm || !k || seen.has(k)) continue;
            seen.add(k);
            tabs.push(norm);
            if (tabs.length >= MAX_SAVED_TABS) break;
        }
        if (!tabs.length) {
            storage.removeItem(SESSION_KEY);
            return;
        }
        const active = typeof activeKey === 'string' && seen.has(activeKey) ? activeKey : null;
        storage.setItem(SESSION_KEY, JSON.stringify({ tabs, active }));
    } catch { /* 저장소를 못 써도 편집기는 그대로 동작 */ }
}
