// 📁 다른 폴더에 저장 — 한글·엑셀 편집기가 같이 씀 (선생님 2026-12-22 "문서 작성에서 다른 폴더에 저장하는 기능도 추가")
// - 막대 [파일] 묶음의 [다른 폴더에] (한글 Alt+V — 한컴 '다른 이름으로 저장', 엑셀 F12) → 이름 칸 + 폴더 고르기 창(folderpick.js) 하나.
// - 폴더를 누르면 바로 저장. 원래 파일은 그대로 두고, 그 뒤 저장·자동 저장은 새 파일에 이어짐.
// - 같은 이름이 있으면 덮어쓰지 않고 그 창 안에서 '이름 (2)' 로 할지 물음 (서버 desk/api/saveas.py).
// - 업무 폴더 밖(바탕화면·USB)은 맨 아래 [내 PC 의 다른 곳에…] — 브라우저 저장 창으로 사본만 남김.
import { api } from '../api.js';
import { logUse } from '../uselog.js';
import { el, clear, toast, guarded, download } from '../ui.js';
import { icon } from '../icons.js';
import { closePopover } from '../popover.js';
import { pickFolder } from '../folderpick.js';
import { folderOn } from '../store.js';

// 편집기마다 다른 것만: how = { ext, name(): 지금 이름(확장자 빼고), ref(): {path}|{output}|{}, write(choice): 서버에 저장한 답, bytes(): 내 PC 용 내용 }
export const openSaveAs = guarded(async (ed, btn, how) => {
    if (!folderOn()) return toPc(how, how.name());   // 업무 폴더를 안 쓰면 고를 폴더가 없음 → 바로 내 PC
    const info = await api.post('/api/saveas/suggest', { name: `${how.name()}${how.ext}`, ...how.ref() });
    const name = el('input.fp-find', { type: 'text', value: how.name(), maxLength: 100, spellcheck: false, 'aria-label': '저장할 이름' });
    const warn = el('div.fp-warn', { hidden: true, role: 'alert' });
    name.addEventListener('input', () => { warn.hidden = true; });
    let busy = false;
    const go = guarded(async choice => {
        const n = name.value.trim();
        if (!n) { name.focus(); return toast('저장할 이름을 적어 주세요.', 'error'); }
        if (busy) return;   // 두 번 눌러도 한 번만
        busy = true;
        try {
            const r = await how.write({ name: n, dir: choice.dir || '', new_name: choice.newName || '', make: !!choice.make });
            if (r.exists) {
                clear(warn, el('span', `그 폴더에 '${r.name}' 이(가) 이미 있어요.`),
                    el('button.btn.small.primary', { type: 'button', onclick: () => { name.value = r.free; warn.hidden = true; go({ dir: r.dir }); } }, `'${r.free}' 로 저장`));
                warn.hidden = false;
                name.select();
                return;
            }
            closePopover();
            how.back?.();   // 문서로 초점을 돌려 바로 이어 쓰고 단축키가 먹게
            toast(`📁 업무 폴더 ${r.path.replace(/\//g, ' › ')} 에 저장했어요. 이제부터 이 파일에 이어 저장되고, 원래 파일은 그대로예요.`, 'ok', 6000);
        } finally { busy = false; }
    });
    const anchor = btn?.offsetParent ? btn : null;   // 막대를 접어 두고 단축키로 열면 화면 가운데
    pickFolder(anchor, info, go, {
        title: '다른 폴더에 저장', keep: true,
        head: [el('label.fp-sec.small.muted', '이름'), el('div.fp-name-row', name, el('span.small.muted', how.ext)), warn,
            el('p.small.muted.fp-hint', '폴더를 누르면 바로 저장돼요.')],
        foot: el('button.fp-newbtn', { type: 'button', title: '업무 폴더 밖(바탕화면·USB 등)에 사본을 저장해요. 이 편집기는 지금 파일에 이어서 저장해요',
            onclick: () => { const n = name.value.trim() || how.name(); closePopover(); toPc(how, n); } }, icon('pc'), '내 PC 의 다른 곳에 사본 저장…'),
    });
    name.select();
});

const toPc = guarded(async (how, name) => {
    const file = `${name}${how.ext}`;
    if (!window.showSaveFilePicker) return download(new Blob([await how.bytes()]), file);
    let h;
    try { h = await window.showSaveFilePicker({ suggestedName: file }); } catch (e) {
        if (e.name === 'AbortError') return;   // 저장 창에서 [취소]
        throw e;
    }
    const data = await how.bytes();
    const w = await h.createWritable();
    await w.write(data);
    await w.close();
    const size = (await h.getFile()).size;   // 쓴 만큼 파일에 있는지 (앱 점검)
    logUse(size === (data.size ?? data.byteLength) ? 'done' : 'fail', 'PC 에 사본 저장');
    toast(`내 PC 에 '${h.name}' 사본을 저장했어요.`, 'ok', 5000);
});

// ---- 한글 ----
export function saveAsHwp(ed) {
    const ext = `.${ed.ext}`;
    return openSaveAs(ed, ed.saveAsBtn, {
        ext,
        name: () => (ed.savedName || ed.saveName()).replace(/\.hwpx?$/i, ''),
        ref: () => { const p = ed.placeRef(); return p?.path ? { path: p.path } : p?.output ? { output: p.output } : {}; },
        back: () => (ed.caret ? ed.ime : ed.desk).focus({ preventScroll: true }),
        bytes: async () => { const d = await ed.fileBytes(); ed.warnLoss(false); return d; },
        write: async choice => {
            if (ed.saving) await ed.saving.catch(() => {});   // 저장 중이면 끝난 뒤
            let rev;
            const job = (async () => {
                const wait = ed.fileBytes();
                rev = ed.rev;   // 이 내용이 저장됨 — 그 뒤 고친 것은 계속 '저장 전'
                return api.postBytes('/api/hwpedit/saveas', { ...choice, ext: ed.ext, ...ed.lossNote() }, await wait);
            })();
            ed.saving = job;   // 그 사이 자동 저장이 옛 파일에 쓰지 않게
            try {
                const r = await job;
                if (!r.ok) return r;
                ed.docId = r.doc; ed.baseSha = r.sha || ''; ed.conflict = false;
                ed.applySaved(r);
                ed.warnLoss(false);
                Object.assign(ed, { savedRev: rev, savedAt: { time: new Date(), auto: false }, autoErr: null, dirtySince: 0, fails: 0, retryAt: 0 });
                return r;
            } finally {
                ed.saving = null;
                ed.status();
                if (ed.saveAgain) { ed.saveAgain = false; ed.save(); }
            }
        },
    });
}

// ---- 엑셀 ----
export function saveAsXlsx(ed) {
    if (!ed.loaded) return;
    if (ed.editing) ed.finishEdit(true);
    return openSaveAs(ed, ed.saveAsBtn, {
        ext: '.xlsx',
        name: () => (ed.savedName || ed.name).replace(/\.xlsx$/i, ''),
        ref: () => (ed.targetPath || ed.source === 'folder' ? { path: ed.targetPath || ed.src.path }
            : ed.targetOutput || ed.source === 'output' ? { output: ed.targetOutput || ed.src.output } : {}),
        back: () => ed.focusGrid(),
        bytes: async () => (await ed.exportBytes()).blob(),
        write: choice => ed.writeAs(choice),
    });
}
