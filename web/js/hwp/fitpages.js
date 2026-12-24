// 글을 채워 한 쪽보다 길어진 표가 한컴에서 잘리지 않게 (2026-12-24 학교 PC 점검 8번: 협의록 마지막 '비고'가 쪽 밖으로).
// 까닭: '글자처럼 취급' 표나 '나누지 않음' 표는 쪽을 못 넘겨, 한 쪽보다 길어지면 아래가 종이 밖으로 나감(엔진으로 재어도 같음).
// → 채운 표가 한 쪽에 가깝게 길면 '글자처럼 취급'을 끄고 '쪽 경계에서 나눔'으로. 짧은 표는 건드리지 않음.
const J = JSON.stringify;
const NEAR = 0.92;   // 한컴은 줄이 조금 더 꺾여 앱보다 길어질 수 있음
const pathOf = t => J([...t.prefix, { controlIndex: t.ctrl, cellIndex: 0, cellParaIndex: 0 }]);

function bodyHeight(doc, page) {
    const p = JSON.parse(doc.getPageInfo(page));
    return p.height - p.marginTop - p.marginBottom - p.marginHeader - p.marginFooter;
}

// 쪽마다 표가 차지한 높이 가운데 가장 큰 것과 걸친 쪽 수
function span(boxes) {
    const by = new Map();
    for (const b of boxes) {
        const v = by.get(b.pageIndex) || [Infinity, 0];
        by.set(b.pageIndex, [Math.min(v[0], b.y), Math.max(v[1], b.y + b.h)]);
    }
    return { pages: by.size, h: Math.max(...[...by.values()].map(([a, b]) => b - a)) };
}

// '글자처럼 취급'을 끄면 한컴은 표를 그 문단 맨 위에 놓고 문단 글을 표 아래로 보냄 → 표 앞의 글(제목)은 따로 문단으로 떼어 표 위에 둠.
// (12-24 3차 B1: 협의록 제목이 표 아래로. 엔진으로 다시 만들어 보니 여러 쪽 표면 앱에서도 같음.) 표 뒤에도 글이 있거나 개체가 여럿이면 그대로
function titleAt(doc, t) {
    const pp = t.prefix.length ? J(t.prefix) : null;
    const len = pp ? doc.getCellParagraphLengthByPath(t.sec, t.para, pp) : doc.getParagraphLength(t.sec, t.para);
    const text = !len ? '' : pp ? doc.getTextInCellByPath(t.sec, t.para, pp, 0, len) : doc.getTextRange(t.sec, t.para, 0, len);
    if (!text.trim()) return 0;
    if (pp) return len;   // 칸 안 문단은 표 자리를 물어볼 함수가 없음 → 제목 뒤에 표가 붙은 흔한 모양으로 보고, 표가 따라왔는지 확인(lift)
    const at = JSON.parse(doc.getControlTextPositions(t.sec, t.para));
    return at.length === 1 && at[0] > 0 && !text.slice(at[0]).trim() ? at[0] : 0;
}
function lift(doc, t, at) {
    const last = t.prefix[t.prefix.length - 1];
    if (!last) { doc.splitParagraph(t.sec, t.para, at); t.para++; return; }
    const snap = doc.saveSnapshot();
    try {
        doc.splitParagraphInCellByPath(t.sec, t.para, J(t.prefix), at);
        const next = { ...t, prefix: [...t.prefix.slice(0, -1), { ...last, cellParaIndex: last.cellParaIndex + 1 }] };
        if (!(JSON.parse(doc.getTableDimensionsByPath(t.sec, t.para, pathOf(next))).rowCount > 0)) throw new Error('표가 안 따라옴');
        t.prefix = next.prefix;
    } catch { doc.restoreSnapshot(snap); } finally { doc.discardSnapshot(snap); }
}

// 표 하나를 재서 쪽을 넘게 바꿈. t 의 주소(para·prefix)는 제목을 떼면 바뀜 → 바꿨으면 true
function fitOne(doc, t, near) {
    const path = pathOf(t), p = JSON.parse(doc.getTablePropertiesByPath(t.sec, t.para, path));
    const boxes = JSON.parse(doc.getTableCellBboxesByPath(t.sec, t.para, path));
    if (!boxes.length) return false;
    const max = bodyHeight(doc, boxes[0].pageIndex) * near, { pages, h } = span(boxes);
    const stuck = p.treatAsChar || p.pageBreak === 0;
    if (!(stuck ? h > max || pages > 1 : p.pageBreak === 1 && boxes.some(b => b.h > max))) return false;
    const set = { pageBreak: 2 };
    let title = 0;
    if (p.treatAsChar) {
        const align = t.prefix.length ? '' : String(JSON.parse(doc.getParaPropertiesAt(t.sec, t.para)).alignment || '').toLowerCase();
        Object.assign(set, { treatAsChar: false, textWrap: 'TopAndBottom', vertRelTo: 'Para', vertAlign: 'Top', vertOffset: 0,
            horzRelTo: 'Column', horzAlign: align === 'center' ? 'Center' : align === 'right' ? 'Right' : 'Left', horzOffset: 0 });
        title = titleAt(doc, t);
    }
    if (JSON.parse(doc.setTablePropertiesByPath(t.sec, t.para, path, J(set))).ok === false) return false;
    if (title) lift(doc, t, title);
    return true;
}

// tables: docMap 의 표들(안쪽 표면 그것을 담은 바깥 표부터 봄) → 쪽을 넘게 바꾼 표 수.
// moved: 제목을 떼어 문단이 하나 늘어난 자리 [{ sec, para }] 를 받음(아래 문단 번호는 하나씩 밀림, shifted 로 고침)
export function fitTables(doc, all, names, near = NEAR, moved = []) {
    const jobs = new Map();   // 바깥 표 → 같이 볼 안쪽 표들
    for (const t of all.filter(x => names.has(x.name))) {
        const c = t.prefix[0]?.controlIndex;
        const root = t.prefix.length ? all.find(o => !o.prefix.length && o.sec === t.sec && o.para === t.para && o.ctrl === c) : t;
        if (!root) continue;
        if (!jobs.has(root)) jobs.set(root, []);
        if (t.prefix.length) jobs.get(root).push(t);
    }
    let n = 0;
    const one = t => { try { if (fitOne(doc, t, near)) n++; } catch { /* 못 재는 표는 그대로 */ } return t; };
    // 아래 표부터: 위에서 문단이 늘어도 아직 안 본 표의 주소가 그대로
    for (const [root, inner] of [...jobs].sort(([a], [b]) => b.sec - a.sec || b.para - a.para || b.ctrl - a.ctrl)) {
        const at = one({ ...root });
        if (at.para !== root.para) moved.push({ sec: root.sec, para: root.para });
        // 칸 안의 표도 한 쪽보다 길면 나눔 (12-24 3차 B4: 바깥 표만 나누면 안쪽 표는 여전히 잘림). 뒤 문단·깊은 표부터
        const pos = t => J(t.prefix.map(s => [s.controlIndex, s.cellIndex, s.cellParaIndex].map(v => String(v).padStart(6, '0'))));
        for (const t of inner.sort((a, b) => pos(b) > pos(a) ? 1 : -1)) one({ ...t, para: at.para });
    }
    return n;
}
// 제목을 뗀 뒤의 문단 번호 (표 칸이면 table: 그 표가 든 문단 자체도 밀림)
export const shifted = (moved, sec, para, table = false) => para + moved.filter(m => m.sec === sec && (table ? m.para <= para : m.para < para)).length;

// 새로 만든 표는 처음부터 '쪽 경계에서 나눔'으로 (엔진 기본값은 '나누지 않음'이라 줄이 늘면 종이 밖으로 나감)
export function letSplit(doc, sec, para, ctrl) {
    try { doc.setTablePropertiesByPath(sec, para, pathOf({ prefix: [], ctrl }), J({ pageBreak: 2 })); } catch { /* 옛 엔진이면 그대로 */ }
}

// 커서가 든 표(안쪽 표면 바깥 표) 하나만: 칸에 여러 줄·표를 붙여 넣은 뒤 (편집기 typeText·hwpclip.js fill)
// 손으로 줄을 더했을 때(rowcol.js)는 near 1: 정말 한 쪽을 넘을 때만 (12-24 3차 점검 B3)
// 제목을 떼어 표가 다음 문단으로 가면 pos 도 따라가게 고쳐 줌
export function fitAt(doc, pos, near = NEAR) {
    if (!pos?.cell) return 0;
    let n = 0;
    const { path } = pos.cell;
    for (let k = 0; k < path.length; k++) {   // 바깥 표부터 커서가 든 안쪽 표까지
        const t = { sec: pos.sec, para: pos.cell.pp, prefix: path.slice(0, k).map(s => ({ ...s })), ctrl: path[k].controlIndex };
        try { if (fitOne(doc, t, near)) n++; } catch { continue; /* 못 재는 표는 그대로 */ }
        if (t.para !== pos.cell.pp) { pos.cell.pp = t.para; pos.para = t.para; }
        if (k && t.prefix[k - 1].cellParaIndex !== path[k - 1].cellParaIndex) path[k - 1] = { ...path[k - 1], cellParaIndex: t.prefix[k - 1].cellParaIndex };
    }
    return n;
}
