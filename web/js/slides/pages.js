// 교과서 쪽 고르기: 화면 없이 되는 계산(쪽 번호 줄여 적기, 끌어서 고르기, 차시와 맞는 소단원 찾기). node 시험이 그대로 부름.
// 쪽 = PDF 의 몇 번째 장(1부터), nos[쪽 - 1] = 책에 찍힌 번호(모르면 null).

export const pageName = (p, nos) => (nos[p - 1] ? `${nos[p - 1]}` : `PDF ${p}`);

// [25,26,27,37] → '24~27, 36쪽'. 이어진 쪽끼리 묶고, 찍힌 번호를 모르면 'PDF 3' 처럼
export function pageList(pages, nos) {
    const runs = [];
    for (const p of pages) {
        const r = runs.at(-1);
        if (r && p === r[1] + 1 && !nos[p - 1] === !nos[r[1] - 1] && (!nos[p - 1] || nos[p - 1] === nos[r[1] - 1] + 1)) r[1] = p;
        else runs.push([p, p]);
    }
    return runs.length ? `${runs.map(([a, b]) => (a === b ? pageName(a, nos) : `${pageName(a, nos)}~${nos[b - 1] || b}`)).join(', ')}쪽` : '';
}

const range = (a, b) => Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => Math.min(a, b) + i);

// 끌어서 고르기: 누르기 전 고른 쪽(base)에 from~to 를 더하거나(on) 뺀 새 목록
export function withRange(base, from, to, on) {
    const s = new Set(base);
    for (const p of range(from, to)) if (on) s.add(p); else s.delete(p);
    return [...s].sort((a, b) => a - b);
}

export const sectionOn = (s, picked) => {
    const n = range(s.first, s.last).filter(p => picked.includes(p)).length;
    return !n ? 'none' : n === s.last - s.first + 1 ? 'all' : 'some';
};

const bare = s => String(s || '').replace(/^\s*[\dⅠ-Ⅻ]+[.)]?\s*/, '').replace(/[\s·,()]/g, '');

// 처음 보일 쪽: 고른 쪽 → 차시 내용과 이름이 맞는 소단원 → 앞 차시가 쓴 다음 쪽 → 맨 앞
export function startPage({ picked, title, sections, after, total }) {
    if (picked.length) return picked[0];
    const t = bare(title);
    const near = t.length > 1 ? sections.filter(s => bare(s.title).length > 1 && (t.includes(bare(s.title)) || bare(s.title).includes(t))) : [];
    const hit = near.find(s => bare(s.title) === t) || near.sort((a, b) => bare(b.title).length - bare(a.title).length)[0];   // 더 길게 맞는 것
    return hit ? hit.first : after ? Math.min(after + 1, total) : 1;
}
