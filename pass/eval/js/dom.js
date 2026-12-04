// 아주 작은 화면 조립 도우미: h('div', {class:'a', onClick: fn}, '글', 자식…)
// 글은 항상 textContent / 글 노드로만 넣는다(HTML 로 읽지 않음 → 학생·교사 글이 코드로 바뀔 일 없음).
export function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'value') el.value = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k.length > 2 && k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else el.setAttribute(k, v === true ? '' : String(v));
    }
    add(el, kids);
    return el;
}

function add(el, kids) {
    for (const k of kids) {
        if (k === null || k === undefined || k === false) continue;
        if (Array.isArray(k)) add(el, k);
        else if (typeof k === 'object') el.appendChild(k);
        else el.appendChild(document.createTextNode(String(k)));
    }
}

export function clear(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
    return el;
}
