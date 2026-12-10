// 오른쪽 AI 채팅창 — 메뉴별 대화 (0.6.142, 선생님 2026-12-04 "채팅창 ai의 컨텍스트는 메뉴마다 분리")
// - 브리핑·메신저·평가… 메뉴마다 대화가 따로. 메뉴로 돌아오면 그 대화가 그대로(카드·단추까지) 다시 보임.
// - 문서 탭이 앞에 있으면 예전처럼 그 문서 대화(aidock-docs.js).
// - 메뉴와 상관없는 질문은 위 띠의 [전체 대화] 로. 설정·AI 질문 메뉴는 늘 전체 대화.
// - 다른 메뉴 대화는 단추 없이 서버(desk/chatctx.py)가 질문과 관계있을 때만 골라 붙임.
// 0.6.154 (Claude 프로젝트처럼 2단계): '일반 대화' → '전체 대화'. 전체 대화 맨 위에 '📰 메뉴별 소식'(7일 안에 대화한 메뉴마다
//   한 줄 + [이어 가기 ›]), 서버는 전체 대화 질문에 이 소식을 같이 보냄. 앞 대화가 넘쳐 AI 가 접어 두면
//   '🗂 앞 대화 N번은 요약으로 접어 두었어요 [요약 보기]' 줄 (desk/chatsum.py).
import { api } from './api.js';
import { el, clear } from './ui.js';
import { activeTabInfo, menuList, showView, on } from './shell.js';
import { createRelay } from './aidock-relay.js';

const currentViewId = () => document.getElementById('app')?.dataset.view || '';
// 12-10 점검 고-13: 합쳐져 메뉴 단추가 없어진 옛 메뉴(시간표·출결·달력·수신함)도 영어 이름 대신 한국어로
const EXTRA_LABELS = { messenger: '메신저', inbox: '받은 자료', files: '업무 폴더', timetable: '시간표', attendance: '출결', calendar: '달력' };   // 메뉴 단추가 없는 화면 (files: 12-08 점검 고-3, 정리 도우미·처음 업무 폴더 화면)
const viewLabel = id => menuList().find(m => m.id === id)?.label || EXTRA_LABELS[id] || '';
// 0.6.156 왼쪽 💬 메신저 칸(쪽지 창)을 쓰는 중이면 '메신저 대화'로
const msgOpen = () => !!document.querySelector('#mdock.slid, #mpop:not([hidden])');

const GENERAL_VIEWS = new Set(['', 'ai', 'settings', 'search']);
const NEWS_KEY = 'desk.dock.news';
const CONV_RE = /^[A-Za-z0-9_-]{4,40}$/;

export function createMenuScope({ docScope, snapshot, restore, showSaved, fresh, isEmpty, isBusy, convOf, openSummary, onStatus, show }) {
    const cache = new Map();   // 범위 열쇠 → { conv, turns, nodes } (이 창을 켜 둔 동안만)
    let key = null;
    let cur = { key: 'menu:', menu: '', doc: null, base: '' };
    let general = false;       // 이 메뉴에서 [전체 대화] 로 바꿔 둠 (메뉴를 바꾸면 풀림)
    let pending = false;       // 답을 기다리는 동안 메뉴를 바꾸면, 끝난 뒤 바꿈
    let seq = 0;
    const bar = el('div.dock-scope');
    const newsBox = el('div.dock-news', { hidden: true });
    const foldLine = el('div.dock-fold', { hidden: true });
    let place = 'view';        // 마지막으로 누른 곳: 'messenger' = 왼쪽 메신저 칸·쪽지 창
    const relay = createRelay({ current: () => cur, labelOf: m => labelOf(m), go: m => go(m), onStatus, show });
    const extra = el('div.dock-scope-extra', newsBox, relay.box, foldLine);
    let newsItems = [];
    let newsOpen = (() => { try { return localStorage.getItem(NEWS_KEY) !== '0'; } catch { return true; } })();
    let summary = null;        // 지금 대화의 접은 앞 대화 요약 {folded, text, at}

    const labelOf = menu => (menu ? (viewLabel(menu) || menu) : '전체 대화');

    function compute() {
        const t = activeTabInfo();
        const view = t?.view || currentViewId() || '';
        const msg = place === 'messenger' && msgOpen();
        const base = msg ? 'messenger' : (GENERAL_VIEWS.has(view) ? '' : view);
        if (t?.doc && !msg) return { key: `doc:${t.doc.key}`, doc: t.doc, menu: view, base };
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
                el(`button${general ? '.on' : ''}`, { type: 'button', title: '모든 메뉴 소식을 보고 답하는 대화 (메뉴와 상관없는 질문도 여기로)',
                    onclick: () => setGeneral(true) }, '전체 대화'))
            : null;
        clear(bar,
            el('span.dock-scope-name', { title: '메뉴마다 대화가 따로 저장돼요. 다른 메뉴 대화는 질문과 관계있을 때만 AI 가 골라 참고해요.' },
                cur.menu ? `💬 ${labelOf(cur.menu)} 대화` : '💬 전체 대화'),
            seg);
        renderNews();
    }

    // 📰 메뉴별 소식 (전체 대화에서만): 메뉴마다 한 줄 + [이어 가기 ›]
    function renderNews() {
        const show = !cur.doc && !cur.menu && newsItems.length > 0;
        newsBox.hidden = !show;
        if (!show) return;
        const head = el('button.dock-news-head', { type: 'button', 'aria-expanded': String(newsOpen), title: newsOpen ? '접기' : '펼치기',
            onclick: () => {
                newsOpen = !newsOpen;
                try { localStorage.setItem(NEWS_KEY, newsOpen ? '1' : '0'); } catch { /* 기억 못 해도 됨 */ }
                renderNews();
            } },
        el('b', '📰 메뉴별 소식'), el('span', ` · 7일 · ${newsItems.length}곳`), el('span.dock-news-caret', newsOpen ? '▾' : '▸'));
        const name = it => viewLabel(it.menu) || it.label || it.menu;   // 메신저처럼 위쪽 메뉴에 없는 것은 서버 이름
        const list = newsOpen ? el('ul.dock-news-list', newsItems.slice(0, 6).map(it => el('li',
            el('span.dock-news-menu', name(it)),
            el('span.dock-news-line', { title: it.summary || [it.q, it.a].filter(Boolean).join(' → ') }, it.line || it.q),
            el('button.dock-news-go', { type: 'button', title: `${name(it)} 대화로 가서 이어 가기`, onclick: () => go(it.menu) }, '이어 가기 ›')))) : null;
        clear(newsBox, head, list);
    }
    function go(menu) {
        if (menu === cur.base) setGeneral(false);
        else showView(menu);   // 메뉴가 바뀌면 onView → 그 메뉴 대화
    }
    async function loadNews() {
        try { newsItems = (await api.get('/api/ai/chat/news')).items || []; } catch { newsItems = []; }
        renderNews();
    }

    // 🗂 접은 앞 대화 줄
    function setFold(s) {
        summary = s && s.text ? s : null;
        foldLine.hidden = !summary;
        if (!summary) return;
        clear(foldLine, el('span', `🗂 앞 대화 ${summary.folded}번은 요약으로 접어 두었어요`),
            el('button.dock-fold-btn', { type: 'button', onclick: () => openSummary?.(summary, deleteFold) }, '요약 보기'));
    }
    async function refreshFold() {
        const c = convOf?.();
        if (!c || !CONV_RE.test(c)) { setFold(null); return; }
        try {
            const r = await api.get(`/api/ai/chat/summary?conv=${encodeURIComponent(c)}`);
            if (c === convOf()) setFold(r.summary);
        } catch { /* 못 읽어도 채팅은 그대로 */ }
    }
    async function deleteFold() {
        const c = convOf?.();
        try { await api.del(`/api/ai/chat/summary?conv=${encodeURIComponent(c)}`); setFold(null); return true; } catch { return false; }
    }
    // 답 뒤 뒤에서 접는 중이면 조금 뒤 두 번 다시 봄
    function foldSoon() { for (const ms of [12000, 35000]) setTimeout(refreshFold, ms); }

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
        setFold(null);
        if (!next.doc && !next.menu) loadNews();
        relay.load(next.doc ? '' : next.menu);
        const qs = next.doc
            ? `?doc_key=${encodeURIComponent(next.doc.key)}${next.doc.path ? `&tag_path=${encodeURIComponent(next.doc.path)}` : ''}`
            : `?menu=${encodeURIComponent(next.menu || 'general')}`;
        api.get(`/api/ai/chat/log${qs}`).then(r => {
            if (mine !== seq) return;
            if (next.doc) docScope.setScope(next.doc, r);
            // 그사이 새로 물었으면 덮지 않음
            if (!hit && r.save && isEmpty() && r.conv && r.turns?.length) showSaved(r.conv, r.turns);
            if (r.conv && r.conv === convOf?.()) setFold(r.summary);
            else if (hit) refreshFold();
        }).catch(() => {});
    }

    // 메뉴를 바꾸면 그 메뉴 대화로 (전체 대화로 바꿔 둔 것은 풀림)
    function onView() { general = false; place = 'view'; sync(false); }
    // 메신저 칸·쪽지 창을 누르면 메신저 대화로, 화면 쪽을 누르면 그 메뉴 대화로 (AI 채팅창 안을 누른 것은 그대로)
    document.addEventListener('pointerdown', e => {
        const t = e.target;
        if (!t?.closest || t.closest('#dock')) return;
        const p = t.closest('#mdock, #mdock-rail, #mpop, #mdock-marks, #mnotify') ? 'messenger' : 'view';
        if (p !== place || p === 'messenger') { place = p; sync(false); }   // 띠를 누른 때는 칸이 아직 안 열려 다음에 다시 봄
    }, true);
    on('side-panel-open', name => { if (name === 'msg' && place === 'messenger') sync(false); });
    function flush() { if (pending) sync(false); }
    function forget(conv) {
        if (!conv) { cache.clear(); return; }
        for (const [k, v] of cache) if (v.conv === conv) cache.delete(k);
    }

    return { bar, extra, sync, onView, flush, forget, current: () => cur, labelOf, setFold, refreshFold, foldSoon, loadNews,
        answerExtras: relay.answerExtras };
}
