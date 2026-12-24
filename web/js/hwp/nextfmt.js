// 커서 자리 글자 모양 (한컴처럼, 12-25 기능 검증 26): 고른 글 없이 크기·굵게 등을 누르면 이미 쓴 글은 그대로 두고 지금부터 치는 글자에만.
// ed.nextFmt = { at: 누를 때의 커서, props } — 커서를 옮기면(새 자리 객체) 저절로 버려짐. 엔진은 넣는 글자가 앞 글자 모양을 이어받으므로 첫 글자에만 입히면 됨.
import * as C from './caret.js';
import { applyCharRange } from './selection.js';
import { fontName } from './textops.js';

const J = JSON.stringify;

// 커서에서 칠 글자의 모양 = 바로 앞 글자(문단 맨 앞이면 첫 글자)
export function propsAt(doc, pos) {
    const off = Math.max(0, pos.off - 1);
    return JSON.parse(pos.cell ? doc.getCellCharPropertiesAtByPath(pos.sec, pos.cell.pp, J(pos.cell.path), off)
        : doc.getCharPropertiesAt(pos.sec, pos.para, off));
}

const waiting = ed => (ed.nextFmt && ed.nextFmt.at === ed.caret ? ed.nextFmt.props : null);

export function current(ed) {
    const cp = propsAt(ed.doc, ed.caret), w = waiting(ed);
    if (!w) return cp;
    return { ...cp, ...w, ...(w.fontId != null ? { fontFamily: fontName(ed.doc, w.fontId) || cp.fontFamily } : {}) };
}

// 빈 문단이면 그 문단에 바로(true), 글이 있으면 다음 글자 몫으로 기억(null = 문서는 안 바뀜)
export function put(ed, props) {
    if (C.paraLen(ed.doc, ed.caret) === 0) { paintEmpty(ed.doc, ed.caret, props); ed.nextFmt = null; return true; }
    ed.nextFmt = { at: ed.caret, props: { ...waiting(ed), ...props } };
    return null;
}

export function take(ed) {
    const w = waiting(ed);
    ed.nextFmt = null;
    return w;
}

// from 자리부터 pos 까지 방금 넣은 글자에 입힘
export function paint(doc, pos, from, props) {
    if (props && pos.off > from) applyCharRange(doc, { ...pos, off: from }, pos, props);
    return pos;
}

export function paintEmpty(doc, pos, props) {
    if (!props || C.paraLen(doc, pos) > 0) return;
    if (pos.cell) doc.applyCharFormatInCellByPath(pos.sec, pos.cell.pp, J(pos.cell.path), 0, 0, J(props));
    else doc.applyCharFormat(pos.sec, pos.para, 0, 0, J(props));
}
