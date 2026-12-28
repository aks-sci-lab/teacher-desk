// 화면 모듈을 브라우저 없이 node 에서 불러 보기 위한 가짜 화면(꼭 필요한 만큼만). tests/aidock-examples.test.mjs 가 씀.
const kebab = k => k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`);

export class Node {
    constructor(tag = '#text', text = '') {
        this.tagName = tag.toUpperCase(); this.nodeType = tag === '#text' ? 3 : 1; this.childNodes = []; this.parentElement = null;
        this.data = text; this.attrs = new Map(); this.listeners = new Map(); this.hidden = false; this.disabled = false; this.checked = false;
        this.offsetHeight = 0; this.offsetWidth = 0; this.clientHeight = 0; this.scrollTop = 0; this.scrollHeight = 0;
        this.style = { setProperty() {}, removeProperty() {} };
        const cls = this.cls = new Set();
        this.classList = { add: (...a) => a.forEach(x => cls.add(x)), remove: (...a) => a.forEach(x => cls.delete(x)), contains: x => cls.has(x),
            toggle: (x, v = !cls.has(x)) => { if (v) cls.add(x); else cls.delete(x); return v; } };
        this.dataset = new Proxy(this.attrs, { get: (m, k) => m.get(`data-${kebab(String(k))}`),
            set: (m, k, v) => { m.set(`data-${kebab(k)}`, String(v)); return true; }, has: (m, k) => m.has(`data-${kebab(String(k))}`) });
    }
    // 진짜처럼 늘 글자. textarea 는 아직 안 고쳤으면 안쪽 글
    get value() { return this.val ?? (this.tagName === 'TEXTAREA' ? this.textContent : ''); }
    set value(v) { this.val = v == null ? '' : String(v); }
    get className() { return [...this.cls].join(' '); }
    set className(v) { this.cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach(x => this.cls.add(x)); }
    get children() { return this.childNodes.filter(n => n.nodeType === 1); }
    get firstChild() { return this.childNodes[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get parentNode() { return this.parentElement; }
    // 붙어 있다가 떼어 낸 것(과 그 안)만 화면에 없는 것으로 침
    get isConnected() { for (let n = this; n; n = n.parentElement) if (n.gone) return false; return true; }
    get textContent() { return this.nodeType === 3 ? this.data : this.childNodes.map(n => n.textContent).join(''); }
    set textContent(v) { this.replaceChildren(...(v === '' ? [] : [String(v)])); }
    get innerText() { return this.textContent; }
    set innerHTML(v) { this.textContent = String(v).replace(/<[^>]*>/g, ''); }
    append(...kids) { for (const k of kids) this.insertAt(this.childNodes.length, k); }
    before(...kids) { for (const k of kids) this.parentElement.insertAt(this.parentElement.childNodes.indexOf(this), k); }
    appendChild(k) { this.append(k); return k; }
    prepend(...kids) { kids.reverse().forEach(k => this.insertAt(0, k)); }
    insertAt(i, k) { const n = k instanceof Node ? k : new Node('#text', String(k)); n.remove(); n.parentElement = this; n.gone = false; this.childNodes.splice(i, 0, n); }
    insertBefore(k, ref) { this.insertAt(ref ? this.childNodes.indexOf(ref) : this.childNodes.length, k); return k; }
    replaceChildren(...kids) { for (const n of this.childNodes) { n.parentElement = null; n.gone = true; } this.childNodes = []; this.append(...kids); }
    remove() { const p = this.parentElement; if (p) { p.childNodes = p.childNodes.filter(n => n !== this); this.gone = true; } this.parentElement = null; }
    setAttribute(k, v) { if (k === 'class') this.className = v; else this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    hasAttribute(k) { return this.attrs.has(k); }
    removeAttribute(k) { this.attrs.delete(k); }
    addEventListener(t, f) { if (!this.listeners.has(t)) this.listeners.set(t, new Set()); this.listeners.get(t).add(f); }
    removeEventListener(t, f) { this.listeners.get(t)?.delete(f); }
    dispatchEvent(ev) { ev.target ??= this; ev.currentTarget = this; this[`on${ev.type}`]?.(ev); for (const f of this.listeners.get(ev.type) || []) f(ev); return true; }
    click() { this.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {} }); }
    focus() {} blur() {} scrollIntoView() {}
    getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
    getClientRects() { return []; }
    contains(n) { for (; n; n = n.parentElement) if (n === this) return true; return false; }
    all() { return this.children.flatMap(c => [c, ...c.all()]); }
    // '태그.반.반' 한 마디 선택자만 (띄어쓰기는 마지막 마디로)
    matches(sel) {
        return sel.split(',').some(s => {
            const m = s.trim().split(/\s+/).pop().match(/^([a-z0-9]*)((?:\.[\w-]+)*)$/i);
            return !!m && (!m[1] || m[1].toUpperCase() === this.tagName) && m[2].split('.').filter(Boolean).every(c => this.cls.has(c));
        });
    }
    querySelectorAll(sel) { return this.all().filter(n => n.matches(sel)); }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    closest(sel) { for (let n = this; n; n = n.parentElement) if (n.matches(sel)) return n; return null; }
}

// 전역(document·window·localStorage·fetch …)을 가짜로 바꿈. api(method, path, body) 가 서버 대신 답함
export function installDom(api) {
    const ids = new Map();
    const store = new Map();
    const doc = new Node('document');
    Object.assign(doc, { body: new Node('body'), head: new Node('head'), documentElement: new Node('html'), activeElement: null, visibilityState: 'visible', cookie: '',
        createElement: t => new Node(t), createElementNS: (_, t) => new Node(t), createTextNode: t => new Node('#text', t), createDocumentFragment: () => new Node('fragment'),
        getElementById: id => { if (!ids.has(id)) ids.set(id, new Node('div')); return ids.get(id); } });
    const win = new Node('window');
    const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
    const fakes = { document: doc, window: win, Node, HTMLElement: Node, Element: Node, localStorage: storage, sessionStorage: storage,
        location: new URL('http://127.0.0.1:8765/'), innerWidth: 1400, innerHeight: 900,
        addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win),
        matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), getComputedStyle: () => ({ getPropertyValue: () => '' }),
        requestAnimationFrame: f => setTimeout(f, 0), cancelAnimationFrame: clearTimeout,
        ResizeObserver: class { observe() {} disconnect() {} }, MutationObserver: class { observe() {} disconnect() {} }, IntersectionObserver: class { observe() {} disconnect() {} },
        setInterval: () => 0,   // 주기적으로 묻는 일은 시험에서 돌리지 않음
        fetch: async (url, opts = {}) => {
            const u = new URL(url, 'http://127.0.0.1:8765/');
            const data = await api(opts.method || 'GET', u.pathname, typeof opts.body === 'string' ? JSON.parse(opts.body) : undefined, u.search);
            return new Response(JSON.stringify(data ?? {}), { headers: { 'Content-Type': 'application/json' } });
        } };
    for (const [k, v] of Object.entries(fakes)) {
        Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
        if (k !== 'window') win[k] = v;
    }
    return { doc, win, byId: id => doc.getElementById(id) };
}
