// ☁ 여러 PC 이어 쓰기 (0.5.96): 선생님 본인 구글 드라이브의 숨은 앱 폴더에 암호화해 올리고 받기
// 설정 › 여러 PC 이어 쓰기 창과 설정 도우미(선택 단계)가 함께 씀. 동작은 서버(desk/cloudsync.py·cloudlogin.py)가 하고 화면은 상태·단추만.
import { api } from '../api.js';
import { el, clear, toast, guarded, askConfirm } from '../ui.js';
import { on } from '../shell.js';
import { store, loadState } from '../store.js';
import { item, autoFields, textAuto } from './setfields.js';

const MODE = {
    off: '꺼짐', starting: '확인 중…', ok: '이어 쓰는 중', readonly: '읽기 전용 (다른 PC 사용 중)',
    conflict: '고르기 필요', error: '연결 문제 (이 PC 에서 계속 씀)',
};

// 아래 상태 막대·설정 목록에 보일 한 줄
export function cloudLine(c) {
    if (!c || !c.enabled) return '';
    if (c.mode === 'ok') return `☁ 이어 쓰는 중${c.last_up ? ` · 올림 ${c.last_up.slice(5)}` : ''}`;
    if (c.mode === 'readonly') return `☁ 읽기 전용 — ${c.holder?.pc_name || '다른 PC'} 사용 중`;
    if (c.mode === 'conflict') return '☁ 고르기 필요';
    return `☁ ${MODE[c.mode] || c.mode}`;
}

// 개발자 모드: 받은 JSON 파일(또는 붙여 넣은 두 값)을 서버에 보내 저장 → 바로 로그인 창 열기
async function saveClientAndLogin(payload) {
    await api.post('/api/cloud', { action: 'client', ...payload });
    await loadState();
    await login();
}

function clientDrop() {
    const msg = el('p.small.muted', 'client_secret_….json 파일을 이 칸에 끌어다 놓거나 [파일 고르기]를 누르세요.');
    const take = guarded(async file => {
        if (!file) return;
        if (file.size > 20000) throw new Error('이 파일은 구글 클라이언트 JSON 이 아닌 것 같습니다 (너무 큼)');
        await saveClientAndLogin({ json: await file.text() });
        clear(msg, '✅ 클라이언트를 넣었습니다. 로그인 창이 열렸습니다.');
    });
    const input = el('input', { type: 'file', accept: '.json,application/json', style: 'display:none',
        onchange: e => { take(e.target.files[0]); e.target.value = ''; } });
    const zone = el('div.cloud-drop', {
        ondragover: e => { e.preventDefault(); zone.classList.add('over'); },
        ondragleave: () => zone.classList.remove('over'),
        ondrop: e => { e.preventDefault(); zone.classList.remove('over'); take(e.dataTransfer.files[0]); },
    }, el('b', '📄 JSON 파일 넣기'), msg,
        el('button.btn.small.primary', { type: 'button', onclick: () => input.click() }, '파일 고르기'), input);
    const id = el('input', { type: 'text', autocomplete: 'off', placeholder: '…apps.googleusercontent.com', style: 'flex: 1' });
    const sec = el('input', { type: 'password', autocomplete: 'off', placeholder: '클라이언트 보안 비밀번호', style: 'flex: 1' });
    const typed = el('details.small', el('summary', '파일이 없으면: 두 값을 직접 붙여 넣기'),
        el('div.row', id), el('div.row', sec,
            el('button.btn.small', { type: 'button', onclick: guarded(async () => {
                await saveClientAndLogin({ client_id: id.value, client_secret: sec.value });
                id.value = ''; sec.value = '';
            }) }, '저장하고 로그인')));
    return el('div', zone, typed);
}

function statusBox() {
    const box = el('div.cloud-status');
    const act = (action, extra = {}, done) => guarded(async ev => {
        ev?.target && (ev.target.disabled = true);
        try {
            const r = await api.post('/api/cloud', { action, ...extra });
            await loadState();
            draw(r);
            done?.(r);
        } finally {
            if (ev?.target) ev.target.disabled = false;
        }
    });
    const draw = c => {
        box.dataset.sig = sigOf(c);
        box.hidden = !c.logged_in;
        clear(box,
            el('p', '상태: ', el('b', { className: `cloud-mode ${c.mode}` }, MODE[c.mode] || c.mode),
                c.message && c.mode !== 'off' ? el('span.small', ` — ${c.message}`) : null),
            el('p.small.muted', [`이 PC 이름: ${c.pc_name}`, c.last_up && `마지막 올림 ${c.last_up}`, c.last_down && `마지막 받음 ${c.last_down}`,
                c.remote_at && `드라이브 최신: ${c.remote_pc || ''} ${c.remote_at}`].filter(Boolean).join(' · ')),
            c.mode === 'conflict' && el('div.cloud-choice',
                el('p', '이 PC 에도, 드라이브에도 서로 다른 변경이 있습니다. 어느 쪽을 쓸까요? 고르지 않은 쪽도 이 PC 의 data\\cloud-backups 폴더에 남습니다.'),
                el('div.row',
                    el('button.btn.primary', { type: 'button', onclick: async (e) => (await askConfirm('드라이브 자료로 이 PC 자료를 바꿀까요? (지금 이 PC 자료는 보관해 둡니다)', { title: '드라이브 자료로 바꾸기', ok: '바꾸기', danger: true })) && act('resolve', { choice: 'drive' }, () => location.reload())(e) }, '드라이브 자료 쓰기'),
                    el('button.btn', { type: 'button', onclick: async (e) => (await askConfirm('이 PC 자료를 드라이브에 올릴까요? (지금 드라이브 자료는 이 PC 에 보관해 둡니다)', { title: '이 PC 자료 올리기', ok: '올리기' })) && act('resolve', { choice: 'local' })(e) }, '이 PC 자료 쓰기'))),
            c.mode === 'readonly' && el('div.cloud-choice',
                el('p', `${c.holder?.pc_name || '다른 PC'} 에서 쓰는 중입니다 (마지막 사용 ${c.holder?.active_at || '-'}). 이 PC 는 보기만 하고 저장·수집·텔레그램은 쉽니다.`),
                el('button.btn.primary', { type: 'button', onclick: async (e) => (await askConfirm('이 PC 에서 쓰기로 가져올까요? 다른 PC 는 곧 읽기 전용이 되고, 그 PC 에서 아직 올리지 않은 변경은 반영되지 않을 수 있습니다.', { title: '이 PC 에서 쓰기', ok: '가져오기' })) && act('takeover', {}, () => location.reload())(e) }, '이 PC 에서 쓰기 (강제로 가져오기)')),
            el('div.row',
                c.mode === 'ok' && el('button.btn.small', { type: 'button', onclick: act('sync', {}, () => toast('드라이브에 올렸습니다')) }, '지금 올리기'),
                (c.mode === 'error' || c.mode === 'off') && c.enabled && el('button.btn.small', { type: 'button', onclick: act('sync') }, '다시 연결')));
    };
    box.redraw = draw;
    draw(store.state?.cloud || { mode: 'off', pc_name: '' });
    return box;
}

// 상태 글에서 화면을 다시 그릴지 판단하는 값
const sigOf = c => JSON.stringify([c.mode, c.message, c.last_up, c.last_down, c.holder, c.dirty, c.client, c.logged_in, c.key_set, c.need_key, c.relogin, c.enabled]);

// 로그인·연결이 끝나면 이 화면이 저절로 바뀌게 2초마다 읽음 (한 번에 하나만, 3분까지, 창을 닫으면 멈춤)
let waiting = 0;
function watch() {
    clearInterval(waiting);
    const until = Date.now() + 180000;
    const me = waiting = setInterval(async () => {
        const c = (await loadState().catch(() => null))?.cloud;
        const settled = c?.logged_in && !c.relogin && (c.need_key || c.mode !== 'off');
        if (Date.now() > until || !document.querySelector('.cloud-box') || settled) clearInterval(me);
    }, 2000);
}
const login = guarded(async () => {
    const r = await api.post('/api/cloud', { action: 'login' });
    window.open(r.url, '_blank', 'noopener');
    toast('새 창에서 구글 계정을 고르고 [허용]을 누르세요.', 'info', 9000);
    watch();
});

// 구글 로그인 (2026-12-28 선생님 "최대한 간단하게"): 단추 하나. 로그인하면 서버(desk/cloudlogin.py)가 복구 키를 맞추고 켬
function loginBox() {
    const box = el('div');
    const key = el('input', { type: 'password', autocomplete: 'off', placeholder: 'XXXXX-XXXXX-XXXXX-XXXXX-XXXXX', style: 'flex: 1' });
    const post = (body, done) => guarded(async () => {
        const r = await api.post('/api/cloud', body());
        draw(r);
        await loadState();   // 상태 칸까지 다시 그림
        done?.();
    });
    const saveKey = post(() => ({ action: 'key', passphrase: key.value }), () => { key.value = ''; toast('이제 저절로 이어 씁니다', 'info'); watch(); });
    key.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) saveKey(); });
    const button = text => el('button.btn.primary', { type: 'button', disabled: !store.state?.cloud?.client, onclick: login }, text);
    const draw = c => {
        if (!c.logged_in) {
            return clear(box, el('div.row', button('구글로 로그인')),
                el('p.small.muted', c.client
                    ? '로그인하면 바로 이어 쓰기가 켜집니다. 기록은 이 PC 에서 잠근 뒤 선생님 드라이브의 숨은 폴더에만 올라가고, 드라이브의 다른 파일은 보지도 바꾸지도 않습니다.'
                    : '이 판에는 구글 로그인 정보가 들어 있지 않습니다. 업무 데스크를 새 버전으로 업데이트하면 쓸 수 있습니다.'));
        }
        if (c.need_key) {
            return clear(box, el('p', '구글 로그인됨. 예전에 적어 둔 복구 키를 한 번만 넣어 주세요.'),
                el('div.row', key, el('button.btn.primary', { type: 'button', onclick: saveKey }, '이어 쓰기')));
        }
        clear(box, el('div.row',
            c.relogin && button('구글로 다시 로그인'),
            !c.relogin && !c.enabled && el('button.btn.primary', { type: 'button', onclick: post(() => ({ action: 'setup' }), watch) }, '이어 쓰기 켜기'),
            c.enabled && el('button.btn.small', { type: 'button', onclick: post(() => ({ action: 'pause' })) }, '잠시 끄기'),
            el('button.btn.small', { type: 'button', onclick: guarded(async () => {
                if (!(await askConfirm('구글 로그아웃할까요? 이 PC 의 드라이브 이어 쓰기가 꺼집니다. 드라이브에 올린 자료는 남습니다.', { title: '구글 로그아웃', ok: '로그아웃', danger: true }))) return;
                const r = await api.post('/api/cloud', { action: 'logout' });
                await loadState();
                draw(r);
            }) }, '로그아웃')));
    };
    box.redraw = draw;
    draw(store.state?.cloud || {});
    return box;
}

// 드라이브 백업 (0.5.97): 날짜별 목록 → [이 날짜로 되살리기]
function backupBox() {
    const list = el('div');
    const kb = n => (n > 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
    const show = guarded(async () => {
        clear(list, el('p.small.muted', '드라이브에서 백업 목록을 읽는 중…'));
        const r = await api.post('/api/cloud', { action: 'backups' });
        const rows = r.backups || [];
        clear(list, rows.length
            ? el('ul.cloud-backups', rows.map(b => el('li',
                el('b', b.date), b.kind === 'restore' ? el('span.small.muted', ' (되살리기 직전 모습)') : null,
                el('span.small.muted', ` · ${kb(b.size)}`),
                r.mode === 'ok' && el('button.btn.small', { type: 'button', onclick: guarded(async ev => {
                    if (!(await askConfirm(`${b.date} 백업으로 되살릴까요?\n\n지금 자료는 이 PC(data\\cloud-backups)와 드라이브("되살리기 직전 모습")에 남겨 두고, 되살린 자료를 드라이브에 새 판으로 올립니다. 다른 PC 는 다음에 켤 때 이 자료를 받습니다.`, { title: '백업으로 되살리기', ok: '되살리기', danger: true }))) return;
                    ev.target.disabled = true;
                    try {
                        await api.post('/api/cloud', { action: 'restore', name: b.name });
                        toast(`${b.date} 백업으로 되살렸습니다. 화면을 새로 고칩니다.`, 'info', 4000);
                        setTimeout(() => location.reload(), 1200);
                    } finally {
                        ev.target.disabled = false;
                    }
                }) }, '이 날짜로 되살리기'))))
            : el('p.small.muted', '아직 백업이 없습니다. [지금 백업]을 누르면 만듭니다.'),
            r.mode !== 'ok' && rows.length ? el('p.small', '되살리기는 이 PC 에서 이어 쓰는 중일 때만 됩니다.') : null);
    });
    return el('div',
        el('p.small', '드라이브에 날짜별 백업이 저절로 남습니다: 최근 14일은 날마다(그날 마지막 모습), 그보다 오래된 것은 달마다 하나씩 12달. 백업도 잠가서 올립니다.'),
        el('div.row',
            el('button.btn.small', { type: 'button', onclick: show }, '백업 목록 보기'),
            el('button.btn.small', { type: 'button', onclick: guarded(async ev => {
                ev.target.disabled = true;
                try {
                    await api.post('/api/cloud', { action: 'backup' });
                    toast('오늘 날짜로 백업했습니다', 'info');
                    await show();
                } finally {
                    ev.target.disabled = false;
                }
            }) }, '지금 백업')),
        list);
}

// 설정 창과 도우미가 쓰는 묶음 (짧게: 도우미는 compact). 로그인 전에는 단추 하나만, 상태·백업은 로그인한 뒤에 보임
export function cloudBox({ compact = false } = {}) {
    const c = store.state?.cloud || {};
    const status = statusBox();
    const loginPart = loginBox();
    const backup = !compact && item('백업 되살리기 날짜별 복원', el('h4', '백업·되살리기'), backupBox());
    const showBackup = c2 => { if (backup) backup.hidden = !(c2.logged_in && c2.key_set); };
    showBackup(c);
    const wrap = el('div.cloud-box',
        item('구글 로그인 로그아웃 드라이브 여러 PC 이어 쓰기 동기화 복구 키 상태',
            el('p.small', '학교·집처럼 여러 PC 에서 같은 기록을 이어 쓰고 백업도 합니다. 한 번에 한 PC 에서만 쓰고, 다른 PC 는 그동안 보기만 됩니다.'),
            !c.crypto && el('p.set-bad.small', '이 PC 에는 암호화 도구가 없어 쓸 수 없습니다 (윈도우용 ZIP 설치본에서 쓰세요).'),
            status, loginPart),
        backup,
        !compact && el('details.set-adv', el('summary', '더 보기'), el('div',
            autoFields(['gdrive_pc_name', () => textAuto('gdrive_pc_name', '이 PC 이름', '비우면 컴퓨터 이름', v => `직접 정하신 이름: ${v}`, { placeholder: '예: 학교 교무실 PC' })]),
            store.settings.dev_mode && el('div', el('b.small', '개발자용: 다른 구글 로그인 앱 쓰기'), clientDrop()))));
    wrap.refresh = c2 => { status.redraw(c2); loginPart.redraw(c2); showBackup(c2); };
    return wrap;
}

// 상태가 바뀌면 열린 드라이브 칸의 상태만 다시 그림 (입력 중인 칸은 그대로)
on('state', s => {
    for (const w of document.querySelectorAll('.cloud-box')) {
        const st = w.querySelector('.cloud-status');
        const c = s.cloud || {};
        if (st && st.dataset.sig !== sigOf(c)) w.refresh(c);
    }
});
