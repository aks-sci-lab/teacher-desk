// 한글 편집기 막대: 제목(파일 이름·어디 파일·저장 상태·접기) + 서식 도구 상자 + 묶음(표·글자·문단·입력·편집·파일) + 단축키 목록.
// K0(2026-12-14): hwpedit.js build() 에서 옮김. D2(2026-12-14): 엑셀 편집기와 같은 틀(web/js/edkit/bar.js) — 작은 단추, 탭 없이 모두 펼침.
import { el, guarded, toast } from '../ui.js';
import { barBtn, row, group, fileHead, quickBox, keysList, setFold, panel, barFolded, placeLine, BAR_KEY, PLACES, barPlace, setPlace } from '../edkit/bar.js';
import * as CB from '../hwp/cellblock.js';
import * as BL from './hwpblock.js';
import * as RCV from './hwprowcol.js';
import * as TV from './hwptable.js';
import * as TT from './hwptext.js';
import * as MEMO from './hwpmemo.js';
import * as CMT from './hwpcomment.js';
import * as CODES from './hwpcodes.js';
import * as SYM from './hwpsymbol.js';
import * as EQV from './hwpeq.js';
import * as PG from './hwppage.js';
import * as TX from '../hwp/textops.js';
import { applyPara, indentProps, TABLE } from '../hwp/core.js';
import { SHRINK_SIDE } from '../hwp/shrink.js';
import { placeButton } from './hwpplace.js';
import { saveAsHwp } from './saveas.js';
import { printHwp } from './docprint.js';
import { KEYS } from './hwpkeys.js';
import { pickLocal } from './hwpedit.js';

export { BAR_KEY, PLACES, barPlace, setPlace };   // 막대 자리는 엑셀 편집기와 같은 기억 (edkit/bar.js)

export const AUTO_KEY = 'hwpAutoSave';
export const autoOn = () => { try { return localStorage.getItem(AUTO_KEY) !== 'off'; } catch { return true; } };
// 0.6.60 '그림 줄여서 저장' (기본 끔 = 원본 그림 그대로). hwpx 만
export const SHRINK_KEY = 'hwpShrinkPictures';
export const shrinkOn = () => { try { return localStorage.getItem(SHRINK_KEY) === 'on'; } catch { return false; } };

export { barFolded };   // hwpedit.js 가 막대 접힘을 처음 그릴 때 씀

// 막대를 만들어 돌려줌. 단추마다 [단추, 쓸 수 있는지, 눌림 상태] 를 ed.tools 에 넣어 refreshTools 가 흐리게·켜짐을 바꿈
export function buildBar(ed) {
        // 한글 제목 표시줄처럼: 문서 그림 + 이름(확장자는 꼬리표) / 어디 파일인지 · 쪽 수 / 저장 상태
        const stem = ed.src.name.replace(/\.hwpx?$/i, '');
        const dir = ed.src.path ? ed.src.path.split('/').slice(0, -1).join(' › ') : '';
        const where = ed.src.blank ? '새 문서 — 저장하면 만든 문서에' : ed.src.copy ? '복사본으로 열림 (원본 그대로)' : ed.src.path ? `업무 폴더${dir ? ` › ${dir}` : ''}`
            : ed.src.output ? '만든 문서' : '내 PC 에서 연 파일';
        ed.fileHead = fileHead(el('span.hwp-file-ico', ed.ext.toUpperCase()),
            [ed.headName = el('b', stem), el('span.hwp-file-where', ed.headWhere = el('span', where)), ed.state,
                ed.placeBtn = placeButton(ed)],   // F2 만든 문서 → [📁 업무 폴더로] (hwpplace.js)
            () => setFold(ed.wrap, true), { title: ed.src.path || ed.src.name });
        ed.tools = [];   // [단추, 쓸 수 있는지(s, ctx) → true | '까닭', 눌림 상태(s, ctx) → bool]
        // kind: big(빠른 줄, 그림 아래 이름) · sm(작은 단추, 기본) · q(서식 줄) · mini(－ ＋)
        const tile = (ico, label, keys, fn, opt = {}) => {
            const btn = barBtn(ico, label, keys, guarded(fn), { tip: opt.tip, kind: opt.kind, cls: opt.cls });
            ed.tools.push([btn, opt.need || (() => true), opt.on]);
            return btn;
        };
        const fmt = (ico, label, keys, fn, opt = {}) => tile(ico, label, keys, () => ed.tool(fn), { need: needSlot, ...opt });
        const needSlot = s => !!(s || ed.hasSel() || ed.cellBlock) || '문서에서 글이나 표 칸을 먼저 누르세요';
        const needCell = s => ed.cellBlock || ed.caret?.cell ? true : !s ? '표 칸을 먼저 누르세요' : s.table == null ? '표 안의 칸을 누르면 쓸 수 있어요' : true;
        // 0.6.117 칸 블록: 블록이 없으면 지금 칸을 블록으로 잡고 함 (한글처럼 F5 없이 단추만 눌러도)
        const blk = (ico, label, keys, fn, opt = {}) => tile(ico, label, keys, () => {
            if (!ed.cellBlock) { const b = BL.blockAt(ed); if (!b) return toast('표 칸을 먼저 누르세요.'); BL.set(ed, b, 1); }
            return opt.ui ? fn() : BL.act(ed, fn);
        }, { need: needCell, ...opt });
        const needPara = s => !s ? '본문 줄을 먼저 누르세요' : s.kind !== 'para' ? '표 밖 본문 줄을 누르면 그 줄 끝에 표가 생겨요' : true;

        // ① 서식 도구 상자: 빠른 줄(저장·되돌리기·다시 실행·찾기 — 엑셀 편집기와 같은 차례·이름) + 글꼴·크기 / 글자 / 정렬·번호
        ed.saveBtn = tile('save', '저장', 'Alt+S', () => ed.save(), { kind: 'big', cls: '.main', tip: '저장 — 원본은 그대로 두고 새 파일(_고침)로, 앱이 만든 문서는 그 파일에 이어 저장' });
        ed.undoBtn = tile('undo', '되돌리기', 'Ctrl+Z', () => ed.undo(), { kind: 'big', need: () => ed.history.length > 0 || '되돌릴 것이 없어요' });
        ed.redoBtn = tile('redo', '다시 실행', 'Ctrl+Shift+Z', () => ed.redo(), { kind: 'big', need: () => ed.future.length > 0 || '다시 할 것이 없어요' });
        ed.size = el('span.hwp-size-val', '–');
        // 0.6.119 글꼴 (한글 서식 막대의 글꼴 칸처럼). 문서에 쓰인 글꼴은 고를 때 맨 앞에 덧붙임
        ed.fontSel = el('select.hwp-font', { 'aria-label': '글꼴', title: '글꼴 — 고른 글에, 없으면 지금부터 치는 글자에',
            onchange: guarded(() => { const f = ed.fontSel.value; if (f) ed.tool(s => ed.applyCharTarget(s, TX.fontPatch(ed.doc, f))); }) },
            ...TX.FONTS.map(f => el('option', { value: f }, f)));
        ed.fontSel.dataset.tip = ed.fontSel.title;   // refreshTools 가 이 글로 풍선말을 다시 씀
        ed.tools.push([ed.fontSel, needSlot]);
        ed.findBox = el('input.hwp-find', { type: 'search', placeholder: '글 찾기 (Ctrl+F)', oninput: () => ed.renderList() });
        ed.list = el('div.hwp-list');
        const q = (ico, label, keys, fn, opt = {}) => fmt(ico, label, keys, fn, { kind: 'q', ...opt });
        ed.colorBtn = tile(el('span.hwp-color-a', '가'), '글자 색', '', () => TT.colorMenu(ed, ed.colorBtn), { kind: 'q', need: needSlot, tip: '고른 글의 글자 색 — 누르면 색 고르기' });
        ed.markBtn = tile('mark', '형광펜', '', () => TT.markMenu(ed, ed.markBtn), { kind: 'q', need: needSlot, on: (s, ctx) => TX.hasMark(ctx.cp), tip: '고른 글에 형광펜 — 색 고르기·지우기' });
        const quick = quickBox([ed.saveBtn, ed.undoBtn, ed.redoBtn,
            tile('search', '찾기', 'F2 · Ctrl+F', () => TT.findPanel(ed, false), { kind: 'big', tip: '문서 전체에서 찾기 (Ctrl+L 다시 찾기, Ctrl+F2·Ctrl+H 찾아 바꾸기, 표 칸 안도)' }),
            tile('comment', '댓글', '', () => CMT.toggle(ed), { kind: 'big', on: () => CMT.isOn(ed), tip: '댓글로 고치기 — 고칠 곳(문단·표 칸)을 누르고 어떻게 고칠지 적으면 AI 가 그곳만 고쳐 보여 줘요' })],
            el('div.hwp-qrow', ed.fontSel,
                fmt('－', '글자 작게', 'Alt+Shift+R', s => ed.bump(s, -1), { kind: 'mini' }), ed.size,
                fmt('＋', '글자 크게', 'Alt+Shift+E', s => ed.bump(s, 1), { kind: 'mini' })),
            el('div.hwp-qrow',
                q(el('b', '가'), '진하게', 'Ctrl+B', s => ed.applyCharTarget(s, { bold: !ed.curCharProps(s).bold }), { on: (s, ctx) => ctx.cp.bold }),
                q(el('i', '가'), '기울임', 'Ctrl+I', s => ed.applyCharTarget(s, { italic: !ed.curCharProps(s).italic }), { on: (s, ctx) => ctx.cp.italic }),
                q(el('u', '가'), '밑줄', 'Ctrl+U', s => ed.applyCharTarget(s, { underline: !ed.curCharProps(s).underline }), { on: (s, ctx) => ctx.cp.underline }),
                q(el('s', '가'), '취소선', '', s => ed.applyCharTarget(s, { strikethrough: !ed.curCharProps(s).strikethrough }), { on: (s, ctx) => ctx.cp.strikethrough }),
                el('span.hwp-qsep'), ed.colorBtn, ed.markBtn),
            el('div.hwp-qrow',
                ...[['justify', '양쪽 정렬', 'Ctrl+Shift+M'], ['left', '왼쪽 정렬', 'Ctrl+Shift+L'], ['center', '가운데 정렬', 'Ctrl+Shift+C'], ['right', '오른쪽 정렬', 'Ctrl+Shift+R']].map(([a, n, k]) =>
                    q(a, n, k, s => applyPara(ed.doc, s, { alignment: a }), { on: (s, ctx) => ctx.pp.alignment === a })),
                el('span.hwp-qsep'),
                q('numList', '문단 번호', 'Ctrl+Shift+Insert', s => TX.setHead(ed.doc, s, 'Number'), { tip: '문단 앞에 1. 2. 3. (다시 누르면 없앰)', on: (s, ctx) => ctx.pp.headType === 'Number' }),
                q('bulList', '글머리표', 'Ctrl+Shift+Delete', s => TX.setHead(ed.doc, s, 'Bullet'), { tip: '문단 앞에 ● (다시 누르면 없앰)', on: (s, ctx) => ctx.pp.headType === 'Bullet' })));

        // ① 파일 — 받기·불러오기·판 기록을 파일 이름 바로 아래 맨 위에 (선생님 12-15 "파일도 제일 위로 올려줘")
        const fileGrp = group('파일', null, row(
            ed.saveAsBtn = tile('saveAs', '다른 폴더에', 'Alt+V', () => saveAsHwp(ed), { tip: '다른 폴더에 저장 — 폴더와 이름을 골라 새 파일로. 원래 파일은 그대로 둬요' }),
            tile('print', '인쇄', 'Ctrl+P', () => printHwp(ed), { tip: '문서 쪽만 용지 크기 그대로 인쇄 — 저장하지 않은 고침도 나와요' }),
            tile('download', '받기', '', () => ed.downloadCopy(), { tip: '지금 모양 그대로 내 PC 로 받기' }),
            tile('folder', '불러오기', 'Alt+O', () => pickLocal(), { tip: '내 PC 의 다른 한글 파일 열기' }),
            ed.verBtn = tile('history', '판 기록', '', () => ed.versionsPop(ed.verBtn), { tip: '저장할 때마다 남은 판 보기·되돌리기' }),
            tile('archive', '양식으로', '', () => ed.saveForm(), { tip: "지금 문서를 업무 폴더 '양식' 폴더에 보관 — 다음부터 [양식에서 시작] 맨 위에 나와요" })),
            el('div.hwp-line.hwp-opts',   // 두 상자를 한 줄에 (파일 묶음이 맨 위라 높이를 줄임)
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
                    } }), '그림 줄여서 저장')),
            placeLine(ed));
        // 0.6.147(D3b) 지금 모양 그대로 [평가] 로 — 방식(태블릿·종이) 고르면 AI 가 문항을 블록·채점 기준표로.
        // [인쇄] 가 들어오면서 단추 줄이 두 줄로 넘쳐, 파일 다루기가 아닌 이 단추를 묶음 이름 옆으로 (12-22)
        fileGrp.head.append(tile('exam', '수행평가로', '', async () => { const { sendDocToEval } = await import('./exam.js'); sendDocToEval({ name: ed.src.name, bytes: ed.bytes() }); },
            { kind: 'q', cls: '.hwp-grp-more', tip: '이 문서를 수행평가로 보내기 — [평가] 에 새 평가가 열리고, AI 가 문항을 블록과 채점 기준표로 바꿔 오른쪽 AI 채팅창에 보여 줘요' }));

        // ② 표 — 학교 서식 일은 거의 표라 서식 도구 상자 바로 아래(검토 4). 표 칸 안이면 묶음 이름이 주황색 (막대를 굴리지 않음)
        const tableGrp = group('표', null,
            row(tile('rowAdd', '줄 추가', 'Ctrl+Enter', () => RCV.insert(ed, 'below'), { need: needCell, tip: '고른 칸(블록) 아래에 줄 추가 — 합친 칸이 있는 표도 돼요' }),
                tile('rowDel', '줄 지우기', 'Alt+Delete', () => RCV.run(ed, 'row'), { need: needCell, tip: '고른 칸(블록)이 있는 줄 지우기 — 합친 칸이 있는 표도 돼요' }),
                tile('colAdd', '칸 추가', '', () => RCV.insert(ed, 'right'), { need: needCell, tip: '고른 칸(블록) 오른쪽에 칸 추가 (표 너비는 그대로) — 위·왼쪽·여러 개는 Alt+Insert' }),
                tile('colDel', '칸 지우기', 'Alt+Delete', () => RCV.run(ed, 'col'), { need: needCell, tip: '고른 칸(블록)이 있는 세로 칸 지우기 — 합친 칸이 있는 표도 돼요' }),
                tile('merge', '셀 합치기', 'M', () => (ed.cellBlock ? BL.act(ed, (d, b) => CB.merge(d, b)) : ed.tool(s => TABLE.mergeRight(ed.doc, s))),
                    { need: needCell, tip: '칸 블록(F5·끌기)을 하나로 — 블록이 없으면 고른 칸과 오른쪽 칸을' }),
                blk('split', '셀 나누기', 'S', () => BL.splitDialog(ed), { ui: true, tip: '고른 칸을 줄·칸 수만큼 나누기 (합친 칸은 풀기)' }),
                blk('eqw', '너비 같게', 'W', (d, b) => CB.equalize(d, b, 'width'), { tip: '칸 블록의 셀 너비를 같게' }),
                blk('eqh', '높이 같게', 'H', (d, b) => CB.equalize(d, b, 'height'), { tip: '칸 블록의 셀 높이를 같게' }),
                ed.fillBtn = blk('fill', '칸 배경', 'C', () => BL.fillMenu(ed, ed.fillBtn), { ui: true, tip: '고른 칸 배경색' }),
                // 0.6.116 선생님 "셀 내부 세로정렬을 위 가운데 아래로 정할 수 있게해"
                ...[['vtop', '위', 0], ['vmid', '가운데', 1], ['vbot', '아래', 2]].map(([ico, n, v]) =>
                    tile(ico, `세로 ${n}`, '', () => (ed.cellBlock ? BL.act(ed, (d, b) => CB.vAlign(d, b, v)) : ed.tool(s => TABLE.setVAlign(ed.doc, s, v))),
                        { need: needCell, tip: `고른 칸(블록) 안 글을 칸의 ${n}쪽에 (세로 정렬)`, on: (s, ctx) => ctx.va === v }))));
        tableGrp.head.append(ed.blockCount = el('span.hwp-bcount'));   // 칸 블록이면 'N칸 고름' (hwpblock.js draw)
        // K4b 표/셀 속성 창은 묶음 이름 줄 끝 작은 단추(오피스 묶음의 '자세히' 단추처럼) — 단추 줄이 세 줄로 늘지 않게
        tableGrp.head.append(tile('tprops', '표/셀 속성', 'L · P · Ctrl+N,K', () => TV.open(ed, 'border'), { kind: 'q', cls: '.hwp-grp-more', need: needCell, tip: '표/셀 속성 — 셀 테두리(선을 눌러 고르기)·배경·안 여백·제목 줄 반복·쪽 경계' }));
        ed.menuTabs = { inTable: on => tableGrp.head.classList.toggle('ctx', !!on) };   // hwpedit.js refreshTools 가 부름

        // ③ 글자·문단 · 입력 · 편집 (한글 메뉴 이름 그대로, 묶음마다 작은 단추 한 줄)
        const parts = [
            group('글자·문단', 'Alt+L · Alt+T', row(
                tile('가…', '글자 모양', 'Alt+L', () => ed.charDialog(), { need: needSlot, tip: '글꼴·크기·색·자간·장평 등 한 번에' }),
                tile('줄…', '문단 모양', 'Alt+T', () => ed.paraDialog(), { need: needSlot, tip: '정렬·줄 간격·여백·들여쓰기·문단 간격' }),
                fmt('indent', '들여쓰기', 'Ctrl+F6', s => applyPara(ed.doc, s, indentProps(ed.doc, s, 'in')), { tip: '첫 줄 들여쓰기 (10pt씩)' }),
                fmt('outdent', '내어쓰기', 'Ctrl+F5', s => applyPara(ed.doc, s, indentProps(ed.doc, s, 'out')), { tip: '첫 줄 내어쓰기 — 둘째 줄부터 들어감 (10pt씩)' }),
                fmt('marginMore', '여백 늘림', 'Ctrl+Alt+F6', s => applyPara(ed.doc, s, indentProps(ed.doc, s, 'more')), { tip: '문단 왼쪽 여백 늘리기 (10pt씩)' }),
                fmt('marginLess', '여백 줄임', 'Ctrl+Alt+F5', s => applyPara(ed.doc, s, indentProps(ed.doc, s, 'less')), { tip: '문단 왼쪽 여백 줄이기 (10pt씩)' }))),
            group('입력', null, row(
                tile('table', '표 만들기', 'Ctrl+N,T', () => ed.tableDialog(), { need: needPara, tip: '고른 본문 줄 끝에 새 표' }),
                tile('pic', '그림', '', () => ed.pictureDialog(), { need: needSlot, tip: '고른 본문 줄 끝 또는 고른 표 칸 안에 사진 넣기 (png·jpg·gif·bmp) — 캡처는 Ctrl+V, 파일은 문서로 끌어 놓기도 돼요' }),
                tile('symbol', '문자표', 'Ctrl+F10', () => SYM.open(ed), { need: () => !!ed.caret || '기호를 넣을 자리를 누르세요', tip: '※ ○ □ ① ㉠ ℃ 같은 기호 넣기 — 최근 쓴 것이 맨 앞' }),
                tile('equation', '수식', 'Ctrl+N,M', () => EQV.open(ed), { need: () => !!ed.caret || '수식을 넣을 자리를 누르세요', tip: '분수·첨자·근호·벡터·그리스 문자를 눌러서 넣기 — 있는 수식은 두 번 누르면 고쳐요' }),
                tile('pageBreak', '쪽 나누기', 'Ctrl+Enter', () => TT.pageBreak(ed), { need: () => (ed.caret && !ed.caret.cell) || '표 밖 본문에 커서를 두세요', tip: '커서 뒤 글을 다음 쪽으로' }),
                tile('memo', '메모', '', () => MEMO.startNew(ed), { need: () => !!ed.caret || '메모를 달 글을 고르거나 누르세요', tip: '고른 글(없으면 커서 자리)에 메모 달기 — 메모는 쪽 오른쪽 말풍선을 누르면 보고 고쳐요' }),
                tile('memoList', '메모 목록', '', () => MEMO.listDialog(ed), { need: () => !!ed.doc || '문서를 여는 중이에요', tip: '이 문서의 메모 모두 보기·그리로 가기 · 문서에 메모 보이기 켜고 끄기' }))),
            // K3 쪽 (한컴 [쪽] 메뉴): 세 단추 모두 '쪽 모양' 창 하나를 열고 그 칸에 초점, '가로'만 바로 바꿈
            group('쪽', 'F7', row(
                tile('paper', '편집 용지', 'F7', () => PG.open(ed, 'paper'), { tip: '용지 종류·가로/세로·여백 (쪽 모양 창)' }),
                tile('landscape', '가로 용지', '', () => PG.toggleLandscape(ed), { on: () => PG.isLandscape(ed), tip: '용지를 가로로 눕히기 (다시 누르면 세로) — 표 너비는 그대로' }),
                tile('pageNum', '쪽 번호', 'Ctrl+N,P', () => PG.open(ed, 'num'), { tip: '쪽 번호 자리·모양(- 1 -)·시작 번호' }),
                tile('header', '머리말', 'Ctrl+N,H', () => PG.open(ed, 'head'), { tip: '머리말·꼬리말 넣기·고치기 (비우면 없앰)' }))),
            group('편집', null, row(
                tile('replace', '찾아 바꾸기', 'Ctrl+F2 · Ctrl+H', () => TT.findPanel(ed, true), { tip: '문서 전체에서 찾기·바꾸기 (표 칸 안도)' }),
                tile('brush', '모양 복사', 'Alt+C', () => TT.formatCopy(ed), { need: () => !!ed.caret || '글자를 먼저 누르세요', on: () => !!ed.fmtClip,
                    tip: '고른 것 없이 누르면 커서 자리 모양을 기억, 글을 고르고 누르면 그 모양을 입힘' }),
                tile('codes', '조판 부호', 'Ctrl+G,C', () => CODES.toggle(ed), { on: () => !!ed.codes, tip: '줄 끝 ↵·띄어쓰기 ∨·표 자리 같은 부호를 화면에만 보이기 (다시 누르면 숨김)' }),
                tile('spark', 'AI 도움', '', () => document.querySelector('#dock .dock-helper button')?.focus(), { need: needSlot, tip: '오른쪽 AI 채팅창에서 이 칸 다듬기·채우기' }))),
        ];
    const bar = panel('', () => setFold(ed.wrap, false), ed.fileHead, fileGrp, quick, tableGrp, ...parts, keysList('⌨ 한글 단축키', KEYS));
    // 막대 자리 '위'(가로 한 줄): 마우스 휠을 위아래로 굴려도 묶음이 옆으로 넘어감 (가로 굴림 막대를 끌지 않아도)
    bar.addEventListener('wheel', e => {
        if (!ed.wrap?.classList.contains('top') || e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY) || bar.scrollWidth <= bar.clientWidth) return;
        bar.scrollLeft += e.deltaY;
        e.preventDefault();
    }, { passive: false });
    return bar;
}
