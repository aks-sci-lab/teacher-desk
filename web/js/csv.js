// 엑셀로 여는 CSV 만들기 (한 곳에서만 — 학생 글이 든 표는 모두 이것으로)
// 학생이 답을 = + - @ 로 시작하면 엑셀이 수식으로 읽어 링크·계산이 돌 수 있음 → 앞에 작은따옴표를 붙여 글자로 둠(숫자는 그대로).
// 같은 규칙: 채점 앱 web/exam/js/01-core.js csvQ, 자기 평가서 pass/self/js/core.js toCsv. 다시 읽을 때는 desk/seteuk_src.py 가 뗌
export function csvCell(v) {
    let s = String(v ?? '');
    if (/^\s*[=+\-@]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// 맨 앞 표식(BOM)은 엑셀이 한글을 깨지 않고 읽게
export function csvBlob(rows) {
    return new Blob(['\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
}
