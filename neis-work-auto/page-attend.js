/**
 * page-attend.js (MAIN world) — 나이스 교과용 '교과교시별 출결 등록'(his_srgaa04_m01) 화면 읽기(진단·견주기).
 *
 * 왜: 출석상태 칸(chulScCd)에 무엇을 넣어야 하는지(코드와 글자)를 화면 기록만으로는 알 수 없다. 짐작해 넣지 않으려고,
 *     선생님이 평소처럼 [조회]한 화면에 이미 적혀 있는 '코드 → 글자' 짝만 읽어 모은다.
 * 지키는 것
 * - 읽기만: 단추를 누르지 않고 값을 바꾸지 않는다(시험이 지킴).
 * - 진단(ATTEND_DIAGNOSE, 데스크에 남음)은 학생 이름·번호를 돌려주지 않는다. 견주기(ATTEND_ROWS)는 팝업에 보이려고만 반·번호·이름을 준다.
 * - 비고·일출결 사유 글은 어느 쪽도 돌려주지 않는다. 사유는 '몇 줄에 적혀 있는지' 숫자만.
 * - 바깥 통신 없음. 답은 같은 창(content.js)으로만.
 */
(() => {
  if (window.__neisAttendBridge) return;
  window.__neisAttendBridge = true;

  const SOURCE_CONTENT = 'NEIS_AUTO_CONTENT';
  const SOURCE_PAGE = 'NEIS_AUTO_PAGE';
  const APP_ID = 'edu/sw/his/srg/aa/his_srgaa04_m01';
  const GRID_ID = 'grd1';
  const COL_CODE = 'chulScCd';   // 출석상태(입력칸)
  const COL_TEXT = 'atteScNm';   // 그 옆에 보이는 글자
  const NEED_COLS = ['grd', 'clsNm', 'clsNo', 'stuFlnm', 'chulScCd', 'atteScNm', 'atteScCd', 'bfrChulScCd', 'atteDdlnYn', 'atteRmkCn', 'dayAtteRmkCn', 'stuInvlNo'];
  const SAVE_SUB = 'SubSavePirAtteRlt';
  const WORD_RE = /결석|지각|조퇴|결과|출석|인정|질병/;
  // 코드 목록으로 볼 수 있는 표: 이름이 출결 쪽이고 사람 칸이 없는 것만
  const CODE_DS_RE = /atte|chul|ScCd|code/i;
  const PERSON_COL_RE = /stu|flnm|user|tcr|brdt|invl/i;

  const tryv = (f, d) => { try { const v = f(); return v === undefined ? d : v; } catch (_) { return d; } };
  const str = (v) => String(v ?? '').trim();

  function findApp() {
    const apps = window.cpr?.core?.Platform?.INSTANCE?.getAllRunningAppInstances?.() || [];
    for (let i = apps.length - 1; i >= 0; i--) if (apps[i]?.app?.id === APP_ID) return apps[i];
    return null;
  }

  // 화면 글·코드 목록에 학생 이름이나 긴 숫자가 섞였으면 통째로 버림
  function safeText(text, names) {
    const t = str(text).replace(/\s+/g, ' ');
    if (!t || t.length > 120 || /\d{5,}/.test(t)) return '';
    return names.some((n) => n.length > 1 && t.includes(n)) ? '' : t;
  }

  function count(rows, key) {
    const out = {};
    for (const r of rows) out[r[key] || '(빈칸)'] = (out[r[key] || '(빈칸)'] || 0) + 1;
    return out;
  }

  // 화면에 적힌 안내 글('1:결석 2:지각' 같은 것)과 코드 목록 표
  function findLegends(app, names) {
    const ctrls = tryv(() => app.getContainer().getAllRecursiveChildren(), []) || [];
    const texts = [];
    for (const c of ctrls) {
      if (!['output', 'text', 'label'].includes(c?.type)) continue;
      const t = safeText(tryv(() => c.text || c.value, ''), names);
      if (t && WORD_RE.test(t) && !texts.includes(t)) texts.push(t);
    }
    const lists = [];
    for (const ds of tryv(() => app.getAllDataControls(), []) || []) {
      const cols = tryv(() => ds.getColumnNames(), []) || [];
      const n = tryv(() => ds.getRowCount(), 0) || 0;
      if (!n || n > 60 || !CODE_DS_RE.test(str(ds.id)) || cols.some((c) => PERSON_COL_RE.test(c))) continue;
      const rows = [];
      for (let r = 0; r < n; r++) rows.push(Object.fromEntries(cols.slice(0, 6).map((c) => [c, safeText(tryv(() => ds.getValue(r, c), ''), names)])));
      if (rows.some((x) => Object.values(x).some((v) => WORD_RE.test(v)))) lists.push({ id: str(ds.id), rows });
    }
    return { texts: texts.slice(0, 20), lists: lists.slice(0, 5) };
  }

  function fnNames(obj, re) {
    const out = new Set();
    for (let p = obj, d = 0; p && d < 4; d++, p = Object.getPrototypeOf(p)) {
      for (const k of Object.getOwnPropertyNames(p)) if (tryv(() => re.test(k) && typeof obj[k] === 'function', false)) out.add(k);
    }
    return [...out].sort();
  }

  // 열린 표의 줄들. 못 읽으면 { error }
  function readRows() {
    const app = findApp();
    if (!app) return { ok: false, error: '나이스 교과용 [교과교시별 출결] 화면이 열려 있지 않아요.' };
    const grd = app.lookup?.(GRID_ID);
    const ds = grd?.dataSet || app.lookup?.('dsListCurrHrAtteStu');
    if (!ds || typeof ds.getRowCount !== 'function') return { ok: false, error: '출결 표(grd1)를 찾지 못했어요.' };
    const n = tryv(() => ds.getRowCount(), 0);
    if (!n) return { ok: false, error: '표에 학생이 없어요. 나이스에서 먼저 [조회]를 눌러 주세요.' };
    const rows = [];
    for (let r = 0; r < n; r++) rows.push(Object.fromEntries(NEED_COLS.map((c) => [c, str(tryv(() => ds.getValue(r, c), ''))])));
    return { ok: true, app, ds, n, rows };
  }

  // 출석부와 견줄 줄: 날짜·교시는 화면 찾기 칸 값. 왼쪽 표(내 수업 교시)의 마감 글자도 그대로
  function handleRows() {
    const g = readRows();
    if (!g.ok) return g;
    const dm = g.app.lookup?.('dmSearch');
    const list = g.app.lookup?.('dsListChrgeTcrPir');
    const periods = [];
    for (let r = 0; r < Math.min(tryv(() => list.getRowCount(), 0) || 0, 20); r++) {
      const at = (c) => str(tryv(() => list.getValue(r, c), ''));
      periods.push({ pir: at('pir'), subject: at('etbSbjtNm'), closed: at('atteDdlnNm') });
    }
    return {
      ok: true, date: str(tryv(() => dm.getValue('atteYmd'), '')), period: str(tryv(() => dm.getValue('pir'), '')), periods,
      rows: g.rows.map((x) => ({ grade: x.grd, cls: x.clsNm, no: x.clsNo, name: x.stuFlnm, code: x[COL_CODE], text: x[COL_TEXT] }))
    };
  }

  function handleDiagnose() {
    const g = readRows();
    if (!g.ok) return g;
    const { app, ds, n, rows } = g;
    const names = [...new Set(rows.map((x) => x.stuFlnm).filter(Boolean))];
    const cols = tryv(() => ds.getColumnNames(), null);
    const legends = findLegends(app, names);
    const pairs = {};
    for (const x of rows) {
      if (!x[COL_CODE] && !x[COL_TEXT]) continue;
      const code = safeText(x[COL_CODE], names), text = safeText(x[COL_TEXT], names);
      const k = `${code}|${text}|${safeText(x.atteScCd, names)}`;
      pairs[k] ||= { code, text, atteScCd: safeText(x.atteScCd, names), rows: 0 };
      pairs[k].rows++;
    }
    const sub = app.lookup?.(SAVE_SUB);
    const sends = [];
    for (let i = 0; i < Math.min(tryv(() => sub.getRequestDataCount(), 0) || 0, 10); i++) {
      const d = tryv(() => sub.getRequestData(i), null);
      if (d) sends.push({ data: str(d.data?.id ?? d.alias), payload: str(d.payloadType) });
    }
    return {
      ok: true,
      rowCount: n,
      pairs: Object.values(pairs),
      legends,
      closed: count(rows, 'atteDdlnYn'),
      remarkRows: rows.filter((x) => x.atteRmkCn).length,
      dayReasonRows: rows.filter((x) => x.dayAtteRmkCn).length,
      // 하루 출결 사유가 있는 줄에 출석상태도 이미 있는지(담임 출결이 이 화면에 저절로 오는지 보려고)
      dayReasonWithCode: rows.filter((x) => x.dayAtteRmkCn && x[COL_CODE]).length,
      missingCols: cols ? NEED_COLS.filter((c) => !cols.includes(c)) : null,
      dsFunctions: fnNames(ds, /(state|modif|revert|setValue)/i),
      saveSends: sends
    };
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.source !== SOURCE_CONTENT || !data.requestId) return;
    const run = { ATTEND_DIAGNOSE: handleDiagnose, ATTEND_ROWS: handleRows }[data.action];
    if (!run) return;
    let result;
    try { result = run(); } catch (err) { result = { ok: false, error: err?.message || String(err) }; }
    window.postMessage({ source: SOURCE_PAGE, requestId: data.requestId, payload: result }, window.location.origin);
  });
})();
