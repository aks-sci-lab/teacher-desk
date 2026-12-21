// 한글·엑셀 편집기 왼쪽 막대 틀 하나 (D2 2026-12-14, 선생님 12-12 'A 작은 단추, 탭 없이 모두 펼침').
// 두 편집기가 같은 차례·같은 모양으로 막대를 짬: 파일 머리(+ 접기 «) → 서식 도구 상자(빠른 줄: 저장·되돌리기·다시 실행·찾기 + 서식 줄)
// → 묶음들(이름 + 대표 단축키, 작은 단추 줄) → 파일 묶음 → 단축키 목록 → 접혔을 때만 보이는 펴기(»).
// 무엇을 하는지(단추·쓸 수 있나·켜졌나)는 각 편집기 파일(hwpbar.js·xlsxtools.js)이 정함. 모양은 web/css/editor.css.
import { el } from '../ui.js';
import { icon } from '../icons.js';

const FOLD_KEY = 'desk.editor.fold';
export const barFolded = () => { try { return localStorage.getItem(FOLD_KEY) === 'on'; } catch { return false; } };

// 단추 그림: 앱 아이콘 한 벌(icons.js) 이름이면 선 그림, 아니면 글자·요소 그대로(가… ★ <b>가</b> 같은 것)
export const picOf = ico => {
    const svg = typeof ico === 'string' && icon(ico);
    return svg ? el('span.hwp-ico', svg) : el('span.hwp-ico.txt', ico);
};

// 단추 모양: big = 그림 아래 이름(빠른 줄) · sm = 작은 단추(그림만, 이름·단축키는 풍선) · named = 작은 그림 + 짧은 이름(처음 보는 새 기능, UI 규칙 8)
// · q = 서식 줄 단추 · mini = 테두리 있는 작은 글 단추(－ ＋ .0+)
const KIND = { big: '', sm: '.sm', named: '.sm.named', q: '.hwp-q', mini: '.hwp-mini' };
export function barBtn(ico, label, keys, onclick, { tip, kind = 'sm', cls = '' } = {}) {
    const b = el(`button.hwp-tool${KIND[kind] ?? '.sm'}${cls}`, { type: 'button', 'aria-label': label, onclick },
        picOf(ico), kind === 'big' || kind === 'named' ? el('small', label) : null);
    b.dataset.tip = keys ? `${tip || label} (${keys})` : (tip || label);
    b.title = b.dataset.tip;
    return b;
}

// 작은 단추 줄 (막대 너비에 맞춰 한 줄에 6개씩 감김, 위쪽 막대에서는 두 줄짜리 칸)
export const row = (...kids) => el('div.hwp-tools.sm', ...kids.filter(Boolean));

// 묶음: 이름(+ 대표 단축키) + 내용. 돌려준 요소의 .head 로 이름 줄을 꾸밈(표 칸 안이면 주황 .ctx)
export function group(name, keys, ...kids) {
    const head = el('h4', el('span', name), keys ? el('kbd', keys) : null);
    const sec = el('section.hwp-grp', head, el('div.hwp-grp-body', ...kids.filter(Boolean)));
    sec.head = head;
    return sec;
}

// 파일 머리: 파일 그림 + 이름·어디 파일·저장 상태 + 막대 접기(«, 두 편집기 같은 자리)
export function fileHead(icoEl, textKids, onFold, attrs = {}) {
    return el('div.hwp-file', attrs, icoEl, el('div.hwp-file-text', ...textKids.filter(Boolean)),
        el('button.hwp-fold', { type: 'button', title: '편집 막대 접기 (문서를 넓게)', 'aria-label': '편집 막대 접기', onclick: onFold }, picOf('chev-left')));
}

// 서식 도구 상자: 빠른 줄(그림 아래 이름 4개 — 저장·되돌리기·다시 실행·찾기) + 서식 줄들
export const quickBox = (quick, ...rows) => el('div.hwp-quick', { role: 'toolbar', 'aria-label': '서식 도구 상자' },
    el('div.hwp-qrow.hwp-qmain', ...quick), ...rows.filter(Boolean));

// 단축키 목록: groups = [[묶음 이름, [[글쇠, 하는 일], …]], …]
export const keysList = (title, groups) => el('details.hwp-keys', el('summary', title),
    ...groups.map(([g, rows]) => el('div', g ? el('b', g) : null,
        el('dl', ...rows.flatMap(([k, d]) => [el('dt', el('kbd', k)), el('dd', d)])))));

// 막대 접기·펴기: wrap 에 .fold 를 붙이면 막대는 가는 띠(») 하나만 남음. 두 편집기가 같은 기억을 씀
export function setFold(wrap, on) {
    wrap?.classList.toggle('fold', !!on);
    try { localStorage.setItem(FOLD_KEY, on ? 'on' : 'off'); } catch { /* 기억 못 해도 됨 */ }
}

// 막대 자리: 'left'(문서 왼쪽, 기본 — 선생님 "왼쪽 배치가 더 나은 것 같다") | 'top'(문서 위, 한글 리본처럼) | 'right'.
// 12-21 선생님 "화면이 이원화되어있어": 엑셀 편집기도 같은 자리·같은 기억(바꾸면 두 편집기 모두 다음에 열 때 그 자리)
export const BAR_KEY = 'desk.hwp.bar';
export const PLACES = [['left', '왼쪽'], ['top', '위'], ['right', '오른쪽']];
export const barPlace = () => { try { const v = localStorage.getItem(BAR_KEY); return v === 'top' || v === 'right' ? v : 'left'; } catch { return 'left'; } };

// 파일 묶음 끝 '막대 자리 [왼쪽|위|오른쪽]' 줄 — 누르면 ed.place(v)
export const placeLine = ed => el('div.hwp-line', el('span.muted', '막대 자리'),
    el('div.hwp-seg', { role: 'group', 'aria-label': '막대 자리' }, ...PLACES.map(([v, n]) =>
        el('button', { type: 'button', dataset: { place: v }, title: `편집 막대를 문서 ${n}에`, onclick: () => ed.place(v) }, n))));

// 막대 자리 바꾸기: wrap 칸 이름(.left·.top·.right)·고른 단추 표시·기억, 오른쪽 새로 시작 칸(hwpstart.js)도 다시 맞춤.
// 사람이 바꾸면(quiet 아님) 열려 있는 다른 한글·엑셀 탭도 같이 — 탭을 넘길 때 막대가 왔다 갔다 하지 않게
const live = new Set();
export function setPlace(ed, v, quiet) {
    live.add(ed);
    if (!quiet) try { localStorage.setItem(BAR_KEY, v); } catch { /* 기억 못 해도 됨 */ }
    for (const e of quiet ? [ed] : [...live]) {
        if (e !== ed && !e.wrap?.isConnected) { live.delete(e); continue; }   // 닫힌 탭
        for (const [p] of PLACES) e.wrap.classList.toggle(p, p === v);
        for (const b of e.panel.querySelectorAll('.hwp-seg button[data-place]')) b.classList.toggle('on', b.dataset.place === v);
        e.shelf?.layout();
    }
}

// 막대 전체: 접혔을 때만 보이는 펴기(») 단추를 맨 끝에 붙임
export function panel(cls, onUnfold, ...parts) {
    return el(`aside.hwp-panel${cls}`, ...parts.filter(Boolean),
        el('button.hwp-unfold', { type: 'button', title: '편집 막대 펴기', 'aria-label': '편집 막대 펴기', onclick: onUnfold }, picOf('chev-right')));
}
