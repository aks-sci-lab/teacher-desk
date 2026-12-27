// 설정 칸 부품 (0.5.79): ⚙ 설정 화면과 첫 실행 설정 도우미가 함께 씀
// - 칸을 고치고 다른 곳을 누르면(또는 Enter) 그 칸만 바로 저장 (autoSave)
// - 잘못된 값은 칸 바로 아래에 빨간 글로 안내, 저장 상태는 화면 위 '저장됨 ✓' 로 표시
// - 비밀값(텔레그램 토큰·나이스 인증키)은 화면에 다시 보여 주지 않음: '설정됨'만, 바꿀 때 입력 후 [저장]
import { api } from '../api.js';
import { el, clear, toast, guarded, askConfirm } from '../ui.js';
import { store, loadState, saveSettings } from '../store.js';
import { checkValue, tidyValue } from '../setup-rules.js';
import { AUTO, kept } from '../setauto.js';
import { on } from '../bus.js';

// 검색·설명이 붙는 한 칸 묶음. search 에는 이름·설명 글자를 넣어 검색 칸으로 찾게 함
export function item(search, ...children) {
    return el('div.set-item', { dataset: { search: String(search || '').toLowerCase() } }, children, el('p.set-err', { role: 'alert' }));
}

export function textField(key, label, hint, attrs = {}) {
    const input = el('input', { type: 'text', value: store.settings[key] ?? '', ...attrs });
    input.dataset.key = key;
    return item(`${label} ${hint || ''}`, el('label.field', el('span', label), input, hint && el('span.hint', hint)));
}

// 경로 칸 + 찾아보기 (윈도우 찾아보기 창으로 고르면 칸에 채워지고 바로 저장)
export function pathField(key, label, hint, purpose, placeholder = '', extra = null) {
    const input = el('input', { type: 'text', value: store.settings[key] ?? '', placeholder, style: 'flex: 1' });
    input.dataset.key = key;
    const browse = el('button.btn.small', { type: 'button', onclick: guarded(async () => {
        browse.disabled = true;
        toast('찾아보기 창을 열었습니다. 작업 표시줄에서 창을 확인하세요.');
        try {
            const r = await api.post('/api/pick', { purpose });
            if (r.path) {
                input.value = r.path;
                input.dispatchEvent(new Event('change', { bubbles: true }));
            }
        } finally {
            browse.disabled = false;
        }
    }) }, '찾아보기');
    return item(`${label} ${hint || ''}`, el('div.field', el('span', label), el('div.row', input, browse), hint && el('span.hint', hint)), extra);
}

// 켬/끔 칸
export function checkField(key, label, hint) {
    const input = el('input', { type: 'checkbox', checked: !!store.settings[key] });
    input.dataset.key = key;
    const [head, rest] = splitHint(hint);
    return item(`${label} ${hint || ''}`, el('div.check-wrap', el('label.check', input, el('span', label), head && el('span.hint', head)),
        rest && el('details.hint-more', el('summary', '자세히'), el('span.hint', rest))));
}

// 긴 설명은 첫 문장만 보이고 나머지는 [자세히] 안에 (설정 화면이 글로 빽빽하지 않게, 0.6.20)
export function splitHint(hint) {
    if (!hint || hint.length <= 90) return [hint, null];
    const m = hint.match(/^(.{20,120}?(?:니다|세요|요)[.)]?\s)/);
    if (!m) return [hint, null];
    const rest = hint.slice(m[1].length).trim();
    return rest ? [m[1].trim(), rest] : [hint, null];
}

export function selectField(key, label, options, hint, fallback) {
    const cur = store.settings[key] ?? fallback;
    const sel = el('select', { dataset: { key } }, options.map(([v, l]) => el('option', { value: v, selected: cur === v }, l)));
    return item(`${label} ${hint || ''} ${options.map(o => o[1]).join(' ')}`, el('label.field', el('span', label), sel, hint && el('span.hint', hint)));
}

// ---- 설정 작은 창의 한 줄 (2026-12-25 네 칸): 왼쪽 이름(+짧은 덧말), 오른쪽에 고르는 것 하나. 긴 설명은 [자세히] 안에
export function line(label, sub, ...controls) {
    return item(`${label} ${sub || ''}`, el('div.set-line', el('span.set-lt', label, sub && el('small', sub)), el('span.set-lc', controls)));
}
// 스위치 하나: 진짜 체크 칸이라 키보드(스페이스)·읽어 주는 프로그램에서도 켜고 끔
export const switchBox = (attrs = {}) => el('input.set-sw', { type: 'checkbox', role: 'switch', ...attrs });

export function switchLine(key, label, sub = '', more = '') {
    const input = switchBox({ checked: !!store.settings[key], 'aria-label': label, dataset: { key, name: label } });
    const wrap = item(`${label} ${sub} ${more}`, el('label.set-line', el('span.set-lt', label, sub && el('small', sub)), input));
    if (more) wrap.querySelector('.set-line').after(el('details.set-why', el('summary', '자세히'), el('p', more)));
    return wrap;
}

export function textLine(key, label, sub = '', attrs = {}) {
    return line(label, sub, el('input', { type: 'text', value: store.settings[key] ?? '', 'aria-label': label, dataset: { key, name: label }, ...attrs }));
}

// 고르는 칸: 지금 값이 목록에 없으면 그 값도 보여 줌(말없이 바뀌지 않게)
export function pick(key, label, options, fallback = '') {
    const cur = String(store.settings[key] ?? fallback);
    const list = options.some(([v]) => v === cur) ? options : [...options, [cur, cur]];
    return el('select', { 'aria-label': label, dataset: { key, name: label } }, list.map(([v, l]) => el('option', { value: v, selected: v === cur }, l)));
}

// 단추 하나로 하는 일 (danger: 빨간 글)
export function actLine(label, sub, button, run, { danger = false } = {}) {
    return line(label, sub, el(`button.btn.small${danger ? '.danger' : ''}`, { type: 'button', onclick: guarded(run) }, button));
}

// 꺼 둔 기능의 창 맨 위 한 줄: 여기서 바로 켬 (켜져 있으면 안 보임)
export function offLine(key, text, isOn = !!store.settings[key]) {
    if (isOn) return null;
    const box = actLine(text, '', '켜기', async () => { await saveSettings({ [key]: true }); box.remove(); });
    box.classList.add('set-off');
    return box;
}

// 글 한 칸: 직접 정해 둔 값은 keptLine 으로만 보이고, 개발자 모드에서는 고치는 칸
export const textAuto = (key, label, sub, show, attrs = {}) => (store.settings.dev_mode ? textLine(key, label, sub, attrs) : keptLine(key, label, show));

// 거의 안 바꾸는 칸은 접어 둠 (담을 것이 없으면 아무것도 안 그림)
export const moreBox = (title, ...children) => {
    const list = children.flat(Infinity).filter(Boolean);
    return list.length ? el('details.set-adv', el('summary', title), el('div', list)) : null;
};

// 저절로 정하는 칸 (setauto.js): [설정 키, 칸을 만드는 함수] 여럿. 저절로 값과 다르게 쓰던 칸만 보이고, 나머지는 개발자 모드에서만
export function autoFields(...list) {
    const mine = list.filter(([key]) => kept(store.settings, key));
    return [mine.map(([, make]) => make()),
        store.settings.dev_mode && moreBox('저절로 정하는 칸 (개발자 모드)', list.filter(x => !mine.includes(x)).map(([, make]) => make()))];
}

// 직접 정해 둔 값을 그대로 보여 주고 [저절로]로 돌리는 줄. 누른 뒤에는 그 자리에서 되돌릴 수 있음
export function keptLine(key, label, show, { auto = '이제 저절로 정해요', button = '저절로' } = {}) {
    const mine = store.settings[key];
    const box = el('div');
    const put = value => async () => { await saveSettings({ [key]: value }); draw(); };
    const draw = () => clear(box, kept(store.settings, key)
        ? actLine(label, show(mine), button, put(AUTO[key]))
        : actLine(label, auto, '되돌리기', put(mine)));
    draw();
    return box;
}

// 같은 창(또는 화면) 안의 다른 칸 값. 창이 여럿 떠 있어도 자기 창 것만 봄
const near = (node, key) => node.closest('.pane')?.querySelector(`[data-key="${key}"]`)?.value;

// 비밀값 칸: 화면에 값을 돌려받지 않으므로 '설정됨' 만 보이고, 새 값을 넣고 [저장]을 누를 때만 바꿈
export function secretField(key, label, hint, emptyPlaceholder, after) {
    const isSet = () => !!store.settings[`${key}_set`];
    const input = el('input', { type: 'password', autocomplete: 'off', style: 'flex: 1',
        placeholder: isSet() ? '설정됨 (바꿀 때만 입력)' : emptyPlaceholder });
    const state = el('span.set-badge', isSet() ? '설정됨' : '비어 있음');
    const wrap = item(`${label} ${hint || ''}`);
    wrap.sync = () => {   // 다른 단추로 지웠을 때 칸도 바로 맞춤(점검 156)
        input.placeholder = isSet() ? '설정됨 (바꿀 때만 입력)' : emptyPlaceholder;
        state.textContent = isSet() ? '설정됨' : '비어 있음';
    };
    const save = el('button.btn.small.primary', { type: 'button', onclick: guarded(async () => {
        const v = input.value.trim();
        if (!v) { showError(wrap, '새 값을 입력한 뒤 [저장]을 누르세요.'); return; }
        markSaving(wrap.closest('.pane'));
        try {
            await saveSettings({ [key]: v });
        } catch (e) {
            showError(wrap, e.message);
            markSaved(wrap.closest('.pane'), e.message);
            return;
        }
        showError(wrap, '');
        input.value = '';
        input.placeholder = '설정됨 (바꿀 때만 입력)';
        state.textContent = '설정됨';
        markSaved(wrap.closest('.pane'));
        toast(`${label} 저장됨`, 'info', 1800);
        await loadState();
        after?.();
    }) }, '저장');
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) save.click(); });
    wrap.prepend(el('div.field', el('span', label, ' ', state), el('div.row', input, save), hint && el('span.hint', hint)));
    return wrap;
}

export function fieldValue(input) {
    if (input.type === 'checkbox') return input.checked;
    if (input.dataset.key === 'collect_times') return input.value.split(/[,，]/).map(t => t.trim()).filter(Boolean);
    return input.value;
}

export function showError(wrap, message) {
    const box = wrap?.querySelector(':scope > .set-err');
    if (box) box.textContent = message || '';
    wrap?.classList.toggle('bad', !!message);
}

// 화면 위 저장 상태 표시 (.save-state)
export function markSaving(pane) {
    const s = pane?.querySelector('.save-state');
    if (s) { s.textContent = '저장 중…'; s.className = 'save-state busy'; }
}
export function markSaved(pane, error = '') {
    const s = pane?.querySelector('.save-state');
    if (!s) return;
    if (error) { s.textContent = '⚠ 저장하지 못한 칸이 있습니다'; s.className = 'save-state err'; return; }
    const t = new Date();
    s.textContent = `저장됨 ✓ ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
    s.className = 'save-state ok';
}

export function saveStateBox() {
    return el('span.save-state', { role: 'status', 'aria-live': 'polite' }, '바꾸면 바로 저장됩니다');
}

// 칸을 고치면 그 칸만 바로 저장 (pane 하나에 한 번만 붙임)
export function autoSave(pane) {
    if (pane.dataset.autosave) return;
    pane.dataset.autosave = '1';
    pane.addEventListener('change', async ev => {
        const input = ev.target.closest?.('[data-key]');
        if (!input || !pane.contains(input)) return;
        const key = input.dataset.key;
        const wrap = input.closest('.set-item');
        const label = input.dataset.name || input.closest('.field, .check')?.querySelector('span')?.textContent || '설정';
        const value = tidyValue(key, fieldValue(input));
        if (typeof value === 'string' && value !== fieldValue(input)) input.value = value;
        const problem = checkValue(key, value);
        if (problem) {
            showError(wrap, problem);
            markSaved(pane, problem);
            return;
        }
        markSaving(pane);
        try {
            await saveSettings({ [key]: value });
        } catch (e) {
            showError(wrap, e.message);
            markSaved(pane, e.message);
            if (!wrap) toast(e.message, 'error');   // 설정 첫 화면의 스위치: 글 적을 자리가 없으니 알림으로
            if (input.type === 'checkbox') input.checked = !input.checked;   // 저장 안 됐으면 스위치도 제자리로
            return;
        } finally {
            delete pane.dataset.dirty;
        }
        showError(wrap, '');
        markSaved(pane);
        if (key === 'collect_times') input.value = (store.settings.collect_times || []).join(', ');
        loadState();
        toast(`${label} 저장됨`, 'info', 1500);
    });
    pane.addEventListener('input', () => { pane.dataset.dirty = '1'; });
}

// ---- 연결 확인 부품 (예전 설정 화면의 확인 기능 그대로) ----

// 쿨메신저 이름 (2026-12-25 저절로): 이 PC 에서 찾은 이름이 하나면 바로 넣고, 여럿이면 눌러 고름. 못 찾을 때만 직접 쓰는 칸이 나옴.
// 이미 정한 이름·쪽지 파일은 건드리지 않음. [연결 확인]은 최근 쪽지까지 보여 줌
let leaveEmpty = false;   // [되돌리기]를 눌러 비워 두기로 했으면 이번에 켠 동안은 다시 넣지 않음
export function coolConnect() {
    const who = el('div');
    const box = el('div');
    let found = null;       // { names, dir }. 아직이면 null
    let changing = false;   // [바꾸기]를 누름
    const saved = key => store.settings[key] || '';
    const use = guarded(async name => {
        await saveSettings({ coolmessenger_name: name });
        changing = false;
        loadState();
        draw();
    });
    const byHand = () => {
        const name = el('input', { type: 'text', value: saved('coolmessenger_name'), placeholder: '예: 홍길동', 'aria-label': '쿨메신저 이름', style: 'flex: 1' });
        const save = el('button.btn.small', { type: 'button', onclick: () => use(name.value.trim()) }, '저장');
        name.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) save.click(); });
        return [el('div.field', el('span', '이름 직접 쓰기'), el('div.row', name, save), el('span.hint', '쿨메신저에 로그인하는 이름')),
            pathField('coolmessenger_path', '쪽지 파일 직접 고르기', '이름으로 못 찾을 때만 .udb 파일을 고르세요.', 'cool', '예: D:\\CoolMessenger\\Memo\\홍길동.udb')];
    };
    const draw = () => {
        const name = saved('coolmessenger_name'), path = saved('coolmessenger_path');
        const buttons = (name || path) && !changing && [
            el('button.btn.small', { type: 'button', onclick: () => { changing = true; draw(); } }, '바꾸기'),
            el('button.btn.small', { type: 'button', onclick: check }, '연결 확인')];
        if (buttons) return clear(who, line('쿨메신저 이름', path ? `직접 고른 쪽지 파일: ${path}` : '', el('b', name || '(파일로 연결)'), buttons));
        const stop = changing && el('button.btn.small', { type: 'button', onclick: () => { changing = false; draw(); } }, '그대로 두기');
        if (!found) return clear(who, line('쿨메신저 이름', '이 PC 에서 찾는 중…'));
        if (!found.names.length) return clear(who, line('쿨메신저 이름', '이 PC 에서 쪽지 폴더를 찾지 못했어요', stop), byHand());
        return clear(who, line('쿨메신저 이름', '이 PC 에서 찾았어요. 로그인하는 이름을 누르세요', stop),
            el('div.set-names', found.names.map(n => el('button.chip', { type: 'button', className: `chip${n === name ? ' on' : ''}`, onclick: () => use(n) }, n))),
            el('details.set-why', { open: !!path }, el('summary', '찾는 이름이 없나요'), byHand()));
    };
    const drop = on('settings', () => { if (!who.isConnected) return drop(); if (saved('coolmessenger_path') && !changing) draw(); });   // 쪽지 파일을 고르면 그 자리에 보임
    guarded(async () => {
        found = await api.get('/api/cool');
        const [only, more] = found.names;
        if (only && !more && !saved('coolmessenger_name') && !saved('coolmessenger_path') && !leaveEmpty) {
            await use(only);
            if (saved('coolmessenger_name') === only) toast(`이 PC 에서 찾은 쿨메신저 이름을 넣었어요: ${only}`, 'info', 8000, { log: '쿨메신저 이름을 저절로 넣음',
                action: { label: '되돌리기', onClick: () => { leaveEmpty = true; use(''); } } });
        } else draw();
    })();
    const check = guarded(async () => {
        clear(box, el('p.small.muted', '확인 중…'));
        let r;
        try {
            r = await api.post('/api/cool/check', { name: saved('coolmessenger_name'), path: saved('coolmessenger_path') });
        } catch (e) {
            clear(box, el('p.set-bad', e.message));
            return;
        }
        const d = r.detected;
        clear(box,
            el('p.small', `파일: ${r.path}`),
            d ? el('div',
                el('p.set-good', `연결됨 — 쪽지 ${d.rows.toLocaleString()}개`),
                el('p.small.muted', `읽는 곳: 표 ${d.table} · 내용 ${d.body}${d.title ? ' · 제목 ' + d.title : ''}${d.date ? ' · 날짜 ' + d.date : ' · 날짜 열 없음'}${d.sender ? ' · 보낸 사람 ' + d.sender : ''}`),
                r.sent
                    ? el('p.small', `내가 보낸 쪽지: 표 ${r.sent.table} 에서 ${r.sent.rows.toLocaleString()}개를 찾았습니다 (받는 사람 ${r.sent.receiver}${r.sent.date ? ' · 날짜 ' + r.sent.date : ''}). 💬 메신저의 보낸 쪽지에 모읍니다.`)
                    : r.sender_check && el('p.small', r.sender_check.me
                    ? (r.sender_check.mine
                        ? `내가 보낸 쪽지: 최근 ${r.sender_check.checked}개 중 ${r.sender_check.mine}개 (보낸 사람 열 ${r.sender_check.column} 에서 내 이름과 같은 것). 앞으로 이런 쪽지는 '쿨메신저 보냄' 으로 따로 모읍니다.`
                        : `보낸 사람 열(${r.sender_check.column})에서 내 이름과 같은 쪽지를 찾지 못했습니다 (서로 다른 보낸 사람 ${r.sender_check.kinds}명). 이 열에 이름이 아닌 번호가 들어 있을 수 있으니 아래 '파일 구조' 를 개발 담당에게 보내 주세요.`)
                    : '위의 쿨메신저 이름을 입력해야 내가 보낸 쪽지를 구분합니다.'),
                r.images && Object.keys(r.images.kinds).length
                    ? el('p.small.muted', `최근 쪽지의 사진: ${Object.entries(r.images.kinds).map(([k, n]) => `${k} ${n}장`).join(', ')}${r.images.hosts.length ? ' (' + r.images.hosts.join(', ') + ')' : ''}`)
                    : el('p.small.muted', '최근 쪽지 200개에서 사진을 찾지 못했습니다.'),
                el('p.small', '최근 쪽지:'),
                el('ul.small', r.recent.map(m => el('li', `${m.when || ''} ${m.sender ? '[' + m.sender + '] ' : ''}${m.title}`))),
                el('p.small.muted', '처음 읽을 때 최근 30일 쪽지를 가져옵니다.'))
              : el('p.set-bad', '쪽지 표를 찾지 못했습니다. 아래 구조를 복사해 개발 담당에게 보내 주세요.'),
            el('details', el('summary.small', '파일 구조 (내용 없음)'),
                el('button.btn.small', { onclick: guarded(async () => { await navigator.clipboard.writeText(JSON.stringify(r.tables, null, 2)); toast('구조를 복사했습니다'); }) }, '복사'),
                el('pre.text', JSON.stringify(r.tables, null, 2))));
    });
    draw();
    return el('div', who, box);
}

// 공문·받은 파일 폴더 [폴더 확인] (source: edufine | cool)
export function folderCheck(source) {
    const box = el('div');
    const run = guarded(async () => {
        const key = source === 'edufine' ? 'edufine_folder' : 'coolmessenger_folder';
        const folder = near(box, key) || '';
        const r = await api.get(`/api/diagnose?source=${source}&folder=${encodeURIComponent(folder)}`);
        if (r.error) return clear(box, el('p.set-bad', r.error));
        clear(box,
            el('p', { style: 'font-weight: 700' }, `${r.folder}: 파일 ${r.total}개 (읽는 형식 ${r.supported}개)`),
            r.cloud_only
                ? el('div',
                    el('p.set-good', `이 PC 에 있는 공문 파일 ${r.local_supported ?? 0}개는 그대로 읽습니다. 새로 저장하는 공문도 읽습니다.`),
                    el('p.set-bad', `나머지 ${r.cloud_only}개는 ${r.cloud_hint}`),
                    el('p.small.muted', '읽을 수 없는 파일은 한 번 기록해 두고 다시 시도하지 않으므로 업무 데스크가 느려지지는 않습니다.'))
                : el('p.small.set-good', '모든 파일이 이 PC 에 있습니다.'),
            !r.saved ? el('p.small', { style: 'color: var(--warn)' }, '아직 저장되지 않은 경로입니다. 칸을 고친 뒤 다른 곳을 누르면 저장됩니다.') : '',
            el('details', el('summary.small', '자세한 결과 (개발 담당용)'),
                el('p.small', '아래 결과에는 메시지 내용이 없고 파일 이름·형식만 있습니다.'),
                el('button.btn.small', { onclick: guarded(async () => { await navigator.clipboard.writeText(JSON.stringify(r, null, 2)); toast('진단 결과를 복사했습니다'); }) }, '결과 복사'),
                el('pre.text', JSON.stringify(r, null, 2))));
    });
    return el('div', el('div.row', el('button.btn.small', { type: 'button', onclick: run }, '폴더 확인')), box);
}

// 텔레그램 연결 상태 + 연결 코드 + 시험 알림 (상태가 바뀌면 그 자리만 다시 그림)
export function telegramStatus() {
    const box = el('div.tg-status');
    const act = action => guarded(async () => {
        await api.post('/api/telegram', { action });
        await loadState();
        if (action === 'test') toast('시험 알림을 보냈습니다');
        draw();
    });
    const draw = () => {
        const s = store.settings;
        const tg = store.state?.telegram || {};
        box.dataset.sig = `${tg.linked}|${tg.status}|${s.telegram_token_set}|${tg.pair_code}`;
        clear(box,
            el('p', '상태: ', el('b', tg.status || '-'), tg.last_poll ? ` · 마지막 확인 ${tg.last_poll}` : '',
                tg.linked && s.telegram_token_set && tg.alive === false ? ' · ⚠ 수신이 멈춤 (앱을 다시 켜 보세요)' : '',
                tg.linked ? ' · ✅ 연결됨' : ''),
            !tg.linked && s.telegram_token_set && tg.pair_code && el('p', '만든 봇에게 이 글을 보내세요: ',
                el('code.set-code', `/start ${tg.pair_code}`)),
            tg.linked && el('p.small.muted', '휴대폰이나 텔레그램 계정을 바꿨다면 [연결 끊기]를 누른 뒤 새 코드로 다시 연결하세요. 연결된 동안에는 다른 계정의 연결 코드를 받지 않습니다.'),
            tg.last_error ? el('p.small.muted', `최근 오류: ${tg.last_error}`) : null,
            el('div.row',
                tg.linked && el('button.btn.small', { type: 'button', onclick: act('test') }, '시험 알림'),
                tg.linked && el('button.btn.small.danger', { type: 'button', onclick: async () => { if (await askConfirm({ title: '텔레그램 연결을 끊을까요?', message: '알림과 봇 명령이 멈춥니다. 다시 쓰려면 새 코드로 연결해야 합니다.', ok: '연결 끊기', danger: true })) act('unpair')(); } }, '연결 끊기'),
                !tg.linked && s.telegram_token_set && el('button.btn.small', { type: 'button', onclick: act('renew') }, '코드 새로 만들기')));
    };
    box.redraw = draw;
    draw();
    return box;
}

// 화면에 있는 텔레그램 상태 칸을 상태가 바뀔 때만 다시 그림 (입력 중인 칸은 건드리지 않음)
export function refreshTelegramBoxes() {
    for (const box of document.querySelectorAll('.tg-status')) {
        const s = store.settings;
        const tg = store.state?.telegram || {};
        if (box.dataset.sig !== `${tg.linked}|${tg.status}|${s.telegram_token_set}|${tg.pair_code}`) box.redraw?.();
    }
}

// 0.6.4 AI 모델 고르기: 목록(고르기 칸) + [목록 불러오기] + 직접 입력 칸.
// input 은 실제 값이 들어가는 칸(설정 화면에서는 data-key 가 있어 고치면 바로 저장).
// load() 는 모델 이름 배열을 돌려주는 함수. 목록을 못 불러오면 안내만 하고 직접 입력 칸은 그대로 씀.
// opts.auto: 화면을 열 때 바로 불러올지 (이 PC 의 LM Studio 만. 외부 API 는 누를 때만)
// opts.emptyLabel: 비워 둘 때의 뜻 (예: '자동 — 첫 모델'). 없으면 '목록에서 고르세요' 만 보이고 칸은 그대로.
export function modelPicker(input, load, opts = {}) {
    const sel = el('select', { 'aria-label': opts.label || '모델 목록', style: 'flex: 1; min-width: 0' });
    const note = el('p.small.muted', opts.auto ? '모델 목록을 불러오는 중…' : '[목록 불러오기]를 누르면 쓸 수 있는 모델이 나옵니다.');
    let names = [];
    const draw = () => {
        const cur = input.value.trim();
        const opt = (value, label) => el('option', { value, selected: value === cur }, label);
        const list = [opt('', opts.emptyLabel || (names.length ? '— 목록에서 고르세요 —' : '— 목록을 먼저 불러오세요 —'))];
        if (cur && !names.includes(cur)) list.push(opt(cur, `${cur} (직접 입력한 이름${names.length ? ' · 목록에 없음' : ''})`));
        for (const n of names) list.push(opt(n, n));
        clear(sel, list);
    };
    sel.addEventListener('change', ev => {
        ev.stopPropagation();   // 고르기 칸 자체는 저장하지 않고, 실제 칸(input)에 넣어 저장
        if (!sel.value && !opts.emptyLabel) { draw(); return; }
        if (input.value === sel.value) return;
        input.value = sel.value;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    input.addEventListener('input', draw);
    input.addEventListener('change', draw);
    const refresh = el('button.btn.small', { type: 'button' }, '목록 불러오기');
    const run = async () => {
        refresh.disabled = true;
        note.className = 'small muted';
        note.textContent = '모델 목록을 불러오는 중…';
        try {
            names = await load();
            note.textContent = `모델 ${names.length}개를 찾았습니다. 목록에서 고르면 바로 적용됩니다.`;
        } catch (e) {
            names = [];
            note.className = 'small set-bad';
            note.textContent = `목록을 불러오지 못했습니다: ${e.message} — 아래 칸에 모델 이름을 직접 입력해도 됩니다.`;
        } finally {
            refresh.disabled = false;
            draw();
        }
    };
    refresh.onclick = () => { run(); };
    draw();
    if (opts.auto) run();
    const box = el('div.model-picker', el('div.row', sel, refresh), note);
    box.reset = () => { names = []; note.className = 'small muted'; note.textContent = '[목록 불러오기]를 누르면 쓸 수 있는 모델이 나옵니다.'; draw(); };
    return box;
}

// 이 PC 의 LM Studio 를 실제로 쓰는 설정인지 (0.6.98: 안 쓰면 설정 화면을 열 때 LM Studio 에 묻지 않음 — 꺼져 있으면 매번 2초 멈춤)
export function localAIInUse(s = store.settings || {}) {
    return !!s.ai_enabled && (s.ai_work_provider === 'local' || s.ai_provider === 'local' || !!s.ai_local_guard);
}

// LM Studio AI 모델 (설정 화면): LM Studio 를 쓰는 설정이면 목록을 바로 불러오고, 아니면 [목록 불러오기]를 누를 때만
export function localModelField() {
    const input = el('input', { type: 'text', value: store.settings.ai_model ?? '', maxLength: 200,
        autocomplete: 'off', placeholder: '비워 두면 LM Studio 에서 불러온 첫 모델' });
    input.dataset.key = 'ai_model';
    const picker = modelPicker(input, async () => {
        const base = near(input, 'ai_base') || store.settings.ai_base;
        return (await api.post('/api/ai/models', { provider: 'local', base })).models;
    }, { auto: localAIInUse(), label: 'LM Studio 모델 목록', emptyLabel: '자동 — LM Studio 에서 불러온 첫 모델' });
    return item('AI 모델 이름 고르기 목록 LM Studio 모델 선택',
        el('div.field', el('span', 'AI 모델'), picker,
            el('label.field', el('span', '목록에 없으면 직접 입력 (다운로드한 모델의 고정 이름)'), input),
            el('p.small.muted', '업무자료 AI 가 \'이 PC 만\' 일 때의 요약·검색·문서 작성, 로컬 거치기, 일반 질문 \'LM Studio\' 가 모두 이 모델을 씁니다.')));
}

// LM Studio [찾기]: 지금 주소부터 보고, 안 되면 저절로 찾음 (2026-12-25). 어디에도 없을 때만 주소 칸이 나옴. auto: 창을 열 때 바로 찾음
export function aiCheck({ auto = false } = {}) {
    const box = el('div');
    const typed = el('div');
    const address = () => clear(typed, textLine('ai_base', 'LM Studio 주소', '이 PC 주소만 됩니다', { placeholder: AUTO.ai_base }));
    const run = guarded(async () => {
        clear(box, el('p.small.muted', 'LM Studio 를 찾는 중…'));
        try {
            const r = await api.post('/api/ai/check', {});
            store.settings = r.settings;
            const move = guarded(async () => { await saveSettings({ ai_base: r.base }); run(); });
            clear(box, el('p.set-good', `LM Studio 연결됨 · 불러온 모델 ${r.models.length}개`),
                !r.saved && actLine('다른 주소에서 찾았어요', r.base, '이 주소로 바꾸기', move),
                r.ttl_unsupported && el('p.small.set-bad', '이 서버는 자동 해제(ttl)를 지원하지 않아 모델이 메모리에 계속 남습니다. LM Studio를 최신 버전으로 올리면 해결될 수 있습니다.'));
            if (!kept(store.settings, 'ai_base')) clear(typed);
        } catch (e) {
            clear(box, el('p.small.set-bad', e.message));
            address();
        }
    });
    if (kept(store.settings, 'ai_base') || store.settings.dev_mode) address();   // 주소를 직접 정해 쓰던 PC
    if (auto) run();
    return item('LM Studio 연결 확인 찾기 주소', el('div.set-line', el('span.set-lt', 'LM Studio 연결'),
        el('span.set-lc', el('button.btn.small', { type: 'button', onclick: run }, '찾기'))), box, typed);
}

// 0.5.98 자동 AI 요약을 돌리는 때 (내 수업 시간) — '다음 자동 요약: 오늘 3교시 (10:50)'
export function aiWindowLine() {
    const box = el('p.small.muted', '자동 요약 시간 확인 중…');
    api.get('/api/ai/auto-window').then(w => {
        clear(box, w.text, w.pending ? ` · 요약을 기다리는 쪽지·공문 ${w.pending}건` : '');
        box.className = `small ${w.mode === 'no_timetable' ? 'set-bad' : 'muted'}`;
    }).catch(() => clear(box, ''));
    return box;
}

export const TELEGRAM_STEPS = () => el('ol.small.set-steps',
    el('li', '텔레그램에서 @BotFather 를 찾아 /newbot 으로 봇을 만들고 토큰을 받습니다.'),
    el('li', '아래 봇 토큰 칸에 넣고 [저장]을 누릅니다.'),
    el('li', '화면에 나오는 연결 코드를 만든 봇에게 보내면 선생님 계정만 연결됩니다.'));
