// 화면끼리 알리는 길 (shell.js 에서 뺌, 12-11 화면 안정).
// - on() 은 '그만 듣기' 함수를 돌려줌: 창을 열 때마다 듣기를 다는 곳은 창이 사라지면 꺼서 쌓이지 않게
// - 'data-changed'(자료 바뀜)는 잇달아 와도 0.3초에 한 번으로 모음. 창이 숨어 있으면(최소화·다른 탭) 보일 때 한 번
export const bus = new EventTarget();
const SETTLE = { 'data-changed': 300 };
const waiting = new Map();      // 이름 → 모으는 중인 타이머
const afterShow = new Set();    // 숨어 있는 동안 미뤄 둔 이름
const hidden = () => typeof document !== 'undefined' && document.hidden;
const fire = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));

export function emit(name, detail) {
    const ms = SETTLE[name];
    if (!ms) return fire(name, detail);
    if (waiting.has(name)) return;
    waiting.set(name, setTimeout(() => {
        waiting.delete(name);
        if (hidden()) afterShow.add(name);
        else fire(name, detail);
    }, ms));
}

export function on(name, fn) {
    const h = e => fn(e.detail);
    bus.addEventListener(name, h);
    return () => bus.removeEventListener(name, h);
}

if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
        if (hidden() || !afterShow.size) return;
        const names = [...afterShow];
        afterShow.clear();
        for (const n of names) fire(n);
    });
}
