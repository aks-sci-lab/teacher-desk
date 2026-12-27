// 한글 편집기 저장 알림 글 (hwpedit.js save 가 씀)
// r.own = 앱이 만든 문서라 사본 없이 그 파일에 이어 저장함 (2026-12-25), fromForm = 서식을 처음 저장함
export function savedText(r, fromForm) {
    if (r.own) return `'${r.name}' 에 이어 저장했어요. 고치기 전 내용은 [판 기록]에 있어요.`;
    if (r.where === 'folder') return `업무 폴더에 '${r.name}' 로 저장했어요 (원본은 그대로). 이제부터 이 파일에 이어 저장돼요.`;
    if (fromForm) return `서식은 그대로 두고 '${r.name}' 로 저장했어요. 넣을 폴더를 골라 주세요.`;
    return `'${r.name}' 로 저장했어요. 문서 작성 → 만든 문서에서 받을 수 있어요.`;
}

export const lossNotice = (lost, keptOld) => `저장은 했지만 한글 엔진이 이 파일에 옮기지 못한 것이 있어요: ${lost}. `
    + `${keptOld ? '고치기 전 내용은 [판 기록]에 있어요' : '원본 파일은 그대로예요'} — 한컴 한글에서 견주어 봐 주세요.`;

// 업무 폴더·만든 문서에서 열기만 하고 저장을 누름 → 똑같은 '_고침' 사본을 만들지 않음 (2026-12-25, 점검 35번).
// 이미 저장한 적 있는 문서(docId)·빈 문서·양식 복사본은 해당 없음. [사본으로 저장]은 baseSha 를 비우고 부르므로 그대로 저장됨
export const nothingToSave = ed => !ed.docId && !ed.dirty && !ed.pendingApply && !!ed.baseSha && !!ed.placeRef();

// [양식에서] 목록에서 고른 '만든 문서' → 내용만 가져온 복사본 (2026-12-27: 그 문서가 그대로 열려 자동 저장이 원본에 이어 썼음).
// 저장 자리(output)를 넘기지 않으므로 처음 저장할 때 새 파일이 되고, 원본을 따로 열어 둔 탭과도 섞이지 않음
export async function madeCopy(api, name) {
    const res = await api.get(`/api/hwpedit/file?output=${encodeURIComponent(name)}`);
    return { name, bytes: new Uint8Array(await res.arrayBuffer()), copy: true };
}
