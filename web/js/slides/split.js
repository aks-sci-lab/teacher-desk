// 차시 슬라이드: 화면 없이 되는 계산(글 속 $식$ 나누기, '=' 맞춤 묶기, 잰 상자로 넘침·겹침·채움 판정). node 시험이 그대로 부름.

// 내용 자리: 1920×1080 화면에서 여백 안쪽 (작성 규칙 '배치')
export const BOX = { l: 128, t: 128, r: 1792, b: 952 };
const CLASH = 3, FILL_LOW = 0.7;

// '속력 $v$ 는' → [{ text }, { tex }, …]. \$ 는 달러 글자. 짝이 없는 $ 는 글자로 둠
export function richParts(text) {
    const out = [];
    let rest = String(text ?? ''), buf = '';
    const re = /\\\$|\$([^$]+)\$/;
    for (let m; (m = rest.match(re)); rest = rest.slice(m.index + m[0].length)) {
        buf += rest.slice(0, m.index);
        if (m[1] === undefined) { buf += '$'; continue; }
        if (buf) out.push({ text: buf });
        buf = '';
        out.push({ tex: m[1].trim() });
    }
    buf += rest;
    if (buf) out.push({ text: buf });
    return out;
}

// 빈칸 문제의 '(  )': 띄어쓰기가 한 칸으로 줄지 않고 줄도 갈리지 않게, 적어도 답을 떠올릴 만한 너비로
export const blanks = text => text.replace(/\((\s+)\)/g, (_, gap) => `(${'\u00a0'.repeat(Math.max(14, gap.length))})`);

// 맨 바깥 첫 '=' 의 자리. 괄호 {}·\left…\right·\begin…\end 안은 건너뜀. 없으면 -1 (desk/lessonslides.py lhs 와 같은 규칙)
export function eqAt(tex) {
    let depth = 0, pair = 0;
    for (let i = 0; i < tex.length; i++) {
        const c = tex[i];
        if (c === '\\') {
            const m = tex.slice(i).match(/^\\([A-Za-z]+|[^])/);
            if (!m) return -1;
            pair += { left: 1, begin: 1, right: -1, end: -1 }[m[1]] || 0;
            i += m[0].length - 1;
        } else if (c === '{') depth++;
        else if (c === '}') depth--;
        else if (c === '=' && !depth && !pair) return i;
    }
    return -1;
}

// 식 → [왼쪽, 오른쪽]. 빈 묶음 {} 을 붙여야 '=' 둘레 간격이 한 줄로 쓴 식과 같음. '=' 가 없으면 null
export function halves(tex) {
    const at = eqAt(tex);
    if (at < 0) return null;
    const left = tex.slice(0, at).trim();
    return [left ? `${left}{}` : '', `{}${tex.slice(at)}`];
}

// 한 단 안에서 '=' 를 맞출 식 묶음들: of(교과서 식 번호)가 같거나, '=' 로 시작하거나, 왼쪽 변이 같으면 이어짐. 번호가 나오면 닫음
export function eqGroups(items) {
    const out = [];
    let cur = null;
    const left = x => { const i = eqAt(x.tex); return i < 0 ? null : x.tex.slice(0, i).trim(); };
    for (const x of items) {
        if (x.t !== 'eq') continue;
        const l = left(x), first = cur?.[0];
        const same = first && ((x.of && first.of) ? x.of === first.of : l === '' || (l !== null && l === left(first)));
        if (same) cur.push(x);
        else out.push(cur = [x]);
        if (x.no) cur = null;
    }
    return out;
}

const hit = (a, b) => Math.min(Math.min(a.r, b.r) - Math.max(a.l, b.l), Math.min(a.b, b.b) - Math.max(a.t, b.t));

// 잰 상자로 판정. items: [{ id, t, box: {l,t,r,b}, col: {l,r}, free(손으로 옮긴 것) }], 둘 다 손으로 놓은 그림은 일부러 겹친 것(밑그림 위에 하나씩)으로 봄. cols: 단 [{l,r}], bad: 못 그린 식 수
// 채움: 단마다 맨 아래 항목까지를 찬 것으로 봄(단이 하나면 가장 넓은 항목의 너비까지). 글자가 칠한 넓이로 재면 꽉 찬 장도 50%를 못 넘음
// → { over: {down, right}, wide: [id], clash: [[id, id]], fill: 0~1, bad, say: ['넘침 48px', …] }
export function judge({ kind = 'explain', items = [], cols = [], bad = 0 }) {
    const down = Math.max(0, ...items.map(x => Math.round(x.box.b - BOX.b)));
    const right = Math.max(0, ...items.map(x => Math.round(x.box.r - BOX.r)));
    const wide = items.filter(x => x.t === 'eq' && !x.free && x.box.r > x.col.r + 1).map(x => x.id);
    const clash = [];
    items.forEach((a, i) => items.slice(i + 1).forEach(b => { if (!(a.free && b.free) && hit(a.box, b.box) > CLASH) clash.push([a.id, b.id]); }));
    let full = 0, wideSum = 0;
    for (const c of cols) {
        const own = items.filter(x => x.col.l === c.l), low = Math.max(BOX.t, ...own.map(x => x.box.b));
        const far = cols.length === 1 ? Math.max(c.l, ...own.map(x => x.box.r)) : c.r;
        full += (Math.min(far, c.r) - c.l) * (Math.min(low, BOX.b) - BOX.t);
        wideSum += (c.r - c.l) * (BOX.b - BOX.t);
    }
    const fill = wideSum ? full / wideSum : 0;
    const say = [];
    if (down > 3) say.push(`아래로 ${down}px 넘쳐요`);
    if (right > 3) say.push(`오른쪽으로 ${right}px 넘쳐요`);
    if (wide.length) say.push(`식 ${wide.length}개가 단보다 넓어요`);
    if (clash.length) say.push(`겹친 곳이 ${clash.length}곳 있어요`);
    if (bad) say.push(`그리지 못한 식이 ${bad}개 있어요`);
    const sparse = fill < FILL_LOW && !['cover', 'ask', 'check'].includes(kind);
    return { over: { down, right }, wide, clash, fill, bad, sparse, say };
}

// 못 옮긴 것 → 묻는 글(없으면 '')
export function lostSay(lost) {
    const rows = Object.entries(lost).map(([n, list]) => `${n}장: ${[...new Set(list)].slice(0, 3).join(', ')}${list.length > 3 ? ' …' : ''}`);
    return rows.length ? `파워포인트로 옮기지 못한 것이 있어요. 저장한 뒤 그 장을 봐 주세요.\n${rows.slice(0, 8).join('\n')}${rows.length > 8 ? `\n그 밖에 ${rows.length - 8}장` : ''}` : '';
}
