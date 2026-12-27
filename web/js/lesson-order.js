// 진도표 줄 차례 (차시 + 평가 줄)와 그 반의 다음 수업 때. 화면 없이 셈만 — tests/lesson-order.test.mjs
// 평가 줄은 차시가 아니라 '어느 차시 앞(before)' 에 걸려 있음(desk/lessonevals.py). before 가 null 이면 맨 끝
export function rowsOf(c) {
    const at = id => (c.evals || []).filter(e => (e.before ?? null) === id).map(e => ({ kind: 'eval', id: e.area_id, row: e }));
    return [...c.steps.flatMap(s => [...at(s.id), { kind: 'step', id: s.id, row: s }]), ...at(null)];
}

// 끌어 놓은 자리 → 서버에 보낼 것. moving·target = { kind, id }, after = target 아래쪽에 놓음. 제자리면 null
export function dropSpot(rows, moving, target, after) {
    const same = (a, b) => a.kind === b.kind && a.id === b.id;
    const from = rows.findIndex(r => same(r, moving));
    const on = rows.findIndex(r => same(r, target));
    if (from < 0 || on < 0) return null;
    const cut = on + (after ? 1 : 0);
    if (cut === from || cut === from + 1) return null;
    const rest = rows.filter(r => !same(r, moving));
    const i = cut > from ? cut - 1 : cut;
    const before = rest.slice(i).find(r => r.kind === 'step')?.id ?? null;
    if (moving.kind === 'eval') return { before, ahead: rest[i]?.kind === 'eval' ? rest[i].id : null };
    const evals = [];   // 놓은 자리 바로 위 평가들은 옮긴 차시 앞에
    for (let k = i - 1; k >= 0 && rest[k].kind === 'eval'; k--) evals.unshift(rest[k].id);
    return { before, evals };
}

const DAYS = '월화수목금토일';

// 그 반의 다음 수업 때: '오늘 3교시'·'내일 2교시'·'금 2교시'. 이번 주에 없으면 '다음 주', 시간표가 없으면 ''
// 쉬는 날(off)·이미 끝난 교시(end ≤ 지금 hm)·오늘 체크한 수만큼의 교시는 건너뜀
export function nextWhen(week, subj, cls, dates, today, hm = '') {
    const mine = week.filter(s => s.subj === subj && s.cls === cls);
    if (!mine.length) return '';
    const now = (new Date(`${today}T12:00:00`).getDay() + 6) % 7;
    const done = dates.filter(d => d === today).length;
    const todays = mine.filter(x => x.d === now).slice(done).filter(x => !(x.end && hm && x.end <= hm));
    const s = [...todays, ...mine.filter(x => x.d > now)].find(x => !x.off);
    if (!s) return '다음 주';
    return `${s.d === now ? '오늘' : s.d === now + 1 ? '내일' : DAYS[s.d]} ${s.p}교시`;
}
