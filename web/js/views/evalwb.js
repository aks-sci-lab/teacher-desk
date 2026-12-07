// 수행평가 작업대 (0.6.144, D3): [평가] 단계 띠의 ① 계획서 · ② 만들기 · ③ 열기 · ④ 응시.
// - ① 계획서(한글·PDF·워드)를 끌어 놓으면 데스크 AI(⚙ 설정 → AI 하나)가 블록 + 채점 기준표 첫 초안을 만들고,
//   오른쪽 AI 채팅창에 카드로 보여 줌([✅ 적용]·[↩ 되돌리기]). 작업대 안에는 AI 칸이 없음(선생님 2026-12-04 "AI 채팅은 하나").
// - ② 블록 목록(끌어서 순서, 누르면 고치기 팝업) + 학생 태블릿 미리보기(학생 페이지 코드 그대로, web/evalprev.html).
// - 채팅창에 '지금 화면 같이 보내기'를 켜고 말하면("2번 카드 하나를 헷갈리는 걸로") 작업대가 받아 고친 평가를 카드로.
// - 저장은 이 PC(data/desk.db eval_draft)에 저절로. 올리기·열기는 evalwb-cloud.js.
// - 0.6.167 학생 자기 평가서(mode 'self'): 새로 만들기 팝업의 세 번째 카드. 서버가 기본 틀(척도 + 글쓰기)로 만들고,
//   ① 계획서·채점 기준표 없이 ① 문항(맨 위에 평가 정보) → ② 열기 → ③ 받은 답.
// - 0.6.147(D3b) 치르는 방식(📱 태블릿 / 📄 종이) 고르기 팝업·이름 옆 칩, [문서 작성]·한글 편집기에서 보낸 문서로 새 평가(evalwb-mode.js).
import { api } from '../api.js';
import { el, clear, toast, guarded, modal } from '../ui.js';
import { openUploadPick } from '../uploadpick.js';
import { applyCard, setDockTask } from '../aidock-task.js';
import { runDockTask } from '../aidock.js';
import { blockList, addBlock, editAct } from './evalwb-blocks.js';
import { rubricTable } from './evalwb-rubric.js';
import { openStep, runStep } from './evalwb-cloud.js';
import { selfView } from './evalwb-selfview.js';
import { blockCount, cloneSheet, isEmptySheet, totalPoints } from './evalwb-sheet.js';
import { MODES, TABLET_ONLY, askMode, modeOf, paperStep } from './evalwb-mode.js';

const CUR_KEY = 'desk.evalwb.cur';
const ORIENT_KEY = 'desk.evalwb.orient';
const DEVICES = { portrait: ['세로', 820], landscape: ['가로', 1180] };   // 태블릿(아이패드 기준) 너비
const PLAN_EXT = /\.(hwpx?|pdf|docx|txt|md)$/i;
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch { /* 저장 못 해도 됨 */ } };
const recall = k => { try { return localStorage.getItem(k); } catch { return null; } };

// 기본 틀: 학생도 AI 를 쓰고 그 질문을 평가 (선생님 2026-12-04)
async function basicTemplate(title) {
    const { DEMO_SHEET } = await import('/pass/eval/js/demo.js');
    const s = cloneSheet(DEMO_SHEET);
    delete s.id;
    s.title = title;
    s.subject = '';
    s.rubric = [
        { n: 1, name: '질문의 질', levels: [{ lv: '상', desc: '과제 목표에 맞게 구체적으로 묻고, 앞 답을 이어 받아 더 깊이 물음 (예: "그럼 밤에 남는 전기는 어떻게 저장해요?")', pts: 5 }, { lv: '중', desc: '목표에 맞지만 한 번 묻고 끝나거나 막연함', pts: 3 }, { lv: '하', desc: '목표와 관계없거나 답을 그대로 달라고 함', pts: 1 }] },
        { n: 2, name: '자기 말로 정리', levels: [{ lv: '상', desc: '장점·한계를 두 가지씩, 근거와 함께 자기 말로 씀', pts: 5 }, { lv: '중', desc: '한쪽만 쓰거나 근거가 약함', pts: 3 }, { lv: '하', desc: '나열만 하거나 AI 답을 옮긴 듯함', pts: 1 }] },
        { n: 3, name: '돌아보기', levels: [{ lv: '상', desc: '도움이 된 질문과 다음에 바꿀 점을 구체적으로 씀', pts: 3 }, { lv: '중', desc: '한 가지만 씀', pts: 2 }, { lv: '하', desc: '형식적인 한 줄', pts: 1 }] },
    ];
    const items = s.pages[0].acts.map(a => a.items[0]);
    items[0].el = [1];
    items[1].el = [2];
    items[2].el = [3];
    return s;
}

export function createWorkbench({ onStep, onMode } = {}) {
    const wb = { list: [], cur: null, undo: [], redo: [], selected: null, step: 'build', loaded: false };
    const root = el('div.wb');
    const head = el('div.wb-head');
    const body = el('div.wb-body');
    const saveState = el('span.small.muted.wb-save');
    const dropCover = el('div.wb-dropcover', { hidden: true }, el('div', '📥 여기에 놓으면 이 계획서로 AI 가 블록과 채점 기준표 초안을 만들어요'));
    root.append(head, body, dropCover);
    const sheet = () => wb.cur.sheet;

    // ---------------------------------------------------------------- 저장·되돌리기
    let saveTimer = 0;
    const saveNow = guarded(async () => {
        clearTimeout(saveTimer);
        saveTimer = 0;
        if (!wb.cur) return;
        const d = wb.cur;
        saveState.textContent = '저장 중…';
        const r = await api.put(`/api/evalwb/${d.id}`, { title: d.title, sheet: d.sheet, plan_name: d.plan_name });
        if (wb.cur?.id === d.id) d.updated_at = r.updated_at;
        saveState.textContent = `✓ 저장됨 ${r.updated_at.slice(11, 16)}`;
    });
    const scheduleSave = () => { clearTimeout(saveTimer); saveState.textContent = '고치는 중…'; saveTimer = setTimeout(saveNow, 700); };

    function setSheet(next, label) {
        wb.undo.push(cloneSheet(wb.cur.sheet));
        if (wb.undo.length > 60) wb.undo.shift();
        wb.redo.length = 0;
        wb.cur.sheet = next;
        if (next.title && /^새 수행평가/.test(wb.cur.title)) wb.cur.title = next.title;
        scheduleSave();
        render();
        if (label) saveState.textContent = `${label} · 저장 대기`;
    }
    const mutate = (fn, label) => { const s = cloneSheet(wb.cur.sheet); fn(s); setSheet(s, label); };
    const undo = () => {
        if (!wb.undo.length) return;
        wb.redo.push(cloneSheet(wb.cur.sheet));
        wb.cur.sheet = wb.undo.pop();
        scheduleSave();
        render();
    };
    const redo = () => {
        if (!wb.redo.length) return;
        wb.undo.push(cloneSheet(wb.cur.sheet));
        wb.cur.sheet = wb.redo.pop();
        scheduleSave();
        render();
    };
    const evalMode = () => modeOf(wb.cur?.sheet);
    const ctx = {
        sheet, mutate, mode: () => evalMode(),
        get selected() { return wb.selected; },
        select(id) { wb.selected = id; preview.focus(id); },
    };

    // ---------------------------------------------------------------- 평가 고르기
    async function load(id) {
        if (saveTimer) await saveNow();
        const d = await api.get(`/api/evalwb/${id}`);
        if (wb.cur?.id !== d.id) { wb.undo.length = 0; wb.redo.length = 0; wb.selected = null; }
        wb.cur = d;
        remember(CUR_KEY, String(d.id));
        saveState.textContent = '';
        onMode?.(evalMode());
        render();
    }
    wb.reload = () => load(wb.cur.id);
    wb.sheet = sheet;

    // 처음 한 번만 (여러 곳에서 불러도 팝업이 겹치지 않게)
    let starting = null;
    const ensureStarted = () => (starting ||= start().catch(e => { starting = null; throw e; }));
    async function start() {
        const r = await api.get('/api/evalwb');
        wb.list = r.drafts;
        if (!wb.list.length && wb.docPending) { wb.loaded = true; return; }   // 보낸 문서로 첫 평가를 만들 참
        if (!wb.list.length) {
            // 처음 평가: 방식을 한 번 묻고(닫으면 태블릿) 만듦
            const m = await askMode({ closeAs: 'tablet' });
            wb.list = [await api.post('/api/evalwb', { title: m === 'self' ? '자기 평가서' : '새 수행평가', mode: m || 'tablet' })];
        }
        const want = Number(recall(CUR_KEY));
        await load((wb.list.find(x => x.id === want) || wb.list[0]).id);
        wb.loaded = true;
    }

    const newEval = guarded(async () => {
        const m = await askMode();
        if (!m) return;
        const d = await api.post('/api/evalwb', { title: m === 'self' ? '자기 평가서' : '새 수행평가', mode: m });
        wb.list.unshift(d);
        await load(d.id);
        show(m === 'self' ? 'build' : 'plan');
    });

    function pickEval() {
        const m = modal({ title: '평가 고르기', body: el('div.wb-pick', el('ul.wb-pick-list', wb.list.map(d => el('li',
            el('button.wb-pick-row', { type: 'button', ariaCurrent: d.id === wb.cur.id ? 'true' : null, onclick: guarded(async () => { m.close(); await load(d.id); }) },
                el('b', d.title), el('span.small.muted', `${MODES[d.mode]?.ico || '📱'} ${MODES[d.mode]?.name || '태블릿'} · ${d.updated_at.slice(0, 16)}${d.eval_id ? ' · ☁ 올림' : ''}${d.plan_name ? ` · 📄 ${d.plan_name}` : ''}`)),
            el('button.wb-mini', { type: 'button', title: '이 평가 지우기(이 PC 에서만)', onclick: guarded(async () => {
                if (!window.confirm(`'${d.title}' 을(를) 지울까요? 이 PC 의 작업만 지워지고, 이미 올린 평가는 ⚙ 설정 → 평가 클라우드에 남아요.`)) return;
                await api.del(`/api/evalwb/${d.id}`);
                wb.list = wb.list.filter(x => x.id !== d.id);
                m.close();
                if (d.id === wb.cur.id) {
                    if (!wb.list.length) wb.list = [await api.post('/api/evalwb', { title: '새 수행평가', mode: 'tablet' })];
                    await load(wb.list[0].id);
                }
            }) }, '🗑')))),
        el('div.wb-foot', el('span.grow'), el('button.btn.primary', { type: 'button', onclick: () => { m.close(); newEval(); } }, '+ 새 평가'))) });
    }

    // ---------------------------------------------------------------- AI (오른쪽 채팅창으로)
    async function aiCall(mode, extra, history, question = '') {
        const d = wb.cur;
        const wasEmpty = isEmptySheet(d.sheet);
        const r = await api.post('/api/evalwb/ai', { mode, question, sheet: d.sheet, eval_mode: modeOf(d.sheet), history, ...extra });
        if (!r.sheet) return r;
        const s = r.sheet;
        const summary = `블록 ${blockCount(s)}개 · 채점 요소 ${(s.rubric || []).length}개${totalPoints(s) ? ` · 만점 ${totalPoints(s)}점` : ''}`;
        return {
            ...r,
            card: applyCard({
                summary, auto: mode === 'draft' && wasEmpty,
                apply: () => {
                    if (wb.cur?.id !== d.id) { toast(`'${d.title}' 평가를 열어 둔 상태에서 눌러 주세요.`, 'error'); return null; }
                    const before = cloneSheet(wb.cur.sheet);
                    const beforeTitle = wb.cur.title;
                    const next = cloneSheet(s);
                    next.mode = evalMode();   // 치르는 방식은 교사가 고른 것 그대로
                    setSheet(next, 'AI 고침');
                    if (mode === 'draft' && wb.step === 'plan') show('build');
                    return () => {
                        if (wb.cur?.id !== d.id) { toast(`'${d.title}' 평가를 열어 둔 상태에서 눌러 주세요.`, 'error'); return false; }
                        wb.cur.title = beforeTitle;
                        setSheet(before, '되돌림');
                        return true;
                    };
                },
            }),
        };
    }
    const review = () => runDockTask({ me: '🔎 이 평가 검토해 줘 (오류·논란·모호한 기준)', note: `🧱 ${wb.cur.title} 함께 보냄`,
        run: h => aiCall('review', {}, h) });

    const planDrop = guarded(async file => {
        if (!PLAN_EXT.test(file.name)) throw new Error('한글(.hwp·.hwpx)·PDF·워드(.docx)·글(.txt) 파일을 끌어 놓아 주세요.');
        saveState.textContent = `📄 ${file.name} 읽는 중…`;
        const ex = await api.postBytes('/api/ai/chat/extract', { name: file.name }, new Uint8Array(await file.arrayBuffer()));
        if (!ex.text) throw new Error('이 파일에서 글자를 읽지 못했어요. 스캔한 PDF 라면 한글·워드 원본을 끌어 놓아 주세요.');
        wb.cur.plan_name = file.name;
        scheduleSave();
        render();
        runDockTask({ me: `📎 ${file.name} 으로 수행평가 초안 만들어 줘`, note: `📄 계획서 ${ex.chars.toLocaleString()}자${ex.truncated ? '(앞부분)' : ''} 함께 보냄`,
            wait: 'AI 가 계획서를 읽고 블록과 채점 기준표를 만드는 중… (1~3분)',
            run: h => aiCall('draft', { plan_name: file.name, plan_text: ex.text }, h) });
    });
    const pickFile = e => {
        const input = el('input', { type: 'file', accept: '.hwp,.hwpx,.pdf,.docx,.txt,.md', dataset: { suggestTitle: '📎 어떤 평가 계획서를 올릴까요?' },
            onchange: () => { if (input.files[0]) planDrop(input.files[0]); } });
        openUploadPick(e?.currentTarget, input, 'eval-plan');   // 업무 폴더 추천 먼저, [내 PC 에서 고르기] 는 원래 창
    };

    // 끌어 놓기(바탕화면·탐색기 파일): ①② 어디에 놓아도
    let dragDepth = 0;
    const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
    root.addEventListener('dragenter', e => { if (!hasFiles(e) || !planSteps()) return; e.preventDefault(); dragDepth++; dropCover.hidden = false; });
    root.addEventListener('dragover', e => { if (!hasFiles(e) || !planSteps()) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
    root.addEventListener('dragleave', () => { if (dragDepth && --dragDepth === 0) dropCover.hidden = true; });
    root.addEventListener('drop', e => {
        if (!hasFiles(e) || !planSteps()) return;
        e.preventDefault();
        dragDepth = 0;
        dropCover.hidden = true;
        const f = e.dataTransfer.files[0];
        if (f) planDrop(f);
    });
    const planSteps = () => wb.cur && (wb.step === 'plan' || wb.step === 'build');

    // ---------------------------------------------------------------- 치르는 방식 (D3b)
    const conflicts = s => s.pages.reduce((n, p) => n + p.acts.reduce((m, a) => m + a.items.filter(it => TABLET_ONLY.has(it.kind)).length, 0), 0);
    const changeMode = guarded(async () => {
        const now = evalMode();
        const next = await askMode({ cur: now, conflicts: conflicts(sheet()) });
        if (!next || next === now) return;
        mutate(s => { s.mode = next; }, `${MODES[next].name}로 바꿈`);
        onMode?.(next);
        const n = conflicts(sheet());
        if (next === 'paper' && n) toast(`AI 대화·사진 블록 ${n}개는 종이에서 못 써서 흐리게 표시했어요(지우지 않았어요).`, 'info', 6000);
        else if (next === 'self') toast('📝 자기 평가서로 바꿨어요. 채점 기준표·채점 단계는 숨겨요(지우지 않음).');
        else toast(`${MODES[next].ico} ${MODES[next].title} 치르게 바꿨어요. 단계 띠 ③④ 도 바뀌었어요.`);
    });

    // [문서 작성]·한글 편집기에서 [📤 수행평가로 보내기] (D3b): 방식 고르기 → 새 평가(원본 붙여 둠) → AI 초안을 채팅창 카드로
    const receiveDoc = guarded(async doc => {
        wb.docPending = true;
        try { await ensureStarted(); } finally { wb.docPending = false; }
        const m = await askMode({ docName: doc.name });
        if (!m) {
            if (!wb.cur) {   // 첫 평가를 만들 참이었으면 빈 태블릿 평가로
                wb.list = [await api.post('/api/evalwb', { title: '새 수행평가', mode: 'tablet' })];
                await load(wb.list[0].id);
            }
            return;
        }
        if (saveTimer) await saveNow();
        const r = await api.postBytes('/api/evalwb/from-doc', { name: doc.name, mode: m }, doc.bytes);
        wb.list.unshift(r.draft);
        await load(r.draft.id);
        show('plan');
        runDockTask({ me: `📤 ${doc.name} 을(를) 수행평가로 바꿔 줘 (${MODES[m].title})`,
            note: `📄 문서 ${Number(r.chars || 0).toLocaleString()}자${r.truncated ? '(앞부분)' : ''} 함께 보냄`,
            wait: 'AI 가 문서의 문항을 블록과 채점 기준표로 바꾸는 중… (1~3분)',
            run: h => aiCall('draft', { plan_name: doc.name, plan_text: r.text }, h) });
    });

    // ---------------------------------------------------------------- 미리보기 (학생 태블릿)
    const preview = (() => {
        let orient = recall(ORIENT_KEY) === 'landscape' ? 'landscape' : 'portrait';
        const frame = el('iframe.wb-frame', { src: '/evalprev.html', title: '학생 화면 미리보기' });
        const stage = el('div.wb-stage', frame);
        let ready = false;
        let focusId = null;
        const fit = () => {
            const w = DEVICES[orient][1];
            const scale = Math.min(1, stage.clientWidth / w) || 1;
            frame.style.width = `${w}px`;
            frame.style.height = `${Math.max(200, stage.clientHeight / scale)}px`;
            frame.style.transform = `scale(${scale})`;
        };
        new ResizeObserver(fit).observe(stage);
        const send = () => { if (ready && wb.cur && frame.contentWindow) frame.contentWindow.postMessage({ type: 'sheet', sheet: wb.cur.sheet, focus: focusId }, location.origin); focusId = null; };
        let t = 0;
        window.addEventListener('message', e => {
            if (e.source !== frame.contentWindow || e.origin !== location.origin) return;
            if (e.data?.type === 'ready') { ready = true; send(); }
            if (e.data?.type === 'pick') {
                const s = sheet();
                s.pages.forEach((p, pi) => p.acts.forEach((a, ai) => { if (a.items.some(it => it.id === e.data.id)) editAct(ctx, pi, ai); }));
            }
        });
        const toggle = el('div.wb-seg', Object.entries(DEVICES).map(([k, [label]]) => el('button', { type: 'button', ariaPressed: String(k === orient), onclick: () => {
            orient = k;
            remember(ORIENT_KEY, k);
            toggle.querySelectorAll('button').forEach((b, i) => { b.ariaPressed = String(Object.keys(DEVICES)[i] === k); });
            fit();
        } }, label)));
        const headTitle = el('b', '📱 학생 태블릿 화면');
        const headNote = el('span.small.muted', '두 번 누르면 그 블록 고치기');
        const box = el('section.wb-preview', el('div.wb-sec-h', headTitle, headNote, el('span.grow'), toggle), stage);
        return {
            box,
            refresh() {
                const paper = evalMode() === 'paper';
                headTitle.textContent = paper ? '📄 활동지 미리보기' : '📱 학생 태블릿 화면';
                headNote.textContent = paper ? '지금은 태블릿 모양 · A4 쪽 모양은 인쇄 단계(다음 판)에서' : '두 번 누르면 그 블록 고치기';
                toggle.hidden = paper;
                clearTimeout(t); t = setTimeout(() => { send(); fit(); }, 200);
            },
            focus(id) { if (ready && id && frame.contentWindow) frame.contentWindow.postMessage({ type: 'focus', id }, location.origin); },
            focusLater(id) { focusId = id; },
        };
    })();

    // ---------------------------------------------------------------- 화면
    function header() {
        const d = wb.cur;
        clear(head,
            el('button.wb-evalpick', { type: 'button', title: '다른 평가 고르기 · 새 평가', onclick: pickEval }, el('span', '📝'), el('b', d.title), el('span', '▾')),
            el('button.wbm-modechip', { type: 'button', title: '치르는 방식 바꾸기 (태블릿 / 종이 활동지)', dataset: { mode: evalMode() }, onclick: changeMode },
                `${MODES[evalMode()].ico} ${MODES[evalMode()].name} ▾`),
            d.cloud_eval ? el('span.ecl-st', { dataset: { st: d.cloud_eval.status } }, { draft: '☁ 올림(준비 중)', open: '☁ 열림', closed: '☁ 닫힘' }[d.cloud_eval.status] || '☁') : null,
            saveState,
            el('span.grow'),
            el('button.btn.small', { type: 'button', title: '되돌리기 (Ctrl+Z)', disabled: !wb.undo.length, onclick: undo }, '↩ 되돌리기'),
            el('button.btn.small', { type: 'button', title: '다시 하기 (Ctrl+Y)', disabled: !wb.redo.length, onclick: redo }, '↪'),
            planSteps() ? el('button.btn.small', { type: 'button', title: '오른쪽 AI 채팅창에서 오류·논란·모호한 기준을 찾아요', onclick: review }, '🔎 AI 검토') : null);
    }

    function infoFields() {
        const s = sheet();
        const inp = (key, label, ph, max, area) => {
            const input = area ? el('textarea', { rows: 2, maxLength: max, placeholder: ph }, s[key] || '') : el('input', { type: 'text', value: key === 'title' ? wb.cur.title : s[key] || '', maxLength: max, placeholder: ph });
            input.addEventListener('change', () => {
                const v = input.value.trim();
                if (key === 'title') { if (!v) { input.value = wb.cur.title; return; } wb.cur.title = v; mutate(sh => { sh.title = v; }, '이름'); } else mutate(sh => { sh[key] = v; }, label);
            });
            return el('label', el('span', label), input);
        };
        return el('div.wb-info', inp('title', '평가 이름', '예) 에너지 수행평가', 80), inp('subject', '단원·주제(학생에게 보임)', '예) 재생에너지 확대, 좋기만 할까?', 120),
            inp('intro', '학생 안내', '예) AI 에게 질문하며 알아보고, 알게 된 것을 자기 말로 정리하세요.', 1000, true));
    }

    function planView() {
        const d = wb.cur;
        const empty = isEmptySheet(sheet());
        return el('div.wb-scroll.wb-plan',
            el('section.wb-dropzone', { onclick: pickFile, tabIndex: 0, onkeydown: e => { if (e.key === 'Enter') pickFile(); } },
                d.plan_name
                    ? el('div', el('b', `📄 ${d.plan_name}`), el('span.small.muted', ' · 다른 계획서를 끌어 놓거나 눌러서 고르면 AI 가 다시 만들어요(지금 것은 [↩ 되돌리기]로 살릴 수 있어요)'))
                    : el('div', el('div.wb-drop-big', '📥 평가계획서를 여기에 끌어 놓으세요'),
                        el('div.small.muted', '한글(.hwp·.hwpx)·PDF·워드 · 누르면 파일 고르기 · AI 가 블록과 채점 기준표 첫 초안을 만들어 오른쪽 AI 채팅창에 보여 줘요'))),
            empty ? el('div.row.wb-or', el('span.small.muted', '계획서 없이 시작하려면'),
                evalMode() === 'tablet' ? el('button.btn.small', { type: 'button', onclick: guarded(async () => { setSheet(await basicTemplate(wb.cur.title), '기본 틀'); show('build'); }) }, '기본 틀(AI 대화 → 정리 → 돌아보기)로 시작') : null,
                el('button.btn.small', { type: 'button', onclick: () => { show('build'); addBlock(ctx); } }, '빈 평가에 블록 더하기')) : null,
            el('section.wb-sec', el('div.wb-sec-h', el('b', '📝 평가 정보')), infoFields()),
            el('section.wb-sec', el('div.wb-sec-h', el('b', '🧮 채점 기준표'), el('span.small.muted', '줄을 누르면 고치기 · 블록에 붙인 채점 요소 번호와 같아요')), rubricTable(ctx)),
            el('div.wb-next', el('button.btn.primary', { type: 'button', onclick: () => show('build') }, '② 수행평가 만들기 →')));
    }

    function buildView() {
        // 자기 평가서는 ① 계획서 단계가 없어 평가 정보(이름·안내)를 블록 위에 둠
        const selfInfo = evalMode() === 'self' ? el('details.wb-sec', { open: isEmptySheet(sheet()) || null }, el('summary', el('b', '📝 평가 정보'), el('span.small.muted', ' 이름·학생 안내')), infoFields()) : null;
        return el('div.wb-build',
            el('section.wb-scroll.wb-list', selfInfo, el('div.wb-sec-h', el('b', '🧱 블록'), el('span.small.muted', `${blockCount(sheet())}개 · ⠿ 끌어서 순서 · 누르면 고치기`)), blockList(ctx)),
            preview.box);
    }

    function render() {
        if (!wb.cur) return;
        header();
        if (wb.step === 'plan' && evalMode() === 'self') { show('build'); return; }
        if (wb.step === 'plan') clear(body, planView());
        else if (wb.step === 'build') clear(body, buildView());
        else if (evalMode() === 'paper' && (wb.step === 'open' || wb.step === 'run')) {
            clear(body, el('div.wb-scroll', paperStep(wb.step, { go: id => goStep(id), hasSrc: !!wb.cur.src, srcName: wb.cur.plan_name })));
        } else if (wb.step === 'open') clear(body, el('div.wb-scroll', openStep(wb)));
        else if (wb.step === 'run' && evalMode() === 'self' && wb.cur.cloud_eval) clear(body, el('div.wb-scroll', selfView(wb)));   // 자기 평가서: 모아 보기
        else if (wb.step === 'run') clear(body, el('div.wb-scroll', runStep(wb)));
        preview.refresh();
        syncTask();
    }

    // ---------------------------------------------------------------- 채팅창에 '이 화면의 일' 알리기
    let active = false;
    const task = {
        get title() { return `수행평가 작업대 · ${wb.cur?.title || ''}`; },
        hint: '예) "2번 카드 하나를 헷갈리는 걸로 바꿔 줘"',
        buttons: [{ label: '🔎 AI 검토', title: '오류·논란·모호한 기준 찾기', run: () => review() }],
        ask: (q, history) => aiCall('edit', {}, history, q),
    };
    function syncTask() { setDockTask(active && wb.cur && planSteps() ? task : null); }

    window.addEventListener('keydown', e => {
        if (!active || !root.isConnected || root.offsetParent === null || !(e.ctrlKey || e.metaKey) || e.altKey) return;
        if (e.target.closest?.('input, textarea, [contenteditable], .modal, #dock')) return;
        if (e.code === 'KeyZ' && !e.shiftKey) { e.preventDefault(); undo(); } else if (e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey)) { e.preventDefault(); redo(); }
    });

    function show(step) {
        wb.step = step;
        onStep?.(step);
        if (wb.loaded) render();
    }
    // ⑤⑥ 처럼 작업대 밖 단계로 갈 때는 단계 띠(exam.js)가 옮김
    const goStep = id => (onStep ? onStep(id, true) : show(id));
    return {
        node: root,
        show: guarded(async step => {
            wb.step = step;
            if (!wb.loaded) await ensureStarted(); else render();
        }),
        setActive(v) { active = v; if (wb.loaded) syncTask(); else if (!v) setDockTask(null); },
        flush: () => saveTimer && saveNow(),
        receiveDoc,
    };
}
