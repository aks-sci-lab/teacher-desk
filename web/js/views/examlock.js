// 🔒 시험 잠금 폴더 (2026-12-10, 개발 중 기능 — 설정 '개발 중 기능'에서 엶)
// 업무 폴더 안 '시험(잠금)' 폴더는 찾기·추천·AI·텔레그램·쪽지 첨부에서 빠지고, 이 창에서만 엶(연 기록이 남음).
// 비밀번호는 앱 안에서만 거는 잠금: 파일은 그대로라 잊어도 파일은 안전함. 동작은 desk/examlock.py.
import { api } from '../api.js';
import { el, clear, guarded, toast, modal, emptyState, whenLabel, isoDate } from '../ui.js';
import { registerView } from '../shell.js';

const STACK = 'display: grid; gap: 8px';
let box = null;   // 열린 팝업 { close, box, setFoot }

const hm = sec => { const d = new Date(sec * 1000); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
const stamp = sec => { const d = new Date(sec * 1000); return `${isoDate(d)} ${hm(sec).padStart(5, '0')}`; };
const kb = n => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

// 비밀번호 한 칸·두 칸 팝업 (정하기·바꾸기·없애기). 결과는 서버가 돌려준 새 상태
function passwordPopup(st, onDone) {
    const old = el('input', { type: 'password', autocomplete: 'current-password', placeholder: '지금 비밀번호' });
    const neu = el('input', { type: 'password', autocomplete: 'new-password', placeholder: '새 비밀번호 (4글자 이상)' });
    const again = el('input', { type: 'password', autocomplete: 'new-password', placeholder: '새 비밀번호 한 번 더' });
    const save = remove => guarded(async () => {
        if (!remove && neu.value !== again.value) { toast('새 비밀번호 두 칸이 달라요', 'error'); return; }
        const next = await api.post('/api/examlock/password', { old: old.value, new: remove ? '' : neu.value });
        m.close();
        toast(remove ? '비밀번호를 없앴어요' : '비밀번호를 정했어요. 앱을 다시 켜거나 잠그면 다시 물어요', 'ok');
        onDone(next);
    });
    const m = modal({
        title: st.has_password ? '비밀번호 바꾸기' : '비밀번호 정하기', size: 'small', backdropClose: false,
        body: el('div.modal-pad', { style: STACK }, st.has_password ? old : null, neu, again,
            el('p.small.muted', '앱 안에서만 거는 잠금이에요. 시험 파일은 그대로 두어서 비밀번호를 잊어도 파일은 안전해요(윈도우 탐색기로는 열려요). '
                + '잊었을 때는 이 PC 의 data 폴더에서 examlock.json 을 지우면 비밀번호가 없어져요.')),
        foot: [st.has_password ? el('button.btn', { type: 'button', onclick: save(true) }, '비밀번호 없애기') : null,
            el('button.btn.primary', { type: 'button', onclick: save(false) }, '저장')],
    });
    (st.has_password ? old : neu).focus();
}

function dirPopup(st, onDone) {
    const input = el('input', { type: 'text', value: st.dir, placeholder: st.default_dir, maxLength: 100 });
    const m = modal({
        title: '잠글 폴더 이름', size: 'small', backdropClose: false,
        body: el('div.modal-pad', { style: STACK }, input,
            el('p.small.muted', `업무 폴더 안에서 이 이름의 폴더(어느 깊이든)를 잠가요. '2026/시험'처럼 / 를 넣으면 그 자리 하나만. 비우면 잠금을 꺼요. 폴더를 옮기거나 만들지는 않아요.`)),
        foot: [el('button.btn.primary', { type: 'button', onclick: guarded(async () => {
            const next = await api.post('/api/examlock/dir', { dir: input.value });
            m.close();
            toast(next.removed ? `바꿨어요. 이미 읽어 둔 시험 파일 ${next.removed}개를 찾기·AI 에서 지웠어요` : '바꿨어요', 'ok');
            onDone(next);
        }) }, '저장')],
    });
    input.focus();
}

function lockedBody(st, render) {
    const pw = el('input', { type: 'password', autocomplete: 'current-password', placeholder: '비밀번호' });
    const go = guarded(async () => render(await api.post('/api/examlock/unlock', { password: pw.value })));
    pw.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    setTimeout(() => pw.focus(), 0);
    return el('div.modal-pad', { style: STACK },
        el('p', `🔒 '${st.dir}' 폴더가 잠겨 있어요. 비밀번호를 넣으면 ${st.unlock_min}분 동안 열려요.`),
        el('div.row', { style: 'gap: 8px' }, pw, el('button.btn.primary', { type: 'button', onclick: go }, '풀기')));
}

function fileRow(f, render) {
    const open = select => guarded(async () => {
        await api.post('/api/examlock/open', { path: f.path, select });
        render(await api.get('/api/examlock'));   // 기록 줄 새로
    });
    return el('tr',
        el('td', { style: 'word-break: break-all' }, f.path),
        el('td.small.muted', { style: 'white-space: nowrap' }, `${kb(f.size)} · ${whenLabel(stamp(f.mtime))}`),
        el('td', { style: 'white-space: nowrap; text-align: right' },
            el('button.btn.small', { type: 'button', onclick: open(false) }, '열기'), ' ',
            el('button.btn.small', { type: 'button', onclick: open(true) }, '폴더에서 보기')));
}

function openBody(st, render) {
    const files = st.files.length
        ? el('table.tbl', el('tbody', st.files.map(f => fileRow(f, render))))
        : emptyState(st.exists || !st.has_folder ? '잠금 폴더에 파일이 없어요' : `업무 폴더 맨 위에 '${st.dir}' 폴더를 만들고 시험 파일을 넣으세요`);
    const log = st.log.length
        ? el('ul.small', { style: 'margin: 0; padding-left: 18px; max-height: 160px; overflow: auto' },
            st.log.map(r => el('li', `${r.at.slice(5, 16)} · ${r.what}${r.path ? ` · ${r.path}` : ''}`)))
        : el('p.small.muted', '아직 기록이 없어요');
    return el('div.modal-pad', { style: STACK },
        el('p.small.muted', '이 폴더 파일은 찾기·파일 추천·AI 채팅·업무 비서·텔레그램·쪽지 첨부에 나오지 않아요. 여기서 연 것만 아래 기록에 남아요(윈도우 탐색기로 연 것은 남지 않아요).'),
        files,
        el('h3', { style: 'margin: 8px 0 0' }, '연 기록 (이 PC 에만)'), log);
}

function render(st) {
    if (!box) return;
    const body = box.box.querySelector('.modal-body');
    clear(body, st.open ? openBody(st, render) : lockedBody(st, render));
    box.setFoot(
        el('span.small.muted', { style: 'margin-right: auto' },
            !st.dir ? '잠금이 꺼져 있어요' : st.has_password ? (st.open ? `${hm(st.until)}까지 열림` : '잠김') : '비밀번호 없음 (선택)'),
        st.open ? el('button.btn', { type: 'button', onclick: () => dirPopup(st, render) }, `폴더: ${st.dir || '(끔)'}`) : null,
        st.open || !st.has_password ? el('button.btn', { type: 'button', onclick: () => passwordPopup(st, render) },
            st.has_password ? '비밀번호 바꾸기' : '비밀번호 정하기') : null,
        st.has_password && st.open ? el('button.btn.primary', { type: 'button', onclick: guarded(async () => {
            render(await api.post('/api/examlock/lock', {}));
            toast('잠갔어요', 'ok');
        }) }, '지금 잠그기') : null);
}

export function openExamLock() {
    guarded(async () => {
        const st = await api.get('/api/examlock');
        box?.close();
        box = modal({ title: '🔒 시험 잠금 폴더', wide: true, body: el('div'), onClose: () => { box = null; } });
        render(st);
    })();
}


registerView({ id: 'examlock', icon: '🔒', label: '시험 잠금 폴더', dev: true, popup: true, renderSide() {}, open: openExamLock });
