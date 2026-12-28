// 📎 AI 에게 줄 참고 파일 고르기 — 공통 부품 (선생님 2026-12-22 "참고해야 할 파일이 있는지 선택하게 하고 분석 … 이건 공통 규칙").
// - createRefList: 체크하는 추천 파일 목록([관련도 순][최신 순] 탭 + 업무 폴더에서 찾기 + 파일·폴더 직접 지정: 찾기·[폴더]·업무 폴더 창에서 끌어 놓기, 선생님 12-28). AI 에 자료를 주는 화면은 이것을 부르고 따로 만들지 않음.
// - createRefGate: AI 채팅창이 씀. 자료가 필요한 질문이면(서버 desk/refpick.py) 답 자리에 카드 한 장 → 고른 파일을 첨부 칩으로 붙여 분석.
//   답 아래에는 무엇을 참고했는지(길면 얼마나 보냈는지) 적음. 이미 파일을 붙였으면 묻지 않고 이어지는 질문도 그 파일로 답함.
//   카드에서 고른 파일이 남아 있어도 다른 자료 이야기로 바뀌면 다시 물음.
import { api } from './api.js';
import { el, clear } from './ui.js';
import { fileIcon } from './fileicon.js';
import { fileActs } from './filerow.js';
import { bindDropZone, bindFolderDrop, makeDeskFileDraggable } from './filedrag.js';
import { icon } from './icons.js';
import { sortTabs } from './recsort.js';

const ACCEPT = '.xlsx,.pdf,.hwp,.hwpx,.docx,.csv,.txt,.md,.html,.htm';
const READS = /\.(?:xlsx|pdf|hwpx?|docx|csv|txt|md|html?)$/i;
// 업무 폴더 안 폴더 [{ path, name }] — 폴더 창 왼쪽 나무와 같은 것
const allDirs = async () => { const out = [], walk = ns => { for (const n of ns) { out.push({ path: n.path, name: n.name }); walk(n.children || []); } }; walk((await api.get('/api/filetags/folders')).folders || []); return out; };
const dateOf = t => { if (!t) return ''; const d = new Date(t * 1000); return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`; };

// files: 서버 추천 [{ path, name, dir, mtime, why[], preset, empty }] · max: 고를 수 있는 수 · onChange(고른 수)
// title: 목록 이름, sort: [관련도 순][최신 순] 탭을 둘지 (폴더 하나의 파일 목록처럼 이미 최신 순이면 끔)
// task(): 무엇에 쓸 자료인지(질문·할 일) — 폴더를 지정하면 그 안에서 이것과 관련 있는 파일만 체크함. folders: 폴더를 지정할 수 있는지
// hide(파일): 목록에서 숨길 것 · act(파일): 줄 끝에 더 붙일 단추 (문서 만들기 카드의 [양식으로])
// shown: 접어 둘 때 보일 수
// 돌려줌 { node, picked(), say(글), repaint(), drop(경로): 체크 풀기, addFile(파일): 골라 넣기, addFolder(폴더): 폴더 지정 }
export function createRefList({ files, max = 5, onChange, title = '업무 폴더 추천', sort = true, task = () => '', folders = true, hide = () => false, act = null, shown = 4 }) {
    const picked = new Map();   // path → 파일. 탭을 바꾸거나 찾아도 그대로 남음
    const auto = new Set();     // 앱이 미리 체크한 것 (선생님이 만지면 빠짐)
    const preset = list => { for (const f of list) if (f.preset && !hide(f) && picked.size < max && !picked.has(f.path)) { picked.set(f.path, f); auto.add(f.path); } };
    preset(files);
    const scopes = [];          // 지정한 폴더 [{ dir, files, note }] — 있으면 추천 대신 그 폴더들의 파일
    let found = null;           // 찾기 결과 (없으면 추천)
    let all = false;
    const list = el('div.rfp-list');
    const chips = el('div.rfp-dirs', { hidden: true });
    const note = el('p.small.muted.rfp-note', { role: 'status', hidden: true });
    const say = t => { note.textContent = t; note.hidden = !t; };
    const changed = () => onChange?.(picked.size);
    const full = () => say(`한 번에 ${max}개까지 고를 수 있어요. 다른 것의 체크를 먼저 꺼 주세요.`);

    const row = f => {
        const acts = fileActs(f, { noAi: true });
        const box = el('input', { type: 'checkbox', checked: picked.has(f.path), disabled: !!f.empty });
        box.onchange = () => {
            if (box.checked && picked.size >= max) { box.checked = false; full(); return; }
            auto.delete(f.path);
            if (box.checked) picked.set(f.path, f); else picked.delete(f.path);
            say('');
            changed();
        };
        const why = Array.isArray(f.why) ? f.why : [];
        const more = act?.(f);
        const node = el(`div.rfp-row${f.empty ? '.empty' : ''}${act ? '.acts' : ''}`, { oncontextmenu: acts.menu },
            el('label.rfp-pick', { title: `${f.dir ? `${f.dir.replace(/\//g, ' › ')} › ` : ''}${f.name}` }, box, fileIcon(f.name),
                el('span.rfp-main', el('b.rfp-name', f.name), el('span.rfp-sub', (act ? [...why, dateOf(f.mtime)] : [dateOf(f.mtime), ...why]).filter(Boolean).join(' · ')))),
            more,
            el('button.dock-copy.rfp-open', { type: 'button', title: '떠 있는 문서 창으로 열어 보기', 'aria-label': `${f.name} 열어 보기`, onclick: acts.open }, '열기'));
        makeDeskFileDraggable(node, acts.file);
        return node;
    };
    const folderRow = d => el('button.rfp-dir', { type: 'button', title: `${d.path.replace(/\//g, ' › ')} 폴더에서 참고할 파일 고르기`, onclick: () => { find.value = ''; found = null; addFolder(d.path); } },
        icon('folder'), el('b', d.path.replace(/\//g, ' › ')), el('span.small.muted', '이 폴더에서 고르기'));
    const once = list => { const seen = new Set(); return list.filter(f => !seen.has(f.path) && seen.add(f.path)); };
    const paint = () => {
        const src = (found?.files || (scopes.length ? once(scopes.flatMap(s => s.files)) : files)).filter(f => !hide(f));
        const sorted = tabs.sort(src);
        // 접혀 있어도 고른 파일은 늘 보임
        const show = all || found ? sorted : sorted.filter((f, i) => i < shown || picked.has(f.path));
        const extra = found || scopes.length ? [...picked.values()].filter(p => !src.some(f => f.path === p.path)) : [];
        tabs.node.hidden = src.length < 2 || !(sort || found);
        clear(list, ...(found?.dirs || []).map(folderRow), ...extra.map(row), ...show.map(row),
            show.length < sorted.length ? el('button.upk-ver.rfp-more', { type: 'button', onclick: () => { all = true; paint(); } }, `${sorted.length - show.length}개 더 보기`) : null,
            src.length || extra.length || found?.dirs.length ? null : el('p.small.muted', found ? '맞는 파일을 못 찾았어요. 다른 낱말로 찾아 보세요.' : '추천할 파일이 없어요. 찾거나 업무 폴더 창에서 끌어 놓으세요.'));
        chips.hidden = !scopes.length;
        clear(chips, ...scopes.map(s => el('span.rfp-dirchip', { title: s.dir.replace(/\//g, ' › ') }, icon('folder'), el('span', s.dir.split('/').pop() || '업무 폴더'),
            el('button', { type: 'button', title: '이 폴더 빼기', 'aria-label': `${s.dir} 폴더 빼기`, onclick: () => dropFolder(s) }, '✕'))),
        ...scopes.map(s => s.note).filter(Boolean).map(n => el('span.small.muted', n)));
    };
    const tabs = sortTabs(paint);

    function dropFolder(s) {
        scopes.splice(scopes.indexOf(s), 1);
        for (const f of s.files) if (auto.has(f.path)) { auto.delete(f.path); picked.delete(f.path); }   // 직접 체크한 것은 남김
        if (!scopes.length) preset(files);
        say(''); paint(); changed();
    }
    // 폴더 지정: 모두 보내지 않고 관련 있는 것만 체크해 보여 줌. 학생 정보가 있을 수 있는 파일은 꺼 두고 오래된 문서는 뺌 (desk/docsource.py)
    async function addFolder(dir) {
        if (scopes.some(s => s.dir === dir)) { paint(); return; }
        say('폴더에서 관련 있는 파일을 고르는 중…');
        let r;
        try { r = await api.post('/api/docmake/folder', { dir, task: (task() || '').slice(0, 2000) || '참고 자료' }); }
        catch (e) { paint(); say(e.message); return; }
        if (!scopes.length) for (const p of auto) { picked.delete(p); }   // 처음 지정하면 앱이 미리 체크한 추천은 비킴
        if (!scopes.length) auto.clear();
        scopes.push({ dir, files: r.files, note: [r.student && `학생 정보가 있을 수 있는 ${r.student}개는 꺼 뒀어요.`, r.old && `2년 넘은 문서 ${r.old}개는 뺐어요.`].filter(Boolean).join(' ') });
        const before = picked.size;
        preset(r.files);
        all = false;
        paint(); changed();
        say(picked.size > before ? '' : picked.size >= max ? `이미 ${max}개를 골라 이 폴더에서는 체크하지 않았어요.` : '저절로 체크할 만한 파일이 없어요. 직접 골라 주세요.');
    }
    // 파일 지정: 업무 폴더 창에서 끌어 놓은 것. 목록 맨 위에 체크된 채로
    function addFile(f) {
        if (!READS.test(f.name)) { say(`${f.name} 은(는) AI 가 글을 읽지 못하는 파일이에요.`); return false; }
        if (picked.has(f.path)) return true;
        if (picked.size >= max) { full(); return false; }
        const known = [...files, ...scopes.flatMap(s => s.files)].find(x => x.path === f.path);
        const one = known || { ...f, dir: f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '', why: ['직접 넣음'] };
        if (!known) files.unshift(one);
        picked.set(f.path, one);
        say(''); paint(); changed();
        return true;
    }
    const find = el('input.fp-find', { type: 'search', placeholder: folders ? '다른 파일·폴더 이름으로 찾기' : '다른 파일 찾기 (파일 이름)', 'aria-label': folders ? '업무 폴더에서 다른 파일이나 폴더 찾기' : '업무 폴더에서 다른 파일 찾기' });
    let timer = 0, seq = 0;
    find.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(async () => {
            const my = ++seq, q = find.value.trim();
            let r = null;
            if (q) {
                try {
                    const [hit, dirs] = await Promise.all([api.get(`/api/uploadpick/suggest?${new URLSearchParams({ kind: 'ai', accept: ACCEPT, q })}`), folders ? allDirs().catch(() => []) : []]);
                    const words = q.toLowerCase().split(/\s+/);
                    r = { files: hit.files, dirs: dirs.filter(d => words.every(w => d.name.toLowerCase().includes(w))).slice(0, 3) };
                } catch (e) { if (my === seq) say(e.message); return; }
            }
            if (my !== seq) return;
            // 찾다가 고른 파일은 찾는 말을 지워도 추천 목록에 남게 더함
            for (const f of picked.values()) if (!files.some(x => x.path === f.path)) files.push(f);
            found = r;
            paint();
        }, 250);
    });
    const dirBtn = folders ? el('button.btn.small.rfp-dirbtn', { type: 'button', title: '폴더를 고르면 그 안에서 관련 있는 파일을 골라 보여 줘요 (업무 폴더 창에서 끌어 놓아도 돼요)', onclick: async () => {
        let dirs;
        try { dirs = await allDirs(); } catch (e) { say(e.message); return; }
        const { pickFolder } = await import('./folderpick.js');
        pickFolder(dirBtn, { dirs: dirs.map(d => d.path) }, ({ dir }) => addFolder(dir), { title: '어느 폴더를 참고할까요?', make: false });
    } }, icon('folder'), '폴더') : null;
    const node = el('div.rfp', el('div.rfp-head', el('span.small.muted', title), tabs.node), chips, list, el('div.rfp-find', find, dirBtn), note);
    bindDropZone(node, { acceptDesk: true, acceptOs: false, activeClass: 'rfp-over', nested: true, onDeskFiles: async fs => { for (const f of fs) if (!addFile(f)) break; } });
    if (folders) bindFolderDrop(node, addFolder, 'rfp-over');
    paint();
    return { node, picked: () => [...picked.values()], say, repaint: paint, addFile, addFolder, drop: path => { picked.delete(path); auto.delete(path); paint(); changed(); } };
}

// d: { bubble, question, busy(), files(첨부 칩: used·addDeskFile·drop), menu(), resend(text), scroll() }
// ask(text) → true 면 카드가 질문을 맡음(고르거나 '파일 없이'면 resend 로 다시 보냄)
export function createRefGate(d) {
    let open = null;          // 지금 떠 있는 카드 { go, close }
    let declined = new Set(); // '파일 없이' 로 답 받은 추천: 같은 파일만 또 나오면 다시 묻지 않음
    const ids = r => r.files.map(f => f.path);

    async function lookup(text) {
        try { return await api.post('/api/ai/refs', { question: text, menu: d.menu() }); } catch { return null; }   // 못 찾아도 질문은 그대로 감
    }

    function show(text, r) {
        open?.close();
        const mine = d.bubble('me', text);
        d.question.value = '';
        const had = d.files.used().map(f => f.path).filter(Boolean);   // 앞 카드에서 골라 아직 붙어 있는 파일
        const go = el('button.btn.primary.small', { type: 'button', onclick: () => run() });
        const skip = el('button.btn.small', { type: 'button', onclick: () => { if (waiting()) return; ids(r).forEach(p => declined.add(p)); done(); } }, had.length ? '붙어 있는 파일로 묻기' : '파일 없이 묻기');
        const label = () => {
            const n = (list?.picked().length || 0);
            go.textContent = n ? `고른 파일 ${n}개로 답 받기` : '파일을 골라 주세요';
            go.disabled = !n;
        };
        const list = createRefList({ files: r.files, onChange: label, task: () => text });
        const card = d.bubble('ai', '').node;
        card.classList.add('dock-msg-card', 'rfp-card');
        clear(card, el('b.rfp-title', '어떤 파일을 참고할까요?'), list.node, el('div.rfp-foot', go, skip));
        const self = { on: () => card.isConnected, close: () => { mine.node.remove(); card.remove(); if (open === self) open = null; }, run: () => run() };
        const waiting = () => { const b = d.busy(); if (b) list.say('앞의 답을 기다리는 중이에요. 답이 나오면 다시 눌러 주세요.'); return b; };
        const done = () => { self.close(); d.resend(text); };
        async function run() {
            const want = list.picked();
            if (!want.length || go.disabled || waiting()) return;
            go.disabled = skip.disabled = true;
            go.textContent = '파일을 읽는 중…';
            d.files.drop(had.filter(p => !want.some(f => f.path === p)));
            for (const f of want) if (!had.includes(f.path)) await d.files.addDeskFile(f);
            skip.disabled = false;
            if (!card.isConnected) return;
            if (!d.files.used().some(u => want.some(f => f.path === u.path))) {   // 하나도 못 읽음
                label();
                list.say('고른 파일을 읽지 못했어요. 다른 파일을 고르거나 파일 없이 물어보세요.');
                return;
            }
            done();
        }
        label();
        open = self;
        d.scroll();
        go.focus?.();
    }

    return {
        // 질문 칸이 빈 채 Enter: 떠 있는 카드의 고른 파일로
        enter() { if (open?.on()) open.run(); },
        close() { open?.close(); },
        reset() { open = null; declined = new Set(); },
        async ask(text) {
            const r = await lookup(text);
            open?.close();
            const on = d.files.used().map(f => f.path);
            if (!r?.need || ids(r).every(p => declined.has(p)) || r.files.some(f => f.preset && on.includes(f.path))) return false;
            show(text, r);
            return true;
        },
        // 답 아래 '참고한 파일' 줄. sent: 서버가 알려 준 보낸 글자 수
        used(items, sent = [], asked = false) {
            if (!items.length) return asked ? el('div.dock-note.rfp-used', '📎 참고한 파일 없이 답했어요') : null;
            return el('div.dock-note.rfp-used', el('span', '📎 참고한 파일'), ...items.map((it, i) => {
                const s = sent[i];
                const part = s && s.sent < it.chars ? ` (${it.chars.toLocaleString()}자 중 관련된 ${s.sent.toLocaleString()}자)` : '';
                const name = `${it.name}${part}`;
                return it.path ? el('button.dock-copy', { type: 'button', title: `${it.name} 열기`, onclick: fileActs(it).open }, name) : el('span', name);
            }));
        },
    };
}
