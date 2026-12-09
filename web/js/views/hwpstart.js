// 📝 문서 작성 오른쪽 '새로 시작' 칸 (0.6.149, 선생님 "문서작성 들어갔을때 기본은 새문서로 하고 빈공간에 여러가지 기능 넣어")
// 문서 작성 메뉴는 바로 새 문서(빈 편집 화면)로 열리고, 예전 첫 화면 카드 세 개(직접 쓰기·AI 로 양식 채우기·만든 문서)는
// 쪽 오른쪽 빈 자리의 이 칸 하나로 모음. 자리가 넉넉하면(24인치) 늘 펼쳐 두고, 좁으면(노트북) 오른쪽 위 작은 단추 → 밀려나오는 칸.
import { api } from '../api.js';
import { el, clear, guarded, toast, download } from '../ui.js';
import { on } from '../shell.js';
import { bindDropZone } from '../filedrag.js';
import { startFormChat } from '../aidock.js';
import { openHwpEditor, openBlank, pickForm } from './hwpedit.js';

const openDocMaker = async init => (await import('../docmake.js')).openDocMaker(init);   // D-b 한 장 (누를 때만 불러옴)
import { shelfDocked } from '../hwp/shelfmode.js';

const FOLD_KEY = 'td-hwp-shelf';
const LIST_KEY = 'td-hwp-shelf-list';
const LIST_MAX = 7;
const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* 기억 못 해도 됨 */ } };

// 수행평가로 보내기는 [평가] 쪽 기능(exam.js sendDocToEval)이 있을 때만 단추를 보임
let evalSend;
const evalSender = () => (evalSend ??= import('./exam.js').then(m => m.sendDocToEval || null).catch(() => null));

// 만든 문서가 바뀌면 열린 칸들 목록을 다시 (shell.on 은 끄는 함수를 돌려주지 않아 모듈에서 한 번만 듣는다)
const loaders = new Set();
on('outputs-changed', () => { for (const f of loaders) f(); });

async function outputBytes(name) {
    const res = await api.get(`/api/folderdoc/output?name=${encodeURIComponent(name)}`);
    return res.blob();
}

// 편집기(ed) 하나에 붙는 칸. ed.wrap 은 [막대 | 문서 | 이 칸] 격자
export function mountShelf(ed) {
    const body = el('div.hwp-shelf-body');
    const shelf = el('aside.hwp-shelf', { 'aria-label': '새로 시작' }, body);
    const opener = el('button.hwp-shelf-open', { type: 'button', title: '새 문서·양식·AI 초안·만든 문서 칸 열기',
        onclick: () => (fits() ? setFold(false) : drawer(true)) }, '＋ 새로 시작 · 만든 문서');
    shelf.append(opener);
    ed.wrap.append(shelf);

    const fits = () => {
        const panel = ed.wrap.classList.contains('top') ? 0 : (ed.panel?.offsetWidth || 272);
        return shelfDocked(ed.wrap.clientWidth, panel, false);
    };
    const layout = () => {
        if (!ed.wrap.isConnected || !ed.wrap.clientWidth) return;
        const docked = get(FOLD_KEY) !== 'fold' && fits();   // 접지 않았고 자리가 넉넉하면 늘 펼침
        ed.wrap.classList.toggle('shelf-docked', docked);
        if (docked) drawer(false);
    };
    const setFold = fold => { set(FOLD_KEY, fold ? 'fold' : 'open'); drawer(false); layout(); };
    // 좁은 화면: 문서 위로 밀려나오는 칸 (밖을 누르거나 Esc 면 닫힘)
    const outside = e => { if (!shelf.contains(e.target) && !e.target.closest?.('.hwp-pop')) drawer(false); };
    const esc = e => { if (e.key === 'Escape') drawer(false); };
    function drawer(show) {
        if (shelf.classList.contains('drawer') === show) return;
        shelf.classList.toggle('drawer', show);
        if (show) setTimeout(() => { document.addEventListener('mousedown', outside, true); document.addEventListener('keydown', esc, true); }, 0);
        else { document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', esc, true); }
    }
    const done = () => drawer(false);   // 무엇을 고르면 밀려나온 칸은 닫음

    // ① 새로 시작: 큰 단추 네 개 (2×2, 엑셀 편집기는 누를 때만 lazy import)
    const xlsxMod = () => import('./xlsxedit.js');
    const localInput = el('input', { type: 'file', accept: '.hwp,.hwpx,.xlsx', hidden: true,
        onchange: guarded(async e => {
            const f = e.target.files[0]; e.target.value = '';
            if (!f) return;
            if (/\.xlsx$/i.test(f.name)) await (await xlsxMod()).openLocalXlsxFile(f);
            else if (/\.hwpx?$/i.test(f.name)) await openHwpEditor({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
            else toast('한글(.hwp · .hwpx) 또는 엑셀(.xlsx) 파일만 열 수 있어요', 'error');
            done();
        }) });
    const startTile = (ico, label, tip, fn) => el('button.hwp-shelf-tile', { type: 'button', title: tip, onclick: guarded(async e => { await fn(e); done(); }) },
        el('span.ico', ico), el('span', label));
    const start = el('section.hwp-shelf-sec',
        el('h4', '새로 시작', el('button.hwp-shelf-fold', { type: 'button', title: '이 칸 접기 (오른쪽 위 단추로 다시 열기)', onclick: () => (shelf.classList.contains('drawer') ? drawer(false) : setFold(true)) }, '접기 ›')),
        el('div.hwp-shelf-tiles', { style: 'position: relative' },
            startTile('📄', '새 한글', '빈 한글 문서를 새 탭으로', () => openBlank()),
            startTile('📊', '새 엑셀', '빈 엑셀 문서를 새 탭으로', async () => (await xlsxMod()).openBlankXlsx()),
            startTile('📂', '양식에서', "'양식' 폴더·업무 폴더의 한글 파일을 복사본으로", e => pickForm(e.currentTarget)),
            el('button.hwp-shelf-tile', { type: 'button', title: '내 PC 의 한글(.hwp · .hwpx)·엑셀(.xlsx) 파일 열기', onclick: () => localInput.click() },
                el('span.ico', '💻'), el('span', '내 PC 파일')),
            el('button.hwp-shelf-tile.wide', { type: 'button', title: '에듀파인 품의: 살 물건 모으기·합계·표 복사 (떠 있는 창)',
                onclick: guarded(async () => { await (await import('./pumui.js')).openPumui(); done(); }) }, el('span.ico', '🧾'), el('span', '품의 (살 물건 모으기)')),
            localInput),
        el('p.hwp-shelf-hint', '⬇ 한글 파일(.hwp · .hwpx)을 문서 위에 끌어 놓아도 열려요'));

    // ② AI 로 쓰기 (D-b, 선생님 12-09 "문서작성은 추천안으로 진행"): 예전 [✦ 초안 쓰기](채팅 칸만 채움)는 📝 문서 만들기 한 장으로.
    // 양식을 끌어 놓거나 고르면 그 양식이 '본뜰 것(빈칸 채우기)' 으로 골라진 한 장 → 복사본(원본 그대로)이 열리고 🪄 빈칸 채우기.
    // .docx 양식만 예전처럼 채팅창 '채울 양식' 칸(편집기가 한글만 열어서).
    const maker = init => guarded(async () => { await openDocMaker(init); done(); })();
    const osForm = async f => (/\.docx$/i.test(f.name) ? startFormChat({ file: f })
        : maker({ model: { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), mode: 'fill' } }));
    const deskForm = f => (/\.docx$/i.test(f.path) ? startFormChat({ path: f.path })
        : maker({ model: { path: f.path, name: f.name || f.path.split('/').pop(), mode: 'fill' } }));
    const formInput = el('input', { type: 'file', accept: '.hwp,.hwpx,.docx', hidden: true,
        onchange: guarded(async e => { const f = e.target.files[0]; e.target.value = ''; if (f) { await osForm(f); done(); } }) });
    const fillDrop = el('div.hwp-shelf-drop', { role: 'button', tabIndex: 0, title: '양식 파일을 끌어 놓거나 눌러서 고르기',
        onclick: guarded(e => pickForm(e.currentTarget, { title: '채울 양식 고르기 (원본은 그대로)', onPick: deskForm })) },
        el('b', '📎 양식을 여기에 끌어 놓기'), el('span', '복사본이 열리고 AI 가 빈칸을 채워요 (.hwp · .hwpx · .docx)'));
    bindDropZone(fillDrop, {
        accept: '.hwp,.hwpx,.docx', acceptDesk: true,
        onOsFiles: guarded(async ([file]) => { await osForm(file); done(); }),
        onDeskFile: guarded(async f => { await deskForm(f); done(); }),
        onReject: msg => toast(msg, 'error'),
    });
    const aiSec = el('section.hwp-shelf-sec',
        el('h4', '✦ AI 로 쓰기'),
        el('div.hwp-shelf-row',
            el('button.btn.small.primary', { type: 'button', title: '무엇을·종류·본뜰 양식·참고를 한 장에서 고르면 오른쪽 문서 창에 AI 가 바로 써요', onclick: () => maker({}) }, '📝 문서 만들기'),
            el('button.btn.small', { type: 'button', title: '내 PC 의 양식 파일을 골라 AI 로 채우기', onclick: () => formInput.click() }, '💻 양식 올리기'),
            formInput),
        el('div', { style: 'position: relative' }, fillDrop));

    // ③ 문서 목록: [만든 문서 | 양식 | 최근 파일] 하나만 골라 보기 (휴대폰 앱의 위쪽 단추처럼)
    const LISTS = [['out', '만든 문서'], ['form', '양식'], ['recent', '최근 파일']];
    let which = LISTS.some(([k]) => k === get(LIST_KEY)) ? get(LIST_KEY) : 'out';
    let data = { outputs: [], forms: [], recent: [], folder: false };
    const seg = el('div.hwp-shelf-seg', { role: 'tablist' });
    const list = el('div.hwp-shelf-list');
    const row = (name, sub, open, ...btns) => el('div.hwp-shelf-item',
        el('button.hwp-shelf-name', { type: 'button', title: `${name} — 눌러서 편집기로 열기`, onclick: guarded(async () => { await open(); done(); }) },
            el('b', name), sub ? el('span', sub) : null),
        ...btns);
    const outRow = (o, sendEval) => {
        const hwp = /\.hwpx?$/i.test(o.name);
        const xlsx = /\.xlsx$/i.test(o.name);
        const take = el('button.hwp-shelf-mini', { type: 'button', title: '내 PC 로 받기', 'aria-label': '받기', onclick: guarded(async () => download(await outputBytes(o.name), o.name)) }, '⬇');
        // D-a 만든 문서를 쪽지에: 💬 칸 '✉ 새 쪽지'에 붙여 열림 (받는 사람·내용은 선생님이, 보내기도 선생님이)
        const mail = el('button.hwp-shelf-mini', { type: 'button', title: '이 문서를 붙여 새 쪽지 쓰기 (답장에 붙이려면 쪽지 창 쓰기 칸의 📎 열린 문서 붙이기)', 'aria-label': '쪽지로',
            onclick: guarded(async () => (await import('./messenger.js')).writeWithFiles([{ output: o.name, name: o.name }])) }, '✉');
        const toEval = sendEval && /\.(hwpx?|docx|pdf|txt)$/i.test(o.name)
            ? el('button.hwp-shelf-mini', { type: 'button', title: '이 문서를 수행평가로 — [평가] 에 새 평가가 열려요', 'aria-label': '수행평가로 보내기',
                onclick: guarded(async () => sendEval({ name: o.name, bytes: new Uint8Array(await (await outputBytes(o.name)).arrayBuffer()) })) }, '📤')
            : null;
        const openFn = hwp ? () => openHwpEditor({ output: o.name })
            : xlsx ? async () => (await xlsxMod()).openXlsxEditor({ output: o.name })
            : async () => download(await outputBytes(o.name), o.name);
        return row(o.name, o.at, openFn, toEval, mail, take);
    };
    const draw = async () => {
        clear(seg, ...LISTS.map(([k, n]) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(k === which), class: k === which ? 'on' : '',
            onclick: () => { which = k; set(LIST_KEY, k); draw(); } }, n)));
        let rows = [], empty = '';
        if (which === 'out') {
            const sendEval = await evalSender();
            rows = data.outputs.slice(0, LIST_MAX).map(o => outRow(o, sendEval));
            empty = 'AI 로 채운 양식이나 편집기에서 저장한 문서가 여기에 모여요.';
        } else if (which === 'form') {
            rows = data.forms.slice(0, LIST_MAX).map(f => row(f.name, f.year ? `${f.year}학년도` : '', () => openHwpEditor({ path: f.path, name: f.name, copy: true })));
            empty = data.folder ? "업무 폴더 '양식' 폴더가 비어 있어요. 편집기 [★ 양식으로]로 넣을 수 있어요." : '왼쪽 아래 📂 업무 폴더에서 업무 폴더를 먼저 정해 주세요.';
        } else {
            rows = data.recent.slice(0, LIST_MAX).map(f => row(f.name, f.dir || '', () => openHwpEditor({ path: f.path, name: f.name, copy: true })));
            empty = data.folder ? '업무 폴더에서 읽어 둔 한글 파일이 아직 없어요.' : '왼쪽 아래 📂 업무 폴더에서 업무 폴더를 먼저 정해 주세요.';
        }
        const more = which === 'out' ? data.outputs.length : which === 'form' ? data.forms.length : data.recent.length;
        clear(list, ...(rows.length ? rows : [el('p.hwp-shelf-empty', empty)]),
            more > LIST_MAX && which !== 'out' ? el('button.hwp-shelf-more', { type: 'button', onclick: e => pickForm(e.currentTarget) }, `${more - LIST_MAX}개 더 · 찾기 ›`) : null);
    };
    const load = async () => {
        const [forms, docs] = await Promise.all([api.get('/api/hwpedit/forms').catch(() => null), api.get('/api/folderdoc').catch(() => null)]);
        data = { outputs: docs?.outputs || [], forms: forms?.forms || [], recent: forms?.recent || [], folder: !!forms?.folder };
        await draw();
    };
    const listSec = el('section.hwp-shelf-sec.grow', el('h4', '🗂 문서 목록'), seg, list);

    clear(body, start, aiSec, listSec);
    const ro = new ResizeObserver(() => layout());
    ro.observe(ed.wrap);
    const reload = guarded(load);
    loaders.add(reload);
    reload();
    layout();
    return {
        layout,
        dispose() { ro.disconnect(); loaders.delete(reload); drawer(false); },
    };
}
