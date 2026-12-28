// 평가 첫 화면 = 평가 브리핑 (선생님 2026-12-09 "평가 메인 화면은 대시보드처럼 맡은 과목 평가 정보, 선택하면 그 평가로",
// "중간·기말은 공통이니 필요 없어, 수행평가 진행 상황과 결시자 체크만", 12-15 "브리핑 화면처럼 평가 전반에 대한 브리핑" → 시안 2 확정).
// - 위: 숫자 넷(채점 남은 반 · 결시 확인 · 이번 주 시행 · 자기 평가서) — 누르면 그 일로
// - 아래: 과목마다 한 줄, 그 과목 수행평가가 나란히, 평가 안에는 반마다 칸 하나(반 · 상태 · 진행 숫자 · 결시자 칩)
// - 글자 크기는 화면 크기를 따라감(evaldash.css), 색은 차분하게(굵은 색 띠·진한 강조 없음)
// - 칸을 누르면 그 평가로: 채점 앱 평가가 이어져 있으면 채점 앱, 아니면 평가 작업대, 평가가 없으면 새로 만들기
// - 결시자 칩을 누르면 작은 창에서 인정·미인정·재응시(+날짜)
// - 반 칸의 날짜 글을 누르면 작은 창에서 반마다 예정일·본 날(진도표 평가 줄과 같은 표·같은 저장, 12-28)
// 자료: GET /api/evaldash (desk/evaldash.py)
import { api } from '../api.js';
import { el, clear, toast, guarded, errorState, loadingState, stepNav, askConfirm } from '../ui.js';
import { openPopover, closePopover, anchorAt } from '../popover.js';
import { askMode } from './evalwb-mode.js';
import { editSubject } from './evalplan-edit.js';
import { openSeteuk } from './evalseteuk.js';
import { openMissing } from './evalmissing.js';
import { dayTable } from './lesson-evals.js';
import { undoToast, trashButton } from './evaltrash.js';

const SHOW_ABS = 2;   // 반 칸 하나에 결시자 칩을 이만큼까지, 넘으면 '+N'
// '채점 남은 반' 이 0 일 때의 글: 아직 안 치른 반이 있으면 '모두 채점했어요'가 아님(점검 4)
export function allGraded(cards) {
    const rows = cards.filter(c => c.kind === 'perf').flatMap(c => c.rows);
    const left = rows.filter(r => r.state !== 'done').length;
    return left ? `지금 채점할 반 없음 · 시행 전 ${left}반` : rows.length ? '모두 채점했어요' : '채점할 반 없음';
}
const ST_CLASS = { done: 'done', now: 'now', open: 'now', soon: 'soon', plan: 'plan', none: 'plan' };

// 과목마다 한 묶음(같은 과목·학년), 계획서 차례 그대로
function bySubject(cards) {
    const m = new Map();
    for (const c of cards) {
        const k = `${c.subject}|${c.grade}`;
        if (!m.has(k)) m.set(k, { subject: c.subject, grade: c.grade, cards: [] });
        m.get(k).cards.push(c);
    }
    return [...m.values()];
}

export function createDash({ openEval, openWs, openPlan }) {
    const st = { year: 0, term: 0, data: null };
    const node = el('div.ed');
    const head = el('div.ed-head.page-head');
    const strip = el('div.eb-strip');
    const board = el('div.eb-board');
    node.append(head, strip, board);

    const load = guarded(async () => {
        if (!st.data) clear(board, loadingState('평가 불러오는 중…'));
        const qs = st.year ? `?year=${st.year}&term=${st.term}` : '';
        try {
            st.data = await api.get(`/api/evaldash${qs}`);
        } catch (e) {
            clear(board, errorState(e.message || String(e), () => load()));
            return;
        }
        st.year = st.data.year;
        st.term = st.data.term;
        render();
    });

    // ---------------------------------------------------------------- 칸 누르기
    const newEval = guarded(async c => {
        const m = await askMode({ noSelf: true });
        if (!m) return;
        const d = await api.post('/api/evalwb', { title: c.title || c.label, mode: m, area_id: c.area_id });
        openEval(d.id, 'plan');
    });
    const newLoose = guarded(async () => {
        const m = await askMode({ noSelf: true });
        if (!m) return;
        const d = await api.post('/api/evalwb', { title: '새 평가', mode: m });
        openEval(d.id, 'plan');
    });
    // r = 누른 반 칸: ③ 진행이 아니면 채점 앱을 그 반으로 엶(12-28 점검 48)
    function openCard(c, r = null) {
        closePopover();
        // 학생에게 열려 있거나 답을 받는 중이면 바로 ② 진행(받은 답)으로 (2026-12-16 설문 시뮬레이션: 브리핑에서 누르면 만들기 화면이 열렸음)
        const live = (c.rows || []).some(r => r.state === 'open' || (c.kind === 'self' && (r.state === 'now' || r.state === 'done')));
        // 작업대에서 만든 평가는 채점 중이어도 4단계 막대가 있는 평가 화면으로 — 다음 반을 열거나 답을 더 받을 수 있게
        if (c.draft_id) return openEval(c.draft_id, live ? 'run' : c.ws ? 'grade' : undefined, r?.cls);
        if (c.ws) return openWs(c.ws, r?.cls);
        if (c.kind === 'perf') return newEval(c);
        return null;
    }

    // ⋯ : 채점 앱 평가 잇기·끊기
    const linkMenu = guarded(async (anchor, c) => {
        const { evals } = await api.get('/api/evaldash/exams');
        const pick = guarded(async ws => {
            await api.put('/api/evaldash/link', { area_id: c.area_id, ws });
            closePopover();
            toast(ws ? '채점 평가를 이었어요.' : '잇기를 끊었어요.');
            load();
        });
        const list = (evals || []).filter(w => w.kind !== 'review');
        openPopover(anchor, {
            title: `${c.title} — 채점 평가 잇기`,
            width: 380,
            body: el('div.ed-pop',
                el('p.small.muted', '이으면 이 칸을 눌렀을 때 그 채점 평가가 열리고, 반별 채점 진행·결시가 여기에 보여요.'),
                list.length ? el('div.ed-pop-list', list.map(w => el(`button.ed-pop-item${w.id === c.ws ? '.on' : ''}`, {
                    type: 'button', onclick: () => pick(w.id),
                }, el('b', w.title || '이름 없는 평가'), el('span.small.muted', [w.subj, w.year && `${w.year}`, w.sem && `${w.sem}학기`].filter(Boolean).join(' · ')))))
                    : el('p.small', '채점 앱에 만든 평가가 아직 없어요.'),
                c.ws ? el('button.btn.small', { type: 'button', onclick: () => pick('') }, '잇기 끊기') : null),
        });
    });

    // 결시자 칩 → 인정·미인정·재응시. 목록 창에서 눌렀으면(back) 목록이 있던 그 자리에 뜨고, 처리하면 목록으로 돌아감 (12-25)
    function absentPop(anchor, c, r, a, back = null) {
        const save = guarded(async (status, retake = '') => {
            await api.put('/api/evaldash/absence', { area_id: c.area_id, who: a.who, cls: r.cls, no: a.no, status, retake });
            closePopover();
            await load();
            back?.(true);
        });
        const day = el('input.input', { type: 'date', value: a.retake || '', 'aria-label': '재응시 날짜' });
        const btn = (status, label) => el(`button.btn${a.status === status ? '.primary' : ''}`, { type: 'button', onclick: () => save(status) }, label);
        openPopover(back?.at || anchor, {
            title: `${r.cls} ${a.no}번 ${a.name || ''} 결시`,
            width: 320,
            body: el('div.ed-pop',
                el('div.ed-pop-acts', btn('인정', '인정 결시'), btn('미인정', '미인정')),
                el('div.ed-pop-acts', day, el(`button.btn${a.status === '재응시' ? '.primary' : ''}`, {
                    type: 'button', onclick: () => save('재응시', day.value),
                }, '재응시')),
                a.status ? el('button.linkbtn.small', { type: 'button', onclick: () => save('') }, '처리 지우기') : null,
                back ? el('button.linkbtn.small', { type: 'button', onclick: () => back(false) }, '‹ 목록으로') : null),
        });
    }
    function absentChip(c, r, a, back = null) {
        const md = a.retake ? `${Number(a.retake.slice(5, 7))}/${Number(a.retake.slice(8, 10))}` : '';
        // 반 칸이 좁으면 '결시' 글자를 빼고 이름을 줄여, 끝의 '?'·처리 결과는 늘 보이게 (12-23)
        const text = [a.status ? null : el('span.ed-abs-k', '결시'), el('span.ed-abs-nm', a.name || `${a.no}번`),
            el('span', a.status ? `${a.status}${md ? ` ${md}` : ''}` : '?')];
        return el(`button.ed-abs${a.status ? '.done' : ''}`, {
            type: 'button', title: a.status ? '결시 처리 바꾸기' : '결시 확인하기 — 인정·미인정·재응시',
            onclick: e => { e.stopPropagation(); if (c.area_id) absentPop(e.currentTarget, c, r, a, back); },
        }, text);
    }
    // 결시 목록 창: rows() 는 늘 지금 자료에서 다시 고름. 한 명 처리할 때마다 같은 자리·같은 스크롤로 다시 열려 이어서 처리
    function absentList(anchor, { title, width, rows, body }) {
        const at = anchorAt(anchor);
        let top = 0;
        const open = () => {
            const list = rows();
            const inner = body(list, back);
            inner.addEventListener('scroll', () => { top = inner.scrollTop; });
            openPopover(at, { title: title(list), width, body: inner });
            inner.scrollTop = top;
        };
        const back = saved => {
            if (!node.isConnected) return;   // 처리하는 사이 다른 화면으로 갔으면 다시 띄우지 않음
            if (saved && !rows().some(([, , a]) => !a.status)) toast('결시 확인을 모두 마쳤어요.');
            else open();
        };
        back.at = at;
        open();
    }
    const allRows = () => st.data.cards.flatMap(c => c.rows.map(r => [c, r]));
    const needCheck = () => allRows().flatMap(([c, r]) => r.absent.filter(a => !a.status).map(a => [c, r, a]));
    // 누구 것인지 모르는 결시 표시(예전에 차례로 묶던 것·답안지가 지워진 것) → 결시 학생 중에서 고르기 (12-24)
    function lostPop(anchor, c, r) {
        const settle = guarded(async (m, a) => {
            await api.put('/api/evaldash/absence', { area_id: c.area_id, cls: r.cls, old: m.who ? { who: m.who } : { no: m.no },
                who: a ? a.who : '', no: a ? a.no : 0 });
            closePopover();
            load();
        });
        openPopover(anchor, {
            title: `${r.cls} 누구의 결시 표시인가요?`, width: 360,
            body: el('div.ed-pop',
                el('p.small.muted', '답안지를 빼거나 옮기면 다른 학생에게 밀릴 수 있어 따로 두었어요. 학생을 고르면 그 학생에게 붙어요.'),
                r.lost.map(m => el('div.ed-pop-list',
                    el('b', `${m.no}번 자리 · ${m.status}${m.retake ? ` ${m.retake.slice(5).replace('-', '/')}` : ''}`),
                    el('div.ed-pop-acts.wrap', r.absent.filter(a => !a.status).map(a => el('button.btn', { type: 'button', onclick: () => settle(m, a) }, a.name || `${a.no}번`)),
                        el('button.linkbtn.small', { type: 'button', onclick: () => settle(m, null) }, '이 표시 지우기'))))),
        });
    }
    function absents(c, r) {
        const lost = (r.lost || []).length ? [el('button.ed-abs', {
            type: 'button', title: '누구의 결시 표시인지 고르기', onclick: e => { e.stopPropagation(); lostPop(e.currentTarget, c, r); },
        }, `예전 표시 ${r.lost.length}`)] : [];
        return [...absentChips(c, r), ...lost];
    }
    function absentChips(c, r) {
        const list = [...r.absent].sort((x, y) => (x.status ? 1 : 0) - (y.status ? 1 : 0));
        if (list.length <= SHOW_ABS) return list.map(a => absentChip(c, r, a));
        const more = list.length - (SHOW_ABS - 1);
        return [...list.slice(0, SHOW_ABS - 1).map(a => absentChip(c, r, a)),
            el('button.ed-abs.more', { type: 'button', title: '결시자 모두 보기', onclick: e => {
                e.stopPropagation();
                const now = () => {   // 처리한 뒤에는 새로 받은 자료의 같은 반
                    const [c1, r1] = allRows().find(([x, y]) => x.area_id === c.area_id && y.cls === r.cls) || [c, r];
                    return [...r1.absent].sort((x, y) => (x.status ? 1 : 0) - (y.status ? 1 : 0)).map(a => [c1, r1, a]);
                };
                absentList(e.currentTarget, { title: l => `${r.cls} 결시 ${l.length}명`, width: 340, rows: now,
                    body: (l, back) => el('div.ed-abs-all', l.map(([x, y, a]) => absentChip(x, y, a, back))) });
            } }, `+${more}`)];
    }

    // 반별 평가 날짜 창: 넣는 대로 저장하고(선생님이 눌렀을 때만), 화면은 창을 닫을 때 한 번 새로 그림(치는 중에 창이 닫히지 않게)
    // 계획서 '시기'에서 온 날짜는 아직 정한 것이 아니므로 칸을 비워 두고 글로만 알림
    const dayRow = (c, r, cls = '') => ({ area: c.area_id, key: r.cls, label: r.cls, name: c.title, on: r.cls === cls,
        x: { planned: r.from_plan ? '' : r.planned, done: r.done_at } });
    function dayPop(anchor, title, note, rows) {
        let dirty = false;
        const { box } = openPopover(anchor, { title, width: 680, onClose: () => { if (dirty && node.isConnected) load(); },
            body: el('div.lp-evpop.ed-days', note ? el('p.muted', note) : null, dayTable(rows, () => { dirty = true; }, load)) });
        box.querySelector('tr.on input')?.focus();   // 누른 반의 예정일 칸부터
    }
    const clsDays = (anchor, c, r) => dayPop(anchor, `${c.title} 반별 날짜`,
        r.from_plan ? `계획서 시기 ${r.label.replace(' 지남', '')} — 반마다 정하면 정한 날짜로 보여요` : '', c.rows.map(x => dayRow(c, x, r.cls)));
    const emptyDays = anchor => dayPop(anchor, '날짜 빈 반', '', st.data.cards.filter(c => c.kind === 'perf').flatMap(c => {
        const list = c.rows.filter(r => r.state === 'none' || r.from_plan);
        const when = list.find(r => r.from_plan)?.label.replace(' 지남', '');
        return list.length ? [{ head: `${c.subject} · ${c.title}${when ? ` (계획서 시기 ${when})` : ''}` }, ...list.map(r => dayRow(c, r))] : [];
    }));

    // 반 칸 하나: 반 이름 크게 · 상태 · 진행 숫자 · 결시자 칩 — 누르면 그 평가로
    function clsTile(c, r) {
        const n = r.count != null ? [el('b', String(r.count)), el('small', `/${r.total ?? '?'}`)] : null;
        const st = r.label + (r.period && r.state !== 'done' ? ` ${r.period}교시` : '');
        return el(`div.eb-cls.${ST_CLASS[r.state] || 'plan'}`, { title: `${r.cls} ${st}` + (r.count != null ? ` · ${['open', 'plan'].includes(r.state) || c.kind === 'self' ? '낸 학생' : r.label === '채점 전' && !c.ws ? '낸 학생' : '채점한 답안'} ${r.count}/${r.total ?? '?'}` : '') + (r.from_plan ? ' · 계획서 시기' : r.gone ? ' · 넣은 뒤 이 시간 수업이 없어졌어요' : ''),
            onclick: e => { e.stopPropagation(); openCard(c, r); } },
            el('b.eb-cls-name', r.cls),
            n ? el('span.eb-cls-n', n) : null,
            c.area_id && r.count == null ? el('button.eb-cls-st.eb-cls-day', { type: 'button', title: `${r.cls} 평가 날짜 정하기`,
                onclick: e => { e.stopPropagation(); clsDays(e.currentTarget, c, r); } }, st) : el('span.eb-cls-st', st),
            r.absent.length || (r.lost || []).length ? el('div.ed-abs-line', absents(c, r)) : null);
    }

    // 한 과목 반 칸이 많으면(8칸 넘게) 평가마다 두 줄로 접어 칸이 너무 좁아지지 않게
    const lines = g => (g.cards.reduce((n, c) => n + c.rows.length, 0) > 8 ? 2 : 1);
    const colsOf = (c, line) => Math.min(6, Math.max(1, Math.ceil(c.rows.length / line)));
    const depth = g => Math.max(1, ...g.cards.map(c => Math.ceil(c.rows.length / colsOf(c, lines(g))) || 1));   // 그 과목에서 가장 많은 반 칸 줄 수
    // depth: 같은 과목 평가들의 반 칸 줄 수 — 반이 적은 평가도 칸 높이를 옆 평가와 같게(한 칸이 세로로 길게 늘지 않게, 12-16)
    function evBlock(c, line = 1, depthN = 1) {
        const hint = c.ws ? '채점 앱에서 열기' : c.draft_id ? '평가 열기' : '평가 만들기';
        const cols = colsOf(c, line);
        return el(`article.eb-ev${c.kind === 'self' ? '.self' : ''}`, {
            style: `flex-grow:${Math.max(c.kind === 'self' ? 3 : 2, cols)}`, tabIndex: 0, title: `${c.title} · ${hint}`,
            onclick: () => openCard(c),
            onkeydown: e => { if (e.key === 'Enter' && e.target === e.currentTarget) openCard(c); },
        },
        el('div.ed-top',
            el('b.ed-title', c.title),
            c.ws ? el('span.chip.ac.eb-link', '채점 이어짐') : null,
            el('span.grow'),
            el(`span.chip${c.tone ? `.${c.tone}` : ''}`, c.head),
            c.kind === 'perf' ? el('button.icon-btn.ed-more', { type: 'button', title: '채점 평가 잇기·끊기', 'aria-label': '더 보기',
                onclick: e => { e.stopPropagation(); linkMenu(e.currentTarget, c); } }, '⋯') : null),
        c.rows.length ? el('div.eb-grid', { style: `grid-template-columns:repeat(${cols}, minmax(0, 1fr)); grid-template-rows:repeat(${depthN}, minmax(max-content, 1fr))` }, c.rows.map(r => clsTile(c, r)))
            : el('p.ed-none', c.kind === 'self' ? '아직 학생에게 올리지 않았어요.'
                : !c.draft_id && !c.ws ? '계획서에 내 반이 없어요. 눌러서 평가를 만들거나 계획서에서 반을 정해 주세요.'
                    : '계획서에 내 반이 없어요. 계획서에서 반을 정해 주세요.'));
    }

    // 과목 줄 하나: 왼쪽 과목 이름(+ 그 학기 세특 한 번에 쓰기), 오른쪽에 그 과목 평가들이 나란히
    // ---------------------------------------------------------------- 과목 메뉴 (12-22 "평가에서 과목 삭제 기능도", "학기 구분도 필요해")
    // 과목 이름 옆 ⋯ 또는 이름 칸 오른쪽 클릭 → 작은 창: 계획서 열기 · 과목 정보 고치기 · 이 학기에서 빼기(두 학기 이상일 때만) · 과목 지우기.
    // 지운 것은 30일 보관함에 두었다가 알림의 [되돌리기]나 위 한 줄 [지운 것]에서 그대로 돌림(evaltrash.js). 학생 답·평가는 지우지 않음. 열린 평가가 있으면 먼저 닫게 함
    const termName = () => `${st.year} ${st.term}학기`;
    const keepLine = u => [u.plans && `계획서 ${u.plans}개`, u.areas && `평가 줄 ${u.areas}개`, u.seteuk && `세특 ${u.seteuk}명`].filter(Boolean).join(' · ');
    const kept = u => u.drafts ? `만든 평가 ${u.drafts}개${u.answers ? `(학생 답 ${u.answers}명 몫)` : ''}는 지우지 않고 '계획서에 안 붙은 평가'로 남겨요.` : '';
    async function usageOf(sid, whole) {
        const u = await api.get(`/api/evalterm/usage?subject=${sid}${whole ? '' : `&year=${st.year}&term=${st.term}`}`);
        if (u.open?.length) {
            const go = await askConfirm({ title: '먼저 평가를 닫아 주세요', ok: '그 평가 열기', cancel: '나중에',
                message: `학생이 답하는 중인 평가가 있어요: ${u.open.join(' · ')}\n그 평가를 닫은 뒤 다시 해 주세요.` });
            if (go && u.open_drafts?.[0]) openEval(u.open_drafts[0], 'run');
            return null;
        }
        return u;
    }
    const leaveTerm = guarded(async (sid, name) => {
        const u = await usageOf(sid, false);
        if (!u) return;
        if (!u.empty) {
            const what = keepLine(u);
            const ok = await askConfirm({ title: `${termName()}에서 빼기`, ok: '이 학기에서 빼기', danger: true,
                message: [`'${name}' 과목을 ${termName()}에서만 뺄까요? 다른 학기(${u.terms.filter(t => t !== termName()).join(' · ')})는 그대로예요.`,
                    what && `함께 보관함으로: ${what}`, kept(u), '30일 안에는 되돌릴 수 있어요.'].filter(Boolean).join('\n') });
            if (!ok) return;
        }
        const r = await api.post('/api/evalterm/leave', { subject: sid, year: st.year, term: st.term });
        undoToast(`'${name}' 과목을 ${termName()}에서 뺐어요.`, r.trash_id, () => load());
        await load();
    });
    const dropSubject = guarded(async (sid, name) => {
        const u = await usageOf(sid, true);
        if (!u) return;
        if (!u.empty) {
            const what = keepLine(u);
            const ok = await askConfirm({ title: '과목 지우기', ok: '과목 지우기', danger: true,
                message: [`'${name}' 과목을 모든 학기(${u.terms.join(' · ') || termName()})에서 지울까요?`,
                    what && `함께 보관함으로: ${what}`, kept(u), '30일 안에는 되돌릴 수 있어요. 채점 자료·학생 답은 지우지 않아요.'].filter(Boolean).join('\n') });
            if (!ok) return;
        }
        const r = await api.post('/api/evalterm/delete', { subject: sid });
        undoToast(`'${name}' 과목을 지웠어요.`, r.trash_id, () => load());
        await load();
    });
    const fixSubject = guarded(async sid => {
        const u = await api.get(`/api/evalterm/usage?subject=${sid}`);
        editSubject(u.subject, () => load());
    });
    function subMenu(anchor, sid, name) {
        const many = (st.data.terms?.[sid] || 1) > 1;
        const item = (label, note, fn, danger = false) => el(`button.ed-pop-item${danger ? '.danger' : ''}`, { type: 'button',
            onclick: () => { closePopover(); fn(); } }, el('b', label), note ? el('span.small.muted', note) : null);
        openPopover(anchor, { title: name, width: 300, body: el('div.ed-pop-list',
            item('계획서 열기', `${termName()} 평가계획서`, () => openPlan(sid, st.year, st.term)),
            item('과목 정보 고치기', '이름·학년·반·공동 교사', () => fixSubject(sid)),
            many ? item(`${termName()}에서 빼기`, '다른 학기 계획서는 그대로', () => leaveTerm(sid, name)) : null,
            item('과목 지우기', many ? '모든 학기에서 · 30일 안 되돌리기' : '30일 안 되돌리기', () => dropSubject(sid, name), true)) });
    }
    function nameBox(sid, name, sub, ...extra) {
        const more = el('button.eb-more', { type: 'button', title: '과목 메뉴 — 고치기 · 이 학기에서 빼기 · 지우기', 'aria-label': `${name} 과목 메뉴`,
            onclick: e => { e.stopPropagation(); subMenu(more, sid, name); } }, '⋯');
        return el('div.eb-sub-name', { oncontextmenu: e => { e.preventDefault(); subMenu(more, sid, name); } },
            el('div.eb-sub-title', el('b', name), sid ? more : null), el('span', sub), ...extra);
    }

    function subjectRow(g) {
        const classes = [...new Set(g.cards.flatMap(c => c.rows.map(r => r.cls)))];
        const sid = g.cards[0]?.subject_id;
        return el('section.eb-sub',
            nameBox(sid, g.subject, [g.grade, classes.length ? `${classes.length}반` : ''].filter(Boolean).join(' · '),
                sid ? el('button.btn.small.eb-sk', { type: 'button', title: '이 학기 수행평가 모두와 학생 자기 평가서를 근거로 학생마다 세특 한 편 쓰기',
                    onclick: () => openSeteuk({ subject: { id: sid, name: g.subject }, year: st.year, term: st.term }) }, '세특 쓰기') : null),
            el('div.eb-sub-evs', g.cards.map(c => evBlock(c, lines(g), depth(g))),
                sid ? el('button.eb-add-ev', { type: 'button', title: '이 과목 평가계획서에 수행평가 줄을 더하면 여기에 칸이 생겨요',
                    onclick: () => openPlan(sid, st.year, st.term) }, el('b', '+'), el('span', '평가 추가')) : null));
    }

    // 이 학기 칸이 아직 없는 과목: 다음 차례(평가계획서 쓰기)로 바로 가는 줄
    function todoRow(t) {
        return el('section.eb-sub.eb-todo',
            nameBox(t.id, t.name, t.grade || ''),
            el('div.eb-sub-evs', el('button.eb-add-ev.wide', { type: 'button', onclick: () => openPlan(t.id, st.year, st.term) },
                el('b', `${st.term}학기 평가계획서 쓰기 ›`),
                el('span', '계획서에 내 수행평가 줄을 넣으면 여기에 반별 진행이 보여요'))));
    }

    // 맨 아래 빈 곳 = 과목 추가하기 칸 (선생님 12-22 "오른쪽 위의 평가, 과목이 너무 눈에 띄지 않아 — 아래쪽 빈칸에 과목 추가하기 칸,
    // 거기서 과목 만들고 평가계획서 작성부터 순서대로"). 누르면 과목 더하기 → 저장하면 그 과목 계획서가 바로 열림
    const joinTerm = guarded(async o => {
        await api.post('/api/evalterm/join', { subject: o.id, year: st.year, term: st.term });
        toast(`'${o.name}' 과목을 ${termName()}에 넣었어요. 이 학기 평가계획서를 써 보세요.`);
        await load();
    });
    function addCard(empty) {
        const others = st.data.others || [];
        return el('section.eb-add',
            el('button.eb-add-main', { type: 'button', onclick: addSubject },
                el('b', '+ 과목 추가하기'),
                el('span.eb-steps', ['과목 만들기', '평가계획서 쓰기', '평가 만들기', '채점'].map((t, i) => el('span', `${i + 1} ${t}`)))),
            empty ? el('p.eb-add-note', `${st.year}학년도 ${st.term}학기 계획서에 내가 맡은 수행평가가 아직 없어요.`) : null,
            others.length ? el('div.eb-others', el('span', '다른 학기 과목 이어 쓰기'),
                others.map(o => el('button.chip', { type: 'button', title: `${o.name}을(를) ${termName()}에도 가르쳐요 — 계획서는 새로 써요`,
                    onclick: () => joinTerm(o) }, o.name, o.last ? el('small', ` ${o.last}`) : null))) : null,
            (st.data.loose || []).length ? el('div.eb-others', el('span', '계획서에 안 붙은 평가'),
                st.data.loose.map(d => el('button.chip', { type: 'button', title: '이 평가 열기', onclick: () => openEval(d.id) }, d.title || '새 평가'))) : null,
            el('button.linkbtn.small', { type: 'button', onclick: () => newLoose() }, '계획서 없이 평가 하나 만들기'));
    }

    // ---------------------------------------------------------------- 숫자 넷(누르면 그 일로)
    function weekEnd() {
        const d = new Date();
        d.setDate(d.getDate() + (7 - (d.getDay() || 7)));
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    function today() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    const join = (list, n = 3) => list.length > n ? `${list.slice(0, n).join(' · ')} 외 ${list.length - n}` : list.join(' · ');
    function tiles() {
        const cards = st.data.cards;
        const perf = cards.filter(c => c.kind === 'perf');
        const pairs = kind => perf.flatMap(c => c.rows.filter(r => r.state === kind).map(r => [c, r]));
        const grading = pairs('now');
        const t0 = today(), t1 = weekEnd();
        const week = cards.flatMap(c => c.rows.filter(r => (r.planned && r.planned >= t0 && r.planned <= t1) || (r.week && r.week[0] <= t0 && t0 <= r.week[1])).map(r => [c, r]));
        const absent = needCheck();
        const self = cards.filter(c => c.kind === 'self' && c.rows.length);
        const sDone = self.reduce((n, c) => n + c.rows.reduce((m, r) => m + (r.count || 0), 0), 0);
        const sTotal = self.reduce((n, c) => n + c.rows.reduce((m, r) => m + (r.total || 0), 0), 0);
        const empty = st.data.counts.empty || 0;
        const byEval = list => {   // '탐구 보고서 4·5반'
            const m = new Map();
            for (const [c, r] of list) m.set(c, [...(m.get(c) || []), r.cls]);
            return join([...m].map(([c, cls]) => `${c.title} ${cls.join('·')}`), 2);
        };
        const absPop = e => absentList(e.currentTarget, {
            title: l => `결시 확인 ${l.length}명`, width: 380, rows: needCheck,
            body: (l, back) => el('div.eb-abs-all', l.map(([c, r, a]) => el('div.eb-abs-row',
                el('span', `${r.cls} · ${c.title}`), absentChip(c, r, a, back)))),
        });
        const tile = (key, label, num, detail, onClick, extra = null) => el(`button.eb-tile${num ? '' : '.zero'}`, {
            type: 'button', 'data-k': key, disabled: !num && extra == null, onclick: e => onClick(e),
        }, el('span.eb-tile-k', label), el('b.eb-tile-n', String(num), extra), el('span.eb-tile-s', detail));
        const out = [
            tile('grading', '채점 남은 반', grading.length, grading.length ? byEval(grading) : allGraded(cards), () => grading[0] && openCard(grading[0][0])),
            tile('absent', '결시 확인', absent.length, absent.length ? join(absent.map(([, r, a]) => a.name || `${r.cls} ${a.no}번`)) : '확인할 결시자 없음', absPop),
            // 자기 평가서가 있으면 넷째 칸이 그것이라, 이번 주 평가가 없을 때 여기서 빈 반 목록으로
            tile('week', '이번 주 시행', week.length, week.length ? byEval(week) : self.length && empty ? `날짜 빈 반 ${empty} — 눌러서 정하기` : '이번 주 수행평가 없음',
                e => (week.length ? openCard(week[0][0]) : emptyDays(e.currentTarget)), !week.length && self.length && empty ? '' : null),
        ];
        out.push(self.length
            ? tile('self', '자기 평가서', sDone, `안 낸 학생 ${Math.max(0, sTotal - sDone)}명`, () => openCard(self[0]), el('small', ` /${sTotal}`))
            : tile('empty', '날짜 빈 반', empty, empty ? '눌러서 반별 날짜를 정해 주세요' : '모든 반 날짜가 있어요', e => emptyDays(e.currentTarget)));
        return out;
    }

    // ---------------------------------------------------------------- 위 한 줄
    // [미제출 명단]: 이 학기에 만든 평가를 골라 안 낸 학생을 반별로(12-28). 처음엔 받는 중이거나 덜 낸 평가부터.
    // 데스크 평가가 없어도 웹페이지로 받은 자기 평가서가 있을 수 있어 늘 보임
    function missingBtn() {
        const list = st.data.cards.filter(c => c.draft_id || c.ws);
        const left = c => c.rows.some(r => r.state !== 'plan' && r.total && r.count < r.total);
        const open = list.findIndex(c => c.rows.some(r => r.state === 'open'));
        const pick = Math.max(0, open >= 0 ? open : list.findIndex(left));
        return el('button.btn.small', { type: 'button', title: '자기 평가서·수행평가를 아직 안 낸 학생을 반별로 보고 인쇄',
            onclick: () => openMissing({ pick, onDone: () => load(), evals: list.map(c => ({ label: `${c.subject} · ${c.title}`,
                ...(c.kind === 'self' ? { draft: c.draft_id } : { area: c.area_id }) })) }) }, '미제출 명단');
    }
    const addSubject = () => editSubject(null, s => openPlan(s?.id, st.year, st.term), null, { year: st.year, term: st.term,
        have: [...st.data.cards.map(c => ({ name: c.subject, grade: c.grade })), ...(st.data.todo || []), ...(st.data.others || [])] });   // 보고 있는 학기의 과목으로
    function header() {
        const d = st.data;
        const [y0, t0] = d.now;
        const step = dir => {
            let t = st.term + dir;
            let y = st.year;
            if (t < 1) { t = 2; y -= 1; } else if (t > 2) { t = 1; y += 1; }
            st.year = y;
            st.term = t;
            load();
        };
        clear(head,
            el('h1.ed-h1', '평가 브리핑'),
            stepNav({ label: `${st.year} ${st.term}학기`, onStep: step, atToday: st.year === y0 && st.term === t0,
                onToday: () => { st.year = y0; st.term = t0; load(); }, todayLabel: '이번 학기', prevTitle: '앞 학기', nextTitle: '다음 학기' }),
            el('span.grow'), trashButton(d.trash, () => load()), missingBtn(),
            el('button.btn.small', { type: 'button', title: '과목별 평가계획서·평가 목록 보기·고치기', onclick: () => openPlan() }, '과목별 평가 ›'));
    }

    function render() {
        if (!st.data) return;
        closePopover();
        header();
        const cards = st.data.cards;
        const todo = st.data.todo || [];
        const todoRows = todo.map(() => 'minmax(3.4em, 4.4em)').join(' ');
        if (!cards.length) {
            clear(strip);
            board.style.gridTemplateRows = `${todoRows} minmax(10em, 1fr)`.trim();
            clear(board, [...todo.map(todoRow), addCard(!todo.length)]);
            return;
        }
        clear(strip, tiles());
        const groups = bySubject(cards);
        // 줄 높이는 그 과목에서 가장 많은 반 수(여섯 반마다 한 줄 더)에 맞춰 나눔.
        // 위 끝은 반 칸 한 줄에 약 7em 까지 — 과목이 하나뿐일 때 반 칸이 화면 끝까지 세로로 길게 늘어나지 않게 (선생님 12-16 사진)
        board.style.gridTemplateRows = groups.map(g => {
            const w = depth(g);
            return `minmax(max-content, ${(2.8 + w * 7.4).toFixed(1)}em)`;   // 아래 끝은 내용만큼 — 결시와 '예전 표시'가 겹쳐도 안 잘리게(점검 153)
        }).join(' ') + ` ${todoRows} minmax(5.5em, 1fr)`;   // 맨 아래 남는 곳은 과목 추가하기 칸이 채움
        clear(board, [...groups.map(subjectRow), ...todo.map(todoRow), addCard(false)]);
    }

    return { node, refresh: () => load() };
}
