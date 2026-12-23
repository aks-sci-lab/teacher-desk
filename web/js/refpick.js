// 📎 AI 에게 줄 참고 파일 고르기 — 공통 부품 (선생님 2026-12-22 "참고해야 할 파일이 있는지 선택하게 하고 분석 … 이건 공통 규칙").
// - createRefList: 체크하는 추천 파일 목록([관련도 순][최신 순] 탭 + 업무 폴더에서 찾기). AI 에 자료를 주는 화면은 이것을 부르고 따로 만들지 않음.
// - createRefGate: AI 채팅창이 씀. 자료가 필요한 질문이면(서버 desk/refpick.py) 답 자리에 카드 한 장 → 고른 파일을 첨부 칩으로 붙여 분석.
//   답 아래에는 무엇을 참고했는지(길면 얼마나 보냈는지) 적음. 이미 파일을 붙였으면 묻지 않고 이어지는 질문도 그 파일로 답함.
//   카드에서 고른 파일이 남아 있어도 다른 자료 이야기로 바뀌면 다시 물음.
import { api } from './api.js';
import { el, clear } from './ui.js';
import { fileIcon } from './fileicon.js';
import { fileActs } from './filerow.js';
import { makeDeskFileDraggable } from './filedrag.js';
import { sortTabs } from './recsort.js';

const ACCEPT = '.xlsx,.pdf,.hwp,.hwpx,.docx,.csv,.txt,.md,.html,.htm';
const SHOWN = 4;
const dateOf = t => { if (!t) return ''; const d = new Date(t * 1000); return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`; };

// files: 서버 추천 [{ path, name, dir, mtime, why[], preset, empty }] · max: 고를 수 있는 수 · onChange(고른 수)
// title: 목록 이름, sort: [관련도 순][최신 순] 탭을 둘지 (폴더 하나의 파일 목록처럼 이미 최신 순이면 끔)
export function createRefList({ files, max = 5, onChange, title = '업무 폴더 추천', sort = true }) {
    const picked = new Map();   // path → 파일. 탭을 바꾸거나 찾아도 그대로 남음
    for (const f of files) if (f.preset && picked.size < max) picked.set(f.path, f);
    let found = null;           // 찾기 결과 (없으면 추천)
    let all = false;
    const list = el('div.rfp-list');
    const note = el('p.small.muted.rfp-note', { role: 'status', hidden: true });
    const say = t => { note.textContent = t; note.hidden = !t; };

    const row = f => {
        const acts = fileActs(f, { noAi: true });
        const box = el('input', { type: 'checkbox', checked: picked.has(f.path), disabled: !!f.empty });
        box.onchange = () => {
            if (box.checked && picked.size >= max) { box.checked = false; say(`한 번에 ${max}개까지 고를 수 있어요.`); return; }
            if (box.checked) picked.set(f.path, f); else picked.delete(f.path);
            say('');
            onChange?.(picked.size);
        };
        const why = Array.isArray(f.why) ? f.why : [];
        const node = el(`div.rfp-row${f.empty ? '.empty' : ''}`, { oncontextmenu: acts.menu },
            el('label.rfp-pick', { title: `${f.dir ? `${f.dir.replace(/\//g, ' › ')} › ` : ''}${f.name}` }, box, fileIcon(f.name),
                el('span.rfp-main', el('b.rfp-name', f.name), el('span.rfp-sub', [dateOf(f.mtime), ...why].filter(Boolean).join(' · ')))),
            el('button.dock-copy.rfp-open', { type: 'button', title: '떠 있는 문서 창으로 열어 보기', 'aria-label': `${f.name} 열어 보기`, onclick: acts.open }, '열기'));
        makeDeskFileDraggable(node, acts.file);
        return node;
    };
    const paint = () => {
        const src = found || files;
        const sorted = tabs.sort(src);
        // 접혀 있어도 고른 파일은 늘 보임
        const show = all || found ? sorted : sorted.filter((f, i) => i < SHOWN || picked.has(f.path));
        const extra = found ? [...picked.values()].filter(p => !src.some(f => f.path === p.path)) : [];
        tabs.node.hidden = src.length < 2 || !(sort || found);
        clear(list, ...extra.map(row), ...show.map(row),
            show.length < sorted.length ? el('button.upk-ver.rfp-more', { type: 'button', onclick: () => { all = true; paint(); } }, `${sorted.length - show.length}개 더 보기`) : null,
            src.length ? null : el('p.small.muted', '맞는 파일을 못 찾았어요. 다른 낱말로 찾아 보세요.'));
    };
    const tabs = sortTabs(paint);
    const find = el('input.fp-find', { type: 'search', placeholder: '다른 파일 찾기 (파일 이름)', 'aria-label': '업무 폴더에서 다른 파일 찾기' });
    let timer = 0, seq = 0;
    find.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(async () => {
            const my = ++seq, q = find.value.trim();
            let r = null;
            if (q) {
                try { r = (await api.get(`/api/uploadpick/suggest?${new URLSearchParams({ kind: 'ai', accept: ACCEPT, q })}`)).files; }
                catch (e) { if (my === seq) say(e.message); return; }
            }
            if (my !== seq) return;
            // 찾다가 고른 파일은 찾는 말을 지워도 추천 목록에 남게 더함
            for (const f of picked.values()) if (!files.some(x => x.path === f.path)) files.push(f);
            found = r;
            paint();
        }, 250);
    });
    paint();
    return { node: el('div.rfp', el('div.rfp-head', el('span.small.muted', title), tabs.node), list, find, note), picked: () => [...picked.values()], say };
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
        const list = createRefList({ files: r.files, onChange: label });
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
