// 고른 파일 (0.6.136, 선생님 2026-12-04 "아이콘을 누르면 체크 … 드래그해서 메신저에 갖다 두면 메시지 보내기 창"):
// 문서 창 위 가운데 아이콘·위쪽 '열린 창' 탭·파일 목록의 아이콘을 누르면 여기에 모임(체크 ✓). 어디서 끌든 고른 것이 함께 감.
// 파일은 업무 폴더 안 경로(path)로만 담음. 화면 어디서나 onPicks 로 바뀐 것을 받아 체크 표시를 다시 그림.
const picks = new Map();   // path → { path, name, ext }
const listeners = new Set();
const notify = () => { for (const fn of listeners) { try { fn(); } catch (e) { /* 한 곳 오류가 다른 곳을 막지 않게 */ } } };

const clean = f => ({ path: String(f.path), name: String(f.name || String(f.path).split('/').pop() || ''), ext: String(f.ext || '') });

export const isPicked = path => !!path && picks.has(path);
export const pickedFiles = () => [...picks.values()];
export const pickCount = () => picks.size;

export function togglePick(f) {
    if (!f?.path) return false;
    if (picks.has(f.path)) picks.delete(f.path);
    else picks.set(f.path, clean(f));
    notify();
    return picks.has(f.path);
}

export function setPicked(f, on) {
    if (!f?.path || isPicked(f.path) === !!on) return;
    if (on) picks.set(f.path, clean(f)); else picks.delete(f.path);
    notify();
}

export function addPicks(list) {
    let changed = false;
    for (const f of list || []) if (f?.path && !picks.has(f.path)) { picks.set(f.path, clean(f)); changed = true; }
    if (changed) notify();
}

export function clearPicks() {
    if (!picks.size) return;
    picks.clear();
    notify();
}

// 끌 때 가져갈 파일: 끈 파일이 고른 것 가운데 하나면 고른 것 모두, 아니면 그 파일 하나
export function filesToCarry(f) {
    return f?.path && picks.has(f.path) && picks.size > 1 ? pickedFiles() : (f?.path ? [clean(f)] : []);
}

export function onPicks(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}
