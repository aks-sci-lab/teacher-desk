// 시간표 칸에 보일 '어디까지 했나' 셈 (화면을 쓰지 않아 node 로 시험: tests/lesson-cells.test.mjs). 자료는 /api/lessons/log/week
export const logKey = (subj, cls) => `${String(subj || '').trim()}|${cls}`;

// 한 칸. mine: [{ p, subj, cls }] 그날 내 수업들(반은 classKey), l: 이 칸 수업(없으면 null)
// → { text: 이 수업에 한 데, last: 지난 수업(아직 안 한 수업일 때), extra: 시간표와 다른 수업의 기록들 }
export function cellNote(wk, { day, p, l, past, mine = [] }) {
    const here = (wk?.logs || []).filter(x => x.day === day && x.p === p);
    const same = x => l && logKey(x.subj, x.cls) === logKey(l.subj, l.cls);
    const extra = here.filter(x => !same(x));
    if (!l) return { text: '', last: null, extra };
    let text = here.find(same)?.text || '';
    // 직접 안 적었으면 그날 진도표 ✓. 같은 반이 하루 두 번이면 그날 마지막 수업 칸에만
    if (!text && past && !mine.some(x => x.p > p && same(x))) text = wk?.plan?.[`${day}|${logKey(l.subj, l.cls)}`] || '';
    return { text, last: !text && !past ? wk?.last?.[logKey(l.subj, l.cls)] || null : null, extra };
}
