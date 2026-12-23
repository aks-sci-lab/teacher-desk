// 엔진(rhwp 0.9.2) 칸 번호 바로잡기 (2026-12-24 2차 점검 B3): 표에 '셀 영역'(한컴에서 여러 칸 테두리·배경을 한꺼번에 줄 때 생김)이 있으면
// getTableCellBboxesByPath 가 칸 번호를 1부터 줌(getTableCellBboxes 는 0부터 맞게) → 그대로 쓰면 '셀 12 범위 초과'로 양식 채우기가 통째로 멈춤.
export function fixBoxes(json) {
    if (/"cellIdx":\s*0\b/.test(json)) return json;   // 대부분의 표: 그대로 (다시 쓰지 않음)
    const cells = JSON.parse(json);
    if (!Array.isArray(cells) || !cells.length) return json;
    const ids = new Set(cells.map(c => c.cellIdx));
    return Math.min(...ids) === 1 && Math.max(...ids) === ids.size ? JSON.stringify(cells.map(c => ({ ...c, cellIdx: c.cellIdx - 1 }))) : json;
}

// 엔진 함수를 감쌈 (loadRhwp 가 한 번) → 커서·칸 블록·저장 전 표 살피기까지 모두 같은 번호를 봄
export function guardBoxes(Doc) {
    const proto = Doc?.prototype, real = proto?.getTableCellBboxesByPath;
    if (!real || proto.boxesGuarded) return Doc;
    proto.getTableCellBboxesByPath = function (...a) { return fixBoxes(real.apply(this, a)); };
    Object.defineProperty(proto, 'boxesGuarded', { value: true });
    return Doc;
}
