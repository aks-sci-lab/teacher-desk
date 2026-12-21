// 쪽지 창 '📎 첨부 N개' 목록 (12-21 선생님 "첨부파일이 달라": 쿨메신저는 1개인데 데스크는 2개)
// 받은 파일 폴더에 같은 이름이 있으면 새로 받은 것을 '이름_2026-12-21.hwpx' 로 저장함(desk/coolfetch.py dated_name).
// 그 날짜 붙은 사본도 첨부 기록(attach_files)에 남아, 예전에는 쪽지에 적힌 이름과 따로 한 칸 더 보였음.
// → 날짜를 뗀 이름이 쪽지에 적힌 첨부와 같으면 그 첨부 한 칸으로 합치고, 누르면 가장 최근에 받은 파일을 엶.

const DATE_SUFFIX = /_\d{4}-\d{2}-\d{2}(?:_\d+)?$/;   // desk/attachfile.py DATE_SUFFIX 와 같게

// '안내_2026-11-29.hwp' → '안내.hwp'
export function originalName(name) {
    const m = String(name || '').match(/^(.*?)(\.[^.]*)?$/);
    return m[1].replace(DATE_SUFFIX, '') + (m[2] || '');
}

// it.attach_names(쪽지 글에 적힌 첨부) + it.attach_files(받아 둔 기록) → [{ name, rec }]
export function memoAttachList(it) {
    const listed = [...new Set(it.attach_names || [])];
    const recs = it.attach_files || [];
    const keyOf = r => (listed.includes(r.name) ? r.name : (listed.includes(originalName(r.name)) ? originalName(r.name) : r.name));
    const names = [...new Set([...listed, ...recs.map(keyOf)])];
    return names.map(name => {
        const same = recs.filter(r => keyOf(r) === name);
        // 같은 칸 기록이 여럿이면(같은 이름으로 다시 받음·옮겼다 다시 받음) 지금 있는 마지막 것
        return { name, rec: [...same].reverse().find(r => r.exists) || same[same.length - 1] || null };
    });
}
