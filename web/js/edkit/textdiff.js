// 옛 글 ↔ 고친 글 견주기 (낱말 단위) → [{ t: 글, k: '' | 'del' | 'ins' }]. DOM 없음 — tests/hwp_comment.test.mjs
const MAX = 700;   // 낱말이 이보다 많으면 앞뒤 같은 곳만 빼고 통째로

export function wordDiff(a, b) {
    const A = String(a || '').match(/\s+|\S+/g) || [], B = String(b || '').match(/\s+|\S+/g) || [];
    const out = [];
    const put = (t, k) => { if (!t) return; const l = out[out.length - 1]; if (l && l.k === k) l.t += t; else out.push({ t, k }); };
    let s = 0, e = 0;
    while (s < A.length && s < B.length && A[s] === B[s]) s++;
    while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
    put(A.slice(0, s).join(''), '');
    const x = A.slice(s, A.length - e), y = B.slice(s, B.length - e);
    if (x.length > MAX || y.length > MAX) { put(x.join(''), 'del'); put(y.join(''), 'ins'); }
    else {
        const n = x.length, m = y.length, L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
        for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
        let i = 0, j = 0, del = '', ins = '';
        const flush = () => { put(del, 'del'); put(ins, 'ins'); del = ins = ''; };
        while (i < n || j < m) {
            // 띄어쓰기 하나만 같은 곳은 잘게 쪼개지 않음 (읽기 쉽게)
            if (i < n && j < m && x[i] === y[j]) {
                if (/^ +$/.test(x[i]) && (del || ins) && !(x[i + 1] === y[j + 1])) { del += x[i]; ins += y[j]; } else { flush(); put(x[i], ''); }
                i++; j++;
            } else if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) del += x[i++];
            else ins += y[j++];
        }
        flush();
    }
    put(A.slice(A.length - e).join(''), '');
    return out;
}
