// 한글 편집기 막대: 제목(파일 이름·어디 파일·저장 상태) + 서식 도구 상자 + 묶음(파일·편집·서식·입력·표) + 단축키 목록.
// K0(2026-12-14): hwpedit.js build() 에서 동작 그대로 옮김. 막대 모양을 바꾸는 일(D2)은 이 파일에서.
import { el, guarded, toast } from '../ui.js';
import * as CB from '../hwp/cellblock.js';
import * as BL from './hwpblock.js';
import * as RCV from './hwprowcol.js';
import * as TT from './hwptext.js';
import * as PN from './hwppanel.js';
import * as TX from '../hwp/textops.js';
import { applyPara, indentProps, TABLE } from '../hwp/core.js';
import { SHRINK_SIDE } from '../hwp/shrink.js';
import { placeButton } from './hwpplace.js';
import { KEYS } from './hwpkeys.js';
import { pickLocal } from './hwpedit.js';

export const COLORS = [['#000000', '검정'], ['#c0392b', '빨강'], ['#1f4e79', '파랑'], ['#00875a', '초록'], ['#7f7f7f', '회색']];
// 편집 막대 자리: 'left'(문서 왼쪽, 기본 — 선생님 "왼쪽 배치가 더 나은 것 같다") | 'top'(문서 위, 한글 리본처럼) | 'right'
export const BAR_KEY = 'desk.hwp.bar';
export const PLACES = [['left', '왼쪽'], ['top', '위'], ['right', '오른쪽']];
export const barPlace = () => { try { const v = localStorage.getItem(BAR_KEY); return v === 'top' || v === 'right' ? v : 'left'; } catch { return 'left'; } };

export const AUTO_KEY = 'hwpAutoSave';
export const autoOn = () => { try { return localStorage.getItem(AUTO_KEY) !== 'off'; } catch { return true; } };
// 0.6.60 '그림 줄여서 저장' (기본 끔 = 원본 그림 그대로). hwpx 만
export const SHRINK_KEY = 'hwpShrinkPictures';
export const shrinkOn = () => { try { return localStorage.getItem(SHRINK_KEY) === 'on'; } catch { return false; } };

// 단추 그림 (한글 도구 상자와 비슷한 모양, 선 그림 SVG)
const SVG = {
    history: '<path d="M4 10a6 6 0 1 0 2-4.5"/><path d="M3 3v4h4"/><path d="M10 7v3.5l2.5 1.5"/>',
    save: '<path d="M4 3h10l3 3v11H4z"/><path d="M7 3v4h6V3M7 17v-5h7v5"/>',
    down: '<path d="M10 3v10M6 9l4 4 4-4M4 17h12"/>',
    undo: '<path d="M7 6H13a4 4 0 0 1 0 8H8"/><path d="M9 3 6 6l3 3"/>',
    redo: '<path d="M13 6H7a4 4 0 0 0 0 8h5"/><path d="M11 3l3 3-3 3"/>',
    open: '<path d="M3 6V4h5l2 2h7v10H3z"/>',
    edit: '<path d="M4 16l1-4 8-8 3 3-8 8z"/><path d="M11 6l3 3"/>',
    ai: '<path d="M10 3l1.6 4.4L16 9l-4.4 1.6L10 15l-1.6-4.4L4 9l4.4-1.6z"/>',
    justify: '<path d="M3 5h14M3 9h14M3 13h14M3 17h14"/>',
    left: '<path d="M3 5h14M3 9h9M3 13h14M3 17h9"/>',
    center: '<path d="M3 5h14M5.5 9h9M3 13h14M5.5 17h9"/>',
    right: '<path d="M3 5h14M8 9h9M3 13h14M8 17h9"/>',
    table: '<rect x="3" y="4" width="14" height="12"/><path d="M3 8h14M3 12h14M8 4v12M12.5 4v12"/>',
    rowAdd: '<rect x="3" y="3" width="14" height="8"/><path d="M3 7h14M10 13v5M7.5 15.5h5"/>',
    rowDel: '<rect x="3" y="3" width="14" height="8"/><path d="M3 7h14M7.5 15.5h5"/>',
    colAdd: '<rect x="3" y="3" width="8" height="14"/><path d="M7 3v14M13 10h5M15.5 7.5v5"/>',
    colDel: '<rect x="3" y="3" width="8" height="14"/><path d="M7 3v14M13 10h5"/>',
    split: '<rect x="3" y="4" width="14" height="12"/><path d="M10 4v12M6.5 10H3M13.5 10H17"/>',
    eqw: '<rect x="3" y="5" width="14" height="10"/><path d="M8 5v10M12.5 5v10"/>',
    eqh: '<rect x="3" y="3" width="14" height="14"/><path d="M3 8h14M3 12.5h14"/>',
    fill: '<rect x="3" y="3" width="14" height="14" rx="1"/><path d="M3 11l8-8h6v6l-8 8" fill="currentColor" fill-opacity=".25"/>',
    vtop: '<rect x="3" y="3" width="14" height="14" rx="1"/><path d="M6 6.5h8M6 9.5h8"/>',
    vmid: '<rect x="3" y="3" width="14" height="14" rx="1"/><path d="M6 8.5h8M6 11.5h8"/>',
    vbot: '<rect x="3" y="3" width="14" height="14" rx="1"/><path d="M6 10.5h8M6 13.5h8"/>',
    merge: '<rect x="3" y="5" width="14" height="10"/><path d="M6 10h8M8 8l-2 2 2 2M12 8l2 2-2 2"/>',
    indent: '<path d="M8 4h9M3 8h14M3 12h14M3 16h14"/><path d="M3 2.5l2.5 1.5L3 5.5"/>',
    outdent: '<path d="M3 4h14M8 8h9M8 12h9M8 16h9"/><path d="M5.5 10.5 3 12l2.5 1.5"/>',
    marginMore: '<path d="M9 5h8M9 9h8M9 13h8M9 17h8"/><path d="M3 8l3 3-3 3"/>',
    marginLess: '<path d="M9 5h8M9 9h8M9 13h8M9 17h8"/><path d="M6 8l-3 3 3 3"/>',
    find: '<circle cx="9" cy="9" r="5"/><path d="M13 13l4 4"/>',
    replace: '<circle cx="8" cy="8" r="4.5"/><path d="M11.5 11.5l2.5 2.5"/><path d="M12 4h5M14.5 1.5V6.5"/>',
    brush: '<path d="M4 4h10v4H4z"/><path d="M14 6h2v4h-7v3"/><path d="M8 13h2v5H8z"/>',
    mark: '<path d="M5 13l7-8 3 3-8 7z"/><path d="M5 13l-1.5 3.5L7 15"/><path d="M3 18h14" stroke-width="2.5" stroke="#f5c400"/>',
    numList: '<path d="M8 5h9M8 10h9M8 15h9"/><path d="M3 4h1.5v3M2.8 7h2.4M2.7 12.2c.3-.8 2.2-.8 2.2.3 0 .9-2.3 1.4-2.3 2.5h2.4"/>',
    bulList: '<path d="M8 5h9M8 10h9M8 15h9"/><circle cx="3.8" cy="5" r="1.3" fill="currentColor"/><circle cx="3.8" cy="10" r="1.3" fill="currentColor"/><circle cx="3.8" cy="15" r="1.3" fill="currentColor"/>',
    pic: '<rect x="3" y="4" width="14" height="12" rx="1"/><circle cx="7.5" cy="8.5" r="1.5"/><path d="M3 14l4.5-4 3.5 3 2.5-2 3.5 3"/>',
    pageBreak: '<path d="M5 2v5h10V2M5 18v-5h10v5"/><path d="M2 10h3M7 10h2M11 10h2M15 10h3" />',
};
const icon = (name) => { const s = el('span.hwp-ico'); s.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true">${SVG[name]}</svg>`; return s; };

// 막대를 만들어 돌려줌. 단추마다 [단추, 쓸 수 있는지, 눌림 상태] 를 ed.tools 에 넣어 refreshTools() 가 흐리게·눌림을 맞춤
export function buildBar(ed) {
        // 한글 제목 표시줄처럼: 문서 그림 + 이름(확장자는 꼬리표) / 어디 파일인지 · 쪽 수 / 저장 상태
        const stem = ed.src.name.replace(/\.hwpx?$/i, '');
        const dir = ed.src.path ? ed.src.path.split('/').slice(0, -1).join(' › ') : '';
        const where = ed.src.blank ? '새 문서 — 저장하면 만든 문서에' : ed.src.copy ? '복사본으로 열림 (원본 그대로)' : ed.src.path ? `업무 폴더${dir ? ` › ${dir}` : ''}`
            : ed.src.output ? '만든 문서' : '내 PC 에서 연 파일';
        ed.fileHead = el('div.hwp-file', { title: ed.src.path || ed.src.name },
            el('span.hwp-file-ico', ed.ext.toUpperCase()),
            el('div.hwp-file-text', ed.headName = el('b', stem), el('span.hwp-file-where', ed.headWhere = el('span', where), ' · ', ed.pages), ed.state,
                ed.placeBtn = placeButton(ed)));   // F2 만든 문서 → [📁 업무 폴더로] (hwpplace.js)
        ed.tools = [];   // [단추, 쓸 수 있는지(s, ctx) → true | '까닭', 눌림 상태(s, ctx) → bool]
        const tile = (ico, label, keys, fn, opt = {}) => {
            const btn = el(`button.hwp-tool${opt.cls || ''}`, { type: 'button', 'aria-label': label, onclick: guarded(fn) },
                typeof ico === 'string' && SVG[ico] ? icon(ico) : el('span.hwp-ico.txt', ico), opt.mini ? null : el('small', label));
            btn.dataset.tip = keys ? `${opt.tip || label} (${keys})` : (opt.tip || label);
            btn.title = btn.dataset.tip;
            ed.tools.push([btn, opt.need || (() => true), opt.on]);
            return btn;
        };
        const fmt = (ico, label, keys, fn, opt = {}) => tile(ico, label, keys, () => ed.tool(fn), { need: needSlot, ...opt });
        const needSlot = s => !!(s || ed.hasSel()) || '문서에서 글이나 표 칸을 먼저 누르세요';
        const needCell = s => ed.cellBlock ? true : !s ? '표 칸을 먼저 누르세요' : s.table == null ? '표 안의 칸을 누르면 쓸 수 있어요' : true;
        // 0.6.117 칸 블록: 블록이 없으면 지금 칸을 블록으로 잡고 함 (한글처럼 F5 없이 단추만 눌러도)
        const cellB = s => ed.cellBlock?.b || (s?.table != null && Number.isInteger(s.cellBox?.cellIdx) ? CB.blockOf(ed.doc, s.table, s.cellBox.cellIdx) : null);
        const blk = (ico, label, keys, fn, opt = {}) => tile(ico, label, keys, () => {
            if (!ed.cellBlock) { const b = cellB(ed.curSlot()); if (!b) return toast('표 칸을 먼저 누르세요 (표 속 표는 아직 안 됩니다).'); BL.set(ed, b, 1); }
            return opt.ui ? fn() : BL.act(ed, fn);
        }, { need: needCell, ...opt });
        const needPlain = (s, ctx) => { const r = needCell(s); return r !== true ? r : (ctx ? ctx.merged : ed.merged(s)) ? '칸이 합쳐진 표라 줄·칸 추가는 막아 두었어요 (표 모양이 틀어짐). 한글에서 해 주세요' : true; };
        const needPara = s => !s ? '본문 줄을 먼저 누르세요' : s.kind !== 'para' ? '표 밖 본문 줄을 누르면 그 줄 끝에 표가 생겨요' : true;

        ed.saveBtn = tile('save', '저장', 'Alt+S', () => ed.save(), { cls: '.main', tip: '저장 — 원본은 그대로 두고 새 파일(_고침)로, 그 뒤로는 그 파일에 이어 저장' });
        ed.undoBtn = tile('undo', '되돌리기', 'Ctrl+Z', () => ed.undo(), { need: () => ed.history.length > 0 || '되돌릴 것이 없어요' });
        ed.redoBtn = tile('redo', '다시 실행', 'Ctrl+Shift+Z', () => ed.redo(), { need: () => ed.future.length > 0 || '다시 할 것이 없어요' });
        const placeSel = el('div.hwp-seg', { role: 'group', 'aria-label': '막대 자리' }, ...PLACES.map(([v, n]) =>
            el('button', { type: 'button', dataset: { place: v }, title: `편집 막대를 문서 ${n}에`, onclick: () => ed.place(v) }, n)));
        ed.size = el('span.hwp-size-val', '–');
        // 0.6.119 글꼴 (한글 서식 막대의 글꼴 칸처럼). 문서에 쓰인 글꼴은 고를 때 맨 앞에 덧붙임
        ed.fontSel = el('select.hwp-font', { 'aria-label': '글꼴', title: '글꼴 — 고른 글(없으면 고른 칸)에',
            onchange: guarded(() => { const f = ed.fontSel.value; if (f) ed.tool(s => ed.applyCharTarget(s, TX.fontPatch(ed.doc, f))); }) },
            ...TX.FONTS.map(f => el('option', { value: f }, f)));
        ed.tools.push([ed.fontSel, needSlot]);
        ed.findBox = el('input.hwp-find', { type: 'search', placeholder: '글 찾기 (Ctrl+F)', oninput: () => ed.renderList() });
        ed.list = el('div.hwp-list');
        const grp = (name, keys, ...kids) => el('section.hwp-grp', el('h4', name, keys ? el('kbd', keys) : null), el('div.hwp-grp-body', ...kids));
        // 0.6.139 선생님 "왼쪽에 메뉴도 좀 더 한컴과 비슷하고 직관적이고 잘 보이게": 한글처럼
        // 늘 보이는 서식 도구 상자(저장·되돌리기·글꼴·크기·진하게…·정렬) + 메뉴 탭(파일·편집·서식·입력·표) 하나씩 + 아래 색인.
        // 긴 스크롤 없이 한 화면에, 표 칸을 누르면 [표] 탭이 저절로 열림 (한글의 표 탭처럼)
        const mini = (ico, label, keys, fn, opt = {}) => fmt(ico, label, keys, fn, { cls: '.hwp-q', mini: true, ...opt });
        ed.colorBtn = tile(el('span.hwp-color-a', '가'), '글자 색', '', () => TT.colorMenu(ed, ed.colorBtn, COLORS), { cls: '.hwp-q', mini: true, need: needSlot, tip: '고른 글의 글자 색 — 누르면 색 고르기' });
        ed.markBtn = tile('mark', '형광펜', '', () => TT.markMenu(ed, ed.markBtn), { cls: '.hwp-q', mini: true, need: needSlot, on: (s, ctx) => TX.hasMark(ctx.cp), tip: '고른 글에 형광펜 — 색 고르기·지우기' });
        const quick = el('div.hwp-quick', { role: 'toolbar', 'aria-label': '서식 도구 상자' },
            el('div.hwp-qrow.hwp-qmain', ed.saveBtn, ed.undoBtn, ed.redoBtn,
                tile('find', '찾기', 'F2 · Ctrl+F', () => TT.findPanel(ed, false), { tip: '문서 전체에서 찾기 (Ctrl+L 다시 찾기, Ctrl+F2·Ctrl+H 찾아 바꾸기, 표 칸 안도)' })),
            el('div.hwp-qrow', ed.fontSel,
                fmt('－', '글자 작게', 'Alt+Shift+R', s => ed.bump(s, -1), { cls: '.hwp-mini', mini: true }), ed.size,
                fmt('＋', '글자 크게', 'Alt+Shift+E', s => ed.bump(s, 1), { cls: '.hwp-mini', mini: true })),
            el('div.hwp-qrow',
                mini(el('b', '가'), '진하게', 'Ctrl+B', s => ed.applyCharTarget(s, { bold: !ed.curCharProps(s).bold }), { on: (s, ctx) => ctx.cp.bold }),
                mini(el('i', '가'), '기울임', 'Ctrl+I', s => ed.applyCharTarget(s, { italic: !ed.curCharProps(s).italic }), { on: (s, ctx) => ctx.cp.italic }),
                mini(el('u', '가'), '밑줄', 'Ctrl+U', s => ed.applyCharTarget(s, { underline: !ed.curCharProps(s).underline }), { on: (s, ctx) => ctx.cp.underline }),
                mini(el('s', '가'), '취소선', '', s => ed.applyCharTarget(s, { strikethrough: !ed.curCharProps(s).strikethrough }), { on: (s, ctx) => ctx.cp.strikethrough }),
                el('span.hwp-qsep'), ed.colorBtn, ed.markBtn),
            el('div.hwp-qrow',
                ...[['justify', '양쪽 정렬', 'Ctrl+Shift+M'], ['left', '왼쪽 정렬', 'Ctrl+Shift+L'], ['center', '가운데 정렬', 'Ctrl+Shift+C'], ['right', '오른쪽 정렬', 'Ctrl+Shift+R']].map(([a, n, k]) =>
                    mini(a, n, k, s => applyPara(ed.doc, s, { alignment: a }), { on: (s, ctx) => ctx.pp.alignment === a })),
                el('span.hwp-qsep'),
                mini('numList', '문단 번호', 'Ctrl+Shift+Insert', s => TX.setHead(ed.doc, s, 'Number'), { tip: '문단 앞에 1. 2. 3. (다시 누르면 없앰)', on: (s, ctx) => ctx.pp.headType === 'Number' }),
                mini('bulList', '글머리표', 'Ctrl+Shift+Delete', s => TX.setHead(ed.doc, s, 'Bullet'), { tip: '문단 앞에 ● (다시 누르면 없앰)', on: (s, ctx) => ctx.pp.headType === 'Bullet' })));
        const tabs = [
            ['file', '파일', el('div.hwp-tabbody',
                el('div.hwp-tools',
                    tile('down', '받기', 'Alt+V', () => ed.downloadCopy(), { tip: '지금 모양 그대로 내 PC 로 받기' }),
                    tile('open', '불러오기', 'Alt+O', () => pickLocal(), { tip: '내 PC 의 다른 한글 파일 열기' }),
                    ed.verBtn = tile('history', '판 기록', '', () => ed.versionsPop(ed.verBtn), { tip: '저장할 때마다 남은 판 보기·되돌리기' }),
                    tile('★', '양식으로', '', () => ed.saveForm(), { tip: "지금 문서를 업무 폴더 '양식' 폴더에 보관 — 다음부터 [양식에서 시작] 맨 위에 나와요" }),
                    // 0.6.147(D3b) 지금 모양 그대로 [평가] 로 — 방식(태블릿·종이) 고르면 AI 가 문항을 블록·채점 기준표로
                    tile('📤', '수행평가로', '', async () => { const { sendDocToEval } = await import('./exam.js'); sendDocToEval({ name: ed.src.name, bytes: ed.bytes() }); },
                        { tip: '이 문서를 수행평가로 보내기 — [평가] 에 새 평가가 열리고, AI 가 문항을 블록과 채점 기준표로 바꿔 오른쪽 AI 채팅창에 보여 줘요' })),
                el('label.hwp-line.hwp-auto', { title: '고치고 손을 멈추면 10초 뒤(계속 쳐도 1분마다) 저장 — 원본은 그대로' },
                    el('input', { type: 'checkbox', checked: autoOn(), onchange: e => {
                        try { localStorage.setItem(AUTO_KEY, e.target.checked ? 'on' : 'off'); } catch { /* 기억 못 해도 됨 */ }
                        ed.status();
                    } }), '자동 저장'),
                el('label.hwp-line.hwp-auto', { title: ed.ext === 'hwpx'
                    ? `저장할 때 큰 그림을 긴 변 ${SHRINK_SIDE}픽셀로 줄여 파일 용량을 낮춤 (그림 자리·크기는 그대로, 화질만 조금 낮아짐). 원본 파일은 그대로`
                    : 'hwp(옛 형식)는 그림 줄이기를 못 해요. hwpx 파일에서만 돼요' },
                    el('input', { type: 'checkbox', checked: shrinkOn() && ed.ext === 'hwpx', disabled: ed.ext !== 'hwpx', onchange: e => {
                        try { localStorage.setItem(SHRINK_KEY, e.target.checked ? 'on' : 'off'); } catch { /* 기억 못 해도 됨 */ }
                    } }), '그림 줄여서 저장'),
                el('div.hwp-line', el('span.muted', '막대 자리'), placeSel))],
            ['edit', '편집', el('div.hwp-tabbody', el('div.hwp-tools',
                tile('replace', '찾아 바꾸기', 'Ctrl+F2 · Ctrl+H', () => TT.findPanel(ed, true), { tip: '문서 전체에서 찾기·바꾸기 (표 칸 안도)' }),
                tile('brush', '모양 복사', 'Alt+C', () => TT.formatCopy(ed), { need: () => !!ed.caret || '글자를 먼저 누르세요', on: () => !!ed.fmtClip,
                    tip: '고른 것 없이 누르면 커서 자리 모양을 기억, 글을 고르고 누르면 그 모양을 입힘' }),
                tile('ai', 'AI 도움', '', () => document.querySelector('#dock .dock-helper button')?.focus(), { need: needSlot, tip: '오른쪽 AI 채팅창에서 이 칸 다듬기·채우기' })))],
            ['format', '서식', el('div.hwp-tabbody',
                grp('글자', 'Alt+L', el('div.hwp-tools',
                    tile('가…', '글자 모양', 'Alt+L', () => ed.charDialog(), { need: needSlot, tip: '글꼴·크기·색·형광펜 등 한 번에' }))),
                grp('문단', 'Alt+T', el('div.hwp-tools',
                    tile('줄…', '문단 모양', 'Alt+T', () => ed.paraDialog(), { need: needSlot, tip: '정렬·줄 간격·여백·들여쓰기' }),
                    fmt('indent', '들여쓰기', 'Ctrl+F6', s => applyPara(ed.doc, s, indentProps(ed.doc, s, 'in')), { tip: '첫 줄 들여쓰기 (10pt씩)' }),
                    fmt('outdent', '내어쓰기', 'Ctrl+F5', s => applyPara(ed.doc, s, indentProps(ed.doc, s, 'out')), { tip: '첫 줄 내어쓰기 — 둘째 줄부터 들어감 (10pt씩)' }),
                    fmt('marginMore', '여백 늘림', 'Ctrl+Alt+F6', s => applyPara(ed.doc, s, indentProps(ed.doc, s, 'more')), { tip: '문단 왼쪽 여백 늘리기 (10pt씩)' }),
                    fmt('marginLess', '여백 줄임', 'Ctrl+Alt+F5', s => applyPara(ed.doc, s, indentProps(ed.doc, s, 'less')), { tip: '문단 왼쪽 여백 줄이기 (10pt씩)' }))))],
            ['insert', '입력', el('div.hwp-tabbody', el('div.hwp-tools',
                tile('table', '표 만들기', 'Ctrl+N,T', () => ed.tableDialog(), { need: needPara, tip: '고른 본문 줄 끝에 새 표' }),
                tile('pic', '그림', '', () => ed.pictureDialog(), { need: needSlot, tip: '고른 본문 줄 끝 또는 고른 표 칸 안에 사진 넣기 (png·jpg·gif·bmp) — 캡처는 Ctrl+V, 파일은 문서로 끌어 놓기도 돼요' }),
                tile('pageBreak', '쪽 나누기', 'Ctrl+Enter', () => TT.pageBreak(ed), { need: () => (ed.caret && !ed.caret.cell) || '표 밖 본문에 커서를 두세요', tip: '커서 뒤 글을 다음 쪽으로' })))],
            ['table', '표', el('div.hwp-tabbody', el('div.hwp-tools.t3',
                fmt('rowAdd', '줄 추가', 'Ctrl+Enter', s => TABLE.rowBelow(ed.doc, s), { need: needPlain, tip: '고른 칸 아래에 줄 추가' }),
                tile('rowDel', '줄 지우기', 'Alt+Delete', () => RCV.run(ed, 'row'), { need: needCell, tip: '고른 칸(블록)이 있는 줄 지우기 — 합친 칸이 있는 표도 돼요' }),
                fmt('colAdd', '칸 추가', 'Alt+Insert', s => TABLE.colRight(ed.doc, s), { need: needPlain, tip: '고른 칸 오른쪽에 칸 추가 (표 너비는 그대로)' }),
                tile('colDel', '칸 지우기', 'Alt+Delete', () => RCV.run(ed, 'col'), { need: needCell, tip: '고른 칸(블록)이 있는 세로 칸 지우기 — 합친 칸이 있는 표도 돼요' }),
                tile('merge', '셀 합치기', 'M', () => (ed.cellBlock ? BL.act(ed, (d, b) => CB.merge(d, b)) : ed.tool(s => TABLE.mergeRight(ed.doc, s))),
                    { need: needCell, tip: '칸 블록(F5·끌기)을 하나로 — 블록이 없으면 고른 칸과 오른쪽 칸을' }),
                blk('split', '셀 나누기', 'S', () => BL.splitDialog(ed), { ui: true, tip: '고른 칸을 줄·칸 수만큼 나누기 (합친 칸은 풀기)' }),
                blk('eqw', '너비 같게', 'W', (d, b) => CB.equalize(d, b, 'width'), { tip: '칸 블록의 셀 너비를 같게' }),
                blk('eqh', '높이 같게', 'H', (d, b) => CB.equalize(d, b, 'height'), { tip: '칸 블록의 셀 높이를 같게' }),
                blk('fill', '칸 배경', 'C', () => BL.fillMenu(ed), { ui: true, tip: '고른 칸 배경색' }),
                // 0.6.116 선생님 "셀 내부 세로정렬을 위 가운데 아래로 정할 수 있게해"
                ...[['vtop', '위', 0], ['vmid', '가운데', 1], ['vbot', '아래', 2]].map(([ico, n, v]) =>
                    tile(ico, `세로 ${n}`, '', () => (ed.cellBlock ? BL.act(ed, (d, b) => CB.vAlign(d, b, v)) : ed.tool(s => TABLE.setVAlign(ed.doc, s, v))),
                        { need: needCell, tip: `고른 칸(블록) 안 글을 칸의 ${n}쪽에 (세로 정렬)`, on: (s, ctx) => ctx.va === v }))),
                ed.tableNote = el('p.hwp-note'))],
        ];
        ed.menuTabs = PN.flatMenu(tabs);   // 탭 없이 모두 펼침 (엑셀 편집기와 같게)
        const panel = el('aside.hwp-panel',
            ed.fileHead, quick, ed.menuTabs.el,
            el('details.hwp-keys', el('summary', '⌨ 한글 단축키'), ...KEYS.map(([g, rows]) => el('div', el('b', g),
                el('dl', ...rows.flatMap(([k, d]) => [el('dt', el('kbd', k)), el('dd', d)]))))));
    return panel;
}
