// 디자인 P4 2차(12-21): One UI 움직임 두 가지 — DESIGN.md '움직임'
// ① 메뉴 화면을 열면 칸이 차례로 떠오름(열 때만. 브리핑 1분마다 새로 그리기·목록 굴리기는 안 움직임)
// ② 큰 제목 머리(.page-head)가 있는 화면을 아래로 굴리면 제목이 작아지고 설명 줄이 접힘
// 움직임은 transform·opacity 만, 윈도우 '애니메이션 효과 끄기'(prefers-reduced-motion)면 모두 끔.
import { on } from './shell.js';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const editor = () => document.getElementById('editor');

// ① 칸 떠오름: 화면을 바꾼 뒤 잠깐(.rise-in) 동안 새로 그려지는 칸도 같이 떠오름(자료를 늦게 받아 그리는 브리핑 위젯)
let riseTimer = 0;
on('view', () => {
    const box = editor();
    if (!box || still()) return;
    box.classList.remove('rise-in');
    void box.offsetWidth;   // 같은 화면을 곧바로 다시 열어도 처음부터
    box.classList.add('rise-in');
    clearTimeout(riseTimer);
    riseTimer = setTimeout(() => box.classList.remove('rise-in'), 900);
});

// ② 굴리면 작아지는 큰 제목: 조금 내려가면 접고, 거의 맨 위로 돌아오면 펼침(경계에서 떨리지 않게 두 값)
const FOLD_AT = 40, OPEN_AT = 8;
const heads = new WeakMap();   // 굴리는 칸 → 그 안 큰 제목 머리(없으면 null)
document.addEventListener('scroll', e => {
    const box = e.target;
    if (!(box instanceof Element)) return;
    if (!heads.has(box) || (heads.get(box) && !box.contains(heads.get(box)))) heads.set(box, box.querySelector('.page-head'));
    const head = heads.get(box);
    if (!head) return;
    const folded = head.classList.contains('page-head-collapsed');
    const want = folded ? box.scrollTop > OPEN_AT : box.scrollTop > FOLD_AT;
    if (want !== folded) foldHead(head, want);
}, { capture: true, passive: true });

export function foldHead(head, fold) {
    const title = head.querySelector('h1');
    const before = title?.getBoundingClientRect().height || 0;
    head.classList.toggle('page-head-collapsed', fold);
    if (!title || still() || !title.animate) return;
    const after = title.getBoundingClientRect().height || 1;
    // 글자 크기는 바로 바꾸고, 보이는 모양만 앞 크기에서 줄어들게(FLIP — 자리 다시 잡기 없이 scale 만 움직임)
    const css = getComputedStyle(document.documentElement);
    title.animate([{ transform: `scale(${before / after})` }, { transform: 'none' }],
        { duration: parseFloat(css.getPropertyValue('--dur-fold')) || 300, easing: css.getPropertyValue('--ease-base').trim() || 'ease-out' });
}
