// 한컴 기본 단축키에 맞춘 글자·문단 계산 (K1 2026-12-14, 선생님 12-14 "한컴 단축키만 써")
// 자간·장평·줄 간격 한 걸음, 위·아래 첨자, Ctrl+M 글자 색, 한 줄·낱말 지우기 범위.
// DOM 없이 rhwp 문서(doc)만 다뤄 Node 에서 시험(tests/hwp_hanops.test.mjs). 글쇠 연결은 views/hwpkeys.js.
import { paraLen } from './caret.js';
import { past, withPast, countAt, afterAll, objects } from './inline.js';
import { readPara } from './selection.js';

// 한컴 범위 (엔진은 자간 -60%·장평 250% 도 그대로 받으므로 여기서 자름)
export const SPACING = [-50, 50];   // 자간 %
export const RATIO = [50, 200];     // 장평 %
export const LINE = [50, 500];      // 줄 간격 % (문단 모양 창과 같음)
export const LINE_STEP = 10;        // Alt+Shift+A·Z 한 번 = 10%
const clamp = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));
const seven = v => Array(7).fill(v);   // 한글·영문·한자·일어·외국어·기호·사용자 — 엔진은 배열로만 받음(키 하나는 안 먹음)

// 자간(spacings)·장평(ratios) 한 걸음. 끝에 닿아 그대로면 null
export function charStep(cp, what, d) {
    const [key, range, base] = what === 'spacing' ? ['spacings', SPACING, 0] : ['ratios', RATIO, 100];
    const now = Number(cp?.[key]?.[0] ?? base);
    const v = clamp(Math.round(now + d), range);
    return v === now ? null : { [key]: seven(v) };
}

// 글자 모양 창 값 → 엔진 값 (범위 밖은 자름)
export const spacingProps = v => ({ spacings: seven(clamp(Math.round(+v || 0), SPACING)) });
export const ratioProps = v => ({ ratios: seven(clamp(Math.round(+v || 100), RATIO)) });

// 위·아래 첨자 (다시 누르면 보통으로, 하나를 켜면 다른 하나는 끔)
export function scriptToggle(cp, which) {
    const on = !cp?.[which];
    return { superscript: which === 'superscript' && on, subscript: which === 'subscript' && on };
}

// 줄 간격 한 걸음 (% 일 때만 — 고정값 문단은 오류로 알림)
export function lineStep(pp, d) {
    if (pp?.lineSpacingType && pp.lineSpacingType !== 'Percent') throw new Error('이 문단은 줄 간격이 % 가 아니라 고정값이라 바꾸지 않았어요. 문단 모양(Alt+T)에서 보세요.');
    const now = Math.round(Number(pp?.lineSpacing ?? 160));
    const v = clamp(now + d * LINE_STEP, LINE);
    return v === now ? null : { lineSpacing: v };
}

// 문단 위·아래 간격: 엔진은 1pt = 200 으로 넣고, 읽을 때는 spacingBeforePx(화면 px)가 맞음 (spacingBefore 값은 두 배로 나옴 — 12-14 잼)
export const PARA_SPACE_PER_PT = 200;
export const spaceToPt = px => Math.round((Number(px) || 0) * 0.75 * 10) / 10;
// 문단 모양 → 위(before)·아래(after) 간격 pt. 0.9.1 엔진은 …Px 가 없고 spacingBefore 가 두 배 px 라 반으로
export const paraSpacePt = (pp, side) => spaceToPt(pp?.[`spacing${side}Px`] ?? (Number(pp?.[`spacing${side}`]) || 0) / 2);
export const ptToSpace = pt => Math.round(Math.max(0, Math.min(500, +pt || 0)) * PARA_SPACE_PER_PT);

// Ctrl+M 다음 글쇠 = 글자 색 (한컴: K 검정 R 빨강 B 파랑 D 자주 G 초록 Y 노랑 C 청록 W 흰색)
export const COLOR_KEYS = {
    KeyK: ['#000000', '검정'], KeyR: ['#ff0000', '빨강'], KeyB: ['#0000ff', '파랑'], KeyD: ['#800080', '자주'],
    KeyG: ['#008000', '초록'], KeyY: ['#ffff00', '노랑'], KeyC: ['#008080', '청록'], KeyW: ['#ffffff', '흰색'],
};

const last = pos => pos.cell.path[pos.cell.path.length - 1];

// 커서가 있는 화면 한 줄의 [처음, 끝) — Ctrl+Y 한 줄 지우기, Alt+Y 줄 뒤 지우기
export function lineRange(doc, pos) {
    const len = paraLen(doc, pos);
    try {
        const c = pos.cell ? last(pos) : null;
        const r = JSON.parse(c ? doc.getLineInfoInCell(pos.sec, pos.cell.pp, c.controlIndex, c.cellIndex, c.cellParaIndex, pos.off)
            : doc.getLineInfo(pos.sec, pos.para, pos.off));
        const end = r.lineIndex < r.lineCount - 1 ? r.charEnd : len;
        const at = withPast({ ...pos, off: Math.min(end, len) }, 0);
        return { start: withPast({ ...pos, off: Math.min(r.charStart, len) }, 0), end: at.off === len ? afterAll(doc, at) : at, whole: r.lineCount === 1 };
    } catch {
        return { start: withPast({ ...pos, off: 0 }, 0), end: afterAll(doc, { ...pos, off: len }), whole: true };
    }
}

// Ctrl+Y 로 한 줄짜리 문단을 비웠으면 그 빈 문단을 없앰 (다음 문단이 제 모양 그대로 올라옴 — 한컴처럼).
// 본문만, 마지막 문단·표·그림 같은 개체가 든 문단은 그대로 둠 (지우면 표가 같이 사라질 수 있음). 없앴으면 새 커서 자리
export function dropEmptyPara(doc, pos) {
    if (pos.cell || paraLen(doc, pos)) return null;
    if (pos.para >= doc.getParagraphCount(pos.sec) - 1) return null;
    let ctrls = [];
    try { ctrls = JSON.parse(doc.getControlTextPositions(pos.sec, pos.para)); } catch { return null; }
    if (ctrls.length) return null;
    const r = JSON.parse(doc.deleteParagraph(pos.sec, pos.para));
    return r?.ok === false ? null : { ...pos, off: 0 };
}

const WORD = /[\p{L}\p{N}_]/u;
// 낱말 지우기 범위. 앞으로(Ctrl+T·Ctrl+Delete): 커서부터 낱말 끝과 뒤 빈칸까지. 뒤로(Ctrl+Backspace): 앞 빈칸과 앞 낱말 처음까지.
// 문단 끝·처음이면 null (그때는 보통 Delete·Backspace 처럼 문단을 붙임)
export function wordRange(doc, pos, forward) {
    const t = [...readPara(doc, pos)];
    let i = Math.min(pos.off, t.length);
    const objs = new Set(objects(doc, pos).map(o => o.offset)), n = past(pos);   // 수식·그림은 한 낱말
    if (forward) {
        if (countAt(doc, pos) > n) return { start: { ...pos }, end: withPast(pos, n + 1) };
        if (i >= t.length) return null;
        const go = re => { while (i < t.length && re.test(t[i]) && (i === pos.off || !objs.has(i))) i++; };
        if (WORD.test(t[i])) go(WORD);
        else if (!/\s/.test(t[i])) i++;   // 문장 부호 하나
        go(/\s/);
        return { start: { ...pos }, end: withPast({ ...pos, off: i }, 0) };
    }
    if (n) return { start: withPast(pos, n - 1), end: { ...pos } };
    if (i <= 0) return null;
    const back = re => { while (i > 0 && re.test(t[i - 1]) && (i === pos.off || !objs.has(i))) i--; };
    back(/\s/);
    if (i > 0 && WORD.test(t[i - 1])) back(WORD);
    else if (i > 0 && i === pos.off) i--;   // 빈칸 없이 문장 부호 하나
    return { start: afterAll(doc, { ...pos, off: i }), end: { ...pos } };
}
