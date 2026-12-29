// 평가 홈 (V1, 선생님 2026-12-07 "맡은 과목의 평가계획서 → 내 것만 진행"): 위 한 줄 = 과목 칩 · 학기 ◀▶ · [평가 | 계획서]
// - 평가: 계획서 한 줄 요약(반영 비율 막대: 파랑 = 내 담당, 빗금 = 공동 교사 몫) + 내 담당 영역 줄만 평가 카드(4단계 막대·다음 할 일 단추 하나)
//   남의 몫은 점선 카드로 보기만, 계획서에 없는 점수 없는 활동(자기 평가서)은 따로 한 칸.
// - 계획서: 같은 화면에서 보기만 바꿈(화면 넘어가지 않음) → evalplan-edit.js 의 표·팝업.
// - V1 전에 만든 평가는 '계획서에 안 붙은 평가' 줄에 그대로 보이고, 카드로 끌어 놓거나 [붙이기 ▾] 로 영역 줄에 붙임.
// 자료: GET /api/evalhome (desk/evalplan.py). 4단계 상태는 서버가 평가 자료에서 셈.
import { api } from '../api.js';
import { el, clear, toast, guarded, askConfirm, emptyState, errorState, loadingState, stepNav } from '../ui.js';
import { openPopover, closePopover } from '../popover.js';
import { MODES } from './evalwb-mode.js';
import { docDrop } from './evalnew.js';
import { miniBar } from './evalwb-steps.js';
import { editSubject, planSheet, ownerText } from './evalplan-edit.js';
import { firstCard } from './evalplan-guide.js';
import { undoToast, trashButton } from './evaltrash.js';
import { josa } from '../josa.js';

const SUB_KEY = 'desk.evalhome.subject';
const VIEW_KEY = 'desk.evalhome.view';
const DRAG_TYPE = 'application/x-desk-eval';
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch { /* 저장 못 해도 됨 */ } };
const recall = k => { try { return localStorage.getItem(k); } catch { return null; } };
const fmtRatio = n => `${Number(n || 0).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}%`;

export function createHome({ openEval, openEvalAi, makeItems, makeNew, onDash = null }) {
    const st = { subject: Number(recall(SUB_KEY)) || null, year: 0, term: 0, view: recall(VIEW_KEY) === 'plan' ? 'plan' : 'eval', data: null };
    const node = el('div.eh');
    const head = el('div.eh-head');
    const body = el('div.eh-body');
    node.append(head, body);

    const load = guarded(async () => {
        if (!st.data) clear(body, loadingState('평가 불러오는 중…'));
        const qs = new URLSearchParams();
        if (st.subject) qs.set('subject', st.subject);
        if (st.year) { qs.set('year', st.year); qs.set('term', st.term); }
        try {
            st.data = await api.get(`/api/evalhome?${qs}`);
        } catch (e) {
            clear(body, errorState(e.message || String(e), () => load()));
            return;
        }
        st.year = st.data.year;
        st.term = st.data.term;
        const inTerm = st.data.in_term || [];
        if (st.pickInTerm && inTerm.length && !inTerm.includes(st.data.subject?.id)) {   // 학기를 바꾸면 그 학기 과목으로
            st.pickInTerm = false;
            st.subject = inTerm[0];
            return load();
        }
        st.pickInTerm = false;
        if (st.data.subject) { st.subject = st.data.subject.id; remember(SUB_KEY, String(st.subject)); }
        render();
    });

    // ---------------------------------------------------------------- 위 한 줄
    const addSubject = () => editSubject(null, async s => { st.subject = s.id; st.view = 'plan'; remember(VIEW_KEY, 'plan'); await load(); }, null, { year: st.year, term: st.term, have: st.data?.subjects || [] });   // 새 과목은 바로 계획서 보기(작년 계획서 넣기부터)
    function header() {
        const d = st.data;
        const [y0, t0] = d.now;
        const step = dir => {
            let t = st.term + dir;
            let y = st.year;
            if (t < 1) { t = 2; y -= 1; } else if (t > 2) { t = 1; y += 1; }
            st.year = y;
            st.term = t;
            st.pickInTerm = true;
            load();
        };
        clear(head,
            onDash ? el('button.btn.small', { type: 'button', title: '평가 브리핑으로', onclick: onDash }, '← 평가 브리핑') : null,   // 12-15 첫 화면 = 평가 브리핑(evaldash.js)
            el('h1.eh-title', '평가'),
            // 과목 칩 = 이 학기 과목만(12-22 "학기 구분도 필요해"). 고른 과목이 이 학기 과목이 아니면 옅게 하나 더 — 계획서를 쓰면 이 학기에 들어감
            el('div.eh-subjects', { role: 'tablist', 'aria-label': '과목' }, d.subjects.filter(s => !d.in_term || d.in_term.includes(s.id) || s.id === d.subject?.id).map(s => el(`button.eh-subj${d.in_term && !d.in_term.includes(s.id) ? '.off-term' : ''}`, {
                type: 'button', role: 'tab', ariaSelected: String(s.id === d.subject?.id),
                title: d.in_term && !d.in_term.includes(s.id) ? `${st.year} ${st.term}학기 과목이 아니에요 — 이 학기 계획서를 쓰면 이 학기 과목이 돼요`
                    : s.id === d.subject?.id ? '한 번 더 누르면 과목 정보 고치기' : `${s.name} 평가 보기`,
                onclick: () => {
                    if (s.id === d.subject?.id) { editSubject(s, async () => { await load(); }, async () => { st.subject = null; await load(); }); return; }
                    st.subject = s.id;
                    load();
                },
            }, el('b', s.name), el('span', [s.grade, s.teachers ? '공동' : ''].filter(Boolean).join(' · ') || ' ')))),
            el('button.btn.small.eh-addsub', { type: 'button', onclick: addSubject }, '+ 과목'),
            el('span.grow'), trashButton(d.trash, () => load()),
            d.subject ? stepNav({ label: `${st.year} ${st.term}학기`, onStep: step, atToday: st.year === y0 && st.term === t0,
                onToday: () => { st.year = y0; st.term = t0; st.pickInTerm = true; load(); }, todayLabel: '이번 학기', prevTitle: '앞 학기', nextTitle: '다음 학기' }) : null,
            d.subject ? el('div.seg.eh-view', { role: 'group', 'aria-label': '보기' }, [['eval', '평가'], ['plan', '계획서']].map(([k, label]) => el('button', {
                type: 'button', className: st.view === k ? 'on' : '', ariaPressed: String(st.view === k),
                onclick: () => { st.view = k; remember(VIEW_KEY, k); render(); },
            }, label))) : null);
    }

    // ---------------------------------------------------------------- 평가 보기
    function ratioBar(areas) {
        return el('div.eh-ratio', areas.map(a => el('span.eh-seg', {
            dataset: { owner: a.owner }, style: `flex-grow: ${Math.max(a.ratio, 4)}`,
            title: `${a.label} ${fmtRatio(a.ratio)} · ${ownerText(a)}`,
        }, `${a.label} ${fmtRatio(a.ratio)}`, a.owner === 'split' ? ` · 내 ${a.my_items || a.my_classes || '몫'}` : '',
        a.owner === 'other' ? ` · ${a.teacher || '공동 교사'}` : '')));
    }

    function planSummary() {
        const { subject: s, plan, areas, checks } = st.data;
        const mine = areas.filter(a => a.owner !== 'other').length;
        const other = areas.filter(a => a.owner !== 'me').length;
        const toPlan = () => { st.view = 'plan'; remember(VIEW_KEY, 'plan'); render(); };
        return el('section.eh-card.eh-summary',
            el('div.eh-summary-l',
                el('div.eh-row', el('b.eh-h', `${s.name} 평가계획서`),
                    el('span.eh-badge', { dataset: { st: plan.status } }, { done: '✓ 결재 끝', changed: '결재 뒤 고침' }[plan.status] || '작성 중')),
                el('div.eh-sub', [s.grade, s.classes, s.teachers ? `공동 교사 ${s.teachers}` : ''].filter(Boolean).join(' · ')),
                el('div.eh-row', el('button.linkbtn', { type: 'button', onclick: toPlan }, '계획서 보기 ›'),
                    checks.length ? el('button.eh-warnchip', { type: 'button', title: checks.join('\n'), onclick: toPlan }, `! 채울 곳 ${checks.length}`) : null)),
            areas.length ? el('div.eh-summary-r', ratioBar(areas),
                // 12-08 점검 2어-3: 3+4≠4 로 헷갈리지 않게 '몫이 있는 줄 n / 전체' (공동 줄은 양쪽에 셈)
                el('div.eh-legend', el('span.eh-key', { dataset: { owner: 'me' } }), `내 몫이 있는 줄 ${mine}/${areas.length}`,
                    other ? [el('span.eh-key', { dataset: { owner: 'other' } }), `공동 교사 몫이 있는 줄 ${other}/${areas.length}`] : null))
                : el('div.eh-summary-r', emptyState('아직 영역 줄이 없어요', { label: '계획서 쓰기', onClick: toPlan })));
    }

    const linkDraft = guarded(async (did, area) => {
        await api.put(`/api/evalwb/${did}/link`, area ? { area_id: area.id } : { subject_id: st.data.subject.id });
        toast(area ? `'${area.label}' 줄에 붙였어요.` : '이 과목의 점수 없는 활동으로 붙였어요.');
        await load();
    });
    const unlink = guarded(async did => {
        await api.put(`/api/evalwb/${did}/link`, {});
        toast('계획서에서 뗐어요. 평가는 아래 \'계획서에 안 붙은 평가\' 에 있어요.');
        await load();
    });
    const removeDraft = guarded(async c => {
        const u = await api.get(`/api/evalwb/${c.id}/usage`);
        if (u.open) {
            const go = await askConfirm({ title: '먼저 평가를 닫아 주세요', ok: '그 평가 열기', cancel: '나중에',
                message: `${josa(`'${c.title}'`, '은')} 학생이 답하는 중이거나 열기로 예약한 평가예요.\n평가를 닫은 뒤 다시 지워 주세요.` });
            if (go) openEval(c.id, 'run');
            return;
        }
        const ok = await askConfirm({ title: '평가 지우기', ok: '지우기', danger: true,
            message: `${josa(`'${c.title}'`, '을')} 지울까요?\n30일 안에는 위의 [지운 것]에서 되돌릴 수 있어요.${u.answers ? ` 받아 온 답(${u.answers}명 몫)은 지우지 않아요.` : ''}` });
        if (!ok) return;
        const r = await api.del(`/api/evalwb/${c.id}`);
        undoToast('평가를 지웠어요.', r.trash_id, () => load());
        await load();
    });

    // 카드의 ⋯ : 붙이기·떼기·지우기
    function cardMenu(e, c, { attached }) {
        const areas = st.data.areas.filter(a => a.owner !== 'other' && a.kind === 'perf' && a.id !== c.area_id);
        const own = st.data.areas.find(a => a.id === c.area_id && a.kind === 'perf' && a.owner !== 'other');
        const row = (label, fn, cls = '') => el(`button.pop-row${cls}`, { type: 'button', onclick: () => { closePopover(); fn(); } }, label);
        openPopover(e.currentTarget, {
            title: c.title, width: 340,
            body: el('div.pop-list',
                areas.map(a => row(`↳ '${a.label}${a.title ? ` ${a.title}` : ''}' 줄에 붙이기`, () => linkDraft(c.id, a))),
                c.area_id || !attached ? row('↳ 점수 없는 활동으로(이 과목에만)', () => linkDraft(c.id, null)) : null,
                own ? row('문서로 평가 하나 더 만들기…', () => newEval(own)) : null,
                attached ? row('계획서에서 떼기', () => unlink(c.id)) : null,
                row('평가 지우기…', () => removeDraft(c), '.danger')),
        });
    }

    // 계획서에 안 붙은 평가를 카드로 끌어 놓으면 그 줄에 붙음 (스마트폰처럼 끌어 놓기)
    const dropTarget = (box, area) => {
        box.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes(DRAG_TYPE)) { e.preventDefault(); box.classList.add('drop-on'); } });
        box.addEventListener('dragleave', () => box.classList.remove('drop-on'));
        box.addEventListener('drop', e => {
            box.classList.remove('drop-on');
            const id = Number(e.dataTransfer.getData(DRAG_TYPE));
            if (id) { e.preventDefault(); linkDraft(id, area); }
        });
        return docDrop(box, doc => newEval(area, doc));   // 문서를 놓으면 그 줄의 평가로 (12-28)
    };

    const kindChip = a => el('span.chip', a.kind === 'written' ? '지필' : '수행');
    const chipsFor = (a, c) => el('div.eh-chips',
        a ? kindChip(a) : null,
        c ? el('span.chip', `${MODES[c.mode]?.ico || ''} ${MODES[c.mode]?.name || ''}`) : null,
        a?.owner === 'split' ? el('span.chip', `내 ${a.my_classes || a.my_items}`) : null,
        a?.when_text ? el('span.chip', a.when_text) : null);

    const newEval = (a, doc = null) => makeNew({ area: a, doc });

    function areaCard(a) {
        const label = el('span.eh-label', a.label);
        const top = el('div.eh-card-top', label, el('b.eh-card-title', a.title || (a.kind === 'written' ? '지필평가' : '수행평가')), el('span.grow'),
            el('b.eh-ratio-n', fmtRatio(a.ratio)));
        if (a.owner === 'other') {
            return el('article.eh-card.eh-evcard.other', top, chipsFor(a),
                el('p.eh-status', `${a.teacher || '공동 교사'} 선생님 몫 · 보기만`));
        }
        if (a.kind === 'written') {
            return el('article.eh-card.eh-evcard', top, chipsFor(a),
                el('p.eh-status', a.owner === 'split' ? `공동 출제 · 내 몫 ${a.my_items || a.my_classes || '(계획서에서 정하기)'}` : '내가 출제'),
                el('p.eh-soon', '낸 문항은 시험지에 모이고, 시험 뒤 서술형 채점으로 이어져요.'),
                el('div.eh-acts', el('button.btn', { type: 'button', title: '이 시험의 성취기준으로 문항 만들기', onclick: () => makeItems(a.id) }, '문항 출제'), el('button.btn', { type: 'button', onclick: openEvalAi }, '출제·채점 앱 열기')));
        }
        const [c, ...more] = a.drafts;
        if (!c) {
            return dropTarget(el('article.eh-card.eh-evcard', top, chipsFor(a),
                el('p.eh-status', '아직 평가를 만들지 않았어요 · 문서를 끌어 놓아도 돼요'),
                el('div.eh-acts', el('button.btn.primary', { type: 'button', onclick: () => newEval(a) }, '평가 만들기'))), a);
        }
        return dropTarget(el('article.eh-card.eh-evcard', top, chipsFor(a, c),
            c.title !== a.title ? el('button.eh-card-name', { type: 'button', title: '이 평가 열기', onclick: () => openEval(c.id, c.now) }, c.title) : null,
            miniBar(c, c.mode),
            more.length ? el('div.eh-more', '이 줄 평가 더: ', more.map(x => el('button.linkbtn', { type: 'button', onclick: () => openEval(x.id, x.now) }, x.title))) : null,
            el('div.eh-acts', el('button.btn', { type: 'button', onclick: () => openEval(c.id, c.now) }, c.next), el('span.grow'),
                el('button.icon-btn', { type: 'button', title: '붙이기·떼기·지우기', 'aria-label': '더 보기', onclick: e => cardMenu(e, c, { attached: true }) }, '⋯'))), a);
    }

    function extraCard(c) {
        return el('article.eh-card.eh-evcard',
            el('div.eh-card-top', el('span.eh-label', c.mode === 'self' ? '점수 없음' : '줄 없음'), el('b.eh-card-title', c.title)),
            chipsFor(null, c),
            miniBar(c, c.mode),
            el('div.eh-acts', el('button.btn', { type: 'button', onclick: () => openEval(c.id, c.now) }, c.next), el('span.grow'),
                el('button.icon-btn', { type: 'button', title: '붙이기·떼기·지우기', 'aria-label': '더 보기', onclick: e => cardMenu(e, c, { attached: true }) }, '⋯')));
    }

    const newSelf = guarded(async () => {
        const d = await api.post('/api/evalwb', { mode: 'self', subject_id: st.data.subject.id });
        openEval(d.id, 'build');
    });
    // 학기 자기 평가서(선생님 2026-12-09): 평가마다가 아니라 과목·학기에 하나 — 소감·배운 것·키운 능력·협업·의미 있던 경험, 세특 참고
    const openTermSelf = guarded(async () => {
        const d = await api.post(`/api/evalplan/plan/${st.data.plan.id}/self`, {});
        openEval(d.id, st.data.self ? st.data.self.now : 'build');
    });
    function selfCard() {
        const c = st.data.self;
        if (!c) {
            return el('button.eh-card.eh-addcard', { type: 'button', onclick: openTermSelf },
                el('b', '📝 학기 자기 평가서 만들기'), el('span', '소감 · 새로 알게 된 것 · 키운 능력 · 협업 · 의미 있던 경험 → 세특 참고'));
        }
        return el('article.eh-card.eh-evcard',
            el('div.eh-card-top', el('span.eh-label', '학기에 하나'), el('b.eh-card-title', c.title)),
            miniBar(c, c.mode),
            el('div.eh-acts', el('button.btn', { type: 'button', onclick: () => openEval(c.id, c.now) }, c.next), el('span.grow'),
                el('button.icon-btn', { type: 'button', title: '붙이기·떼기·지우기', 'aria-label': '더 보기', onclick: e => cardMenu(e, c, { attached: true }) }, '⋯')));
    }

    function looseList() {
        const { loose } = st.data;
        if (!loose.length) return null;
        return el('section.eh-card.eh-loose',
            el('div.eh-row', el('b', `계획서에 안 붙은 평가 ${loose.length}개`),
                st.data.subject ? el('span.eh-sub', '위 카드로 끌어 놓거나 [붙이기 ▾] 로 계획서 줄에 붙여요') : null),
            el('ul', loose.map(c => el('li.eh-loose-row', {
                draggable: st.data.subject ? 'true' : null,
                ondragstart: e => { e.dataTransfer.setData(DRAG_TYPE, String(c.id)); e.dataTransfer.effectAllowed = 'link'; },
            },
            st.data.subject ? el('span.eh-grip', { 'aria-hidden': 'true' }, '⠿') : null,
            el('button.eh-card-name', { type: 'button', onclick: () => openEval(c.id, c.now) }, c.title),
            el('span.chip', `${MODES[c.mode]?.ico || ''} ${MODES[c.mode]?.name || ''}`),
            miniBar(c, c.mode),
            el('span.grow'),
            el('button.btn.small', { type: 'button', onclick: () => openEval(c.id, c.now) }, '열기'),
            st.data.subject ? el('button.btn.small', { type: 'button', onclick: e => cardMenu(e, c, { attached: false }) }, '붙이기 ▾')
                : el('button.icon-btn', { type: 'button', title: '평가 지우기', 'aria-label': '평가 지우기', onclick: () => removeDraft(c) }, '🗑')))));
    }

    function evalView() {
        const { areas, extra } = st.data;
        return el('div.eh-scroll',
            planSummary(),
            el('div.eh-grid',
                areas.map(areaCard),
                st.data.plan ? selfCard() : null,
                extra.map(extraCard),
                el('button.eh-card.eh-addcard', { type: 'button', onclick: newSelf },
                    el('b', '+ 점수 없는 활동'), el('span', '입장 연습처럼 계획서에 없는 것'))),
            looseList());
    }

    function render() {
        if (!st.data) return;
        closePopover();
        header();
        if (!st.data.subject) {
            clear(body, el('div.eh-scroll',
                firstCard(addSubject),   // 단계 안내 ① 과목 (evalplan-guide.js)
                looseList()));
            return;
        }
        clear(body, st.view === 'plan' ? planSheet(st.data, { reload: () => load() }) : evalView());
    }

    // 평가 브리핑 [+ 과목]으로 더한 과목을 바로 보여 줌 (2026-12-16 설문 시뮬레이션: 더한 뒤에도 앞 과목이 보였음)
    const select = (id, y, t) => { st.subject = id; if (y && t) { st.year = y; st.term = t; }   // 브리핑에서 보던 학기 그대로
        st.view = 'plan'; remember(SUB_KEY, String(id)); remember(VIEW_KEY, 'plan'); };
    return { node, refresh: () => load(), select };
}
