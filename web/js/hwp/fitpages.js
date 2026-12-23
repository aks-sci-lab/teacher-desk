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

// tables: docMap 의 표들(안쪽 표면 그것을 담은 바깥 표를 봄) → 쪽을 넘게 바꾼 표 수
export function fitTables(doc, all, names, near = NEAR) {
    const roots = new Set();
    for (const t of all.filter(x => names.has(x.name))) {
        const c = t.prefix[0]?.controlIndex;
        const root = t.prefix.length ? all.find(o => !o.prefix.length && o.sec === t.sec && o.para === t.para && o.ctrl === c) : t;
        if (root) roots.add(root);
    }
    let n = 0;
    for (const t of roots) {
        try {
            const path = pathOf(t), p = JSON.parse(doc.getTablePropertiesByPath(t.sec, t.para, path));
            const boxes = JSON.parse(doc.getTableCellBboxesByPath(t.sec, t.para, path));
            if (!boxes.length) continue;
            const by = new Map();
            for (const b of boxes) {
                const v = by.get(b.pageIndex) || [Infinity, 0];
                by.set(b.pageIndex, [Math.min(v[0], b.y), Math.max(v[1], b.y + b.h)]);
            }
            const max = bodyHeight(doc, boxes[0].pageIndex) * near;
            const tall = Math.max(...[...by.values()].map(([a, b]) => b - a)) > max;
            const stuck = p.treatAsChar || p.pageBreak === 0;
            if (!(stuck ? tall || by.size > 1 : p.pageBreak === 1 && boxes.some(b => b.h > max))) continue;
            const set = { pageBreak: 2 };
            if (p.treatAsChar) {
                const align = String(JSON.parse(doc.getParaPropertiesAt(t.sec, t.para)).alignment || '').toLowerCase();
                Object.assign(set, { treatAsChar: false, textWrap: 'TopAndBottom', vertRelTo: 'Para', vertAlign: 'Top', vertOffset: 0,
                    horzRelTo: 'Column', horzAlign: align === 'center' ? 'Center' : align === 'right' ? 'Right' : 'Left', horzOffset: 0 });
            }
            const r = JSON.parse(doc.setTablePropertiesByPath(t.sec, t.para, path, J(set)));
            if (r.ok !== false) n++;
        } catch { /* 못 재는 표는 그대로 */ }
    }
    return n;
}

// 새로 만든 표는 처음부터 '쪽 경계에서 나눔'으로 (엔진 기본값은 '나누지 않음'이라 줄이 늘면 종이 밖으로 나감)
export function letSplit(doc, sec, para, ctrl) {
    try { doc.setTablePropertiesByPath(sec, para, pathOf({ prefix: [], ctrl }), J({ pageBreak: 2 })); } catch { /* 옛 엔진이면 그대로 */ }
}

// 커서가 든 표(안쪽 표면 바깥 표) 하나만: 칸에 여러 줄·표를 붙여 넣은 뒤 (편집기 typeText·hwpclip.js fill)
// 손으로 줄을 더했을 때(rowcol.js)는 near 1: 정말 한 쪽을 넘을 때만 (12-24 3차 점검 B3)
export function fitAt(doc, pos, near = NEAR) {
    if (!pos?.cell) return 0;
    const t = { name: 'at', prefix: [], sec: pos.sec, para: pos.cell.pp, ctrl: pos.cell.path[0].controlIndex };
    return fitTables(doc, [t], new Set(['at']), near);
}
