// ✉ 고른 파일을 쿨메신저 쪽지로 (0.6.131, 선생님 2026-12-04 "드래그해서 메신저에 갖다 두면 메시지 보내기 창이 뜨도록"):
// 받는 사람을 고르면 쿨메신저 쪽지 창에 받는 사람·제목·파일을 넣어 열어 둠 (/api/messenger/compose).
// [보내기]는 선생님이 쿨메신저에서 직접 (앱이 대신 보내지 않음).
// 창이 열려 있을 때 파일을 더 끌어 놓으면 같은 창에 더해짐. 메신저 화면의 사람 이름에 놓으면 그 사람이 미리 골라져 있음.
import { api } from './api.js';
import { el, clear, guarded, toast } from './ui.js';
import { openPopup, popupOpen } from './shell.js';
import { fileIcon } from './fileicon.js';
import { setPicked } from './picks.js';

const POPUP_ID = 'files-send';
const MAX_FILES = 20;   // 서버(desk/api/messenger.py MAX_FILES)와 같게
let current = null;     // 열린 창에 더하기 { add(files, people) }

const personKey = p => `${p.label || p.name}\n${p.dept || ''}`;

// openSendPopup(files, { people?: [{label, dept, name}] })
export function openSendPopup(files, opts = {}) {
    if (current && popupOpen(POPUP_ID)) {
        current.add(files, opts.people || []);
        return current.tab;
    }
    let list = [];
    const picked = new Map();
    const tab = openPopup({
        id: POPUP_ID, title: '✉ 쿨메신저 쪽지로 보내기', wide: false,
        onClose: () => { current = null; },
        render(pane, tabRef) {
            const chips = el('div.fs-chips');
            const who = el('div.fs-who');
            const find = el('input', { type: 'search', placeholder: '받는 사람 찾기 (이름·부서)', 'aria-label': '받는 사람 찾기' });
            const title = el('input', { type: 'text', maxlength: 80, placeholder: '쪽지 제목 (비워도 됨)', 'aria-label': '쪽지 제목' });
            const people = el('div.fs-people', el('p.small.muted', '주소록을 불러오는 중…'));
            const go = el('button.btn.primary', { type: 'button' }, '✉ 쪽지 창 열기');
            let all = [];

            const drawChips = () => clear(chips, list.length ? list.map(f => el('span.fs-chip', { title: f.path },
                fileIcon(f.ext || f.name), el('span.fs-chip-name', f.name),
                el('button.icon-btn.fs-chip-x', { type: 'button', 'aria-label': '빼기', title: '이 파일 빼기',
                    onclick: () => { list = list.filter(x => x.path !== f.path); drawChips(); drawWho(); } }, '✕')))
                : el('p.small.muted', '붙일 파일이 없습니다. 문서 창 위 아이콘이나 파일을 이 창으로 끌어 오세요.'));
            const drawWho = () => {
                clear(who, picked.size ? [...picked.values()].map(p => el('span.fs-chip.who', p.name || p.label,
                    el('button.icon-btn.fs-chip-x', { type: 'button', 'aria-label': '빼기', onclick: () => { picked.delete(personKey(p)); drawWho(); drawPeople(); } }, '✕')))
                    : el('span.small.muted', '받는 사람을 아래에서 눌러 고르세요 (여러 명 가능)'));
                go.disabled = !picked.size || !list.length;
            };
            const drawPeople = () => {
                const q = find.value.trim().toLowerCase();
                const hits = all.filter(p => !q || [p.name, p.dept, p.note].some(v => (v || '').toLowerCase().includes(q))).slice(0, 80);
                clear(people, hits.length ? hits.map(p => el(`button.fs-person${picked.has(personKey(p)) ? '.on' : ''}`, { type: 'button',
                    onclick: () => { if (picked.has(personKey(p))) picked.delete(personKey(p)); else picked.set(personKey(p), p); drawWho(); drawPeople(); } },
                    el('b', p.name), el('span.muted.small', [p.dept, p.note].filter(Boolean).join(' · '))))
                    : el('p.small.muted', all.length ? '찾는 사람이 없습니다' : '아직 주소록이 없습니다. 💬 메신저 화면에서 쿨메신저를 켠 채 [↻ 새로 읽기]를 눌러 주세요.'));
            };
            const add = (files, ps = []) => {
                const before = list.length;
                for (const f of files || []) if (f?.path && !list.some(x => x.path === f.path)) list.push(f);
                if (list.length > MAX_FILES) {
                    list = list.slice(0, MAX_FILES);
                    toast(`쪽지 하나에 파일은 ${MAX_FILES}개까지 붙일 수 있어요`, 'info');
                }
                for (const p of ps) if (p) picked.set(personKey(p), p);
                drawChips(); drawWho(); drawPeople();
                if (list.length > before && before) toast(`파일 ${list.length - before}개를 더했어요`, 'ok', 2500);
            };
            current = { add, tab: tabRef };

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
                    for (const f of list) setPicked(f, false);   // 쪽지 창에 넣은 파일은 체크를 풂
                    tabRef.close();
                } finally { go.disabled = !picked.size || !list.length; }
            }));
            clear(pane, el('div.fs-wrap',
                el('div.fs-h', '붙일 파일'), chips,
                el('div.fs-h', '받는 사람'), who, find, people, title,
                el('p.small.muted', '쿨메신저 쪽지 창에 받는 사람·제목·파일을 넣어 둡니다. 확인하고 [보내기]는 쿨메신저에서 직접 눌러 주세요.'),
                el('div.fs-acts', go)));
            add(files, opts.people || []);
            guarded(async () => {
                const r = await api.get('/api/messenger/people');
                all = r.people || [];
                if (!all.length && !r.can_read) clear(people, el('p.small.muted', '쪽지 보내기는 학교 PC(쿨메신저가 켜진 윈도우)에서 됩니다.'));
                else drawPeople();
                if (!picked.size) setTimeout(() => find.focus(), 0);
            })();
        },
    });
    return tab;
}
