/**
 * popup-seteuk.js — 팝업 [세특] 탭. 붙여 넣은 표 → 맞춰 보기 → 칸 채우기 → (되돌리기).
 * 글은 이 PC 브라우저 안(팝업 ↔ 나이스 탭)에서만 오간다. 붙여 넣은 글은 브라우저를 닫으면 지워지는 저장소(storage.session)에만.
 */
(() => {
  const C = window.NeisSeteukCore;
  const el = (id) => document.getElementById(id);
  const S = { inputs: [], plan: null, fingerprint: '', overwrite: new Set(), desk: null };
  const store = chrome.storage?.session || null;

  const GROUPS = [
    { key: 'ok', title: '넣을 수 있음', tone: 'ok', list: false },
    { key: 'exists', title: '이미 다른 글이 있음 — 덮어쓸 학생만 고르세요', tone: 'warn', list: true, pick: true },
    { key: 'tooLong', title: '한도를 넘었거나 넣을 수 없는 글자가 있어 넣지 않음', tone: 'err', list: true },
    { key: 'mismatch', title: '학생이 맞지 않아 넣지 않음', tone: 'err', list: true },
    { key: 'same', title: '이미 같은 글', tone: 'muted', list: false },
    { key: 'skip', title: '넣지 않음', tone: 'muted', list: true }
  ];
  const MISMATCH = new Set(['nomatch', 'namediff', 'numdiff', 'dup', 'ambiguous']);
  const groupOf = (st) => (MISMATCH.has(st) ? 'mismatch' : st === 'badChar' ? 'tooLong' : ['ok', 'exists', 'tooLong', 'same'].includes(st) ? st : 'skip');

  function esc(s) {
    return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }
  const limit = () => Math.max(100, parseInt(el('stkLimit').value, 10) || 1500);

  function onInput() {
    S.desk = null;
    el('stkDraftBox').hidden = true;
    const { rows, problems } = C.parseSeteukTable(el('stkInput').value);
    S.inputs = rows;
    S.plan = null;
    el('stkResult').hidden = true;
    el('stkPlan').disabled = rows.length === 0;
    const parts = [];
    if (rows.length) parts.push(`${rows.length}명 읽음`);
    if (problems.length) parts.push(`<span class="stk-bad" title="${esc(problems.slice(0, 6).map((p) => `${p.line}줄: ${p.reason}`).join('\n'))}">못 읽은 줄 ${problems.length}</span>`);
    el('stkParsed').innerHTML = parts.join(' · ') || '붙여 넣으면 몇 명인지 바로 보여요.';
    store?.set({ seteukDraft: el('stkInput').value, seteukLimit: limit() });
  }

  function renderPlan(res) {
    S.plan = res.plan;
    S.fingerprint = res.fingerprint;
    S.overwrite = new Set();
    const sub = res.subject || {};
    el('stkScreen').textContent = `나이스 화면: ${sub.ayr || '?'}학년도 ${sub.sem || '?'}학기 · ${sub.grd || '?'}학년 · ${sub.sbjtNm || '과목 이름 모름'} · 학생 ${res.rowCount}명`;
    const by = {};
    for (const p of res.plan) (by[groupOf(p.status)] ||= []).push(p);
    el('stkSummary').innerHTML = GROUPS.filter((g) => by[g.key]?.length)
      .map((g) => `<span class="stk-chip ${g.tone}">${esc(g.title.split(' —')[0])} ${by[g.key].length}</span>`).join('');
    el('stkGroups').innerHTML = GROUPS.filter((g) => g.list && by[g.key]?.length).map((g) => `
      <div class="stk-group ${g.tone}">
        <div class="stk-gtitle">${esc(g.title)}${g.pick ? ' <button type="button" class="btn-link stk-all">모두 고르기</button>' : ''}</div>
        <ul>${by[g.key].map((p) => `<li>${g.pick ? `<label><input type="checkbox" data-idx="${p.idx}" /> ` : ''}
          <b>${esc(p.classNo)} ${esc(p.name)}</b>${p.change || p.mvin ? ` <span class="stk-chip warn">${esc(p.change || '전입')}</span>` : ''} <span class="stk-muted">${esc(reason(p))}</span>${g.pick ? '</label>' : ''}</li>`).join('')}</ul>
      </div>`).join('');
    el('stkGroups').querySelectorAll('input[data-idx]').forEach((cb) => cb.addEventListener('change', () => {
      const i = Number(cb.dataset.idx);
      cb.checked ? S.overwrite.add(i) : S.overwrite.delete(i);
      updateFillButton();
    }));
    el('stkGroups').querySelectorAll('.stk-all').forEach((b) => b.addEventListener('click', () => {
      b.closest('.stk-group').querySelectorAll('input[data-idx]').forEach((cb) => { cb.checked = true; S.overwrite.add(Number(cb.dataset.idx)); });
      updateFillButton();
    }));
    el('stkAfter').hidden = true;
    el('stkUndo').hidden = true;
    el('stkResult').hidden = false;
    updateFillButton();
  }

  function reason(p) {
    if (p.status === 'tooLong') return `${p.bytes} / ${limit()} 바이트`;
    if (p.status === 'exists') return `지금 글: ${p.existingPreview}${p.existingBytes > 60 ? '…' : ''}`;
    if (p.status === 'namediff') return `화면 이름: ${p.screenName}`;
    if (p.status === 'numdiff') return `화면 반/번호: ${p.screenClassNo}`;
    return C.STATUS_TEXT[p.status] || p.status;
  }

  function fillCount() {
    if (!S.plan) return 0;
    return S.plan.filter((p) => p.status === 'ok' || (p.status === 'exists' && S.overwrite.has(p.idx))).length;
  }
  function updateFillButton() {
    const n = fillCount();
    const one = el('stkOnlyOne').checked && n > 0;
    el('stkFill').disabled = n === 0;
    el('stkFill').textContent = n === 0 ? '넣을 학생이 없어요' : one ? `한 명 먼저 채우기 (${n}명 중)` : `${n}명 칸 채우기`;
  }

  // 실제 나이스에서 확인 전(G1)이면 '한 명만' 고정(verified.js, content.js 도 같은 규칙으로 막음)
  async function applyGate() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    const mode = self.NeisVerified && tab?.url ? self.NeisVerified.modeOf('seteukFill', tab.url) : 'full';
    const box = el('stkOnlyOne');
    if (mode === 'one') {
      box.checked = true; box.disabled = true;
      box.nextElementSibling.textContent = '실제 나이스는 학교 PC 확인(G1) 전이라 한 명씩만 넣어요';
    }
    const desk = self.NeisVerified && tab?.url ? self.NeisVerified.modeOf('seteukFromDesk', tab.url) : 'off';
    el('stkDesk').disabled = desk !== 'full';
    if (desk !== 'full') el('stkDeskMsg').textContent = '넣은 글이 저장 뒤에도 남는 것을 확인하면 켜져요. 지금은 모의 나이스에서만 돼요.';
    updateFillButton();
  }

  // ── 데스크 [세특 쓰기] 글 가져오기: 나이스에 열린 과목·학년도·학기로 찾고, 바로 맞춰 봄(화면은 안 바뀜) ──
  async function fromDesk(subject) {
    const msg = el('stkDeskMsg');
    el('stkDesk').disabled = true;
    try {
      const scr = await sendToActiveTab('SETEUK_PLAN', { inputs: [], byteLimit: limit() });
      if (!scr?.ok) { msg.textContent = scr?.error || '나이스 화면을 읽지 못했어요.'; return; }
      const s = scr.subject || {};
      const r = await chrome.runtime.sendMessage({ type: 'DESK_SETEUK_GET', name: s.sbjtNm, grade: s.grd, year: s.ayr, term: s.sem, subject });
      if (!r?.ok) { msg.textContent = r?.error || '업무 데스크에서 읽지 못했어요.'; return; }
      if (!r.subject) { pickSubject(r.subjects || [], s); return; }
      if (!subject) el('stkDeskPick').hidden = true;
      S.desk = r;
      el('stkDraft').checked = false;
      await useDesk();
    } finally {
      el('stkDesk').disabled = false;
    }
  }
  function pickSubject(list, s) {
    const sel = el('stkDeskPick');
    sel.hidden = !list.length;
    sel.replaceChildren(new Option('데스크 과목 고르기', ''), ...list.map((x) => new Option(`${x.name}${x.grade ? ` · ${x.grade}` : ''} (${x.count}명)`, x.id)));
    el('stkDeskMsg').textContent = list.length ? `데스크에 '${s.sbjtNm || '?'}' 과목이 없어요. 넣을 과목을 골라 주세요.`
      : `데스크 [세특 쓰기]에 ${s.ayr || ''}학년도 ${s.sem || ''}학기 글이 없어요.`;
  }
  // 선생님이 고치거나 불러온 글만 넣고, 고치지 않은 AI 초안은 표시해야 넣음
  async function useDesk() {
    const d = S.desk;
    if (!d) return;
    const drafts = d.rows.filter((x) => x.draft).length;
    const rows = d.rows.filter((x) => !x.draft || el('stkDraft').checked);
    el('stkDraftBox').hidden = !drafts;
    el('stkDraftText').textContent = `고치지 않은 AI 초안 ${drafts}명도 넣기`;
    S.inputs = rows.map((x, i) => ({ line: i + 1, classNo: x.classNo, name: x.name, text: x.text }));
    S.plan = null;
    el('stkResult').hidden = true;
    el('stkPlan').disabled = rows.length === 0;
    el('stkDeskMsg').textContent = `데스크 '${d.subject.name}'에서 ${rows.length}명 가져왔어요.${d.left ? ` 반이나 이름을 몰라 뺀 학생 ${d.left}명.` : ''}`;
    if (rows.length) await plan();
  }

  async function plan() {
    el('stkPlan').disabled = true;
    const res = await sendToActiveTab('SETEUK_PLAN', { inputs: S.inputs, byteLimit: limit() });
    el('stkPlan').disabled = S.inputs.length === 0;
    if (!res?.ok) { setLog(res?.error || '맞춰 보지 못했어요.', 'err'); return; }
    renderPlan(res);
    if (res.shapeDiffs?.length) setLog(`화면 모양이 확인된 것과 달라요(넣기는 막힘): ${res.shapeDiffs.join(' · ')}`, 'err');
    else setLog('맞춰 봤어요. 나이스 화면은 아직 바뀌지 않았어요.', 'ok');
  }

  async function fill() {
    el('stkFill').disabled = true;
    const res = await sendToActiveTab('SETEUK_FILL', {
      inputs: S.inputs, byteLimit: limit(), overwrite: [...S.overwrite], fingerprint: S.fingerprint, onlyOne: el('stkOnlyOne').checked
    });
    if (!res?.ok) { setLog(res?.error || '채우지 못했어요.', 'err'); updateFillButton(); return; }
    const bad = res.results.filter((r) => !r.verified);
    // 넣기 전 글을 학생개인번호로 남겨 둠(브라우저를 닫으면 지워짐) — 저장 뒤 잘못을 알아도 옛 글을 다시 볼 수 있게
    const backup = Object.fromEntries(res.results.filter((r) => r.stuId).map((r) => [r.stuId, r.before]));
    store?.get('seteukBackup').then((o) => store.set({ seteukBackup: { ...(o?.seteukBackup || {}), ...backup } })).catch(() => {});
    const states = [...new Set(res.results.map((r) => r.rowState).filter(Boolean))];
    const warn = res.results.filter((r) => r.stateWarn);
    el('stkAfter').hidden = false;
    el('stkAfter').innerHTML = `<b>${res.filled}명 채움</b>, 넣은 뒤 다시 읽어 글이 같은지 확인했어요.` +
      (bad.length ? ` <span class="stk-bad">확인 안 된 줄 ${bad.length}: ${esc(bad.map((r) => `${r.classNo} ${r.name}`).join(', '))}</span>` : '') +
      `<br>나이스 표에서 글을 눈으로 확인하고 <b>[저장]은 직접</b> 눌러 주세요.` +
      (states.length ? `<br><span class="stk-muted">줄 상태: ${esc(states.join(', '))}</span>` : '') +
      (warn.length ? `<br><span class="stk-bad">확인 필요: ${warn.length}줄이 '바뀐 줄'로 표시되지 않았어요. [저장]에 안 실릴 수 있으니 저장 뒤 다시 [조회]해 남았는지 꼭 보세요.</span>` : '') +
      (res.limitedOne ? '<br><span class="stk-muted">실제 나이스 확인(G1) 전이라 한 명만 넣었어요.</span>' : '');
    el('stkUndo').hidden = !res.canUndo;
    setLog(`${res.filled}명 칸을 채웠어요. 저장은 나이스 [저장]을 직접 눌러 주세요.`, bad.length ? 'err' : 'ok');
    S.plan = null; // 다시 넣으려면 맞춰 보기부터
    el('stkFill').disabled = true;
    el('stkFill').textContent = '다시 넣으려면 [맞춰 보기]';
  }

  async function undo() {
    const res = await sendToActiveTab('SETEUK_UNDO');
    if (!res?.ok) { setLog(res?.error || '되돌리지 못했어요.', 'err'); return; }
    el('stkUndo').hidden = true;
    setLog(`${res.restored}명 되돌렸어요.${res.skipped ? ` 그사이 직접 고친 ${res.skipped}줄은 그대로 뒀어요.` : ''}`, 'ok');
  }

  function diagText(d) {
    const L = [`## 세특 화면 읽기 진단`, `- 과목: ${d.subject?.sbjtNm || '?'} (${d.subject?.ayr || ''} ${d.subject?.sem || ''}학기 ${d.subject?.grd || ''}학년)`,
      `- 줄 ${d.rowCount} · 입력 가능 ${d.enabledRows} · 글 있음 ${d.filledRows}`,
      `- 반/번호 모양: ${d.classNoShape.join(', ')}`, `- 열 있음: ${JSON.stringify(d.hasColumns)}`,
      `- 줄 상태: ${JSON.stringify(d.rowStates)} · 상태 표: ${JSON.stringify(d.rowStateTable || {})}`, `- 빈 줄 숫자 열: ${JSON.stringify(d.emptyRowLengths)}`, `- 글자 수 견주기(우리 셈 / 화면 숫자):`];
    d.byteSamples.forEach((s, i) => L.push(`  ${i + 1}. 한글3+줄바꿈2=${s.ours}, 한글3=${s.utf8NoNewline}, 한글2=${s.twoPerHangul}, 줄바꿈 ${s.newlines} → 화면 ${JSON.stringify(s.screen)}`));
    L.push(`- 한 학생 여러 줄: ${d.studentsWithManyRows}명 · taGb: ${JSON.stringify(d.taGbKinds)} · 줄바꿈: ${JSON.stringify(d.newlineKinds)} · 학적변동/전입 줄: ${d.changedRows} · 마감: ${d.closed}`);
    L.push(`- dsGridMain 함수: ${d.dsFunctions.join(', ')}`, `- grdMain 함수: ${d.grdFunctions.join(', ')}`, `- 편집창: ${JSON.stringify(d.editors)}`);
    L.push(`- 모양 다름: ${d.shapeDiffs?.length ? d.shapeDiffs.join(' · ') : '없음'}`, `- 저장 요청: ${JSON.stringify(d.saveInfo || {})}`);
    return L.join('\n');
  }

  async function diagnose() {
    const res = await sendToActiveTab('SETEUK_DIAGNOSE');
    if (!res?.ok) { setLog(res?.error || '진단하지 못했어요.', 'err'); return; }
    el('stkDiagOut').hidden = false;
    el('stkDiagOut').value = diagText(res);
    el('stkDiagCopy').disabled = false;
    setLog('진단했어요(화면은 그대로).', 'ok');
  }

  function readDroppedFile(file) {
    if (!file || file.size > 2_000_000) { setLog('2MB 아래 .txt·.csv·.tsv 파일만 받아요.', 'err'); return; }
    file.text().then((t) => {
      // CSV(쉼표)면 탭으로 바꿈(따옴표 안 쉼표는 그대로)
      if (/\.csv$/i.test(file.name) && !t.includes('\t')) t = t.replace(/("([^"]|"")*")|,/g, (m, q) => q || '\t');
      el('stkInput').value = t;
      onInput();
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    if (!el('stkInput') || !C) return;
    const saved = await store?.get(['seteukDraft', 'seteukLimit']).catch(() => null);
    if (saved?.seteukDraft) el('stkInput').value = saved.seteukDraft;
    if (saved?.seteukLimit) el('stkLimit').value = saved.seteukLimit;
    onInput();
    el('stkInput').addEventListener('input', onInput);
    el('stkLimit').addEventListener('change', onInput);
    el('stkOnlyOne').addEventListener('change', updateFillButton);
    applyGate();
    el('stkDesk').addEventListener('click', () => fromDesk());
    el('stkDeskPick').addEventListener('change', (e) => { if (e.target.value) fromDesk(Number(e.target.value)); });
    el('stkDraft').addEventListener('change', useDesk);
    el('stkPlan').addEventListener('click', plan);
    el('stkFill').addEventListener('click', fill);
    el('stkUndo').addEventListener('click', undo);
    el('stkDiag').addEventListener('click', diagnose);
    el('stkDiagCopy').addEventListener('click', () => navigator.clipboard.writeText(el('stkDiagOut').value).then(() => setLog('진단 결과를 복사했어요.', 'ok')));
    const drop = el('stkDrop');
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); readDroppedFile(e.dataTransfer.files?.[0]); });
    // 세특 탭일 때만 팝업을 넓게(표 목록이 잘리지 않게)
    document.querySelectorAll('.tab-btn').forEach((b) => b.addEventListener('click', () => document.body.classList.toggle('wide', b.dataset.tab === 'seteuk')));
  });
})();
