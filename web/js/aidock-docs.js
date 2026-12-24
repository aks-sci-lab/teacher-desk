// 오른쪽 AI 채팅창 — 문서 단위 저장 + 겹치는 태그 문서 간 대화 공유 (0.6.66)
// - 문서를 열면 그 문서 전용 대화 목록으로 자동 전환(일반 화면은 메뉴 대화·전체 대화).
// - 업무 폴더 파일끼리 태그가 겹칠 때, 선생님이 [함께 참고]를 켠 대화만 이 문서의 AI 질문에 함께 보냄(개인정보 가림 유지).
import { api } from './api.js';
import { askConfirm, clear, el, guarded } from './ui.js';
import { undoToast } from './undo.js';

export function createDocScope({ onOpenConv, onCleared, onStatus }) {
    const docBar = el('div.dock-docbar', { hidden: true });
    const shareBox = el('div.dock-sharebox', { hidden: true });
    const historyBox = el('div.dock-history', { hidden: true });

    let doc = null;        // { key, path, title } | null (메뉴 대화·전체 대화)
    let related = [];      // 태그가 겹치는 다른 문서의 대화 목록
    let shared = [];       // 이 문서에서 [함께 참고] 켠 대화 목록
    let histTab = 'cur';   // 'cur' | 'related' | 'all'
    let expanded = new Set();   // [내용 보기] 펼친 conv id
    let menu = '';                       // 0.6.142 문서가 아닐 때 지금 메뉴 ('' = 전체 대화)
    let labelOf = m => (m ? m : '전체 대화');
    const curName = () => (doc ? '이 문서' : labelOf(menu) + (menu ? ' 대화' : ''));
    const curQs = () => (doc
        ? `?doc_key=${encodeURIComponent(doc.key)}${doc.path ? `&tag_path=${encodeURIComponent(doc.path)}` : ''}`
        : `?menu=${encodeURIComponent(menu || 'general')}`);

    const currentDoc = () => doc;
    const sharedConvIds = () => shared.map(s => s.conv);
    const sharedLabels = () => shared.map(s => s.doc_title || s.doc_key.split('/').pop());

    async function toggleShare(item, nextOn) {
        if (!doc?.key) return;
        try {
            const r = await api.post('/api/ai/chat/share', {
                doc_key: doc.key,
                tag_path: doc.path || doc.key,
                shared_conv: item.conv,
                on: nextOn,
            });
            shared = r.shared || [];
            related = r.related || [];
            renderBar();
            if (!shareBox.hidden) renderShareBox();
            if (!historyBox.hidden) renderHistory();
        } catch (e) {
            onStatus?.(e.message || String(e));
        }
    }

    function renderPeek(host, convId) {
        const box = el('div.dock-peek', el('span.small.muted', '불러오는 중…'));
        host.append(box);
        api.get(`/api/ai/chat/log?conv=${encodeURIComponent(convId)}`).then(r => {
            if (!box.isConnected) return;
            const rows = (r.turns || []).slice(-6);
            if (!rows.length) { clear(box, el('span.small.muted', '저장된 내용이 없어요.')); return; }
            clear(box, ...rows.flatMap(t => [
                t.q ? el('div.dock-peek-q', `나: ${t.q}`) : null,
                t.a ? el('div.dock-peek-a', `AI: ${t.a.length > 220 ? `${t.a.slice(0, 220)}…` : t.a}`) : null,
            ]).filter(Boolean));
        }).catch(() => { if (box.isConnected) clear(box, el('span.small.muted', '불러오지 못했어요.')); });
    }

    function relatedRow(item) {
        const isOpen = expanded.has(item.conv);
        const li = el('li.dock-rel-item',
            el('div.dock-rel-top',
                el('div.dock-rel-info',
                    el('div.dock-rel-doc', { title: item.doc_key }, `📄 ${item.doc_title}`),
                    el('div.dock-rel-title', item.title || '(제목 없음)'),
                    el('div.dock-rel-tags',
                        ...(item.shared_tags || []).map(t => el('span.tag-chip', `#${t}`)),
                        el('span.small.muted', `${(item.at || '').slice(5, 16)} · ${item.n}번`))),
                el('div.dock-rel-btns',
                    el('button.btn.small', {
                        type: 'button',
                        onclick: () => {
                            if (expanded.has(item.conv)) expanded.delete(item.conv);
                            else expanded.add(item.conv);
                            if (!shareBox.hidden) renderShareBox();
                            if (!historyBox.hidden) renderHistory();
                        },
                    }, isOpen ? '접기' : '보기'),
                    el(`button.btn.small${item.shared ? '.primary' : ''}`, {
                        type: 'button',
                        title: item.shared ? '이 문서의 AI 질문 참고에서 빼기' : '이 문서에서 질문할 때 이 대화를 함께 참고하기',
                        onclick: () => toggleShare(item, !item.shared),
                    }, item.shared ? '참고 중 ✓' : '함께 참고'))));
        if (isOpen) renderPeek(li, item.conv);
        return li;
    }

    function renderShareBox() {
        clear(shareBox,
            el('div.dock-history-head',
                el('b', '🏷 태그가 겹치는 문서의 대화'),
                el('button.icon-btn', { type: 'button', title: '닫기', onclick: () => { shareBox.hidden = true; } }, '✕')),
            el('p.small.muted', '필요한 대화만 [함께 참고]를 켜면 이 문서에서 AI 에게 물을 때 같이 읽고 답해요 (최대 3개).'),
            related.length
                ? el('ul.dock-rel-list', related.map(relatedRow))
                : el('p.small.muted', '태그가 겹치는 다른 문서에 저장된 대화가 아직 없어요.'));
    }

    function renderBar() {
        if (!doc) {
            docBar.hidden = true;
            shareBox.hidden = true;
            return;
        }
        docBar.hidden = false;
        const relBtn = related.length
            ? el('button.dock-rel-btn', {
                type: 'button',
                title: '태그가 겹치는 다른 문서의 대화를 보거나 함께 참고하기',
                onclick: () => {
                    shareBox.hidden = !shareBox.hidden;
                    if (!shareBox.hidden) { historyBox.hidden = true; renderShareBox(); }
                },
            }, `🏷 관련 대화 ${related.length}`)
            : null;
        const pills = shared.length
            ? el('div.dock-shared-pills',
                ...shared.map(s => el('span.dock-shared-pill', { title: `${s.doc_title} 대화를 함께 참고 중` },
                    `🔗 ${s.doc_title}`,
                    el('button', {
                        type: 'button', title: '참고 끄기', 'aria-label': `${s.doc_title} 참고 끄기`,
                        onclick: () => toggleShare(s, false),
                    }, '✕'))))
            : null;
        clear(docBar,
            el('div.dock-docbar-row',
                el('span.dock-docname', { title: doc.key }, `📄 ${doc.title}`),
                relBtn),
            pills);
    }

    function setScope(nextDoc, data = {}) {
        const same = !!(nextDoc?.key && doc?.key === nextDoc.key);
        doc = nextDoc || null;
        if ('related' in data || !same) related = data.related || [];
        if ('shared' in data || !same) shared = data.shared || [];
        if (!same) { expanded.clear(); shareBox.hidden = true; }
        renderBar();
    }

    function updateMeta(data = {}) {
        if (Array.isArray(data.related)) related = data.related;
        if (Array.isArray(data.shared)) shared = data.shared;
        renderBar();
        if (!shareBox.hidden) renderShareBox();
    }

    async function renderHistory(curConvId) {
        const close = () => { historyBox.hidden = true; };
        const tabBtn = (id, label) => el(`button${histTab === id ? '.on' : ''}`, {
            type: 'button',
            onclick: () => { histTab = id; renderHistory(curConvId); },
        }, label);
        const tabs = el('div.seg.dock-hist-tabs',
            tabBtn('cur', curName()),
            doc && related.length ? tabBtn('related', `겹치는 태그 (${related.length})`) : null,
            tabBtn('all', '전체'));

        if (histTab === 'related' && doc) {
            clear(historyBox,
                el('div.dock-history-head', el('b', '저장한 대화'), el('button.icon-btn', { type: 'button', title: '닫기', onclick: close }, '✕')),
                tabs,
                el('p.small.muted', '태그가 겹치는 문서의 대화예요. 필요한 대화만 [함께 참고]로 켤 수 있어요.'),
                related.length ? el('ul.dock-rel-list', related.map(relatedRow)) : el('p.small.muted', '겹치는 태그의 대화가 없어요.'));
            historyBox.hidden = false;
            return;
        }

        const qs = histTab === 'cur' ? curQs() : '';
        let r;
        try { r = await api.get(`/api/ai/chat/log${qs}`); }
        catch (e) { onStatus?.(e.message || String(e)); return; }
        if (histTab === 'cur' && doc) updateMeta(r);

        const list = r.convs || [];
        const convRow = c => {
            const badge = histTab === 'all'
                ? el('span.dock-hist-doc', c.doc_key ? `📄 ${c.doc_title || c.doc_key.split('/').pop()}` : `💬 ${labelOf(c.menu || '')}`)
                : null;
            return el('li',
                el('button.dock-history-open', {
                    type: 'button',
                    onclick: async () => {
                        const t = await api.get(`/api/ai/chat/log?conv=${encodeURIComponent(c.conv)}`);
                        onOpenConv?.(c.conv, t.turns || [], c);
                        close();
                    },
                },
                    badge,
                    el('span', c.title || '(제목 없음)'),
                    el('span.small.muted', `${(c.at || '').slice(5, 16)} · ${c.n}번`)),
                el('button.icon-btn', {
                    type: 'button', title: '이 대화 지우기',
                    onclick: guarded(async e => {   // 하나는 바로 지우고 [되돌리기]
                        const li = e.target.closest('li');
                        const r = await api.del(`/api/ai/chat/log?conv=${encodeURIComponent(c.conv)}`);
                        li?.remove();
                        onCleared?.(c.conv);
                        undoToast(`'${c.title || '(제목 없음)'}' 대화를 지웠어요`, r?.undo, () => { if (!historyBox.hidden) return renderHistory(curConvId); });
                    }),
                }, '🗑'));
        };

        const clearBtn = list.length > 0 && el('button.btn.small', {
            type: 'button',
            onclick: guarded(async () => {   // 한꺼번에 지우기는 되돌릴 수 없어 먼저 물음
                const all = histTab !== 'cur';
                if (!await askConfirm({
                    title: all ? '저장한 대화를 모두 지울까요?' : `${curName()}${doc ? ' 대화' : ''}를 모두 지울까요?`,
                    message: `${all ? '모든 메뉴·문서의 AI 대화가' : `이 목록의 대화 ${list.length}개${list.length >= 30 ? '와 그 전 대화까지' : '가'}`} 지워지고, 되돌릴 수 없어요.`,
                    ok: '모두 지우기', danger: true,
                })) return;
                const delQs = histTab === 'cur' ? (doc ? `?doc_key=${encodeURIComponent(doc.key)}` : `?menu=${encodeURIComponent(menu || 'general')}`) : '';
                await api.del(`/api/ai/chat/log${delQs}`);
                onCleared?.(null, !all);
                close();
            }),
        }, histTab === 'cur' ? `${curName()}${doc ? ' 대화' : ''} 지우기` : '모두 지우기');

        clear(historyBox,
            el('div.dock-history-head', el('b', '저장한 대화'), el('button.icon-btn', { type: 'button', title: '닫기', onclick: close }, '✕')),
            tabs,
            !r.save && el('p.small.muted', "대화 저장이 꺼져 있습니다 (설정 → AI → 'AI 채팅 대화 저장')."),
            list.length ? el('ul.dock-history-list', list.map(convRow))
                : el('p.small.muted', histTab === 'cur' ? `${curName()}에서 나눈 대화가 아직 없어요.` : '저장한 대화가 없습니다.'),
            clearBtn,
            el('p.small.muted', '대화 목록은 메뉴·문서 단위로 이 PC 에 60일 동안 저장됩니다. 화면 글·파일 원문은 저장하지 않습니다.'));
        historyBox.hidden = false;
    }

    function toggleHistory(curConvId) {
        if (!historyBox.hidden) { historyBox.hidden = true; return; }
        shareBox.hidden = true;
        histTab = 'cur';
        renderHistory(curConvId);
    }

    function setMenu(m, labeler) {
        menu = m || '';
        if (labeler) labelOf = labeler;
    }

    return { docBar, shareBox, historyBox, setScope, setMenu, updateMeta, currentDoc, sharedConvIds, sharedLabels, toggleHistory };
}
