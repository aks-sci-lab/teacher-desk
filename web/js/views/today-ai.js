// 📋 브리핑의 AI 요약: 요약 상태를 받아 오고, 저절로 요약을 시작하고, 받은 자료 칸 아래 작은 줄 + [요약 ⋯] 팝업으로 보여 줌
// (0.6.113 전에는 요약이 큰 카드 하나였음 → 이제 요약 줄은 할 일·오늘·받은 자료 칸에 나눠 들어가고 여기엔 상태와 단추만)
import { settingsBtn } from '../gosettings.js';
import { api } from '../api.js';
import { el, clear, guarded, dayLabel, modal, whenLabel, todayIso } from '../ui.js';
import { store } from '../store.js';
import { rerender, hideAi } from './today-todo.js';

const AUTO_GAP_MS = 10 * 60 * 1000;   // 쪽지가 잇달아 오면 PC 가 쉬지 못하므로, 새 것만 요약은 마지막 요약 10분 뒤부터
const atLabel = s => whenLabel(s);
const isLocal = () => (store.settings?.ai_work_provider || 'local') === 'local';

export const loadAi = () => api.get('/api/ai/weekly').catch(() => ({ enabled: false }));

// 전체 요약 + 그 뒤 '새로 들어온 것' (새 것 먼저) → mergeAi 에 넣을 묶음
export function aiBlocks(st) {
    const res = st?.result;
    if (!res?.text) return [];
    return [...(res.updates || []).map(u => ({ text: u.text, ids: u.ids, fresh: u.at.slice(11, 16) })), { text: res.text, ids: res.ids }];
}

// 작은 떠 있는 메뉴 (바깥을 누르면 닫힘)
function popMenu(anchor, rows) {
    document.querySelector('.brief-pop')?.remove();
    const box = el('div.brief-pop', rows.filter(Boolean));
    document.body.append(box);
    const r = anchor.getBoundingClientRect();
    // 12-10 점검: 칸 맨 아래 단추라 아래로만 펴면 창 밖으로 잘림 → 아래 자리가 모자라면 위로 폄
    const up = r.bottom + 4 + box.offsetHeight > window.innerHeight && r.top - 4 - box.offsetHeight >= 0;
    box.style.top = `${(up ? r.top - 4 - box.offsetHeight : r.bottom + 4) + window.scrollY}px`;
    box.style.left = `${Math.max(8, r.right - box.offsetWidth + window.scrollX)}px`;
    const off = () => { box.remove(); document.removeEventListener('mousedown', close, true); document.removeEventListener('keydown', esc, true); };
    const close = e => { if (!box.contains(e.target) && e.target !== anchor) off(); };
    const esc = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); off(); } };
    setTimeout(() => { document.addEventListener('mousedown', close, true); document.addEventListener('keydown', esc, true); }, 0);
    box.addEventListener('click', e => { if (e.target.closest('button')) off(); });
    return box;
}

function hiddenModal(ai, hidden) {
    const rows = ai ? [...ai.todo, ...ai.event, ...ai.note].filter(r => hidden.includes(r.key)) : [];
    modal({ title: `숨긴 요약 줄 ${rows.length}개`, body: el('div', { style: 'padding: 6px 22px 20px' },
        rows.length ? el('ul.list.compact', rows.map(r => el('li',
            el('span.ttl', r.when ? `${r.when} · ${r.text}` : r.text),
            el('button.btn.small', { onclick: e => { e.stopPropagation(); hideAi(r.key, false); e.target.closest('li').remove(); } }, '되돌리기'))))
            : el('p.muted', '숨긴 줄이 없습니다.')) });
}

/** 받은 자료 칸 맨 아래 줄: 'AI 요약 12:05 · 6건 [요약 ⋯]', 요약 중이면 진행 줄. 저절로 요약도 여기서 시작. */
export function aiFooter(st, ai, hiddenCount) {
    const foot = el('div.brief-ai');
    let timer = null;
    const res = st?.result || {};
    // 덧붙인 '새로 들어온 것' 까지 합쳐 마지막 시각과 읽은 건수 (12-28 점검 B16: 새 것 11건을 요약해도 '0건')
    const lastAt = res.updates?.[0]?.at || res.at || '';
    const read = (res.used ?? res.count ?? 0) + (res.updates || []).reduce((n, u) => n + (u.used || 0), 0);
    const draw = (running, note) => {
        const more = el('button.btn.small', { title: '요약 다시 만들기·범위·숨긴 줄', onclick: () => popMenu(more, [
            st.new_count ? el('button', { onclick: () => run('new') }, `새 것만 요약 (${st.new_count}건)`) : null,
            el('button', { onclick: () => run('full', res.range === 'week' ? 'week' : 'visit') }, res.text ? '전체 다시 요약' : '요약하기'),
            res.range === 'week' ? el('button', { onclick: () => run('full', 'visit') }, '마지막으로 닫은 이후로 요약')
                : el('button', { onclick: () => run('full', 'week') }, '지난 1주일로 요약'),
            hiddenCount ? el('button', { onclick: () => hiddenModal(ai, st.hidden || []) }, `숨긴 줄 ${hiddenCount}개 보기`) : null,
            el('p', res.at ? `${res.at} · ${res.range === 'visit' ? `${atLabel(res.since)} 이후` : '지난 1주일'} 자료 ${read}건${res.model ? ` · ${res.model}` : ''}` : '아직 요약이 없습니다.'),
            st.auto_window && !st.auto_window.allowed ? el('p', st.auto_window.mode === 'eval' ? st.auto_window.text : `자동 요약은 수업 시간에만 · ${st.auto_window.text}`) : null,
        ]) }, '요약 ⋯');
        clear(foot,
            running ? el('span.ai-run', el('span.spin'), running) : el('span', res.at ? `AI 요약 ${lastAt.slice(11, 16)}${dayLabel(lastAt.slice(0, 10)).includes('오늘') ? '' : ` (${dayLabel(lastAt.slice(0, 10), false)})`} · ${read}건` : 'AI 요약 아직 없음',
                st.new_count && !running ? el('b', ` · 새 자료 ${st.new_count}건`) : '',
                !running && !st.new_count && res.checked && !res.checked.added && res.checked.at > lastAt
                    ? el('span.muted', ` · ${res.checked.at.slice(11, 16)} 뒤 새 자료 없음`) : ''),
            note ? el('span.bad', note) : null,
            el('span.spacer'), more);
    };
    const poll = async () => {
        clearTimeout(timer);
        if (!foot.isConnected) return;   // 브리핑을 닫았거나 새로 그림
        const now = await api.get('/api/ai/weekly');
        if (!now.running) return rerender();
        const sec = Math.max(0, Math.round((Date.now() - new Date(now.started_at.replace(' ', 'T'))) / 1000));
        draw(`${now.kind === 'new' ? '새 자료' : '자료'} 요약하는 중… ${Math.floor(sec / 60)}분 ${sec % 60}초 (${now.kind === 'new' ? '1분 안쪽' : isLocal() ? '이 PC 에서 4~5분' : '1~2분'}, 다른 화면을 써도 됨)`);
        timer = setTimeout(() => poll().catch(() => {}), 5000);
    };
    // kind: 'auto' (브리핑을 열 때) · 'new' · 'full'. range: 'visit'(마지막으로 닫은 이후, 기본) · 'week'
    const run = guarded(async (kind, range = 'visit') => {
        const auto = kind === 'auto';
        if (auto) {
            const want = st.visit?.since;
            const madeThisVisit = res.at && st.visit?.start && res.at >= st.visit.start;
            // 12-10 점검: 이번 접속에서 이미 새 자료를 확인했으면(없었어도) 같은 것으로 봄 — 1분마다 다시 시키지 않게
            const same = (res.range === 'visit' && res.since === want) || (res.range === 'week' && madeThisVisit)
                || (!!want && res.checked?.since === want);
            // 오늘 만든 요약이 있으면 다시 열어도 덮지 않고 그 뒤 새 것만 덧붙임 (아침에 찾은 할 일이 사라지지 않게)
            const todayMade = res.text && res.at?.slice(0, 10) === todayIso();
            const last = (res.updates?.[0]?.at || res.at || '').replace(' ', 'T');
            const recent = last && Date.now() - new Date(last) < AUTO_GAP_MS;
            if (same && (!st.new_count || recent)) return;
            kind = same || todayMade ? 'new' : 'full';
            range = 'visit';
            if (st.auto_window && !st.auto_window.allowed) return;   // 0.5.98: 저절로 하는 요약은 내 수업 시간에만
            if (st.error) return;   // 방금 실패했으면 열 때마다 다시 하지 않음 ([요약 ⋯] 로 직접)
        }
        try {
            await api.post('/api/ai/weekly', { kind, range, auto });
        } catch (e) {
            draw(null, e.message);
            return;
        }
        await poll();
    });
    if (!st?.enabled) {
        clear(foot, el('span.muted', '설정 → AI 에서 \'AI 쓰기\' 를 켜면 자료마다 AI 한 줄 설명이 붙습니다.'), el('span.spacer'), settingsBtn('ai'));
        return foot;
    }
    draw(null, st.error);
    setTimeout(() => (st.running ? poll() : run('auto')).catch?.(() => {}), 0);   // 칸이 화면에 붙은 뒤
    return foot;
}
