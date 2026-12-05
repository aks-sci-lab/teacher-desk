// 문서 작성 오른쪽 '새로 시작' 칸을 펼쳐 둘지 (0.6.148, views/hwpstart.js) — 화면 없이 시험할 수 있게 따로 둠
export const SHELF_W = 268;   // 칸 너비 (css .hwp-shelf 와 같게)
export const PAGE_W = 830;    // A4 한 쪽(100%) + 여백 — 이만큼 남고도 칸 자리가 있어야 펼침

// wrapW: 편집기 전체 너비, panelW: 왼쪽(오른쪽) 편집 막대 너비(위쪽 막대면 0), folded: 선생님이 [접기]를 눌렀는지
export function shelfDocked(wrapW, panelW, folded) {
    if (folded || !wrapW) return false;
    return wrapW - panelW - PAGE_W >= SHELF_W;
}
