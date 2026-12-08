// 지나온 메뉴 기록 (12-08 사용성 점검 ⑤, goback.js 가 씀). 화면 없이 순수 함수라 node 시험(tests/backtrail.test.mjs)으로 확인.
// push(메뉴) — 같은 메뉴가 잇달아 오면 한 번만, max 개까지. back() — 지금 메뉴를 빼고 바로 전 메뉴(없으면 null).
export function makeTrail(max = 30) {
    const list = [];
    return {
        push(id) {
            if (!id || list[list.length - 1] === id) return;
            list.push(id);
            if (list.length > max) list.shift();
        },
        back() {
            if (list.length < 2) return null;
            list.pop();
            return list[list.length - 1];
        },
        get size() { return list.length; },
    };
}
