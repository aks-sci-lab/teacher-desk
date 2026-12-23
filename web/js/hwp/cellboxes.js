// 엔진(rhwp 0.9.2) 칸 번호 바로잡기 (2026-12-24 2차 점검 B3): 표에 '셀 영역'(한컴에서 여러 칸 테두리·배경을 한꺼번에 줄 때 생김)이 있으면
// getTableCellBboxesByPath 가 칸 번호를 1부터 줌(getTableCellBboxes 는 0부터 맞게) → 그대로 쓰면 '셀 12 범위 초과'로 양식 채우기가 통째로 멈춤.
export function fixBoxes(json) {
    if (/"cellIdx":\s*0\b/.test(json)) return json;   // 대부분의 표: 그대로 (다시 쓰지 않음)
    const cells = JSON.parse(json);
    if (!Array.isArray(cells) || !cells.length) return json;
    const ids = new Set(cells.map(c => c.cellIdx));
    return Math.min(...ids) === 1 && Math.max(...ids) === ids.size ? JSON.stringify(cells.map(c => ({ ...c, cellIdx: c.cellIdx - 1 }))) : json;
}

// 표가 다음 쪽으로 넘어가면 같은 함수가 쪽마다 칸 번호를 0부터 다시 셈 (12-24 3차 점검 A2: 다음 쪽 줄이 AI 칸 지도에서 말없이 빠지고, 몇 칸은 줄·칸이 틀렸음).
// 줄·칸 자리(row·col)는 맞게 주므로, 그 자리로 진짜 칸 번호를 찾음. 번호가 겹치지 않는 표(대부분)는 건드리지 않음.
export function pageBoxes(doc, sec, para, path, json) {
    const pages = json.match(/"pageIndex":\s*\d+/g);
    if (!pages || pages.every(p => p === pages[0])) return fixBoxes(json);
    const cells = JSON.parse(json), seen = new Map(), at = k => `${k.row}|${k.col}`;
    if (!cells.some(k => { const had = seen.get(k.cellIdx); seen.set(k.cellIdx, had ?? at(k)); return had != null && had !== at(k); })) return fixBoxes(json);
    const steps = JSON.parse(path), last = steps.pop(), real = new Map();
    const n = JSON.parse(doc.getTableDimensionsByPath(sec, para, path)).cellCount;
    for (let i = 0; i < n; i++) real.set(at(JSON.parse(doc.getCellInfoByPath(sec, para, JSON.stringify([...steps, { ...last, cellIndex: i, cellParaIndex: 0 }])))), i);
    return JSON.stringify(cells.filter(k => real.has(at(k))).map(k => ({ ...k, cellIdx: real.get(at(k)) })));
}

// 엔진 함수를 감쌈 (loadRhwp 가 한 번) → 커서·칸 블록·저장 전 표 살피기까지 모두 같은 번호를 봄
export function guardBoxes(Doc) {
    const proto = Doc?.prototype, real = proto?.getTableCellBboxesByPath;
    if (!real || proto.boxesGuarded) return Doc;
    proto.getTableCellBboxesByPath = function (...a) { return pageBoxes(this, ...a, real.apply(this, a)); };
    Object.defineProperty(proto, 'boxesGuarded', { value: true });
    return Doc;
}
