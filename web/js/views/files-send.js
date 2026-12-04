// 📂 폴더 팝업 도우미 (0.6.126, 선생님 2026-12-04 "팝업 형태로 열어서 전체 화면, 화면 분할, 화면 이동, 화면 크기 조절 …
// 아이콘을 누르면 메시지로 첨부, Ctrl+클릭으로 여러 개 선택"):
// - winControls: 팝업 머리에 [◧ 왼쪽 반][◨ 오른쪽 반][⛶ 전체 화면][❐ 보통]. 반쪽일 때는 뒤 화면이 어둡지 않고 눌러짐(화면 분할).
//   옮기기는 머리를 끌어서(ui.makeDraggable), 크기는 오른쪽 아래 모서리를 끌어서.
// - openSendPopup: 고른 파일을 쿨메신저 쪽지 창에 붙여 열어 둠 (/api/messenger/compose, [보내기]는 선생님이 쿨메신저에서)
import { api } from '../api.js';
import { el, clear, guarded, toast } from '../ui.js';
import { openPopup } from '../shell.js';
import { fileIcon } from '../fileicon.js';

const WIN_KEY = 'desk.files.win';
// 창 모양 단추 그림 (글꼴에 없는 기호 대신 작은 SVG)
const R = '<rect x="1.5" y="2.5" width="15" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/>';
const SVG = {
    left: `${R}<rect x="2.5" y="3.5" width="6.5" height="11" rx="1" fill="currentColor"/>`,
    right: `${R}<rect x="9" y="3.5" width="6.5" height="11" rx="1" fill="currentColor"/>`,
    max: '<path d="M2 6V2.5h3.5M12.5 2.5H16V6M16 12v3.5h-3.5M5.5 15.5H2V12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    normal: '<rect x="2" y="5" width="10.5" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5.5 5V3h10v9.5h-3" fill="none" stroke="currentColor" stroke-width="1.5"/>',
};
const MODES = [['left', '화면 분할: 왼쪽 반 (오른쪽에 요약이 보이게)'], ['right', '화면 분할: 오른쪽 반 (왼쪽에 요약이 보이게)'],
    ['max', '전체 화면'], ['normal', '보통 크기 (머리를 끌어 옮기고, 오른쪽 아래 모서리로 크기 조절)']];
export const isSplit = mode => mode === 'left' || mode === 'right';

export function winControls(box, { onChange } = {}) {
    let mode = 'normal';
    try { mode = localStorage.getItem(WIN_KEY) || 'normal'; } catch (e) { /* 보통 */ }
    if (!MODES.some(([m]) => m === mode)) mode = 'normal';
    const btns = MODES.map(([m, title]) => {
        const b = el('button.icon-btn.fx-winbtn', { type: 'button', title, 'aria-label': title, onclick: () => set(m) });
        b.innerHTML = `<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">${SVG[m]}</svg>`;   // 고정 그림만
        return b;
    });
    const set = m => {
        mode = m;
        try { localStorage.setItem(WIN_KEY, m); } catch (e) { /* 무시 */ }
        for (const [k] of MODES) box.classList.toggle(`fx-win-${k}`, k === m);
        btns.forEach((b, i) => b.classList.toggle('on', MODES[i][0] === m));
        box.style.transform = '';   // 끌어 옮긴 자리는 풀고
        if (m !== 'normal') { box.style.width = ''; box.style.height = ''; }
        box.parentElement?.classList.toggle('fx-back-free', isSplit(m));
        // 화면 분할이면 첫 화면을 남은 반쪽으로 밀어 요약 카드가 가려지지 않게
        document.body.classList.toggle('fx-split-left', m === 'left');
        document.body.classList.toggle('fx-split-right', m === 'right');
        onChange?.(m);
    };
    box.querySelector('.modal-actions')?.prepend(el('div.fx-winbtns', btns));
    set(mode);
    const release = () => document.body.classList.remove('fx-split-left', 'fx-split-right');
    return { mode: () => mode, set, release };
}

// 쪽지 받는 사람 고르기 → 쿨메신저 쪽지 창에 파일까지 붙여 열기
export function openSendPopup(files) {
    let list = [...files];
    return openPopup({
        id: 'files-send', title: '✉ 쿨메신저 쪽지에 첨부', wide: false, refresh: true,
        render(pane, tab) {
            const chips = el('div.fs-chips');
            const drawChips = () => clear(chips, list.length ? list.map(f => el('span.fs-chip', { title: f.path },
                fileIcon(f.ext || f.name), el('span.fs-chip-name', f.name),
                el('button.icon-btn.fs-chip-x', { type: 'button', 'aria-label': '빼기', title: '이 파일 빼기',
                    onclick: () => { list = list.filter(x => x.path !== f.path); drawChips(); } }, '✕')))
                : el('p.small.muted', '붙일 파일이 없습니다. 팝업을 닫고 다시 골라 주세요.'));
            drawChips();
            const picked = new Map();
            const find = el('input', { type: 'search', placeholder: '받는 사람 찾기 (이름·부서)', 'aria-label': '받는 사람 찾기' });
            const title = el('input', { type: 'text', maxlength: 80, placeholder: '쪽지 제목 (비워도 됨)', 'aria-label': '쪽지 제목' });
            const who = el('div.fs-who');
            const people = el('div.fs-people', el('p.small.muted', '주소록을 불러오는 중…'));
            const go = el('button.btn.primary', { type: 'button' }, '✉ 쪽지 창 열기');
            let all = [];
            const key = p => `${p.label}\n${p.dept}`;
            const drawWho = () => {
                clear(who, picked.size ? [...picked.values()].map(p => el('span.fs-chip.who', p.name,
                    el('button.icon-btn.fs-chip-x', { type: 'button', 'aria-label': '빼기', onclick: () => { picked.delete(key(p)); drawWho(); drawPeople(); } }, '✕')))
                    : el('span.small.muted', '받는 사람을 아래에서 눌러 고르세요 (여러 명 가능)'));
                go.disabled = !picked.size || !list.length;
            };
            const drawPeople = () => {
                const q = find.value.trim().toLowerCase();
                const hits = all.filter(p => !q || [p.name, p.dept, p.note].some(v => (v || '').toLowerCase().includes(q))).slice(0, 80);
                clear(people, hits.length ? hits.map(p => el(`button.fs-person${picked.has(key(p)) ? '.on' : ''}`, { type: 'button',
                    onclick: () => { if (picked.has(key(p))) picked.delete(key(p)); else picked.set(key(p), p); drawWho(); drawPeople(); } },
                    el('b', p.name), el('span.muted.small', [p.dept, p.note].filter(Boolean).join(' · '))))
                    : el('p.small.muted', all.length ? '찾는 사람이 없습니다' : '아직 주소록이 없습니다. 메신저 화면에서 쿨메신저를 켠 채 [↻ 새로 읽기]를 눌러 주세요.'));
            };
            find.addEventListener('input', e => { e.stopPropagation(); drawPeople(); });
            go.addEventListener('click', guarded(async () => {
                go.disabled = true;
                try {
                    const r = await api.post('/api/messenger/compose', {
                        people: [...picked.values()].map(p => ({ label: p.label, dept: p.dept })),
                        files: list.map(f => f.path), title: title.value.trim(),
                    });
                    toast(r.text, 'info', 6000);
                    for (const n of r.notes || []) toast(n, 'info', 7000);
                    tab.close();
                } finally { go.disabled = !picked.size || !list.length; }
            }));
            clear(pane, el('div.fs-wrap',
                el('div.fs-h', `붙일 파일`), chips,
                el('div.fs-h', '받는 사람'), who, find, people, title,
                el('p.small.muted', '쿨메신저 쪽지 창에 받는 사람·제목·파일을 넣어 둡니다. 확인하고 [보내기]는 쿨메신저에서 직접 눌러 주세요.'),
                el('div.fs-acts', go)));
            drawWho();
            guarded(async () => {
                const r = await api.get('/api/messenger/people');
                all = r.people || [];
                if (!all.length && !r.can_read) clear(people, el('p.small.muted', '쪽지 보내기는 학교 PC(쿨메신저가 켜진 윈도우)에서 됩니다.'));
                else drawPeople();
                setTimeout(() => find.focus(), 0);
            })();
        },
    });
}
