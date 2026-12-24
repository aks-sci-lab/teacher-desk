// 전자칠판 수업 화면(R3): 지금 교시 반의 다음 차시·자료 큰 단추·[했어요]. 2분마다 다시 읽음.
// 처음엔 짧은 주소(ssaem-easy.web.app/b)로 와서 칠판에 뜬 QR 을 선생님 휴대폰으로 찍어(텔레그램 [시작]) 연결하고, 이 칠판이 기억한다.
// 텔레그램이 없으면 PC 진도표의 6자리 번호를 쳐서 연결한다.
import { parseHash, openBoard, pickNow, slotKey, courseOf, nextStep, applyMark, undoOps, notYet, savedLink, saveLink, lookupCode, botName, newScanCode, scanUrl } from './board.js';
import { FIREBASE } from '../../eval/js/cloud/config.js';

const app = document.getElementById('app');
const store = (() => { try { return localStorage; } catch (e) { return null; } })();
const fromHash = parseHash(location.hash);
const h = fromHash.b ? fromHash : savedLink(store);
if (fromHash.b && fromHash.p && fromHash.k) saveLink(store, fromHash);     // QR·링크로 연 칠판도 다음엔 짧은 주소로 바로
const board = h && h.p && h.k && h.b ? openBoard(h) : null;
const KIND = { doc: '📄', sheet: '📊', slide: '📽', form: '📝', drive: '📁', video: '▶', web: '🔗' };
let snap = null;
let pick = null;      // 선생님이 고른 {subj, cls, at} (없으면 지금 교시). at = 고른 때의 교시, 교시가 바뀌면 풀림
let shown = '';       // 지금 크게 보이는 '과목|반'
let msg = '';
let back = null;      // 방금 누른 것 되돌리기 {c, cls, ops}
let busy = 0;         // 이 시각까지는 또 눌러도 받지 않음(보내는 중·칠판이 한 번 누른 것을 두 번으로 읽을 때)
let pending = [];   // 칠판에서 누른 체크(PC 가 반영하기 전까지 다시 읽어도 보이게)

function el(tag, attrs = {}, ...kids) {
    if (attrs == null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) { kids.unshift(attrs); attrs = {}; }   // el('b', '글') 도 되게
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'class') n.className = v; else n.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) n.append(c instanceof Node ? c : String(c));
    return n;
}
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function render() {
    app.replaceChildren();
    if (!board) return codeScreen();
    if (!snap) return app.append(el('p', { class: 'bd-empty' }, '불러오는 중…'));
    const now = new Date();
    const { today: list, cur } = pickNow(snap, now);
    if (pick && pick.at !== slotKey(snap, now)) pick = null;
    const sel = pick || (cur && { subj: cur.subj, cls: cur.cls });
    const was = shown;
    shown = sel ? `${sel.subj}|${sel.cls}` : '';
    if (was && was !== shown) { say(''); busy = Math.max(busy, Date.now() + 700); }   // 반이 바뀌는 순간 누른 손이 새 반에 체크하지 않게, 앞 반 알림도 지움
    const per = snap.periods || {};
    app.append(el('div', { class: 'bd-top' },
        el('b', `${now.getMonth() + 1}/${now.getDate()} ${'일월화수목금토'[now.getDay()]}`),
        cur && el('span', `${cur.p}교시 ${(per[String(cur.p)] || {}).start || ''}`),
        el('span', { class: 'sp' }),
        el('button', { class: 'btn small', onclick: refresh }, '새로 고침'),
        el('button', { class: 'btn small', title: '이 칠판의 연결을 지우고 QR·번호로 다시 연결해요', onclick: unlink }, '연결 바꾸기')));
    app.append(el('div', { class: 'bd-today' }, list.map(s => el('button', {
        class: `bd-chip${sel && sel.subj === s.subj && sel.cls === s.cls ? ' on' : ''}`,
        onclick: () => choose(s.subj, s.cls) }, `${s.p}교시 ${s.cls}`)),
    !list.length && el('span', { class: 'bd-unit' }, '오늘은 시간표 수업이 없어요. 아래에서 반을 고르세요.')));
    const c = sel && courseOf(snap, sel.subj);
    if (!c || !c.classes.includes(sel.cls)) {
        app.append(el('div', { class: 'bd-card' }, el('p', { class: 'bd-unit' }, '반을 고르세요'),
            el('div', { class: 'bd-today' }, (snap.courses || []).flatMap(x => x.classes.map(k => el('button', { class: 'bd-chip',
                onclick: () => choose(x.subj, k) }, `${k} ${x.title}`))))));
        return;
    }
    const s = nextStep(c, sel.cls);
    const done = (c.done || {})[sel.cls] || {};
    app.append(el('div', { class: 'bd-card' },
        el('div', { class: 'bd-cls' }, sel.cls, el('small', c.title)),
        s ? [el('div', { class: 'bd-step' }, el('span', `다음 ${s.no}차시`), s.title || ''), s.unit && el('div', { class: 'bd-unit' }, s.unit),
            el('div', { class: 'bd-res' }, s.links.length ? s.links.map(l => l.kind === 'file' || !l.url
                ? el('span', { class: 'bd-file', title: '학교 PC 업무 폴더 파일 — 칠판에서는 이름만 보여요' }, '🗂', l.title)
                : el('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, KIND[l.kind] || '🔗', l.title))
                : el('span', { class: 'none' }, '이 차시에 붙인 자료가 없어요')),
            el('div', { class: 'bd-do' }, el('button', { class: 'btn primary big', onclick: () => mark(c, sel.cls, [{ s: s.id, m: 'upto' }], `${s.no}차시 했어요`) }, `✓ ${s.no}차시 했어요`))]
          : el('div', { class: 'bd-step' }, c.steps.length ? '진도를 모두 마쳤어요' : '진도표에 차시가 아직 없어요'),
        msg && el('div', { class: 'bd-do', role: 'status' }, el('span', { class: 'bd-msg' }, msg),
            back && el('button', { class: 'btn', type: 'button', onclick: undo }, '되돌리기')),
        el('details', { class: 'bd-steps', open: true }, el('summary', '차시 전체 보기 (빈 줄을 누르면 그 차시까지 ✓, ✓ 가 있는 줄을 누르면 그 줄만 뺌)'),
            c.steps.map(x => el('button', { class: `bd-row${s && x.id === s.id ? ' next' : ''}`, onclick: () => (done[String(x.id)]
                ? mark(c, sel.cls, [{ s: x.id, m: 'off' }], `${x.no}차시 ✓ 를 뺐어요`) : mark(c, sel.cls, [{ s: x.id, m: 'upto' }], `${x.no}차시까지 ✓`)) },
                el('span', { class: 'n' }, `${x.no}`), el('span', { class: 'ck' }, done[String(x.id)] ? '✓' : ''), x.title)))));
}

function choose(subj, cls) { pick = { subj, cls, at: slotKey(snap) }; shown = ''; say(''); render(); }

function say(text, undoing = null) { msg = text; back = undoing; }

async function mark(c, cls, ops, label, canUndo = true) {
    if (Date.now() < busy || !ops.length) return;
    busy = Date.now() + 20000;
    let fail = '';
    try {
        const t = await board.mark(c.id, cls, ops);
        const now = courseOf(snap, c.subj) || c;                 // 보내는 사이 다시 읽었으면 새 진도표에
        const before = { ...((now.done || {})[cls] || {}) };
        for (const op of ops) { applyMark(now, cls, op.s, op.m, op.d || today()); pending.push({ c: c.id, cls, ...op, t }); }
        if (shown === `${c.subj}|${cls}`) say(`${label} — 업무 데스크에 2분 안에 반영돼요`, canUndo ? { c: now, cls, ops: undoOps(before, now.done[cls]) } : null);
    } catch (e) { say(''); fail = e.message || '보내지 못했어요'; }
    busy = Date.now() + 500;
    render();
    if (fail) alertLine(fail);
}

function undo() { const u = back; if (u) mark(u.c, u.cls, u.ops, '되돌렸어요', false); }

function alertLine(t) { app.prepend(el('p', { class: 'bd-empty', role: 'alert' }, t)); }

async function refresh() {
    try {
        snap = board ? await board.load() : null;
        if (snap) {
            pending = notYet(pending, snap.at);                              // PC 가 이미 반영해 올린 것은 뺌
            for (const m of pending) { const c = (snap.courses || []).find(x => x.id === m.c); if (c) applyMark(c, m.cls, m.s, m.m, m.d || today()); }
        }
        if (board && !snap) { saveLink(store, null); codeScreen('이 칠판 연결이 꺼졌거나 바뀌었어요. 다시 연결해 주세요.'); return; }
    } catch (e) { if (!snap) { app.replaceChildren(el('p', { class: 'bd-empty' }, e.message || '불러오지 못했어요')); return; } }
    render();
}

function unlink() {
    saveLink(store, null);
    location.replace(location.pathname);
}

// QR 그리기(jsdelivr, 지문 확인 — 다른 화면과 같은 qrcode-generator)
let qrLoading;
function loadQr() {
    if (window.qrcode) return Promise.resolve(true);
    qrLoading ||= new Promise(resolve => {
        const sc = document.createElement('script');
        sc.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
        sc.integrity = 'sha384-8FWZA6BGMXhsfO+BLtrJK0We6gg5o1JyO8xQm6peWDEUs17ACA5ziE/NIAkl9z2k';
        sc.crossOrigin = 'anonymous';
        sc.onload = () => resolve(true);
        sc.onerror = () => { qrLoading = null; resolve(false); };
        document.head.append(sc);
    });
    return qrLoading;
}
function qrSrc(text) { const qr = window.qrcode(0, 'M'); qr.addData(text, 'Byte'); qr.make(); return qr.createDataURL(8, 2); }

const SCAN_FRESH = 5 * 60000;    // QR 번호는 5분마다 새로
const SCAN_STOP = 30 * 60000;    // 30분 동안 아무도 안 찍으면 멈춤(누르면 다시)
let scanTimer = null;

function opened(link) {
    clearTimeout(scanTimer);
    saveLink(store, link);
    location.replace(`${location.pathname}#p=${link.p}&k=${link.k}&b=${link.b}`);
    location.reload();
}

// 처음 연결 화면: 휴대폰으로 QR 찍기(텔레그램이 연결된 선생님) · 아래 [번호로 열기](텔레그램이 없을 때)
function codeScreen(note = '') {
    const cloud = { p: fromHash.p || FIREBASE.projectId, k: fromHash.k || FIREBASE.apiKey };
    const out = el('p', { class: 'bd-unit', role: 'status' }, note);
    const scan = el('div', { class: 'bd-scan' }, el('p', { class: 'bd-unit' }, 'QR 을 준비하는 중…'));
    const pad = padPart(cloud, out);
    const more = el('details', { class: 'bd-more' }, el('summary', '번호로 열기 (텔레그램이 없을 때)'), pad);
    const head = el('div', { class: 'bd-step' }, '휴대폰으로 QR 을 찍어 주세요');
    app.replaceChildren(el('div', { class: 'bd-card bd-pair' }, head, scan, out, more));
    startScan(cloud, scan, () => {      // 봇 이름이 없음 = 텔레그램 연결 전 → 번호 넣기만
        head.textContent = '연결 번호를 넣어 주세요';
        scan.replaceChildren(el('p', { class: 'bd-unit' }, '업무 데스크 → 시간표 → [✓ 진도표] → [전자칠판] 에 보이는 6자리 숫자예요. 한 번 넣으면 이 칠판이 기억해요.'));
        more.replaceWith(pad);
    });
}

async function startScan(cloud, box, noQr) {
    clearTimeout(scanTimer);
    let bot = '';
    try { bot = await botName(cloud, { storage: store }); } catch (e) { /* 인터넷이 안 되면 번호로 */ }
    if (!bot || !(await loadQr())) return noQr();
    let code = '', until = 0;
    const started = Date.now();
    const fresh = () => {
        code = newScanCode();
        until = Date.now() + SCAN_FRESH;
        box.replaceChildren(el('img', { class: 'bd-qr', alt: '선생님 휴대폰으로 찍을 QR', src: qrSrc(scanUrl(bot, code)) }),
            el('ol', { class: 'bd-how' }, el('li', '휴대폰 카메라로 QR 을 찍어요'), el('li', '텔레그램이 열리면 [시작]을 눌러요'),
                el('li', '몇 초 뒤 이 칠판이 수업 화면으로 바뀌어요')));
    };
    const tick = async () => {
        if (Date.now() - started > SCAN_STOP) {
            box.replaceChildren(el('button', { class: 'btn primary big', type: 'button', onclick: () => startScan(cloud, box, noQr) }, 'QR 다시 띄우기'));
            return;
        }
        if (Date.now() > until) fresh();
        try { const link = await lookupCode(cloud, code, { storage: store }); if (link) return opened(link); } catch (e) { /* 다음에 다시 */ }
        scanTimer = setTimeout(tick, document.hidden ? 15000 : 3000);
    };
    fresh();
    scanTimer = setTimeout(tick, 3000);
}

// 6자리 번호 넣기: 큰 숫자 판(칠판 터치) + 자판으로도
function padPart(cloud, out) {
    let code = '';
    const box = el('div', { class: 'bd-code', 'aria-live': 'polite' });
    const draw = () => box.replaceChildren(...Array.from({ length: 6 }, (_, i) => el('span', { class: code[i] ? 'on' : '' }, code[i] || '')));
    const go = async () => {
        if (code.length !== 6) return;
        out.textContent = '확인하는 중…';
        try {
            const link = await lookupCode(cloud, code, { storage: store });
            if (!link) { out.textContent = '번호가 틀렸거나 10분이 지났어요. 업무 데스크에서 [새 번호]를 눌러 주세요.'; code = ''; draw(); return; }
            opened(link);
        } catch (e) { out.textContent = e.message || '연결하지 못했어요'; }
    };
    const press = (k) => { if (k === '⌫') code = code.slice(0, -1); else if (code.length < 6) code += k; draw(); if (code.length === 6) go(); };
    draw();
    document.onkeydown = (e) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('⌫'); };
    return el('div', { class: 'bd-padwrap' }, box,
        el('div', { class: 'bd-pad' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map(k => k
            ? el('button', { class: 'btn big', type: 'button', onclick: () => press(k) }, k) : el('span'))));
}

refresh();
if (board) setInterval(refresh, 120000);
// 교시가 바뀌면 2분을 기다리지 않고 바로 그 반으로(다시 읽지 않고 화면만)
let slot = '';
if (board) setInterval(() => {
    if (!snap) return;
    const at = slotKey(snap);
    if (slot && at !== slot && Date.now() > busy) { slot = at; render(); } else if (!slot) slot = at;
}, 5000);
