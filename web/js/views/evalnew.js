// [평가 만들기] 창 (2026-12-28, 선생님 "작성한 문서를 평가탭에서 수행평가에 사용할 수 있게") — 새 평가는 모두 이 창 하나로:
// ① 어떤 문서로(빈 평가 · 앱이 만든 문서 · 업무 폴더나 내 PC 문서, 끌어 놓기) ② 어느 평가에(문서 창에서 왔으면 앱이 짐작해 골라 둠)
// ③ 태블릿·종이를 누르면 끝. 과목 카드에서 열면 ②는 이미 정해져 있어 안 보임.
// 문서 → 평가는 서버 /api/evalwb/from-doc (내용이 있는 평가는 덮어쓰지 않고 하나 더 만듦), 짐작은 desk/evalplace.py.
import { api } from '../api.js';
import { el, clear, modal, toast } from '../ui.js';
import { fileIcon } from '../fileicon.js';
import { bindDropZone, matchesAccept } from '../filedrag.js';
import { openUploadPick } from '../uploadpick.js';
import { modeCard } from './evalwb-mode.js';

export const DOC_ACCEPT = '.hwp,.hwpx,.docx,.pdf,.txt';
const LATER = '';
const placeKey = p => (p.area_id ? `a${p.area_id}` : `s${p.subject_id}`);
export const placeName = p => [p.label, p.title].filter(Boolean).join(' ') || '과목에만 붙이기 (계획서 줄이 없어요)';

const bytesOf = async blob => new Uint8Array(await blob.arrayBuffer());
// 문서 하나 { name, bytes } | { name, output }(만든 문서) | { name, path }(업무 폴더) → 내용
async function readDoc(d) {
    if (d.bytes) return d.bytes;
    const res = await api.get(d.output ? `/api/folderdoc/output?name=${encodeURIComponent(d.output)}`
        : `/api/uploadpick/file?${new URLSearchParams({ path: d.path, kind: 'eval-doc' })}`);
    return bytesOf(await res.blob());
}

// 카드에 문서를 끌어 놓으면 fn({ name, … }) — 바탕화면 파일과 업무 폴더 창의 파일 모두
export function docDrop(node, fn) {
    bindDropZone(node, {
        accept: DOC_ACCEPT, acceptDesk: true, activeClass: 'drop-on',
        onOsFiles: async ([f]) => fn({ name: f.name, bytes: await bytesOf(f) }),
        onDeskFile: f => fn({ name: f.name, path: f.path }),
        onReject: msg => toast(msg, 'error'),
    });
    return node;
}

// area: 계획서 줄 { id, label, title } · doc: 들고 온 문서 · fill: 문서로 채울 빈 평가 { mode, area_id }
// → { mode, doc: { name, bytes } | null, place: { area_id, subject_id } } | null(닫음)
export function askNew({ area = null, doc = null, fill = null } = {}) {
    return new Promise(resolve => {
        let done = false;
        let cur = null;       // 고른 문서 { name, bytes, … }
        let ready = true;     // 문서를 다 읽었는지 (읽는 동안 태블릿·종이를 못 누름)
        let seq = 0;
        let places = [];
        let used = false;     // 이 줄(area)에 내용이 있는 평가가 이미 있음
        const finish = v => { if (!done) { done = true; resolve(v); } };
        const docs = el('div.evn-docs');
        const placeSel = el('select.input', { 'aria-label': '어느 평가에 쓸까요', onchange: () => note() });
        const placeBox = el('div.evn-place', { hidden: true }, el('b', '어느 평가에 쓸까요?'), placeSel);
        const status = el('p.small.muted.evn-note', { role: 'status' });
        const cards = el('div.wbm-cards.evn-cards');
        const say = (t, bad = false) => { status.textContent = t; status.classList.toggle('bad', bad); };
        const picked = () => places.find(p => placeKey(p) === placeSel.value) || null;

        const note = () => {
            if (!ready || (fill && !cur)) return;
            const p = area || picked();
            if (!cur) say('빈 평가로 시작하면 다음 화면에서 계획서 줄로 AI 초안을 만들거나 직접 써요.');
            else if (area ? used : p?.used) say('이 줄에는 이미 평가가 있어요. 그 평가는 그대로 두고 새 평가를 하나 더 만들어요.');
            else if (!area && !fill && !p) say('과목에 안 붙은 평가로 만들어요. [평가]에서 나중에 계획서 줄에 붙일 수 있어요.');
            else say('AI 가 이 문서의 문항을 학생 답 칸과 채점 기준표로 바꿔 보여 드려요. 원본 문서도 평가에 같이 붙어요.');
        };
        const lock = v => { ready = !v; cards.querySelectorAll('button').forEach(b => { b.disabled = v; }); };

        function paintPlaces(r) {
            places = r.places;
            const groups = new Map();
            for (const p of places) {
                const g = [p.subject, p.grade, p.term].filter(Boolean).join(' · ');
                groups.set(g, [...(groups.get(g) || []), p]);
            }
            clear(placeSel, el('option', { value: LATER }, '나중에 붙이기'),
                [...groups].map(([g, list]) => el('optgroup', { label: g }, list.map(p =>
                    el('option', { value: placeKey(p) }, `${p.subject} · ${placeName(p)}${p.used ? ' (평가 있음)' : ''}`)))));
            placeSel.value = r.pick ? placeKey(r.pick) : LATER;
            placeBox.hidden = !places.length;
        }

        async function choose(d) {
            const my = ++seq;
            cur = d;
            paintDocs();
            placeBox.hidden = true;
            if (!d) { lock(false); note(); return; }
            lock(true);
            say('문서를 읽는 중…');
            try {
                if (!matchesAccept(d.name, DOC_ACCEPT)) throw new Error('한글(.hwp·.hwpx)·워드(.docx)·PDF·글(.txt) 문서만 쓸 수 있어요.');
                d.bytes = await readDoc(d);
                const ex = await api.postBytes('/api/ai/chat/extract', { name: d.name }, d.bytes);
                if (!ex.text) throw new Error('이 문서에서 글자를 읽지 못했어요. 스캔한 PDF 라면 한글·워드 원본을 골라 주세요.');
                if (!area && !fill) {
                    const r = await api.post('/api/evalwb/places', { name: d.name, text: ex.text.slice(0, 6000) });
                    if (my === seq) paintPlaces(r);
                }
            } catch (e) {
                if (my === seq) say(e.message || String(e), true);
                return;
            }
            if (my !== seq) return;
            lock(false);
            note();
        }

        let made = [];
        const row = (label, sub, on, onclick, ico = null) => el(`button.evn-doc${on ? '.on' : ''}`, { type: 'button', role: 'radio', 'aria-checked': String(on), onclick },
            ico, el('span.evn-doc-main', el('b', label), sub ? el('span.small.muted', sub) : null));
        function paintDocs() {
            const other = cur && !made.some(m => m.name === cur.output) ? cur : null;
            clear(docs,
                doc || fill ? null : row('빈 평가로 시작', '', !cur, () => choose(null)),
                other ? row(other.name, other.path ? '업무 폴더' : '', true, () => {}, fileIcon(other.name)) : null,
                doc ? null : made.map(m => row(m.name, `앱이 만든 문서 · ${m.at}`, cur?.output === m.name, () => choose({ name: m.name, output: m.name }), fileIcon(m.name))),
                el('button.btn.small.evn-find', { type: 'button', title: '업무 폴더에서 찾거나 내 PC 에서 고르기. 이 창에 끌어 놓아도 돼요', onclick: e => find(e.currentTarget) },
                    doc ? '다른 문서 고르기…' : '업무 폴더·내 PC 에서 고르기…'));
        }
        const pc = el('input', { type: 'file', accept: DOC_ACCEPT, hidden: true, onchange: async () => {
            const f = pc.files[0];
            pc.value = '';
            if (f) choose({ name: f.name, bytes: await bytesOf(f) });
        } });
        const find = anchor => openUploadPick(anchor, { accept: DOC_ACCEPT, multiple: false, act: '고르기', title: '수행평가로 쓸 문서 고르기',
            give: async ([f]) => { if (f) choose({ name: f.name, bytes: await bytesOf(f) }); }, pc: () => pc.click() }, 'eval-doc');

        const body = el('div.wbm.evn', el('div.evn-sec', el('b', doc ? '이 문서로' : '무엇으로 만들까요?'), docs, pc), placeBox,
            el('b', '어떻게 치를까요?'), cards, status);
        clear(cards, ['tablet', 'paper'].map(k => modeCard(k, { pick: (fill?.mode || 'tablet') === k, onclick: () => {
            const p = area ? { area_id: area.id } : picked();
            finish({ mode: k, doc: cur && { name: cur.name, bytes: cur.bytes }, place: { area_id: p?.area_id || null, subject_id: p && !p.area_id ? p.subject_id : null } });
            box.close();
        } })));
        docDrop(body, choose);
        const box = modal({ title: fill ? '문서로 이 평가 채우기' : area ? `평가 만들기 — ${placeName(area)}` : doc ? '이 문서를 수행평가로' : '평가 만들기',
            wide: true, guard: false, onClose: () => finish(null), body });
        paintDocs();
        if (fill && !doc) { lock(true); say('문서를 고르면 태블릿·종이를 누를 수 있어요.'); } else note();
        if (doc) choose({ ...doc });
        const line = area?.id || fill?.area_id;
        api.get(`/api/evalwb/docs${line ? `?area=${line}` : ''}`).then(r => { made = r.docs || []; used = !!r.used; paintDocs(); note(); }).catch(() => { /* 목록이 없어도 [고르기]로 */ });
    });
}
