// ⚙ 설정 (2026-12-25 '네 칸', 선생님 "네 칸 목록" 고름): 화면 하나에 칸 넷(기본·AI·연결·고급)·줄 스물셋.
// - 줄에는 이름과 지금 값만. 누르면 그 설정만 담은 작은 창이 뜸 (탭도 하위 메뉴도 없음)
// - 켜고 끄는 것은 창을 열지 않고 줄 끝 스위치로. 고치면 바로 저장
// - 줄 이름·찾는 말·예전 묶음 이름은 ../setrows.js, 창 속 칸은 settings-basic·folder·ai·link·adv.js
// 설정 키 이름·config.json 형식은 예전 그대로입니다.
import { api } from '../api.js';
import { el, clear, toast } from '../ui.js';
import { openTab, findTab, openPopup, findPopup, showView, on, menuList } from '../shell.js';
import { store, folderUse, folderOn, tidyOn } from '../store.js';
import { CARDS, ROWS, rowOf, findRows } from '../setrows.js';
import { classOnly } from '../setauto.js';
import { autoSave, switchBox } from './setfields.js';
import { schoolBox, timeBox, menusBox } from './settings-basic.js';
import { workBox, tidyBox } from './settings-folder.js';
import { whichBox, outBox, localBox, whichLine } from './settings-ai.js';
import { coolBox, eduBox, telegramBox, captureBox, gcalBox } from './settings-link.js';
import { updateBox, commonBox, fixBox } from './settings-adv.js';
import { cloudBox, cloudLine } from './cloud.js';
import { evalCloudBox } from './evalcloud.js';
import { mydataBoxes } from './mydata.js';

// 줄마다 작은 창에 담을 것 (스위치만 있는 줄은 창이 없음)
const BOXES = {
    school: schoolBox, time: timeBox, work: workBox, tidy: (st, pane, tab) => tidyBox(() => tab.close()), menus: menusBox, backup: mydataBoxes,
    which: whichBox, out: outBox,
    cool: coolBox, edu: eduBox, ext: captureBox, telegram: telegramBox, gcal: gcalBox, tablet: evalCloudBox,
    update: updateBox, multi: () => cloudBox(), local: (st, pane) => localBox(pane), common: commonBox, fix: fixBox,
};

// ---------------------------------------------------------------- 줄마다 지금 값 한 마디
const leaf = path => String(path || '').split(/[\\/]/).filter(Boolean).pop() || '';
const warn = t => ({ t, warn: true });   // 손봐야 쓸 수 있는 것만 주황으로
const more = { tools: null, share: null };   // 서버에 따로 묻는 값: CLI 로그인 상태, 시간표·학사일정이 있는지

const STATUS = {
    school: s => (s.school_name ? [s.school_name, s.grade && s.class_no && `${s.grade}-${s.class_no}`, s.teacher_name].filter(Boolean).join(' · ') : warn('학교 이름을 넣어 주세요')),
    time: () => more.share && `${more.share.timetable.has ? '시간표 있음' : '시간표 없음'} · 학사일정 ${more.share.schoolcal.has ? `${more.share.schoolcal.count}건` : '없음'}`,
    work: s => (!folderUse() ? '안 씀' : folderOn() ? leaf(s.folderdoc_folder) : warn('폴더를 골라 주세요')),
    tidy: () => (!folderUse() ? '업무 폴더를 켜면 쓸 수 있어요' : !folderOn() ? '업무 폴더를 고르면 쓸 수 있어요' : tidyOn() ? '받은 파일을 분류 폴더로' : '안 함'),
    menus: () => {
        const list = menuList().filter(m => !m.fixed && !m.dev);
        const off = list.filter(m => !m.on).length;
        return off ? `${list.length - off}개 보임 · ${off}개 숨김` : `${list.length}개 모두 보임`;
    },
    backup: () => '날마다 저절로 백업',
    aiuse: s => (s.ai_enabled ? '요약·찾기·문서·채팅' : '꺼짐'),
    which: s => whichLine(s, more.tools),
    auto: s => (!s.ai_enabled ? 'AI 쓰기를 켜면 쓸 수 있어요' : !s.ai_auto_item ? '누를 때만' : classOnly(s) ? '내 수업 시간에' : '받는 대로'),
    chat: s => (s.ai_chat_save ? '이 PC 에만 60일' : '보관 안 함'),
    out: s => { const n = [s.ai_external_ok, s.exam_ai_ok].filter(Boolean).length; return n ? `허락한 것 ${n}가지` : '아직 허락한 것 없음'; },
    cool: s => (s.coolmessenger_name || s.coolmessenger_path ? [s.coolmessenger_name || leaf(s.coolmessenger_path), s.cool_power && '저절로 켜고 끔'].filter(Boolean).join(' · ') : '연결 전'),
    edu: s => leaf(s.edufine_folder) || '연결 전',
    ext: s => (s.capture_key_set ? '연결 켜짐' : '연결 전'),
    telegram: s => (store.state?.telegram?.linked ? '연결됨' : s.telegram_token_set ? warn('봇에게 연결 코드를 보내 주세요') : '안 씀'),
    gcal: s => [s.gcal_import && '가져오기', s.gcal_push && '올리기'].filter(Boolean).join('·') || '안 씀',
    tablet: s => (s.evalcloud_token_set ? '평가 클라우드 연결됨' : '평가 클라우드 연결 전'),
    update: () => { const u = store.state?.update; return u?.failed ? warn('지난 업데이트가 안 됨') : u?.available ? warn(`새 버전 ${u.latest} 있음`) : [store.state?.version, u?.checked_at && !u.error && '최신'].filter(Boolean).join(' · '); },
    awake: s => (s.keep_awake ? '앱이 켜져 있는 동안' : '안 함'),
    multi: () => cloudLine(store.state?.cloud) || '드라이브 안 씀',
    local: s => (s.ai_work_provider === 'local' ? '쓰는 중' : s.ai_local_guard ? '한 번 더 가리기만' : '안 씀'),
    common: () => '내보내기·불러오기',
    fix: () => '기록 받기·앱 종료',
};
// 스위치: 켜졌는지, 지금 누를 수 있는지
const isOn = key => (key === 'folder_use' ? folderUse() : !!store.settings[key]);
const canUse = id => (id === 'tidy' ? folderOn() : id === 'auto' ? !!store.settings.ai_enabled : true);

// ---------------------------------------------------------------- 첫 화면
function rowNode(id) {
    const r = ROWS[id];
    const text = [el('b', r.title), el('span.set-v')];
    const sw = r.key && switchBox({ dataset: { key: r.key, name: r.title }, 'aria-label': r.title });
    if (r.only) return el('label.set-row', { dataset: { row: id } }, el('span.set-go', text), sw);
    return el('div.set-row', { dataset: { row: id } },
        el('button.set-go', { type: 'button', 'aria-haspopup': 'dialog', onclick: () => openRow(id) }, text, !sw && el('i.set-chev')), sw);
}

// 줄의 글·스위치만 새로 씀 (화면을 다시 그리지 않아 찾는 중인 글이 지워지지 않음)
function paint() {
    const pane = findTab('settings')?.pane;
    for (const node of pane?.querySelectorAll('.set-row') || []) {
        const id = node.dataset.row;
        const v = STATUS[id](store.settings || {}) || '';
        const box = node.querySelector('.set-v');
        box.textContent = v.t ?? v;
        box.title = box.textContent;   // 좁으면 끝이 잘리므로
        box.classList.toggle('warn', !!v.warn);
        const sw = node.querySelector('.set-sw');
        if (sw) { sw.checked = isOn(ROWS[id].key); sw.disabled = !canUse(id); }
    }
}

const askMore = () => {
    api.get('/api/cli/status').then(r => { more.tools = r.tools; paint(); }).catch(() => {});
    api.get('/api/share').then(r => { more.share = r; paint(); }).catch(() => {});
};

function renderSettings(pane) {
    pane.classList.add('set-pane');
    clear(pane,
        el('div.set-head.page-head', el('h1', '설정'), findBox()),
        el('div.set-cards', CARDS.map(c => el('section.set-card', { 'aria-label': c.title },
            el('h2', c.title), c.rows.map(rowNode), c.note && el('p.set-note', c.note)))));
    autoSave(pane);
    paint();
    askMore();
}

// ---------------------------------------------------------------- 설정 찾기: 고르면 그 창이 바로 뜨고 그 칸이 밝아짐
function findBox() {
    let hits = [], at = 0;
    const list = el('ul.set-hits', { id: 'set-hits', role: 'listbox', hidden: true });
    const input = el('input.set-search', { type: 'search', placeholder: '설정 찾기', 'aria-label': '설정 찾기', autocomplete: 'off',
        role: 'combobox', 'aria-controls': 'set-hits', 'aria-expanded': 'false' });
    const draw = () => {
        const open = !!input.value.trim();
        clear(list, hits.map((h, i) => el('li', { id: `set-hit-${i}`, role: 'option', className: i === at ? 'on' : '', 'aria-selected': String(i === at),
            onpointerdown: e => { e.preventDefault(); go(h); } }, el('b', h.title), el('small', h.where))),
        !hits.length && el('li.none', '찾는 설정이 없어요. 다른 낱말로 찾아 보세요.'));
        list.hidden = !open;
        input.setAttribute('aria-expanded', String(open));
        input.setAttribute('aria-activedescendant', open && hits.length ? `set-hit-${at}` : '');
        list.children[at]?.scrollIntoView?.({ block: 'nearest' });
    };
    const reset = () => { input.value = ''; hits = []; at = 0; draw(); };
    const go = h => {
        reset();
        input.blur();
        if (h.gone) toast(h.where, 'info', 6000);
        if (h.row) openSettings(h.row, h.mark);
    };
    input.addEventListener('input', () => { hits = findRows(input.value).slice(0, 8); at = 0; draw(); });
    input.addEventListener('blur', () => { list.hidden = true; });
    input.addEventListener('focus', () => { if (input.value.trim()) draw(); });
    input.addEventListener('keydown', e => {
        if (e.isComposing || e.keyCode === 229) return;   // 한글을 쓰는 중
        if (e.key === 'Escape' && input.value) { e.stopPropagation(); reset(); }
        else if (e.key === 'Enter' && hits[at]) go(hits[at]);
        else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hits.length) {
            e.preventDefault();
            at = (at + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length;
            draw();
        }
    });
    return el('div.set-find', input, list);
}

// ---------------------------------------------------------------- 작은 창
function openRow(id, mark = '') {
    const tab = openPopup({
        id: `set-${id}`, title: ROWS[id].title, wide: false, backdropClose: true, onClose: () => { askMore(); setTimeout(() => back(id)); },
        render(pane, tab) {
            pane.classList.add('set-pop');
            autoSave(pane);   // 고치면 바로 저장하므로 닫을 때 묻지 않음
            clear(pane, BOXES[id](store.state || {}, pane, tab));
        },
    });
    tab.box.classList.add('set-box');
    if (ROWS[id].wide) tab.box.classList.add('set-wide');
    if (!tab.box.dataset.esc) {   // Esc 로 닫을 때도 쓰던 칸이 저장되게 (칸을 떠나야 '고침'으로 침)
        tab.box.dataset.esc = '1';
        tab.box.addEventListener('keydown', e => { if (e.key === 'Escape' && !e.isComposing) document.activeElement?.blur?.(); });
    }
    if (mark) light(tab.pane, mark);
    return tab;
}

// 창을 닫으면 누른 줄로 돌아옴 (키보드로 다음 줄을 이어서 고르게). 다른 화면 위에 띄웠거나 다른 창이 남아 있으면 그대로 둠
function back(id) {
    if (document.querySelector('.modal-back') || (document.activeElement && document.activeElement !== document.body)) return;
    findTab('settings')?.pane.querySelector(`[data-row="${id}"] .set-go`)?.focus({ preventScroll: true });
}

// 찾은 칸을 밝혀 줌: 접힌 곳은 펼치고 그 칸으로 굴림. 서버 답을 받아야 그려지는 칸은 잠깐 기다림
function light(pane, mark, tries = 14) {
    if (!pane.isConnected) return;
    const name = [...pane.querySelectorAll('.set-lt, summary, .field > span, h4, .set-name')].find(n => n.textContent.trim().replace(/^\d\. /, '').startsWith(mark));
    if (!name) { if (tries) setTimeout(() => light(pane, mark, tries - 1), 150); return; }
    for (let d = name.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
    const box = name.closest('.set-item, .set-ai') || name.parentElement;
    box.classList.add('hit');
    box.scrollIntoView({ block: 'center' });
    box.querySelector('input:not([type=hidden]), select, textarea, button')?.focus({ preventScroll: true });
}

// 스위치만 있는 줄은 첫 화면에서 그 줄을 밝혀 줌
function flash(id) {
    const node = findTab('settings')?.pane.querySelector(`[data-row="${id}"]`);
    if (!node) return;
    node.classList.add('hit');
    node.scrollIntoView({ block: 'center' });
    node.querySelector('.set-sw')?.focus({ preventScroll: true });
    setTimeout(() => node.classList.remove('hit'), 2500);
}

// id 가 없으면 설정 첫 화면. 있으면(새 줄 이름이나 예전 묶음 이름) 지금 화면 위에 그 창만 바로 띄움. mark: 밝혀 줄 칸 이름
export function openSettings(id = '', mark = '') {
    const row = rowOf(id);
    if (!row) return openTab({ id: 'settings', title: '설정', menu: true, render: renderSettings });
    if (!ROWS[row].only) return openRow(row, mark);
    showView('settings');
    return flash(row);
}

// [설정] 메뉴 등록은 lazyviews.js — 처음 열 때 이 파일을 받음 (12-11). 텔레그램 상태 칸도 거기서 다시 그림
on('state', paint);
on('settings', paint);
on('layout', paint);
on('timetable-changed', () => findPopup('set-time')?.rerender());
// 명단·학사일정 창을 닫고 돌아오면 사람 수·건수를 새로
on('popup-closed', id => { if (id === 'roster') findPopup('set-school')?.rerender(); if (id === 'schoolcal') findPopup('set-time')?.rerender(); });
