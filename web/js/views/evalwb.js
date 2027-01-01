// 수행평가 작업대 (0.6.144, D3) = 평가 하나 화면. V1(평가 홈)부터 4단계 준비 · 만들기 · 진행 · 채점 막대(evalwb-steps.js).
// - 평가 홈(evalhome.js)에서 카드를 누르면 openDraft(번호, 단계)로 열리고, 머리 줄 [← 과목] 으로 홈에 돌아감.
// - 진행 = 예전 ③ 열기 + ④ 응시를 한 화면에(V2 에서 반별 진행 화면으로 다시 짬). 채점 = EvalAI(exam.js 가 준 side 칸).
// - ① 계획서(한글·PDF·워드)를 끌어 놓으면 데스크 AI(⚙ 설정 → AI 하나)가 블록 + 채점 기준표 첫 초안을 만들고,
//   오른쪽 AI 채팅창에 카드로 보여 줌([✅ 적용]·[↩ 되돌리기]). 작업대 안에는 AI 칸이 없음(선생님 2026-12-04 "AI 채팅은 하나").
// - ② 블록 목록(끌어서 순서, 누르면 고치기 팝업) + 학생 태블릿 미리보기(학생 페이지 코드 그대로, web/evalprev.html).
// - 채팅창에 '지금 화면 같이 보내기'를 켜고 말하면("2번 카드 하나를 헷갈리는 걸로") 작업대가 받아 고친 평가를 카드로.
// - 저장은 이 PC(data/desk.db eval_draft)에 저절로. 올리기·열기는 evalwb-cloud.js.
// - 0.6.167 학생 자기 평가서(mode 'self'): 새로 만들기 팝업의 세 번째 카드. 서버가 기본 틀(척도 + 글쓰기)로 만들고,
//   ① 계획서·채점 기준표 없이 ① 문항(맨 위에 평가 정보) → ② 열기 → ③ 받은 답.
// - 0.6.147(D3b) 치르는 방식(📱 태블릿 / 📄 종이) 고르기 팝업·이름 옆 칩, [문서 작성]·한글 편집기에서 보낸 문서로 새 평가(evalnew.js).
import { api } from '../api.js';
import { el, clear, toast, guarded } from '../ui.js';
import { openUploadPick } from '../uploadpick.js';
import { applyCard, setDockTask } from '../aidock-task.js';
import { runDockTask } from '../aidock.js';
import { blockList, addBlock, editAct } from './evalwb-blocks.js';
import { rubricTable } from './evalwb-rubric.js';
import { openStep, runBoard } from './evalwb-cloud.js';
import { stepBar } from './evalwb-steps.js';
import { selfView } from './evalwb-selfview.js';
import { liveInfo, liveConfirm } from './evalwb-classes.js';
import { blockCount, cloneSheet, isEmptySheet, totalPoints } from './evalwb-sheet.js';
import { askNew } from './evalnew.js';
import { MODES, TABLET_ONLY, askMode, modeOf, paperStep } from './evalwb-mode.js';
import { josa } from '../josa.js';
import { gradeStep, takeButton, takeOn } from './evalwb-take.js';
import { IS_WEB } from '../desk-link.js';

const ORIENT_KEY = 'desk.evalwb.orient';
const DEVICES = { phone: ['폰', 390], portrait: ['태블릿 세로', 820], landscape: ['태블릿 가로', 1180] };   // 미리보기 너비(폰 = 보통 스마트폰, 태블릿 = 아이패드 기준). 선생님 12-16 "폰으로 보는 화면도"
const PLAN_EXT = /\.(hwpx?|pdf|docx|txt|md)$/i;
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch { /* 저장 못 해도 됨 */ } };
const recall = k => { try { return localStorage.getItem(k); } catch { return null; } };

// 기본 틀: 학생도 AI 를 쓰고 그 질문을 평가 (선생님 2026-12-04)
async function basicTemplate(title) {
    const { DEMO_SHEET } = await import('../../pass/eval/js/demo.js');
    const s = cloneSheet(DEMO_SHEET);
    delete s.id;
    s.title = title;
    s.subject = '';
    s.rubric = [
        { n: 1, name: '질문의 질', levels: [{ lv: '상', desc: '과제 목표에 맞게 구체적으로 묻고, 앞 답을 이어 받아 더 깊이 물음', pts: 5 }, { lv: '중', desc: '목표에 맞지만 한 번 묻고 끝나거나 막연함', pts: 3 }, { lv: '하', desc: '목표와 관계없거나 답을 그대로 달라고 함', pts: 1 }] },
        { n: 2, name: '자기 말로 정리', levels: [{ lv: '상', desc: '과제 목표에 맞는 내용을 근거와 함께 자기 말로 씀', pts: 5 }, { lv: '중', desc: '한쪽만 쓰거나 근거가 약함', pts: 3 }, { lv: '하', desc: '나열만 하거나 AI 답을 옮긴 듯함', pts: 1 }] },
        { n: 3, name: '돌아보기', levels: [{ lv: '상', desc: '도움이 된 질문과 다음에 바꿀 점을 구체적으로 씀', pts: 3 }, { lv: '중', desc: '한 가지만 씀', pts: 2 }, { lv: '하', desc: '형식적인 한 줄', pts: 1 }] },
    ];
    const items = s.pages[0].acts.map(a => a.items[0]);
    // 보기 평가(재생에너지)의 주제 글은 값으로 넣지 않음 — 빈칸으로 두고 칸 안내 글(예시)로만 보임 (12-15 전체 점검 고-5)
    items[0].goal = '';
    items[0].ph = '예) 궁금한 것을 한 문장으로 물어보세요';
    items[1].ask = '알게 된 것 정리';
    delete items[1].ex;
    items[0].el = [1];
    items[1].el = [2];
    items[2].el = [3];
    return s;
}

// side: 채점 단계에 보일 칸({ box, load() }, exam.js 의 EvalAI). onBack: 머리 줄 [← 과목] (평가 홈으로). onOpen: 평가를 열었을 때
export function createWorkbench({ onStep, onMode, onBack, onOpen, side } = {}) {
    const wb = { cur: null, undo: [], redo: [], selected: null, step: 'build', loaded: false };
    const root = el('div.wb');
    const head = el('div.wb-head');
    const bar = el('nav.stepbar', { 'aria-label': '평가 단계' });
    const body = el('div.wb-body');
    const saveState = el('span.small.muted.wb-save');
    const dropCover = el('div.wb-dropcover', { hidden: true }, el('div', '📥 여기에 놓으면 이 계획서로 AI 가 블록과 채점 기준표 초안을 만들어요'));
    root.append(head, bar, body, ...(side ? [side.box] : []), dropCover);
    const sheet = () => wb.cur.sheet;
    const life = new AbortController();   // 평가 탭을 다시 그리거나 닫으면 창(window) 듣기·크기 지켜보기를 거둠 (destroy)
    let sizeWatch = null;

    // ---------------------------------------------------------------- 저장·되돌리기
    let saveTimer = 0;
    const saveNow = guarded(async () => {
        clearTimeout(saveTimer);
        saveTimer = 0;
        if (!wb.cur) return;
        const d = wb.cur;
        saveState.textContent = '저장 중…';
        const r = await api.put(`/api/evalwb/${d.id}`, { title: d.title, sheet: d.sheet, plan_name: d.plan_name });
        if (wb.cur?.id === d.id) { d.updated_at = r.updated_at; d.stages = r.stages; paintBar(); }
        saveState.textContent = `✓ 저장됨 ${r.updated_at.slice(11, 16)}`;
    });
    const scheduleSave = () => { clearTimeout(saveTimer); saveState.textContent = '고치는 중…'; saveTimer = setTimeout(saveNow, 700); };

    // 학생에게 열린(또는 답을 받은) 평가는 처음 고칠 때 한 번 묻기 — 평가마다 한 번 (2026-12-16)
    let liveOk = 0;
    let asking = null;   // 묻는 창이 떠 있는 동안 고침이 하나 더 들어와도 창은 하나만
    async function liveGate() {
        const d = wb.cur;
        const info = liveInfo(d);
        if (!info || liveOk === d.id) return true;
        asking ??= liveConfirm(info).finally(() => { asking = null; });
        const ok = await asking;
        if (wb.cur?.id !== d.id) return false;   // 묻는 사이 다른 평가로 옮겨 갔으면 거기에 넣지 않음
        if (!ok) { render(); return false; }   // 그만두면 고치던 칸을 원래대로 다시 그림
        liveOk = d.id;
        return true;
    }
    // setSheet·mutate 는 묻는 창을 기다리므로 늦게 적용됨 → 부르는 쪽은 꼭 await 하고, true(적용됨)일 때만 이어서 읽거나 창을 닫음 (12-24)
    async function setSheet(next, label) {
        return (await liveGate()) && putSheet(next, label);
    }
    // 묻고 난 뒤의 평가를 베껴 고침(먼저 베끼면 그사이 들어간 고침을 덮음)
    async function mutate(fn, label) {
        if (!(await liveGate())) return false;
        const s = cloneSheet(wb.cur.sheet);
        fn(s);
        return putSheet(s, label);
    }
    function putSheet(next, label) {
        wb.undo.push(cloneSheet(wb.cur.sheet));
        if (wb.undo.length > 60) wb.undo.shift();
        wb.redo.length = 0;
        wb.cur.sheet = next;
        if (next.title && /^새 수행평가/.test(wb.cur.title)) wb.cur.title = next.title;
        scheduleSave();
        render();
        if (label) saveState.textContent = `${label} · 저장 대기`;
        return true;
    }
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
        id: () => wb.cur.id, flush: async () => { if (saveTimer) await saveNow(); },   // 미뤄 둔 저장을 지금
        sheet, mutate, undo: () => undo(), mode: () => evalMode(),
        get selected() { return wb.selected; },
        select(id) { wb.selected = id; preview.focus(id); },
    };

    // ---------------------------------------------------------------- 평가 열기 (평가 홈 카드에서)
    async function load(id) {
        if (saveTimer) await saveNow();
        const d = await api.get(`/api/evalwb/${id}`);
        if (wb.cur?.id !== d.id) { wb.undo.length = 0; wb.redo.length = 0; wb.selected = null; liveOk = 0; }
        wb.cur = d;
        wb.loaded = true;
        saveState.textContent = '';
        onMode?.(evalMode());
        onOpen?.(d);
        render();
    }
    wb.reload = () => load(wb.cur.id);
    wb.sheet = sheet;

    // ---------------------------------------------------------------- AI (오른쪽 채팅창으로)
    // 12-10 점검 고-6: [평가] 대화는 메뉴 하나로 이어지므로, 이 평가에서 한 말만 '앞 대화'로 (새 초안은 앞 대화 없이)
    const asked = new Map();   // 평가 번호 → 그 평가에서 보낸 말
    const said = (id, q) => { if (!asked.has(id)) asked.set(id, new Set()); asked.get(id).add(q); };
    async function aiCall(mode, extra, history, question = '', me = question) {
        const d = wb.cur;
        const wasEmpty = isEmptySheet(d.sheet);
        const sent = JSON.stringify(d.sheet);
        const mine = asked.get(d.id) || new Set();
        history = mode === 'draft' ? [] : (history || []).filter(h => mine.has(h.q));
        said(d.id, me);
        // 고-1: 이 평가가 붙은 계획서 줄(이름·비율·시기·방법)을 서버가 같이 보냄 → 다른 영역으로 초안을 만들지 않게
        const r = await api.post('/api/evalwb/ai', { mode, question, sheet: d.sheet, eval_mode: modeOf(d.sheet), history, draft_id: d.id, ...extra });
        if (!r.sheet) return r;
        const s = r.sheet;
        const summary = `블록 ${blockCount(s)}개 · 채점 요소 ${(s.rubric || []).length}개${totalPoints(s) ? ` · 만점 ${totalPoints(s)}점` : ''}`;
        return {
            ...r,
            card: applyCard({
                summary,
                // 기다리는 1~3분 사이 선생님이 쓴 것이 있으면 저절로 넣지 않고 [✅ 적용]을 누를 때만
                auto: mode === 'draft' && wasEmpty && wb.cur?.id === d.id && JSON.stringify(wb.cur.sheet) === sent,
                apply: async () => {
                    if (wb.cur?.id !== d.id) { toast(`'${d.title}' 평가를 열어 둔 상태에서 눌러 주세요.`, 'error'); return null; }
                    const beforeTitle = wb.cur.title;
                    const next = cloneSheet(s);
                    next.mode = evalMode();   // 치르는 방식은 교사가 고른 것 그대로
                    if (!(await setSheet(next, 'AI 고침'))) return null;
                    const before = wb.undo[wb.undo.length - 1];
                    if (mode === 'draft' && wb.step === 'plan') show('build');
                    return async () => {
                        if (wb.cur?.id !== d.id) { toast(`'${d.title}' 평가를 열어 둔 상태에서 눌러 주세요.`, 'error'); return false; }
                        if (!(await setSheet(cloneSheet(before), '되돌림'))) return false;
                        wb.cur.title = beforeTitle;
                        header();
                        return true;
                    };
                },
            }),
        };
    }
    const REVIEW_ME = '🔎 이 평가 검토해 줘 (오류·논란·모호한 기준)';
    const review = () => runDockTask({ me: REVIEW_ME, note: `🧱 ${wb.cur.title} 함께 보냄`,
        run: h => aiCall('review', {}, h, '', REVIEW_ME) });
    // 정할 것 가: 계획서 파일 없이 계획서 표의 이 줄로 바로 초안
    const rowDraft = () => {
        const me = `📋 계획서 표의 '${wb.cur.title}' 줄로 수행평가 초안 만들어 줘`;
        runDockTask({ me, note: '📋 계획서 줄(이름·비율·시기·방법) 함께 보냄', wait: 'AI 가 계획서 줄에 맞춰 블록과 채점 기준표를 만드는 중… (1~3분)',
            run: h => aiCall('draft', {}, h, '', me) });
    };

    const planDrop = guarded(async file => {
        if (!PLAN_EXT.test(file.name)) throw new Error('한글(.hwp·.hwpx)·PDF·워드(.docx)·글(.txt) 파일을 끌어 놓아 주세요.');
        saveState.textContent = `📄 ${file.name} 읽는 중…`;
        const ex = await api.postBytes('/api/ai/chat/extract', { name: file.name }, new Uint8Array(await file.arrayBuffer()));
        if (!ex.text) throw new Error('이 파일에서 글자를 읽지 못했어요. 스캔한 PDF 라면 한글·워드 원본을 끌어 놓아 주세요.');
        wb.cur.plan_name = file.name;
        scheduleSave();
        render();
        const me = `📎 ${file.name} 으로 수행평가 초안 만들어 줘`;
        runDockTask({ me, note: `📄 계획서 ${ex.chars.toLocaleString()}자${ex.truncated ? '(앞부분)' : ''} 함께 보냄`,
            wait: 'AI 가 계획서를 읽고 블록과 채점 기준표를 만드는 중… (1~3분)',
            run: h => aiCall('draft', { plan_name: file.name, plan_text: ex.text }, h, '', me) });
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
    const planSteps = () => wb.cur && !wb.solo && (wb.step === 'plan' || wb.step === 'build');

    // ---------------------------------------------------------------- 치르는 방식 (D3b)
    const conflicts = s => s.pages.reduce((n, p) => n + p.acts.reduce((m, a) => m + a.items.filter(it => TABLET_ONLY.has(it.kind)).length, 0), 0);
    const changeMode = guarded(async () => {
        const now = evalMode();
        const next = await askMode({ cur: now, conflicts: conflicts(sheet()) });
        if (!next || next === now) return;
        if (!(await mutate(s => { s.mode = next; }, `${MODES[next].name}로 바꿈`))) return;
        onMode?.(next);
        const n = conflicts(sheet());
        if (next === 'paper' && n) toast(`AI 대화·사진 블록 ${n}개는 종이에서 못 써서 흐리게 표시했어요(지우지 않았어요).`, 'info', 6000);
        else if (next === 'self') toast('📝 자기 평가서로 바꿨어요. 준비(채점 기준표)·채점 단계는 숨겨요(지우지 않음).');
        else toast(`${MODES[next].ico} ${MODES[next].title} 치르게 바꿨어요. 진행 단계도 그 방식에 맞게 바뀌었어요.`);
    });

    // 새 평가 만들기(evalnew.js 창 하나): 과목 카드 { area } · 문서 창에서 온 문서 { doc } · 준비 단계의 빈 평가를 문서로 { fill: true }
    // 문서를 골랐으면 원본을 평가에 붙여 두고 AI 초안을 채팅창 카드로. 만들었으면 true
    const makeNew = guarded(async ({ area = null, doc = null, fill = false } = {}) => {
        const r = await askNew({ area, doc, fill: fill ? { mode: evalMode(), area_id: wb.cur.area_id } : null });
        if (!r) return false;
        if (saveTimer) await saveNow();
        let made = null;
        const d = r.doc ? null : await api.post('/api/evalwb', { title: area ? area.title || area.label : '새 평가', mode: r.mode, ...r.place });
        if (r.doc) made = await api.postBytes('/api/evalwb/from-doc', { name: r.doc.name, mode: r.mode, ...r.place, draft_id: fill ? wb.cur.id : null }, r.doc.bytes);
        wb.step = 'plan';
        wb.taking = false;
        await load(made ? made.draft.id : d.id);
        onStep?.(wb.step);
        if (!made) return true;
        const { subject, area: line } = wb.cur.stages || {};
        if (!fill) toast(subject ? `'${[subject, line].filter(Boolean).join(' · ')}'에 붙였어요. 원본 문서도 이 평가에 같이 있어요.` : '과목에 안 붙은 평가로 만들었어요. [평가]의 과목 화면 아래에서 계획서 줄에 붙일 수 있어요.', 'info', 6000);
        const me = `📤 ${josa(r.doc.name, '을')} 수행평가로 바꿔 줘 (${MODES[r.mode].title})`;
        runDockTask({ me,
            note: `📄 문서 ${Number(made.chars || 0).toLocaleString()}자${made.truncated ? '(앞부분)' : ''} 함께 보냄`,
            wait: 'AI 가 문서의 문항을 블록과 채점 기준표로 바꾸는 중… (1~3분)',
            run: h => aiCall('draft', { plan_name: r.doc.name, plan_text: made.text }, h, '', me) });
        return true;
    });

    // ---------------------------------------------------------------- 미리보기 (학생 태블릿)
    const preview = (() => {
        let orient = DEVICES[recall(ORIENT_KEY)] ? recall(ORIENT_KEY) : 'portrait';
        const frame = el('iframe.wb-frame', { src: 'evalprev.html', title: '학생 화면 미리보기' });
        const stage = el('div.wb-stage', frame);
        let ready = false;
        let focusId = null;
        const fit = () => {
            const w = DEVICES[orient][1];
            const phone = orient === 'phone';   // 폰은 진짜 폰처럼 좁은 틀로 가운데에(늘리지 않음)
            stage.classList.toggle('phone', phone);
            stage.style.width = phone ? `min(100%, ${w + 16}px)` : '';
            const scale = Math.min(1, stage.clientWidth / w) || 1;
            frame.style.width = `${w}px`;
            frame.style.height = `${Math.max(200, stage.clientHeight / scale)}px`;
            frame.style.transform = `scale(${scale})`;
        };
        sizeWatch = new ResizeObserver(fit);
        sizeWatch.observe(stage);
        const send = () => { if (ready && wb.cur && frame.contentWindow) frame.contentWindow.postMessage({ type: 'sheet', sheet: wb.cur.sheet, focus: focusId }, location.origin); focusId = null; };
        let t = 0;
        window.addEventListener('message', e => {
            if (e.source !== frame.contentWindow || e.origin !== location.origin) return;
            if (e.data?.type === 'ready') { ready = true; send(); }
            if (e.data?.type === 'pick') {
                const s = sheet();
                s.pages.forEach((p, pi) => p.acts.forEach((a, ai) => { if (a.items.some(it => it.id === e.data.id)) editAct(ctx, pi, ai); }));
            }
        }, { signal: life.signal });
        const toggle = el('div.wb-seg', Object.entries(DEVICES).map(([k, [label]]) => el('button', { type: 'button', ariaPressed: String(k === orient), onclick: () => {
            orient = k;
            remember(ORIENT_KEY, k);
            toggle.querySelectorAll('button').forEach((b, i) => { b.ariaPressed = String(Object.keys(DEVICES)[i] === k); });
            fit();
        } }, label)));
        const headTitle = el('b', '📱 학생 화면');
        const headNote = el('span.small.muted', '두 번 누르면 그 블록 고치기');
        const box = el('section.wb-preview', el('div.wb-sec-h', headTitle, headNote, el('span.grow'), toggle), stage);
        return {
            box,
            refresh() {
                const paper = evalMode() === 'paper';
                headTitle.textContent = paper ? '📄 활동지 미리보기' : '📱 학생 화면';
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
        const st = d.stages || {};
        clear(head,
            el('button.btn.small.wb-back', { type: 'button', title: '평가 홈으로 (과목 카드)', onclick: () => onBack?.() }, `← ${st.subject || '평가 홈'}`),
            el('b.wb-title', { title: d.title }, d.title),
            st.area ? el('span.chip.wb-area', { title: '계획서의 이 영역 줄' }, st.area) : null,
            el('button.wbm-modechip', { type: 'button', title: '치르는 방식 바꾸기 (태블릿 / 종이 활동지)', dataset: { mode: evalMode() }, onclick: changeMode },
                `${MODES[evalMode()].ico} 방식: ${MODES[evalMode()].name} ▾`),   // 평가 이름과 헷갈리지 않게 '방식:' (12-08 점검 어-9)
            d.cloud_eval ? el('span.ecl-st', { dataset: { st: d.cloud_eval.status } }, { draft: '☁ 올림 · 열기 전', open: '☁ 열림', closed: '☁ 닫힘', gone: '☁ 클라우드에서 지움' }[d.cloud_eval.status] || '☁') : null,
            el('span.grow'),
            saveState,
            el('button.btn.small', { type: 'button', title: '되돌리기 (Ctrl+Z)', disabled: !wb.undo.length, onclick: undo }, '↩ 되돌리기'),
            el('button.btn.small', { type: 'button', title: '다시 하기 (Ctrl+Y)', 'aria-label': '다시 하기', disabled: !wb.redo.length, onclick: redo }, '↪'),
            planSteps() ? el('button.btn.small', { type: 'button', title: '오른쪽 AI 채팅창에서 오류·논란·모호한 기준을 찾아요', onclick: review }, '🔎 AI 검토') : null);
        paintBar();
    }
    function paintBar() {
        if (!wb.cur) return;
        stepBar(bar, { stages: wb.cur.stages, mode: evalMode(), cur: wb.step, go: id => goStep(id) });
    }

    function infoFields() {
        const s = sheet();
        const inp = (key, label, ph, max, area) => {
            const input = area ? el('textarea', { rows: 2, maxLength: max, placeholder: ph }, s[key] || '') : el('input', { type: 'text', value: key === 'title' ? wb.cur.title : s[key] || '', maxLength: max, placeholder: ph });
            input.addEventListener('change', () => {
                const v = input.value.trim();
                if (key === 'title') { if (!v) { input.value = wb.cur.title; return; } mutate(sh => { wb.cur.title = v; sh.title = v; }, '이름'); } else mutate(sh => { sh[key] = v; }, label);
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
            empty ? el('div.row.wb-or', el('span.small.muted', '계획서 파일 없이 시작하려면'),
                el('button.btn.small', { type: 'button', title: '앱에서 만든 문서나 업무 폴더 문서의 문항을 학생 답 칸과 채점 기준표로', onclick: () => makeNew({ fill: true }) }, '만든 문서로 채우기'),
                d.area_id ? el('button.btn.small.primary', { type: 'button', onclick: rowDraft, title: '앱 안 계획서 표의 이 평가 줄(이름·비율·시기·방법)로 AI 초안' }, '📋 계획서 표의 이 줄로 AI 초안') : null,
                evalMode() === 'tablet' ? el('button.btn.small', { type: 'button', onclick: guarded(async () => { if (await setSheet(await basicTemplate(wb.cur.title), '기본 틀')) show('build'); }) }, '기본 틀(AI 대화 → 정리 → 돌아보기)로 시작') : null,
                el('button.btn.small', { type: 'button', onclick: () => { show('build'); addBlock(ctx); } }, '빈 평가에 블록 더하기')) : null,
            el('section.wb-sec', el('div.wb-sec-h', el('b', '📝 평가 정보')), infoFields()),
            el('section.wb-sec', el('div.wb-sec-h', el('b', '🧮 채점 기준표'), el('span.small.muted', '줄을 누르면 고치기 · 블록에 붙인 채점 요소 번호와 같아요')), rubricTable(ctx)),
            el('div.wb-next', el('button.btn.primary', { type: 'button', onclick: () => show('build') }, '만들기로 →')));
    }

    function buildView() {
        // 자기 평가서는 ① 계획서 단계가 없어 평가 정보(이름·안내)를 블록 위에 둠
        const selfInfo = evalMode() === 'self' ? el('details.wb-sec', { open: isEmptySheet(sheet()) || null }, el('summary', el('b', '📝 평가 정보'), el('span.small.muted', ' 이름·학생 안내')), infoFields()) : null;
        const live = liveInfo(wb.cur);
        const liveNote = live ? el('p.wb-live', live.open.length ? `▶ ${live.open.join('·')} 학생에게 열려 있어요. 고치면 먼저 한 번 물어보고, 학생 화면에는 [⟳ 고친 문항 다시 올리기]를 눌러야 나가요.`
            : `이미 학생 ${live.answered || live.entered}명이 답을 썼어요. 고치면 먼저 한 번 물어봐요.`) : null;
        return el('div.wb-build',
            el('section.wb-scroll.wb-list', liveNote, selfInfo, el('div.wb-sec-h', el('b', '🧱 블록'), el('span.small.muted', `${blockCount(sheet())}개 · ⠿ 끌어서 순서 · 누르면 고치기`)), blockList(ctx)),
            preview.box);
    }

    function render() {
        if (!wb.cur) return;
        if (wb.step === 'plan' && evalMode() === 'self') wb.step = 'build';
        if (wb.step === 'grade' && evalMode() === 'self') wb.step = 'run';
        header();
        const grading = wb.step === 'grade';
        body.hidden = grading;
        if (wb.solo) { if (!grading) { clear(body, wb.step === 'plan' ? planView() : wb.step === 'build' ? buildView() : el('div.wb-scroll', runView())); preview.refresh(); } syncTask(); return; }   // 채점 앱만 보는 동안 늦게 온 고침(AI 초안 등)은 가려 둔 본문만 다시 그림
        if (side) {
            side.box.hidden = !grading;
            side.setTake?.(null);
        }
        if (grading && side?.take && evalMode() === 'tablet' && takeOn()) { gradeStep(wb, side, body); syncTask(); return; }
        if (grading) {   // 이어 둔 채점 평가가 있으면 그 평가로 (12-15 어색 1)
            side?.load(wb.cur.ws || '', wb.takeCls(), { draft: wb.cur.id, area: wb.cur.area_id });
            if (!wb.cur.ws && wb.cur.area_id && !wb.noWsTold) { wb.noWsTold = true; toast(!IS_WEB ? '아직 채점한 것이 없어 채점 첫 화면을 열었어요. 여기서 새로 만드는 수행평가는 이 평가에 이어져요.' : '이 평가에 이어 둔 채점 평가가 없어 채점 첫 화면을 열었어요. [평가] 첫 화면 칸의 ⋯ 에서 이으면 다음부터 바로 열려요.'); }
            syncTask(); return;
        }
        if (wb.step === 'plan') clear(body, planView());
        else if (wb.step === 'build') clear(body, buildView());
        else clear(body, el('div.wb-scroll', runView()));
        preview.refresh();
        syncTask();
    }
    // 진행 = 올리기·열기(반 칩·명렬·QR) + 받은 답·자리표를 한 화면에 (V1, 반별 진행 화면은 V2)
    function runView() {
        const d = wb.cur;
        if (evalMode() === 'paper') return paperStep({ go: id => goStep(id), hasSrc: !!d.src, srcName: d.plan_name });
        if (evalMode() === 'self' && d.cloud_eval) return el('div', openStep(wb), selfView(wb));   // 자기 평가서: 모아 보기
        return el('div', openStep(wb), d.cloud_eval && (d.cloud || d.cloud_eval.status === 'gone') ? runBoard(wb, side?.take && takeOn() ? takeButton(wb, side) : null) : null);
    }

    // ---------------------------------------------------------------- 채팅창에 '이 화면의 일' 알리기
    let active = false;
    const task = {
        get title() { return `수행평가 작업대 · ${wb.cur?.title || ''}`; },
        hint: '예) "2번 카드 하나를 헷갈리는 걸로 바꿔 줘"',
        buttons: [{ label: '🔎 AI 검토', title: '오류·논란·모호한 기준 찾기', run: () => review() }],
        ask: (q, history) => aiCall('edit', {}, history, q, q),
    };
    function syncTask() { setDockTask(active && root.isConnected && !root.hidden && wb.cur && planSteps() ? task : null); }

    window.addEventListener('keydown', e => {
        if (!active || !root.isConnected || root.offsetParent === null || !(e.ctrlKey || e.metaKey) || e.altKey) return;
        if (e.target.closest?.('input, textarea, [contenteditable], .modal, #dock')) return;
        if (e.code === 'KeyZ' && !e.shiftKey) { e.preventDefault(); undo(); } else if (e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey)) { e.preventDefault(); redo(); }
    }, { signal: life.signal });

    function show(step, taking = false) {
        wb.step = step;
        wb.taking = taking;   // 방금 태블릿 답을 넘긴 동안(evalwb-take.js)
        onStep?.(step);
        if (wb.loaded) render();
    }
    const goStep = id => show(id);
    let wantCls = '';
    wb.takeCls = () => { const c = wantCls; wantCls = ''; return c; };
    Object.assign(wb, { go: show, render, flush: async () => { if (saveTimer) await saveNow(); } });
    return {
        node: root,
        // 평가 홈·브리핑에서 채점 앱만 꽉 차게(on). 채점 칸(iframe)을 다른 자리로 옮겨 붙이면 앱이 다시 불려 와
        // 하던 채점이 끊기므로, 자리는 그대로 두고 머리 줄·단계 막대·본문만 가림
        solo(on) { wb.solo = on; root.classList.toggle('wb-solo', on); if (on && side) side.box.hidden = false; },
        get cur() { return wb.cur; },
        // 평가 홈 카드에서: 그 평가를 그 단계로 열기
        // cls = 브리핑에서 누른 반: 채점 앱을 그 반으로(한 번만 씀)
        openDraft: guarded(async (id, step, cls = '') => {
            wantCls = cls;
            if (step) wb.step = step;
            wb.taking = false;
            await load(id);
            onStep?.(wb.step);
        }),
        show(step) { show(step); },
        setActive(v) { active = v; if (wb.loaded) syncTask(); else if (!v) setDockTask(null); },
        flush: () => saveTimer && saveNow(),
        makeNew,
        destroy() { life.abort(); sizeWatch?.disconnect(); },
    };
}
