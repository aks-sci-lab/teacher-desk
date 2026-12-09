/**
 * page-inspect-generic.js (MAIN world) — 나이스가 아닌 화면(에듀파인 klef.use.go.kr 등)의 구조를 읽는 일반 분석기.
 * 읽기만: 어떤 단추도 누르지 않고 값을 바꾸지 않는다. 입력 칸의 값·표 칸 내용은 담지 않고 이름·종류·머리글·줄 수만.
 * 찾는 틀: 넥사크로(window.nexacro — 에듀파인 klef 은 넥사크로 N, 2026-12-09 로그인 화면에서 확인), eXBuilder6(window.cpr), WebSquare, 그 밖은 HTML.
 * 답은 같은 창(content.js)으로만.
 */
(() => {
  if (window.__neisGenericInspect) return;
  window.__neisGenericInspect = true;

  const SOURCE_CONTENT = 'NEIS_AUTO_CONTENT';
  const SOURCE_PAGE = 'NEIS_AUTO_PAGE';
  const MAX = { comps: 1500, depth: 8, frames: 3, tables: 30, inputs: 200, buttons: 120 };

  // 개인정보 가림: 사람 이름처럼 보이는 것(○○○님·선생님·(아이디)), 긴 숫자, 이메일·전화
  function mask(t, on) {
    // 넥사크로 글은 <b v='true'>…</b> 같은 꾸밈 글을 품고 있어 먼저 벗김(에듀파인 위쪽 '○○○님' 칸이 이 모양)
    let s = String(t ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!on) return s;
    return s.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '(이메일)')
      .replace(/\d{2,4}-\d{3,4}-\d{4}/g, '(전화)')
      .replace(/\d{5,}/g, (m) => '9'.repeat(m.length))
      .replace(/[가-힣]{2,4}(?=\s*(님|선생님|교사|주무관))/g, '○○○');
  }

  const NAME_ID_RE = /(user|usr|emp|stu|psn).*nm|flnm|^sta.*Nm$/i; // 이름을 담는 칸으로 보이는 컨트롤 ID

  const typeName = (o) => {
    try { if (o?._type_name) return String(o._type_name); } catch (_) {}
    const m = /\[object (\w+)\]/.exec(Object.prototype.toString.call(o)) || /\[object (\w+)\]/.exec(String(o));
    return m ? m[1] : typeof o;
  };
  const listOf = (col) => { // 넥사크로 묶음(Collection): length + [i]
    const out = [];
    try { const n = Math.min(col?.length || 0, MAX.comps); for (let i = 0; i < n; i++) out.push(col[i]); } catch (_) {}
    return out;
  };
  const tryv = (f, d = undefined) => { try { return f(); } catch (_) { return d; } };

  // ── 넥사크로 ──
  function nxDataset(ds) {
    const cols = [];
    const n = tryv(() => ds.getColCount(), 0) || 0;
    for (let i = 0; i < Math.min(n, 300); i++) cols.push(tryv(() => ds.getColID(i), ''));
    return { id: String(tryv(() => ds.name || ds.id, '')), columns: cols, rowCount: tryv(() => ds.getRowCount(), null) };
  }
  function nxGrid(g, pii) {
    const heads = [];
    const n = tryv(() => g.getCellCount('head'), 0) || 0;
    for (let i = 0; i < Math.min(n, 80); i++) heads.push(mask(tryv(() => g.getCellProperty('head', i, 'text'), ''), pii));
    const binds = [];
    const b = tryv(() => g.getCellCount('body'), 0) || 0;
    for (let i = 0; i < Math.min(b, 80); i++) binds.push(String(tryv(() => g.getCellProperty('body', i, 'text'), '') || '').replace(/^bind:/, ''));
    return { binddataset: String(tryv(() => g.binddataset, '') || ''), headers: heads, bodyBinds: binds };
  }
  function nxForm(form, pii, depth, out) {
    if (!form || depth > MAX.depth) return null;
    const f = { id: String(tryv(() => form.name || form.id, '')), url: String(tryv(() => form._url || form.url || '', '')).split('?')[0], components: [], datasets: [], children: [] };
    for (const o of listOf(tryv(() => form.objects))) if (/Dataset/i.test(typeName(o))) f.datasets.push(nxDataset(o));
    for (const c of listOf(tryv(() => form.components))) {
      if (out.count++ > MAX.comps) break;
      const t = typeName(c);
      const item = { id: String(tryv(() => c.name || c.id, '')), type: t, visible: tryv(() => c.visible !== false, null), enable: tryv(() => c.enable !== false, null) };
      if (/Button|Static|Tab|Div|Radio|CheckBox/i.test(t)) item.text = pii && NAME_ID_RE.test(item.id) ? '(이름 칸)' : mask(tryv(() => c.text, ''), pii);
      if (/Edit|Combo|Calendar|TextArea|Spin|Mask/i.test(t)) { item.readonly = tryv(() => Boolean(c.readonly), null); item.bind = String(tryv(() => c.binddataset || '', '') || ''); }
      if (/Combo/i.test(t)) item.innerdataset = String(tryv(() => c.innerdataset?.name || c.innerdataset || '', '') || '');
      if (/Grid/i.test(t)) Object.assign(item, nxGrid(c, pii));
      f.components.push(item);
      if (/Div|Tabpage|PopupDiv/i.test(t) && c.form) f.children.push(nxForm(c.form, pii, depth + 1, out));
      if (/^Tab$/i.test(t)) for (const p of listOf(tryv(() => c.tabpages))) if (p?.form) f.children.push(nxForm(p.form, pii, depth + 1, out));
    }
    return f;
  }
  function nxFrame(fr, pii, depth, out) {
    if (!fr || depth > MAX.depth) return null;
    const o = { id: String(tryv(() => fr.name || fr.id, '')), type: typeName(fr), formUrl: String(tryv(() => fr.form?._url || '', '') || '').split('?')[0], form: fr.form ? nxForm(fr.form, pii, depth, out) : null, frames: [] };
    // 실제 에듀파인(2026-12-09 확인): MainFrame.frame → VFrameSet.frames → ChildFrame.form, 업무 화면은 WorkFrame(FrameSet) 아래
    const kids = [];
    const one = tryv(() => fr.frame);
    if (one) kids.push(one);
    kids.push(...listOf(tryv(() => fr.frames)));
    for (const c of kids) o.frames.push(nxFrame(c, pii, depth + 1, out));
    return o;
  }
  function inspectNexacro(win, pii) {
    const nx = win.nexacro;
    if (!nx) return null;
    const app = tryv(() => nx.getApplication?.()) || tryv(() => win.application) || null;
    const out = { count: 0 };
    return {
      version: String(tryv(() => nx._version || nx.version || '', '') || ''),
      hasApplication: Boolean(app),
      mainframe: app ? nxFrame(tryv(() => app.mainframe), pii, 0, out) : null,
      // 떠 있는 창(공지 팝업·업무 팝업): nexacro.getPopupFrames()(2026-12-09 에듀파인에서 확인)
      popups: listOf(tryv(() => nx.getPopupFrames?.())).slice(0, 10).map((p) => nxFrame(p, pii, 0, out)),
      truncated: out.count > MAX.comps
    };
  }

  // ── 보통 HTML (값은 빼고 이름·머리글·줄 수만) ──
  function inspectDom(doc, pii) {
    const vis = (e) => Boolean(e.offsetParent || e.getClientRects?.().length);
    const inputs = [...doc.querySelectorAll('input, select, textarea')].slice(0, MAX.inputs).map((e) => ({
      tag: e.tagName.toLowerCase(), type: e.type || '', id: e.id || '', name: e.name || '', visible: vis(e), disabled: Boolean(e.disabled)
    }));
    const buttons = [...doc.querySelectorAll('button, input[type=button], input[type=submit], a[onclick], img[onclick], [role=button]')]
      .slice(0, MAX.buttons).map((e) => ({ tag: e.tagName.toLowerCase(), id: e.id || '', text: mask(e.innerText || e.value || e.alt || e.title || '', pii),
        onclick: String(e.getAttribute('onclick') || '').replace(/\(.*$/s, '').slice(0, 40), visible: vis(e) }));
    const tables = [...doc.querySelectorAll('table')].slice(0, MAX.tables).map((t) => ({
      id: t.id || '', className: String(t.className || '').slice(0, 40),
      headers: [...t.querySelectorAll('thead th, tr:first-child th')].slice(0, 40).map((h) => mask(h.innerText, pii)),
      rows: t.querySelectorAll('tbody tr').length
    }));
    return { title: mask(doc.title, pii), inputs, buttons, tables };
  }

  function inspectWindow(win, pii, depth) {
    const res = { url: tryv(() => win.location.origin + win.location.pathname, '(다른 주소라 못 읽음)'), frameworks: {} };
    const fw = res.frameworks;
    fw.nexacro = Boolean(tryv(() => win.nexacro));
    fw.exbuilder6 = Boolean(tryv(() => win.cpr));
    fw.websquare = Boolean(tryv(() => win.WebSquare));
    fw.jquery = String(tryv(() => win.jQuery?.fn?.jquery || '', '') || '');
    if (fw.nexacro) res.nexacro = tryv(() => inspectNexacro(win, pii), { error: '넥사크로 읽기 실패' });
    res.dom = tryv(() => inspectDom(win.document, pii), { error: '화면 글 구조 읽기 실패' });
    res.iframes = [];
    const frames = tryv(() => [...win.document.querySelectorAll('iframe, frame')], []);
    for (const f of frames.slice(0, 20)) {
      const src = String(f.getAttribute('src') || '');
      const item = { id: f.id || '', name: f.name || '', src: src.split('?')[0].slice(0, 120), visible: Boolean(f.offsetParent) };
      const inner = tryv(() => (f.contentWindow?.document ? f.contentWindow : null), null);
      item.sameOrigin = Boolean(inner);
      if (inner && depth < MAX.frames) item.inside = inspectWindow(inner, pii, depth + 1);
      res.iframes.push(item);
    }
    return res;
  }

  // ── 새 요청 세기 (에듀파인 품의 E0, 2026-12-09): 선생님이 [요청 세기 시작] → [행추가] 같은 단추를 직접 누름 → [현재 화면 분석]
  // 하면 그사이 이 화면이 서버로 보낸 요청 수가 같이 나옴('0개'면 빈 줄만 만드는 단추). F12 를 열지 않아도 됨.
  // 세기만 함: 요청 내용·주소 뒤 물음표 부분·답은 담지 않고 방식(GET·POST)과 주소 끝 두 칸만. 요청을 막거나 바꾸지 않음.
  // [요청 세기 시작] — 이 칸만 XMLHttpRequest·fetch·sendBeacon 이름을 씀(세기만, 새 요청을 만들지 않음: tests/neis-work-auto.test.cjs)
  const reqs = { on: false, since: '', n: 0, list: [] };
  const reqPath = (u) => tryv(() => new URL(String(u), window.location.href).pathname.split('/').filter(Boolean).slice(-2).join('/'), '') || '';
  function noteReq(method, url) {
    if (!reqs.on) return;
    reqs.n++;
    if (reqs.list.length < 30) reqs.list.push({ method: String(method || 'GET').toUpperCase().slice(0, 8), path: reqPath(url).slice(0, 80) });
  }
  let wrapped = false;
  function wrapRequests() {
    if (wrapped) return;
    wrapped = true;
    const X = window.XMLHttpRequest;
    if (X?.prototype) {
      const open = X.prototype.open, send = X.prototype.send;
      X.prototype.open = function (m, u, ...rest) { this.__nxReqInfo = [m, u]; return open.call(this, m, u, ...rest); };
      X.prototype.send = function (...args) { const i = this.__nxReqInfo || []; noteReq(i[0], i[1]); return send.apply(this, args); };
    }
    if (typeof window.fetch === 'function') {
      const f = window.fetch;
      window.fetch = function (input, init) { noteReq(init?.method || input?.method || 'GET', input?.url || input); return f.apply(this, arguments); };
    }
    const nav = window.navigator;
    if (nav && typeof nav.sendBeacon === 'function') {
      const sb = nav.sendBeacon.bind(nav);
      nav.sendBeacon = (u, d) => { noteReq('BEACON', u); return sb(u, d); };
    }
  }
  function handleReqCount({ start = true } = {}) {
    if (start) { wrapRequests(); Object.assign(reqs, { on: true, since: new Date().toISOString(), n: 0, list: [] }); }
    else reqs.on = false;
    return { ok: true, counting: reqs.on, since: reqs.since };
  }
  const reqSummary = () => (reqs.since ? { counting: reqs.on, since: reqs.since, count: reqs.n, list: reqs.list.slice() } : null);
  // [요청 세기 끝]

  function handleInspectGeneric({ maskPii = true } = {}) {
    return { ok: true, generic: true, analyzedAt: new Date().toISOString(), page: inspectWindow(window, maskPii !== false, 0), requests: reqSummary() };
  }

  // 자동 기록용 '지금 열린 화면' 목록(가벼움): 나이스 = 돌고 있는 앱 ID, 에듀파인 = 업무·떠 있는 창의 폼 파일 이름
  function handleSignature() {
    const keys = [];
    const apps = tryv(() => window.cpr.core.Platform.INSTANCE.getAllRunningAppInstances(), []) || [];
    for (const a of apps) { const id = tryv(() => a.app.id, ''); if (id) keys.push(String(id)); }
    const nx = window.nexacro;
    if (nx) {
      const app = tryv(() => nx.getApplication());
      const formKey = (fr) => String(tryv(() => fr.form?._url || '', '') || '').split('?')[0].split('/').pop().replace(/\.xfdl\.js$/, '');
      // 열린 업무 화면 목록: 에듀파인은 app.gdsOpenMenu(winId·menuId·title, 2026-12-09 확인)에 적어 둠. 없으면 업무 틀 이름
      const om = tryv(() => app.gdsOpenMenu);
      const n = tryv(() => om.getRowCount(), 0) || 0;
      for (let r = 0; r < n; r++) {
        const mid = tryv(() => om.getColumn(r, 'menuId'), '');
        const title = String(tryv(() => om.getColumn(r, 'title'), '') || '').replace(/[^0-9A-Za-z가-힣()]+/g, '').slice(0, 30);
        if (mid) keys.push(`${mid}_${title}`);
      }
      if (!n) for (const fr of listOf(tryv(() => app.gv_workFrame?.frames))) keys.push(`${tryv(() => fr.name, '')}_${formKey(fr)}`);
      for (const p of listOf(tryv(() => nx.getPopupFrames()))) keys.push(`popup:${formKey(p)}`);
    }
    return { ok: true, keys: keys.filter(Boolean), cpr: apps.length > 0, nexacro: Boolean(nx) };
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.source !== SOURCE_CONTENT || !data.requestId || !['INSPECT_GENERIC', 'SCREEN_SIGNATURE', 'REQ_COUNT'].includes(data.action)) return;
    let result;
    try {
      result = data.action === 'SCREEN_SIGNATURE' ? handleSignature() : data.action === 'REQ_COUNT' ? handleReqCount(data.payload || {}) : handleInspectGeneric(data.payload || {});
    } catch (err) { result = { ok: false, error: err?.message || String(err) }; }
    window.postMessage({ source: SOURCE_PAGE, requestId: data.requestId, payload: result }, window.location.origin);
  });
})();
