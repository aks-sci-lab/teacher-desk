// 파일 종류 아이콘 (0.6.136, 선생님 2026-12-04 "한글인지 엑셀인지 아이콘으로 구별"):
// 글자 딱지 대신 종이 모양 아이콘을 프로그램 색으로 (한글 파랑 · 엑셀 초록 · 워드 남색 · PDF 빨강 · 발표 주황 · 그림 보라 · 압축 갈색).
// 상표 그림은 쓰지 않고 색과 글자 한두 개로만 구별. 커서를 대면 '한글 문서' 처럼 종류 이름이 보임.
import { el } from './ui.js';

const KINDS = [
    [/^\.(hwp|hwpx|hwt|hwtx)$/, '한글 문서', '#2b6fe0', 'ㅎ', 'hwp'],
    [/^\.(xlsx|xls|xlsm|csv|cell)$/, '엑셀 표', '#13985b', 'X', 'xls'],
    [/^\.(docx|doc|odt)$/, '워드 문서', '#3d55c4', 'W', 'doc'],
    [/^\.pdf$/, 'PDF 문서', '#e0413a', 'PDF', 'pdf'],
    [/^\.(pptx|ppt|show)$/, '발표 자료', '#e8762c', 'P', 'ppt'],
    [/^\.(png|jpe?g|gif|bmp|webp|heic|tiff?)$/, '그림', '#8a4fd6', '', 'img'],
    [/^\.(zip|7z|rar|alz|egg|tar|gz)$/, '압축 파일', '#8d6e4a', 'ZIP', 'zip'],
    [/^\.(txt|md|html?|json|xml)$/, '글 파일', '#6b7684', 'T', 'txt'],
];
const OTHER = ['파일', '#98a2b3', '', 'etc'];

export function extOf(s) {
    const t = String(s || '').toLowerCase();
    if (/^\.[a-z0-9]+$/.test(t)) return t;
    const m = t.match(/\.[a-z0-9]+$/);
    return m ? m[0] : '';
}

export function fileKind(extOrName) {
    const ext = extOf(extOrName);
    const k = KINDS.find(([re]) => re.test(ext));
    const [label, color, mark, cls] = k ? k.slice(1) : OTHER;
    return { ext, label, color, mark, cls };
}

// 그림 파일은 산과 해 모양, 나머지는 종이 + 접힌 귀퉁이 + 글자
function svgOf({ color, mark, cls }) {
    const page = `<path d="M3 1.5h12.5L21 7v17.5a1.5 1.5 0 0 1-1.5 1.5h-16A1.5 1.5 0 0 1 2 24.5v-21A1.5 1.5 0 0 1 3.5 1.5z" fill="${color}"/>`
        + `<path d="M15.5 1.5V6a1 1 0 0 0 1 1H21z" fill="#fff" fill-opacity=".45"/>`;
    let inner = '';
    if (cls === 'img') inner = '<circle cx="8" cy="12" r="2" fill="#fff"/><path d="M4.5 21l5-6 3.5 4 2.5-3 4 5z" fill="#fff"/>';
    else if (mark) {
        const size = mark.length >= 3 ? 6.4 : mark === 'ㅎ' ? 11 : 10;
        inner = `<text x="11.5" y="${mark.length >= 3 ? 19 : 20}" text-anchor="middle" font-size="${size}" font-weight="800" fill="#fff" font-family="Pretendard, 'Malgun Gothic', sans-serif">${mark}</text>`;
    } else inner = '<path d="M6 14h11M6 17.5h11M6 21h7" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>';
    return `<svg viewBox="0 0 23 27" aria-hidden="true" focusable="false">${page}${inner}</svg>`;
}

// size: 'sm'(목록) | 'lg'(미리 보기 머리)
export function fileIcon(extOrName, size = 'sm') {
    const k = fileKind(extOrName);
    const span = el(`span.fi.fi-${k.cls}.fi-${size}`, { title: k.label, role: 'img', 'aria-label': k.label });
    span.innerHTML = svgOf(k);   // 고정 문자열만 (파일 이름은 넣지 않음)
    return span;
}
