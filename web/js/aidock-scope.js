// 오른쪽 AI 채팅창 — 메뉴별 대화 (0.6.142, 선생님 2026-12-04 "채팅창 ai의 컨텍스트는 메뉴마다 분리")
// - 브리핑·메신저·평가… 메뉴마다 대화가 따로. 메뉴로 돌아오면 그 대화가 그대로(카드·단추까지) 다시 보임.
// - 문서 탭이 앞에 있으면 예전처럼 그 문서 대화(aidock-docs.js).
// - 메뉴와 상관없는 질문은 위 띠의 [일반 대화] 로. 설정·AI 질문 메뉴는 늘 일반 대화.
// - 다른 메뉴 대화는 단추 없이 서버(desk/chatctx.py)가 질문과 관계있을 때만 골라 붙임.
import { api } from './api.js';
import { el, clear } from './ui.js';
import { activeTabInfo, menuList } from './shell.js';

const currentViewId = () => document.getElementById('app')?.dataset.view || '';
const viewLabel = id => menuList().find(m => m.id === id)?.label || '';

const GENERAL_VIEWS = new Set(['', 'ai', 'settings', 'search']);

export function createMenuScope({ docScope, snapshot, restore, showSaved, fresh, isEmpty, isBusy }) {
    const cache = new Map();   // 범위 열쇠 → { conv, turns, nodes } (이 창을 켜 둔 동안만)
    let key = null;
    let cur = { key: 'menu:', menu: '', doc: null, base: '' };
    let general = false;       // 이 메뉴에서 [일반 대화] 로 바꿔 둠 (메뉴를 바꾸면 풀림)
    let pending = false;       // 답을 기다리는 동안 메뉴를 바꾸면, 끝난 뒤 바꿈
    let seq = 0;
    const bar = el('div.dock-scope');

    const labelOf = menu => (menu ? (viewLabel(menu) || menu) : '일반 대화');

    function compute() {
        const t = activeTabInfo();
        const view = t?.view || currentViewId() || '';
        const base = GENERAL_VIEWS.has(view) ? '' : view;
        if (t?.doc) return { key: `doc:${t.doc.key}`, doc: t.doc, menu: view, base };
        if (general || !base) return { key: 'menu:', doc: null, menu: '', base };
        return { key: `menu:${base}`, doc: null, menu: base, base };
    }

    function renderBar() {
        bar.hidden = !!cur.doc;
        if (cur.doc) return;
        const seg = cur.base
            ? el('div.seg.dock-scope-seg',
                el(`button${general ? '' : '.on'}`, { type: 'button', title: `${labelOf(cur.base)} 메뉴에서 나눈 대화`,
                    onclick: () => setGeneral(false) }, labelOf(cur.base)),
                el(`button${general ? '.on' : ''}`, { type: 'button', title: '메뉴와 상관없는 질문을 모아 두는 대화',
                    onclick: () => setGeneral(true) }, '일반 대화'))
            : null;
        clear(bar,
            el('span.dock-scope-name', { title: '메뉴마다 대화가 따로 저장돼요. 다른 메뉴 대화는 질문과 관계있을 때만 AI 가 골라 참고해요.' },
                cur.menu ? `💬 ${labelOf(cur.menu)} 대화` : '💬 일반 대화'),
            seg);
    }

    function setGeneral(v) {
        if (general === v) return;
        general = v;
        sync(false);
    }

    function sync(force = false) {
        const next = compute();
        if (!force && next.key === key) {
            if (next.doc && next.doc.title !== cur.doc?.title) docScope.setScope(next.doc);
            cur = next;
            renderBar();
            return;
        }
        if (isBusy()) { pending = true; return; }
        pending = false;
        if (key !== null) cache.set(key, snapshot());
        key = next.key;
        cur = next;
        const mine = ++seq;
        docScope.setScope(next.doc);
        docScope.setMenu(next.doc ? null : next.menu, labelOf);
        renderBar();
        const hit = cache.get(key);
        if (hit) restore(hit);
        else fresh();
        const qs = next.doc
            ? `?doc_key=${encodeURIComponent(next.doc.key)}${next.doc.path ? `&tag_path=${encodeURIComponent(next.doc.path)}` : ''}`
            : `?menu=${encodeURIComponent(next.menu || 'general')}`;
        api.get(`/api/ai/chat/log${qs}`).then(r => {
            if (mine !== seq) return;
            if (next.doc) docScope.setScope(next.doc, r);
            if (hit || !r.save || !isEmpty()) return;   // 그사이 새로 물었으면 덮지 않음
            if (r.conv && r.turns?.length) showSaved(r.conv, r.turns);
        }).catch(() => {});
    }

    // 메뉴를 바꾸면 그 메뉴 대화로 (일반 대화로 바꿔 둔 것은 풀림)
    function onView() { general = false; sync(false); }
    function flush() { if (pending) sync(false); }
    function forget(conv) {
        if (!conv) { cache.clear(); return; }
        for (const [k, v] of cache) if (v.conv === conv) cache.delete(k);
    }

    return { bar, sync, onView, flush, forget, current: () => cur, labelOf };
}
