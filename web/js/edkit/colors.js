// 두 편집기(한글·엑셀) 색 판 하나 (D3): 글자 색 5 · 바탕(칸 채우기) 5+없음 · 형광펜 5+지우기, 고르는 모양도 하나(누른 자리 팝오버).
// 값은 오피스 기본 색(엑셀·한컴 둘 다 있는 색). 옛 문서에 든 색은 대·소문자·아주 가까운 색까지 같은 색으로 봄(검토 10).
import { el } from '../ui.js';
import { openPopover, closePopover } from '../popover.js';

export const TEXT = [['#000000', '검정'], ['#c00000', '빨강'], ['#0070c0', '파랑'], ['#00b050', '초록'], ['#7f7f7f', '회색']];
export const FILL = [['#fff2cc', '연노랑'], ['#ddebf7', '연파랑'], ['#e2efda', '연초록'], ['#fce4d6', '연주황'], ['#ededed', '연회색']];
export const MARK = [['#fff200', '노랑'], ['#a6f28f', '연두'], ['#8fd8ff', '하늘'], ['#ffb3d9', '분홍'], ['#ffc78f', '주황']];

const rgb = v => { const m = /^#?([0-9a-f]{6})$/i.exec(String(v || '').trim()); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : null; };

// 같은 색인지 (대·소문자 무시, 채널마다 8 안쪽이면 같은 색 — 엑셀 #DCE6F7 과 #DDEBF7 처럼). 둘 다 비면(색 없음) 같음
export function sameColor(a, b) {
    const x = rgb(a), y = rgb(b);
    if (!x || !y) return !x && !y && !a === !b;
    return x.every((v, i) => Math.abs(v - y[i]) <= 8);
}

// 색 줄 하나: list = [[값, 이름]], none = '색 없음' 같은 글(값 null), other = 다른 색 고르기 칸. 누르면 onPick(값)
export function swatchRow(list, { current = undefined, none = '', other = false, onPick } = {}) {
    const row = el('div.ed-swatch', { role: 'group' });
    const mark = b => { row.querySelectorAll('.on').forEach(x => x.classList.remove('on')); b?.classList.add('on'); };
    const pick = (v, b) => { mark(b); onPick?.(v); };
    for (const [v, name] of list) {
        const b = el('button.ed-sw', { type: 'button', title: name, 'aria-label': name, style: `--c:${v}`, onclick: e => pick(v, e.currentTarget) });
        if (current !== undefined && current && sameColor(current, v)) b.classList.add('on');
        row.append(b);
    }
    if (none) {
        const b = el('button.ed-sw.none', { type: 'button', title: none, onclick: e => pick(null, e.currentTarget) }, none);
        if (current !== undefined && !current) b.classList.add('on');
        row.append(b);
    }
    if (other) {
        const inp = el('input', { type: 'color', value: rgb(current) ? `#${String(current).replace('#', '').toLowerCase()}` : '#000000', onchange: e => pick(e.target.value.toLowerCase(), null) });
        row.append(el('label.ed-sw-other', { title: '다른 색 고르기' }, inp, '다른 색'));
    }
    // 방향키로 옮기기 (팝오버·창 안에서)
    row.addEventListener('keydown', e => {
        const all = [...row.querySelectorAll('button')], i = all.indexOf(document.activeElement);
        const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (d && i >= 0) { e.preventDefault(); e.stopPropagation(); all[(i + d + all.length) % all.length].focus(); }
    });
    return row;
}

// 색 고르기 팝오버: 단추(또는 자리) 바로 아래. 고르면 닫고 onPick(값), back 으로 초점 돌림
// anchor 가 화면 요소가 아니면 { left, top, bottom } 자리(표 칸 블록처럼)
export function colorPop(anchor, { title, list, current, none = '', other = false, onPick, back = null }) {
    const at = anchor instanceof Element ? anchor : { getBoundingClientRect: () => anchor || { left: innerWidth / 2 - 120, top: 120, bottom: 120 }, contains: () => false };
    let done = false;
    const row = swatchRow(list, { current, none, other, onPick: v => { done = true; closePopover(); onPick?.(v); back?.()?.focus?.({ preventScroll: true }); } });
    const pop = openPopover(at, { title, body: row, width: other ? 300 : 260, onClose: () => {
        // Esc 로 닫으면 문서 입력 칸으로 (팝오버가 단추로 초점을 돌린 뒤라 한 박자 늦게). 다른 칸을 눌러 닫은 거면 그대로
        if (!done && back) setTimeout(() => { const a = document.activeElement; if (a === at || a === document.body || !a) back()?.focus?.({ preventScroll: true }); }, 0);
    } });
    (row.querySelector('.on') || row.querySelector('button'))?.focus({ preventScroll: true });
    pop.box.classList.add('ed-color-pop');
    return pop;
}
