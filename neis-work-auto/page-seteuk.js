/**
 * page-seteuk.js (MAIN world) — 나이스 '과목별 세부능력 및 특기사항'(his_scrmc50_m00) 화면에 세특 글 넣기.
 *
 * 지키는 것
 * - 어떤 단추도 누르지 않는다([조회]·[저장]·[삭제] 모두 선생님이). 이 파일에는 단추를 누르는 코드가 없다(시험이 지킴).
 * - 읽기 진단(SETEUK_DIAGNOSE)·맞춰 보기(SETEUK_PLAN)는 화면 값을 바꾸지 않는다.
 * - 넣기(SETEUK_FILL)는 맞춰 보기를 다시 한 뒤, 반/번호와 이름이 둘 다 맞고 한도 안인 줄만,
 *   이미 글이 있는 줄은 선생님이 고른 것만 넣고, 넣은 뒤 다시 읽어 견준다.
 * - 바깥 통신 없음. 답은 같은 창(content.js)으로만.
 */
(() => {
  if (window.__neisSeteukBridge) return;
  window.__neisSeteukBridge = true;

  const SOURCE_CONTENT = 'NEIS_AUTO_CONTENT';
  const SOURCE_PAGE = 'NEIS_AUTO_PAGE';
  const APP_ID = 'edu/sw/his/scr/mc/his_scrmc50_m00';
  const GRID_ID = 'grdMain';
  const COL_TEXT = 'genDetaAbtSpablMteCn';
  const COL_NUM = 'classNo';
  const COL_NAME = 'stuFlnm';
  const LEN_COLS = ['genDetaAbtSpablMteCnLength', 'totalLength', 'othSemInputLen01', 'othSemInputLen02', 'comSbjtGenRalLen'];

  const core = () => window.NeisSeteukCore;
  let undoLog = []; // { r, before, after } — 이 탭 메모리에만

  function findApp() {
    const apps = window.cpr?.core?.Platform?.INSTANCE?.getAllRunningAppInstances?.() || [];
    for (let i = apps.length - 1; i >= 0; i--) if (apps[i]?.app?.id === APP_ID) return apps[i];
    return null;
  }

  function getScreen() {
    const app = findApp();
    if (!app) return { error: '나이스 [과목별 세부능력 및 특기사항] 화면이 열려 있지 않아요.' };
    const grd = app.lookup?.(GRID_ID);
    const ds = grd?.dataSet || app.lookup?.('dsGridMain');
    if (!ds || typeof ds.getRowCount !== 'function') return { error: '세특 표(grdMain)를 찾지 못했어요.' };
    return { app, grd, ds };
  }

  function subjectOf(app) {
    const dm = app.lookup?.('dmSearch');
    const get = (k) => { try { return String(dm?.getValue?.(k) ?? ''); } catch (_) { return ''; } };
    let finYn = '';
    try { finYn = String(app.lookup?.('dmCheckTeukDesc')?.getValue?.('finYn') ?? ''); } catch (_) {}
    return { sbjtNm: get('sbjtNm'), sbjtCd: get('sbjtCd'), grd: get('grd'), sem: get('sem'), ayr: get('ayr'), clrm: get('etbClrmCd'), finYn };
  }
  // 지문: 과목뿐 아니라 학년도·학기·학년·강의실까지(학기를 바꿔 같은 학생이 나와도 다른 칸에 넣지 않게)
  const fpKey = (sub) => [sub.ayr, sub.sem, sub.grd, sub.clrm, sub.sbjtCd, sub.sbjtNm].join('|');
  const isClosed = (sub) => sub.finYn.toUpperCase() === 'Y';

  function readRows(ds) {
    const rows = [];
    const n = ds.getRowCount();
    for (let r = 0; r < n; r++) {
      const v = (c) => { try { return ds.getValue(r, c); } catch (_) { return undefined; } };
      const en = String(v('enableYn') ?? '').toUpperCase();
      rows.push({ r, classNo: String(v(COL_NUM) ?? ''), name: String(v(COL_NAME) ?? ''), current: String(v(COL_TEXT) ?? ''), enable: en !== 'N',
        stuId: String(v('stuInvlNo') ?? ''), change: String(v('codeNm') ?? '').trim(), mvin: String(v('mvinYn') ?? '').toUpperCase() === 'Y', taGb: String(v('taGb') ?? '') });
    }
    return rows;
  }

  function rowStateName(ds, r) {
    if (typeof ds.getRowState !== 'function') return null;
    let s;
    try { s = ds.getRowState(r); } catch (_) { return null; }
    const RS = window.cpr?.data?.tabledata?.RowState;
    if (RS) for (const k of Object.keys(RS)) if (RS[k] === s) return k;
    return String(s);
  }

  // 되돌린 줄의 상태도 넣기 전으로(실제 나이스는 조회 직후 'EMPTIED' 로 나옴, 2026-12-28). 함수가 없거나 막히면 그대로 둠
  function restoreRowState(ds, r, before) {
    const now = rowStateName(ds, r);
    const RS = window.cpr?.data?.tabledata?.RowState;
    if (!before || now === before || !RS || RS[before] === undefined || typeof ds.setRowState !== 'function') return;
    try { ds.setRowState(r, RS[before]); } catch (_) {}
  }

  function rowStateTable() {
    const RS = window.cpr?.data?.tabledata?.RowState || {};
    return Object.fromEntries(Object.keys(RS).filter((k) => ['number', 'string'].includes(typeof RS[k])).map((k) => [k, RS[k]]));
  }

  function lengthsOf(ds, r) {
    const o = {};
    for (const c of LEN_COLS) { try { const v = ds.getValue(r, c); if (v !== undefined && v !== null && v !== '') o[c] = String(v); } catch (_) {} }
    return o;
  }

  function fnNames(obj, re) {
    const out = new Set();
    let p = obj;
    for (let d = 0; p && d < 4; d++, p = Object.getPrototypeOf(p)) {
      for (const k of Object.getOwnPropertyNames(p)) { try { if (re.test(k) && typeof obj[k] === 'function') out.add(k); } catch (_) {} }
    }
    return [...out].sort();
  }

  // 쓰기 직전 모양 확인(검토 고칠 것 25): 확인된 모양(실제 [화면 분석] 2026-12-09)과 다르면 읽기 전용으로
  const NEED_COLS = [COL_NUM, COL_NAME, COL_TEXT, 'stuInvlNo', 'enableYn'];
  function shapeCheck(sc, rows) {
    const diffs = [];
    let cols = null;
    try { cols = typeof sc.ds.getColumnNames === 'function' ? sc.ds.getColumnNames() : null; } catch (_) {}
    if (cols) { const miss = NEED_COLS.filter((c) => !cols.includes(c)); if (miss.length) diffs.push(`없는 열 ${miss.length}개(${miss.join(', ')})`); }
    if (!sc.grd) diffs.push('그리드(grdMain) 없음');
    else if (sc.grd.dataSet && sc.grd.dataSet !== sc.ds) diffs.push('그리드가 다른 표에 묶임');
    let gridRows = null;
    try { gridRows = typeof sc.grd?.getRowCount === 'function' ? sc.grd.getRowCount() : null; } catch (_) {}
    if (gridRows !== null && gridRows !== rows.length) diffs.push(`그리드 줄 ${gridRows} ≠ 표 줄 ${rows.length}`);
    const seen = new Map();
    rows.forEach((g) => { if (g.stuId) seen.set(g.stuId, (seen.get(g.stuId) || 0) + 1); });
    const dupIds = [...seen.values()].filter((n) => n > 1).length;
    if (dupIds) diffs.push(`학생개인번호가 겹치는 학생 ${dupIds}명`);
    return diffs;
  }

  // [저장]이 무엇을 보내는지(검토 고칠 것 28): 서버 요청(submission)이 어떤 표를, 모든 줄인지 바뀐 줄만인지. 읽기만.
  // 실제 나이스 앱에는 getAllSubmissions 가 없어(2026-12-28) [화면 분석]에서 본 요청 이름으로 하나씩 찾음.
  // eXBuilder6 함수 이름을 모르니 있는 것만 찾아 이름·숫자로 돌려줌(주소·값은 안 담음)
  const SAVE_SUBS = ['subSave1', 'subSave2', 'subSaveOmGrd', 'subExcelUpload'];
  function saveInfo(app) {
    const out = { appFunctions: fnNames(app, /submission|submit/i), submissions: [] };
    let subs = [];
    try { if (typeof app.getAllSubmissions === 'function') subs = app.getAllSubmissions() || []; } catch (_) {}
    if (!subs.length) subs = SAVE_SUBS.map((id) => { try { return app.lookup?.(id); } catch (_) { return null; } }).filter(Boolean);
    for (const sm of subs.slice(0, 20)) {
      const o = { id: String(sm?.id ?? ''), functions: fnNames(sm || {}, /request|data|payload|send/i), requests: [] };
      let n = 0;
      try { n = typeof sm.getRequestDataCount === 'function' ? sm.getRequestDataCount() : 0; } catch (_) {}
      for (let i = 0; i < Math.min(n, 10); i++) {
        try { const rd = sm.getRequestData(i); o.requests.push({ data: String(rd?.data?.id ?? rd?.alias ?? ''), payload: String(rd?.payloadType ?? '') }); } catch (_) {}
      }
      out.submissions.push(o);
    }
    return out;
  }

  // 읽기 진단: 이름·글은 돌려주지 않고 숫자와 구조만(선생님이 복사해 Claude 에게 보내도 됨)
  function handleDiagnose() {
    const hasCpr = typeof window.cpr !== 'undefined';
    const sc = getScreen();
    if (sc.error) return { ok: false, hasCpr, error: sc.error };
    const { app, grd, ds } = sc;
    const C = core();
    const rows = readRows(ds);
    const states = {};
    rows.forEach((g) => { const s = rowStateName(ds, g.r) ?? '알 수 없음'; states[s] = (states[s] || 0) + 1; });
    const samples = rows.filter((g) => g.current.trim()).slice(0, 5).map((g) => ({
      ours: C.neisBytes(g.current), utf8NoNewline: C.bytesUtf8Plain(g.current), twoPerHangul: C.bytesTwoPerHangul(g.current),
      newlines: (g.current.match(/\n/g) || []).length, screen: lengthsOf(ds, g.r)
    }));
    const firstEmpty = rows.find((g) => !g.current.trim());
    const txa = ['txa1', 'txa2', 'txa3', 'txa4'].map((id) => {
      const c = app.lookup?.(id);
      return c ? { id, type: c.type || '', enabled: c.enabled !== false, readOnly: Boolean(c.readOnly) } : { id, missing: true };
    });
    let cols = [];
    try { cols = typeof ds.getColumnNames === 'function' ? ds.getColumnNames() : []; } catch (_) {}
    const perStu = {};
    rows.forEach((g) => { if (g.stuId) perStu[g.stuId] = (perStu[g.stuId] || 0) + 1; });
    const taGbKinds = {};
    rows.forEach((g) => { taGbKinds[g.taGb || '(빈칸)'] = (taGbKinds[g.taGb || '(빈칸)'] || 0) + 1; });
    const nl = { crlf: 0, lfOnly: 0 };
    rows.forEach((g) => { nl.crlf += (g.current.match(/\r\n/g) || []).length; nl.lfOnly += (g.current.match(/(^|[^\r])\n/g) || []).length; });
    return {
      ok: true,
      subject: subjectOf(app),
      rowCount: rows.length,
      enabledRows: rows.filter((g) => g.enable).length,
      filledRows: rows.filter((g) => g.current.trim()).length,
      hasColumns: Object.fromEntries([COL_NUM, COL_NAME, COL_TEXT, 'enableYn', ...LEN_COLS].map((c) => [c, cols.length ? cols.includes(c) : null])),
      classNoShape: rows.slice(0, 3).map((g) => g.classNo.replace(/\d/g, '9')),
      rowStates: states,
      rowStateTable: rowStateTable(),
      byteSamples: samples,
      emptyRowLengths: firstEmpty ? lengthsOf(ds, firstEmpty.r) : null,
      dsFunctions: fnNames(ds, /(row|state|modif|update|revert|commit|value|change)/i),
      grdFunctions: fnNames(grd || {}, /(select|focus|redraw|check|edit|row)/i),
      editors: txa,
      studentsWithManyRows: Object.values(perStu).filter((n) => n > 1).length,
      taGbKinds: Object.keys(taGbKinds).length > 8 ? { 종류: Object.keys(taGbKinds).length } : taGbKinds,
      newlineKinds: nl,
      changedRows: rows.filter((g) => g.change || g.mvin).length,
      closed: isClosed(subjectOf(app)),
      shapeDiffs: shapeCheck(sc, rows),
      saveInfo: saveInfo(app)
    };
  }

  function handlePlan({ inputs = [], byteLimit = 1500 } = {}) {
    const sc = getScreen();
    if (sc.error) return { ok: false, error: sc.error };
    const C = core();
    const rows = readRows(sc.ds);
    if (!rows.length) return { ok: false, error: '표에 학생이 없어요. 나이스에서 먼저 [조회]를 눌러 주세요.' };
    const subject = subjectOf(sc.app);
    if (isClosed(subject)) return { ok: false, error: '이 과목 세특은 나이스에서 마감됐어요(finYn). 넣지 않아요.' };
    const shapeDiffs = shapeCheck(sc, rows);
    return {
      ok: true,
      subject,
      rowCount: rows.length,
      shapeDiffs,
      fingerprint: C.fingerprint(rows, fpKey(subject)),
      plan: C.planSeteuk(rows, inputs, { byteLimit })
    };
  }

  function handleFill({ inputs = [], byteLimit = 1500, overwrite = [], fingerprint = '', onlyOne = false } = {}) {
    const sc = getScreen();
    if (sc.error) return { ok: false, error: sc.error };
    const { ds, grd, app } = sc;
    if (typeof ds.setValue !== 'function') return { ok: false, error: '이 나이스 화면은 값 바꾸기(setValue)를 쓸 수 없어요.' };
    const C = core();
    const rows = readRows(ds);
    const subject = subjectOf(app);
    if (isClosed(subject)) return { ok: false, error: '이 과목 세특은 나이스에서 마감됐어요. 넣지 않아요.' };
    if (fingerprint !== C.fingerprint(rows, fpKey(subject))) {
      return { ok: false, error: '확인한 뒤 나이스 화면(과목·학생)이 바뀌었어요. [맞춰 보기]를 다시 눌러 주세요.' };
    }
    const diffs = shapeCheck(sc, rows);
    if (diffs.length) return { ok: false, shapeDiffs: diffs, error: `나이스 화면 모양이 확인된 것과 달라 넣지 않아요(읽기만): ${diffs.join(' · ')}` };
    const allow = new Set(overwrite);
    let plan = C.planSeteuk(rows, inputs, { byteLimit }).filter((p) => p.status === 'ok' || (p.status === 'exists' && allow.has(p.idx)));
    if (onlyOne) plan = plan.slice(0, 1);
    const results = [];
    undoLog = [];
    // 줄바꿈은 화면에 이미 있는 글과 같은 모양으로(나이스는 줄바꿈을 2바이트로 셈 → \r\n 으로 보임). 기존 글에 없으면 \n
    const crlf = rows.some((g) => g.current.includes('\r\n'));
    for (const p of plan) {
      let text = String(inputs[p.idx].text).replace(/\r\n?/g, '\n').trim();
      if (crlf) text = text.replace(/\n/g, '\r\n');
      const before = String(ds.getValue(p.r, COL_TEXT) ?? '');
      const stateBefore = rowStateName(ds, p.r);
      let err = '';
      try { ds.setValue(p.r, COL_TEXT, text); } catch (e) { err = e?.message || String(e); }
      const after = String(ds.getValue(p.r, COL_TEXT) ?? '');
      const verified = !err && after === text;
      if (after !== before) undoLog.push({ r: p.r, before, after, stateBefore });
      const rowState = rowStateName(ds, p.r);
      // 줄 상태를 읽을 수 있는데 '바뀐 줄'이 아니면 [저장]에 안 실릴 수 있음 → 확인 필요
      const stateWarn = verified && after !== before && rowState !== null && !['UPDATED', 'INSERTED'].includes(rowState);
      results.push({ idx: p.idx, line: p.line, name: p.name, classNo: p.classNo, stuId: rows[p.r]?.stuId || '', before, verified, error: err, rowState, stateWarn, screenLen: lengthsOf(ds, p.r) });
    }
    try { grd?.redraw?.(); } catch (_) {}
    return { ok: true, filled: results.filter((x) => x.verified).length, results, canUndo: undoLog.length > 0 };
  }

  function handleUndo() {
    const sc = getScreen();
    if (sc.error) return { ok: false, error: sc.error };
    const { ds, grd } = sc;
    let restored = 0;
    const skipped = [];
    for (const u of undoLog.slice().reverse()) {
      const now = String(ds.getValue(u.r, COL_TEXT) ?? '');
      if (now !== u.after) { skipped.push(u.r); continue; } // 그사이 선생님이 고친 줄은 건드리지 않음
      try {
        // 나이스가 줄 되돌리기(revertRow)를 주면 그걸로 — 줄 상태도 '안 바뀜'으로 돌아감. 없으면 옛 글을 다시 넣음
        if (typeof ds.revertRow === 'function' && u.stateBefore === 'UNCHANGED') ds.revertRow(u.r); else ds.setValue(u.r, COL_TEXT, u.before);
        if (String(ds.getValue(u.r, COL_TEXT) ?? '') !== u.before) ds.setValue(u.r, COL_TEXT, u.before);
        restoreRowState(ds, u.r, u.stateBefore);
        restored++;
      } catch (_) { skipped.push(u.r); }
    }
    undoLog = [];
    try { grd?.redraw?.(); } catch (_) {}
    return { ok: true, restored, skipped: skipped.length };
  }

  const HANDLERS = { SETEUK_DIAGNOSE: handleDiagnose, SETEUK_PLAN: handlePlan, SETEUK_FILL: handleFill, SETEUK_UNDO: handleUndo };

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.source !== SOURCE_CONTENT || !data.requestId || !HANDLERS[data.action]) return;
    let result;
    try {
      result = core() ? HANDLERS[data.action](data.payload || {}) : { ok: false, error: 'seteuk-core.js 를 불러오지 못했어요. 나이스 탭을 새로고침해 주세요.' };
    } catch (err) {
      result = { ok: false, error: err?.message || String(err) };
    }
    window.postMessage({ source: SOURCE_PAGE, requestId: data.requestId, payload: result }, window.location.origin);
  });
})();
