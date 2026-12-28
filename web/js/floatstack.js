// 떠 있는 자료 창(쪽지 창 #mpop · 공문 창 #ipop)의 앞뒤와 Esc (2026-12-25, 쪽지 창 것을 두 창이 같이 쓰게 옮김)
// - 누른 창이 앞으로, 다른 자료 창은 그 뒤로(.under). 문서 창(첨부 열기 등)을 누르면 자료 창은 그 아래로(.behind).
// - Esc 는 맨 앞 자료 창 하나만 닫음. 그 위에 뜬 작은 창(날짜 → 일정, ⋯ 메뉴)·가운데 팝업이 있으면 그것부터.
//   창 안에서 Esc 를 따로 쓰는 칸(제목 고치기 등)은 data-own-esc 를 붙임.
const wins = [];   // 뒤 → 앞

function restack() {
    const shown = wins.filter(w => !w.box.hidden);
    shown.forEach((w, i) => w.box.classList.toggle('under', i < shown.length - 1));
}

// close(): 그 창 닫기. 돌려주는 것: front() 맨 앞으로, behind() 문서 창 아래로, closed() 닫은 뒤 다시 셈
export function joinStack(box, close) {
    const w = { box, close };
    wins.push(w);
    const front = () => {
        wins.push(...wins.splice(wins.indexOf(w), 1));
        box.classList.remove('behind');
        document.querySelector('.sr-pop')?.classList.add('behind');   // 찾기 결과 창은 뒤로 (누르면 다시 앞, search.js)
        restack();
    };
    return { front, behind: () => box.classList.add('behind'), closed: restack };
}

// 자료 창을 모두 문서 창 아래로 (문서 창을 누를 때, 쪽지·공문을 보며 새 문서를 써서 열 때)
export function docInFront() {
    for (const w of wins) if (!w.box.hidden) w.box.classList.add('behind');
}

document.addEventListener('pointerdown', e => {
    if (e.target.closest?.('#dw-layer .dw')) docInFront();
}, true);

window.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.isComposing || e.target?.closest?.('[data-own-esc]')) return;
    const top = wins.filter(w => !w.box.hidden).pop();
    if (!top || document.querySelector('.modal-back, .pop-card, .ctx-menu')) return;
    e.preventDefault();
    e.stopPropagation();
    top.close();
}, true);
