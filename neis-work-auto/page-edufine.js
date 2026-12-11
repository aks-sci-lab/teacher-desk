/**
 * page-edufine.js (MAIN world) — 에듀파인 품의등록(FADMANGEXCN001M01)에 데스크 품의 넣기 (E3-1, 2026-12-10 관문 0 통과 뒤).
 * 선생님 결정(12-09): 예산선택이 먼저(선생님이 고름) → 제목·개요·요구일자·완료요구일자는 확장이 → 품목은 [파일] 엑셀로(선생님이 누르고 고름)
 *   → 저장은 선생님.
 * 지킬 선(검토 12-09 고칠 것 20):
 *  - 누르는 단추는 ALLOW_PRESS 하나(btnBgtDtl 예산선택 창 열기)뿐. 저장·삭제·결재(btnAuth*)·확인 창 단추는 이 파일이 부르지 않음.
 *  - 쓰는 칸은 FIELDS 넷뿐. 금액 칸·품목 표·예산 표에는 쓰지 않고 읽기만.
 *  - 새 품의(품의번호 빈칸)·예산 한 줄·발전기금 표 안 보임·예산잔액 ≥ 합계일 때만 넣음. 날짜 꼴을 모르면 날짜는 안 넣음.
 *  - 답은 같은 창(edufine-card.js)으로만. 바깥 요청 없음.
 */
(() => {
  if (window.__neisEdufine) return;
  window.__neisEdufine = true;

  const SOURCE_CONTENT = 'NEIS_AUTO_CONTENT';
  const SOURCE_PAGE = 'NEIS_AUTO_PAGE';
  const FORM = 'FADMANGEXCN001M01';
  const ALLOW_PRESS = ['btnBgtDtl'];
  const FIELDS = {   // 칸 이름 → 데이터셋(dsCnsulRegist) 칸
    edtCnsulSj: 'sj', txtareaCnsulSumrCn: 'cnsulPurpsCn', calDmndDte: '', calComptDmndDte: 'comptDmndDte'
  };
  const ACTIONS = ['EDU_LOCATE', 'EDU_OPEN_BUDGET', 'EDU_FILL', 'EDU_READ_ITEMS'];
  const tryv = (f, d = undefined) => { try { return f(); } catch (_) { return d; } };
  const listOf = (col) => { const out = []; const n = Math.min(tryv(() => col.length, 0) || 0, 500); for (let i = 0; i < n; i++) out.push(tryv(() => col[i])); return out.filter(Boolean); };
  const nameOf = (o) => String(tryv(() => o.name || o.id, '') || '');
  const num = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;

  // 품의등록 화면 찾기: 넥사크로 틀(frame)·폼·Div 안을 다 돌며 이름이 FADMANGEXCN001M01 인 폼(분석 기록의 모양 그대로)
  function findForms() {
    const app = tryv(() => window.nexacro.getApplication()) || tryv(() => window.application);
    const found = [];
    const seen = new Set();
    const walkForm = (form, depth) => {
      if (!form || depth > 8 || seen.has(form)) return;
      seen.add(form);
      for (const c of listOf(tryv(() => form.components))) {
        // 업무 화면은 Div 안 폼: 이름 FADMANGEXCN001M01 은 Div 가 아니라 그 폼에 붙어 있음(12-11 학교 PC 에서 못 찾던 것). 둘 다 봄
        if (c.form && (nameOf(c.form) === FORM || nameOf(c) === FORM) && tryv(() => c.visible !== false, true)) found.push(c.form);
        if (c.form) walkForm(c.form, depth + 1);
      }
    };
    const walkFrame = (fr, depth) => {
      if (!fr || depth > 8) return;
      if (fr.form) { if (nameOf(fr.form) === FORM) found.push(fr.form); walkForm(fr.form, depth); }
      const kids = [tryv(() => fr.frame), ...listOf(tryv(() => fr.frames))];
      for (const k of kids) walkFrame(k, depth + 1);
    };
    walkFrame(tryv(() => app.mainframe), 0);
    return [...new Set(found)];
  }
  function comp(form, name, depth = 0) {   // 폼 안(Div 속 폼까지)에서 이름으로
    if (!form || depth > 6) return null;
    for (const c of listOf(tryv(() => form.components))) {
      if (nameOf(c) === name) return c;
      const hit = c.form ? comp(c.form, name, depth + 1) : null;
      if (hit) return hit;
    }
    return null;
  }
  function ds(form, name) {
    return tryv(() => form.objects[name]) || listOf(tryv(() => form.objects)).find((o) => nameOf(o) === name) || tryv(() => form[name]) || null;
  }
  const rows = (d) => tryv(() => d.getRowCount(), 0) || 0;
  const col = (d, r, c) => tryv(() => d.getColumn(r, c));

  function one() {
    const forms = findForms();
    if (!forms.length) return { error: '에듀파인 [품의등록] 화면을 열어 주세요.' };
    if (forms.length > 1) return { error: '품의등록 화면이 여러 개 열려 있어요. 하나만 남기고 닫아 주세요.' };
    return { form: forms[0] };
  }

  // 지금 화면 읽기(값은 넣을 판단에 필요한 것만): 칸이 다 있는지 ✓/✗ + 예산 줄·잔액·품목 줄
  function look(form) {
    const need = ['edtCnsulNo', ...Object.keys(FIELDS), 'btnBgtDtl', 'btnExceUpload', 'mskBgtBlce', 'mskDmndAmt'];
    const checks = need.map((n) => ({ key: n, ok: Boolean(comp(form, n)) }));
    for (const n of ['dsBgtDtlList', 'dsPrdlstDtlList', 'dsCnsulRegist']) checks.push({ key: n, ok: Boolean(ds(form, n)) });
    const bgt = ds(form, 'dsBgtDtlList');
    const nb = rows(bgt);
    // 잔액: 예산 줄의 예산잔액·세부사업잔액 중 작은 값(검토 고칠 것), 줄이 없으면 화면 예산잔액 칸
    const lineLeft = nb === 1 ? Math.min(...['bgtBlce', 'detlBsnsBlce'].map((c) => col(bgt, 0, c)).filter((v) => v != null && v !== '').map(num)) : NaN;
    const left = Number.isFinite(lineLeft) ? lineLeft : num(tryv(() => comp(form, 'mskBgtBlce').value));
    const fund = comp(form, 'grdBsnsDtl');
    const date = String(tryv(() => comp(form, 'calDmndDte').value, '') || '');
    return {
      checks,
      newDraft: !String(tryv(() => comp(form, 'edtCnsulNo').value, '') || '').trim(),
      budgetRows: nb,
      budgetName: nb === 1 ? String(col(bgt, 0, 'detlBsnsNm') || '').slice(0, 60) : '',
      left,
      fund: Boolean(fund && tryv(() => fund.visible !== false, false)),
      title: String(tryv(() => comp(form, 'edtCnsulSj').value, '') || ''),
      dateFmt: /^\d{8}$/.test(date) ? 'yyyyMMdd' : date ? 'unknown' : 'empty',
      maxTitle: Number(tryv(() => comp(form, 'edtCnsulSj').maxlength, 0)) || 0,
      maxSummary: Number(tryv(() => comp(form, 'txtareaCnsulSumrCn').maxlength, 0)) || 0
    };
  }

  function handleLocate() {
    const o = one();
    if (o.error) return { ok: false, error: o.error };
    return { ok: true, ...look(o.form) };
  }

  function press(form, name) {
    if (!ALLOW_PRESS.includes(name)) return { ok: false, error: '허용하지 않은 단추예요' };
    const b = comp(form, name);
    if (!b || tryv(() => b.enable === false, false)) return { ok: false, error: '단추를 찾지 못했어요. 직접 눌러 주세요.' };
    if (typeof b.click === 'function') { b.click(); return { ok: true }; }
    return { ok: false, error: '단추를 누를 수 없어요. 에듀파인 [예산선택]을 직접 눌러 주세요.' };
  }
  function handleOpenBudget() {
    const o = one();
    return o.error ? { ok: false, error: o.error } : press(o.form, 'btnBgtDtl');
  }

  // 넣기: 조건을 다시 보고 → 칸 넷 → 다시 읽어 ✓
  function handleFill({ title = '', summary = '', due = '', total = 0, overwrite = false } = {}) {
    const o = one();
    if (o.error) return { ok: false, error: o.error };
    const s = look(o.form);
    const stop = (error) => ({ ok: false, error, look: s });
    if (s.checks.some((c) => !c.ok)) return stop('품의등록 화면 모양이 예상과 달라요. 넣지 않았어요(위치 보기에서 ✗ 를 알려 주세요).');
    if (!s.newDraft) return stop('이미 저장된 품의예요. [신규]로 새 품의 화면에서 해 주세요.');
    if (s.fund) return stop('발전기금 표가 보여요. 이 품의는 직접 적어 주세요.');
    if (s.budgetRows === 0) return stop('먼저 [예산선택]에서 예산을 골라 주세요.');
    if (s.budgetRows > 1) return stop('예산이 두 줄 이상이에요. 한 줄만 남겨 주세요.');
    if (!(s.left >= Number(total))) return stop(`예산잔액(${s.left.toLocaleString('ko-KR')}원)이 품의 합계(${Number(total).toLocaleString('ko-KR')}원)보다 적어요.`);
    // 데스크 품의 창의 제목·개요가 비었으면 에듀파인에 선생님이 적은 것을 그대로 둠(12-11 학교 PC: 에듀파인에 제목을 먼저 적고 시험)
    title = String(title).trim(); summary = String(summary).trim();
    const hereSummary = String(tryv(() => comp(o.form, 'txtareaCnsulSumrCn').value, '') || '').trim();
    if (title && s.title.trim() && s.title.trim() !== title && !overwrite) return { ok: false, needOverwrite: true, error: '에듀파인 제목 칸에 이미 다른 글이 있어요.', look: s };
    if (!(title || s.title.trim())) return stop('제목이 비어 있어요. 데스크 품의 창이나 에듀파인 제목 칸에 적어 주세요.');
    if (!(summary || hereSummary.replace(/^1\.\s*$/, ''))) return stop('개요가 비어 있어요. 데스크 품의 창이나 에듀파인 개요 칸에 적어 주세요.');
    if (s.maxTitle && title.length > s.maxTitle) return stop(`제목이 에듀파인 칸(${s.maxTitle}자)보다 길어요.`);
    if (s.maxSummary && summary.length > s.maxSummary) return stop(`개요가 에듀파인 칸(${s.maxSummary}자)보다 길어요.`);
    const ymd = (d) => String(d || '').replace(/-/g, '');
    const now = new Date();
    const today = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const want = {};
    if (title) want.edtCnsulSj = title;
    if (summary) want.txtareaCnsulSumrCn = summary;
    if (s.dateFmt !== 'unknown') { want.calDmndDte = today; if (/^\d{8}$/.test(ymd(due))) want.calComptDmndDte = ymd(due); }
    const reg = ds(o.form, 'dsCnsulRegist');
    const done = {};
    for (const [name, v] of Object.entries(want)) {
      const c = comp(o.form, name);
      if (FIELDS[name] && reg && rows(reg) > 0) tryv(() => reg.setColumn(0, FIELDS[name], v));
      if (String(tryv(() => c.value, '') ?? '') !== v) tryv(() => c.set_value(v));
      done[name] = String(tryv(() => c.value, '') ?? '') === v;
    }
    return { ok: Object.values(done).every(Boolean), done, skippedDates: s.dateFmt === 'unknown', look: look(o.form) };
  }

  // 올린 뒤 다시 읽기: 품목 표(읽기만)·요구금액·잔액
  function handleReadItems() {
    const o = one();
    if (o.error) return { ok: false, error: o.error };
    const d = ds(o.form, 'dsPrdlstDtlList');
    const items = [];
    for (let r = 0; r < Math.min(rows(d), 300); r++) {
      items.push({ name: String(col(d, r, 'prdlstCn') ?? '').trim(), spec: String(col(d, r, 'stndrd') ?? '').trim(),
        qty: num(col(d, r, 'qty')), price: num(col(d, r, 'expectUntpc')), amount: num(col(d, r, 'expectAmt')) });
    }
    const s = look(o.form);
    return { ok: true, items, dmnd: num(tryv(() => comp(o.form, 'mskDmndAmt').value)), left: s.left };
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.source !== SOURCE_CONTENT || !data.requestId || !ACTIONS.includes(data.action)) return;
    let result;
    try {
      const p = data.payload || {};
      result = data.action === 'EDU_LOCATE' ? handleLocate() : data.action === 'EDU_OPEN_BUDGET' ? handleOpenBudget()
        : data.action === 'EDU_FILL' ? handleFill(p) : handleReadItems();
    } catch (err) { result = { ok: false, error: err?.message || String(err) }; }
    window.postMessage({ source: SOURCE_PAGE, requestId: data.requestId, payload: result }, window.location.origin);
  });
})();
