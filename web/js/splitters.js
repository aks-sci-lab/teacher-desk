// 끌어서 크기 조절 (목록 칸 너비 · AI 채팅창 너비 · 아래 기록 칸 높이). 0.6.163 shell.js 에서 나눔
import { getLayout, setLayout } from './shell.js';

const $ = id => document.getElementById(id);
const root = document.documentElement;

function dragSplitter(splitter, onMove) {
    if (!splitter) return;
    splitter.addEventListener('pointerdown', e => {
        e.preventDefault();
        splitter.setPointerCapture(e.pointerId);
        splitter.classList.add('drag');
        const change = {};
        const move = ev => Object.assign(change, onMove(ev));
        const up = () => {
            splitter.classList.remove('drag');
            splitter.removeEventListener('pointermove', move);
            splitter.removeEventListener('pointerup', up);
            if (Object.keys(change).length) setLayout(change);   // 저장
        };
        splitter.addEventListener('pointermove', move);
        splitter.addEventListener('pointerup', up);
    });
}

dragSplitter($('split-side'), ev => {
    // 0.6.163 메뉴가 왼쪽 세로 칸이라 목록 칸은 #app 왼쪽 끝부터
    const left = $('app').getBoundingClientRect().left;
    const w = getLayout().sidePosition === 'right' ? window.innerWidth - ev.clientX : ev.clientX - left;
    const sideWidth = Math.round(Math.min(Math.max(w, 200), window.innerWidth * 0.6));
    root.style.setProperty('--side-w', `${sideWidth}px`);
    return { sideWidth };
});
dragSplitter($('split-dock'), ev => {
    const dockWidth = Math.round(Math.min(Math.max(window.innerWidth - ev.clientX, 260), window.innerWidth * 0.45));
    root.style.setProperty('--dock-w', `${dockWidth}px`);
    return { dockWidth };
});
dragSplitter($('split-bottom'), ev => {
    const rect = $('main').getBoundingClientRect();
    const bottomHeight = Math.round(Math.min(Math.max(rect.bottom - ev.clientY, 60), rect.height * 0.7));
    root.style.setProperty('--bottom-h', `${bottomHeight}px`);
    return { bottomHeight };
});
