// 저장할 때 엔진의 '내용 손실 보고' (E1, 2026-12-14). rhwp 0.9.2 exportHwpWithReport·exportHwpxWithReport 는
// 파일 바이트와 함께 '이번 파일에 옮기지 못한 것'(그림 바이트를 빈 것으로, 개체 빠짐, 누름틀 설정 줄임)을 돌려줌.
// 저장은 그대로 하고, 빠진 것이 있으면 선생님께 알리고 기록(desk.log)엔 종류·개수만 남김(글 내용·경로는 안 보냄).
// DOM 없이 doc 만 다뤄 Node 에서 시험 (tests/hwp_exportcheck.test.mjs)
const SUBJECT = { binaryData: '그림·붙인 파일', control: '개체(표·글상자 등)', fieldParameters: '누름틀 설정' };

// → { bytes, loss } — loss 는 { count, losses: [{ code, subject, path, reason }] } 또는 보고가 없는 엔진이면 null
export function exportChecked(doc, ext) {
    const fn = ext === 'hwp' ? doc.exportHwpWithReport : doc.exportHwpxWithReport;
    if (typeof fn !== 'function') return { bytes: ext === 'hwp' ? doc.exportHwp() : doc.exportHwpx(), loss: null };
    const r = fn.call(doc);
    try {
        const bytes = r.takeBytes();
        let loss = null;
        try { loss = JSON.parse(r.contentLoss()); } catch { loss = null; }
        return { bytes, loss };
    } finally {
        r.free?.();
    }
}

export const lossCount = loss => Math.max(0, Number(loss?.count) || 0);

// 화면에 보일 글: '그림·붙인 파일 2개, 개체(표·글상자 등) 1개' (빠진 것 없으면 '')
export function lossText(loss) {
    const n = lossCount(loss);
    if (!n) return '';
    const by = new Map();
    for (const x of loss.losses || []) {
        const k = SUBJECT[x?.subject] || '그 밖의 것';
        by.set(k, (by.get(k) || 0) + 1);
    }
    return by.size ? [...by].map(([k, c]) => `${k} ${c}개`).join(', ') : `${n}개`;
}

// 서버 기록용 — 종류 이름과 개수만: { loss: 2, lost: 'binaryContentEmptied,controlOmitted' } (빠진 것 없으면 {})
export function lossFields(loss) {
    const n = lossCount(loss);
    if (!n) return {};
    const codes = new Set((loss.losses || []).map(x => String(x?.code || '')).filter(c => /^[A-Za-z]{1,40}$/.test(c)));
    return { loss: n, lost: [...codes].join(',') };
}
