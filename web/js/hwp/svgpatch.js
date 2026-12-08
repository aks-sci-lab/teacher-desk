// 쪽 SVG 를 통째로 갈아 끼우지 않고 바뀐 글자만 바꿔 넣기 (선생님 2026-12-08 "여전히 글자 입력중에 딜레이")
// rhwp 쪽 SVG 는 글자 하나가 <text> 하나라 한 쪽에 수백~수천 개. 글자마다 innerHTML 로 통째로 바꾸면
// 쪽 전체를 다시 배치(layout)하고 그림(data: 주소)도 다시 풀어서 느림 → 앞뒤로 같은 것은 두고 가운데 바뀐 것만 바꿈.

// 새 SVG 글을 읽어 <svg> 하나로 (template 안은 화면에 없으므로 배치·그림 풀기가 일어나지 않음)
function parseSvg(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    const root = t.content.firstElementChild;
    return root && root.localName === 'svg' && t.content.childNodes.length === 1 ? root : null;
}

function sameShell(a, b) {
    if (a.nodeType !== 1 || b.nodeType !== 1 || a.namespaceURI !== b.namespaceURI || a.localName !== b.localName) return false;
    if (a.attributes.length !== b.attributes.length) return false;
    for (const at of a.attributes) if (b.getAttributeNS(at.namespaceURI, at.localName) !== at.value) return false;
    return true;
}

// 같은 것은 앞뒤에서 잘라 내고, 가운데만 안쪽으로 들어가 맞추거나 바꿈. 바꾼 마디 수를 돌려줌
export function patchChildren(oldParent, newParent) {
    const a = [...oldParent.childNodes], b = [...newParent.childNodes];
    let s = 0;
    while (s < a.length && s < b.length && a[s].isEqualNode(b[s])) s++;
    let ea = a.length, eb = b.length;
    while (ea > s && eb > s && a[ea - 1].isEqualNode(b[eb - 1])) { ea--; eb--; }
    let n = 0;
    if (ea - s === eb - s) {
        for (let i = s; i < ea; i++) {
            if (sameShell(a[i], b[i]) && a[i].firstElementChild && b[i].firstElementChild) n += patchChildren(a[i], b[i]);
            else { oldParent.replaceChild(b[i], a[i]); n++; }
        }
        return n;
    }
    const ref = ea < a.length ? a[ea] : null;
    for (let i = s; i < ea; i++) { a[i].remove(); n++; }
    for (let i = s; i < eb; i++) { oldParent.insertBefore(b[i], ref); n++; }
    return n;
}

// rhwp 쪽 SVG 는 마디 하나가 한 줄. 앞뒤 같은 줄은 두고, 가운데 바뀐 줄이 모두 '한 줄로 닫히는 마디'면
// 그 줄만 읽어 바꿔 넣음 (쪽 전체를 다시 읽는 것이 가장 느렸음: 4배 느린 PC 에서 글자마다 약 40ms). 못 하면 -1
const starts = l => (l.match(/<[a-zA-Z]/g) || []).length;
function closedLine(l) {
    const m = /^<([a-zA-Z][\w:-]*)[\s>/]/.exec(l);
    if (!m) return false;
    const n = starts(l);
    if (n !== (l.match(/<\//g) || []).length + (l.match(/\/>/g) || []).length) return false;
    return l.endsWith(`</${m[1]}>`) || (n === 1 && l.endsWith('/>'));
}

// 앞뒤 같은 줄을 잘라 낸 가운데 범위 [s, ea)(옛) · [s, eb)(새). 한 줄로 닫히는 마디만이면 돌려주고 아니면 null
export function changedLines(a, b) {
    let s = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) s++;
    let ea = a.length, eb = b.length;
    while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
    // 줄이 새로 생기기만(줄 끝에 글자 하나)·없어지기만 했으면 바로 앞(또는 뒤) 줄 하나를 같이 바꿈
    if ((ea === s || eb === s) && s > 1 && closedLine(a[s - 1])) s--;
    else if ((ea === s || eb === s) && ea < a.length && closedLine(a[ea])) { ea++; eb++; }
    if (s === 0 || ea === s || eb === s) return null;   // 맨 윗줄(<svg>)이 바뀜 등 → 다른 길로
    for (let i = s; i < ea; i++) if (!closedLine(a[i])) return null;
    for (let i = s; i < eb; i++) if (!closedLine(b[i])) return null;
    return { s, ea, eb };
}

export function patchLines(svg, prevHtml, html) {
    if (prevHtml === html) return 0;
    const a = prevHtml.split('\n'), b = html.split('\n');
    const d = changedLines(a, b);
    if (!d) return -1;
    const { s, ea, eb } = d;
    const midA = a.slice(s, ea), midB = b.slice(s, eb);
    let idx = -1;   // <svg> 자신은 querySelectorAll 에 없음
    for (let i = 0; i < s; i++) idx += starts(a[i]);
    const els = svg.querySelectorAll('*');
    const olds = [];
    for (const l of midA) { olds.push(els[idx]); idx += starts(l); }
    if (olds.some(x => !x) || els.length !== idx + a.slice(ea).reduce((n, l) => n + starts(l), 0)) return -1;
    for (let k = 1; k < olds.length; k++) if (olds[k - 1].nextElementSibling !== olds[k]) return -1;
    const t = document.createElement('template');
    t.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">${midB.join('\n')}</svg>`;
    const box = t.content.firstElementChild;
    if (!box || box.childElementCount !== midB.length) return -1;
    const r = document.createRange();
    r.setStartBefore(olds[0]);
    r.setEndAfter(olds[olds.length - 1]);
    r.deleteContents();
    const frag = document.createDocumentFragment();
    frag.append(...box.childNodes);
    r.insertNode(frag);
    return midB.length;
}

// wrap 안의 쪽 SVG 를 html 로. 바뀐 줄만 → 바뀐 마디만 → 통째로 순서로 해 봄. 바꾼 마디 수(통째면 -1)
export function patchSvg(wrap, html) {
    html = html.trim();
    const prev = wrap._svgHtml;
    wrap._svgHtml = html;
    const old = wrap.firstElementChild;
    if (prev && old && old.localName === 'svg' && wrap.childElementCount === 1) {
        let n = patchLines(old, prev, html);
        if (n < 0) {
            const next = parseSvg(html);
            n = next && sameShell(old, next) ? patchChildren(old, next) : -1;
        }
        if (n >= 0) return n;
    }
    wrap.innerHTML = html;
    return -1;
}

// 쪽 SVG 의 글자 기준선(y) 모음이 같은지: 같으면 줄이 늘거나 밀리지 않은 것 (2026-12-08)
const lineYs = svg => new Set(svg.match(/<text [^>]*?\by="[^"]*"/g)?.map(t => t.match(/\by="([^"]*)"/)[1]) || []);
export function sameLineYs(a, b) {
    if (!a || !b) return false;
    const x = lineYs(a), y = lineYs(b);
    if (x.size !== y.size) return false;
    for (const v of x) if (!y.has(v)) return false;
    return true;
}
