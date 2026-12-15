// 두 편집기 아래 상태 줄 한 모양 (D4 2026-12-15, 선생님 "엑셀편집기랑 이질감 생기지 않도록 둘의 디자인 잘 맞춰")
// 문서·표 바로 아래 한 줄: 왼쪽 자리(한글 '2 / 4쪽' · 엑셀 시트 탭) · 가운데 고른 것 요약(한글 글자 수 · 엑셀 합계·평균) · 오른쪽 확대(한글).
// 글자 수는 한컴 '문서 정보'처럼 빈칸 포함·빼고, 세특을 나이스에 붙일 때 보는 바이트도 같이(나이스는 UTF-8 — 한글 3·영문·숫자·빈칸 1·줄 바꿈 2).
import { el } from '../ui.js';

export function statusBar(cls = '') {
    const where = el('div.ed-st-where');
    const sum = el('span.ed-st-sum', { 'aria-live': 'polite' });
    const tail = el('div.ed-st-tail');
    const bar = el(`div.ed-status${cls ? `.${cls}` : ''}`, where, sum, tail);
    return { bar, where, sum, tail };
}

// 나이스 바이트: 줄 바꿈은 2바이트(CR LF), 나머지는 UTF-8 길이
export const neisBytes = t => new TextEncoder().encode(String(t ?? '').replace(/\r?\n/g, '\r\n')).length;

// 글자 수: all = 빈칸 포함(줄 바꿈은 안 셈), noSpace = 빈칸 빼고, bytes = 나이스 바이트
export function countText(t) {
    const s = String(t ?? '');
    const flat = s.replace(/\r?\n/g, '');
    return { all: [...flat].length, noSpace: [...flat.replace(/\s/g, '')].length, bytes: neisBytes(s) };
}

const num = v => v.toLocaleString('ko-KR');
export const countLine = (what, c) => `${what} ${num(c.all)}자 · 빈칸 빼고 ${num(c.noSpace)}자 · 나이스 ${num(c.bytes)}바이트`;
export const COUNT_TIP = '빈칸 포함 글자 수 · 빈칸 뺀 글자 수 · 나이스에 붙일 때 바이트(한글 3, 영문·숫자·빈칸 1, 줄 바꿈 2)';

// 확대 상자: [쪽 맞춤][폭 맞춤] | － 100% ＋  (pct 단추는 .pct — 배율이 바뀌면 글만 바꿈)
export function zoomBox({ fitPage, fitWidth, step, reset, value = 1 }) {
    return el('div.ed-zoom', { role: 'group', 'aria-label': '확대' },
        el('button', { type: 'button', title: '쪽 맞춤 — 한 쪽이 화면에 다 보이게', onclick: fitPage }, '쪽 맞춤'),
        el('button', { type: 'button', title: '폭 맞춤 — 쪽 너비를 화면 폭에', onclick: fitWidth }, '폭 맞춤'),
        el('span.sep'),
        el('button', { type: 'button', title: '작게 (Ctrl+마우스 휠 아래)', 'aria-label': '작게', onclick: () => step(-0.1) }, '－'),
        el('button.pct', { type: 'button', title: '100% 로', onclick: reset }, `${Math.round(value * 100)}%`),
        el('button', { type: 'button', title: '크게 (Ctrl+마우스 휠 위)', 'aria-label': '크게', onclick: () => step(0.1) }, '＋'));
}
