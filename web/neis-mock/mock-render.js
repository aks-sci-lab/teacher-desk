/**
 * mock-render.js — 모의 나이스 그리기: 화면 고르기, 단추(.cl-button, aria-label), 그리드 표, 팝업, 일어난 일 기록.
 * 실제 나이스처럼 단추는 DOM 의 .cl-button 이고, 누르면 컨트롤의 click() 으로 이어짐(확장의 누르기 길과 같음).
 */
(() => {
  'use strict';
  const M = window.NeisMock, S = window.NeisMockScreens;
  const $ = (s) => document.querySelector(s);
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const STATE_NAME = Object.fromEntries(Object.entries(M.RowState).map(([k, v]) => [v, k]));
  let current = 'seteuk';

  function open(name) { // 실제 나이스처럼 메뉴를 열면 그 앱만 돌아감
    current = name; M.apps.length = 0; S[name]();
    document.querySelectorAll('.mk-tab').forEach((b) => b.classList.toggle('on', b.dataset.screen === name));
    M.log(`— ${M.apps[0].title} 화면을 열었어요 (${M.apps[0].app.id})`);
    render();
  }

  function buttonsHtml(app) {
    return app.order.filter((c) => c.type === 'button' && c.visible && c.id !== 'btnClose').map((c) =>
      `<div class="cl-button${c.enabled ? '' : ' cl-disabled'}${/btnSave|btnDdln|btnAllRelmDdln|btnDel$/.test(c.id) ? ' mk-danger' : ''}" role="button" tabindex="0" aria-label="${esc(c.text)}" data-app="${esc(app.app.id)}" data-id="${esc(c.id)}">${esc(c.text)}</div>`).join('');
  }

  function fieldsHtml(app) {
    const dm = app.lookup('dmSearch');
    if (!dm) return '';
    return `<div class="mk-fields">${dm.getColumnNames().map((k) => `<label>${esc(k)} <input data-dm="${esc(app.app.id)}" data-k="${esc(k)}" value="${esc(dm.getValue(k))}"></label>`).join('')}</div>`;
  }

  function gridHtml(app, grd) {
    const ds = grd.dataSet, n = ds.getRowCount();
    const head = grd.cols.map(([t]) => `<th>${esc(t)}</th>`).join('') + '<th class="mk-st">줄 상태</th>';
    if (!n) return `<table class="mk-grid"><thead><tr>${head}</tr></thead></table><p class="mk-empty">[조회] 를 누르면 가짜 학생이 나와요.</p>`;
    let body = '';
    const order = [...Array(n).keys()];
    if (M.bad.sorted) order.sort((x, y) => String(ds.getValue(y, 'stuFlnm')).localeCompare(String(ds.getValue(x, 'stuFlnm')), 'ko')); // 사용자가 정렬한 것처럼
    for (const r of order) {
      const st = STATE_NAME[ds.getRowState(r)];
      const after = ds.getValue(r, 'gubun') === '변경후';
      body += `<tr class="st-${st}${after ? ' mk-after' : ''}">` + grd.cols.map(([, col, ctype]) => {
        const v = ds.getValue(r, col), at = `data-app="${esc(app.app.id)}" data-grid="${esc(grd.id)}" data-r="${r}" data-c="${esc(col)}"`;
        if (ctype === 'textarea') return `<td class="mk-wide"><textarea ${at} rows="2">${esc(v)}</textarea></td>`;
        if (ctype === 'number') return `<td><input ${at} value="${esc(v)}" inputmode="numeric"></td>`;
        return `<td>${esc(v)}</td>`;
      }).join('') + `<td class="mk-st">${st === 'UNCHANGED' ? '' : st === 'UPDATED' ? '바뀜' : esc(st)}</td></tr>`;
    }
    return `<div class="mk-gridwrap"><table class="mk-grid"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function appHtml(app) {
    const grids = app.order.filter((c) => c.type === 'grid');
    const fin = app.lookup('dmCheckTeukDesc')?.getValue('finYn');
    return `<div class="mk-head"><h2>${esc(app.title)}</h2><code>${esc(app.app.id)}</code>${fin === 'Y' ? '<span class="mk-closed">마감됨</span>' : ''}</div>
      ${fieldsHtml(app)}<div class="mk-btns">${buttonsHtml(app)}</div>${grids.map((g) => gridHtml(app, g)).join('')}`;
  }

  function render() {
    const [main, ...pops] = M.apps;
    $('#mk-screen').innerHTML = main ? appHtml(main) : '';
    $('#mk-popups').innerHTML = pops.map((p) => `<div class="mk-scrim"><div class="cl-dialog mk-dialog" role="dialog" aria-label="${esc(p.title)}">
      <div class="mk-dtitle">${esc(p.title)}</div>${appHtml(p)}
      <div class="mk-dfoot"><div class="cl-button" role="button" tabindex="0" aria-label="닫기" data-app="${esc(p.app.id)}" data-id="btnClose">닫기</div></div></div></div>`).join('');
  }

  const appOf = (id) => M.apps.find((a) => a.app.id === id);
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.cl-button');
    if (b && !b.classList.contains('cl-disabled')) { appOf(b.dataset.app)?.lookup(b.dataset.id)?.click(); render(); return; }
    const t = e.target.closest('.mk-tab');
    if (t) open(t.dataset.screen);
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.dm) { appOf(el.dataset.dm)?.lookup('dmSearch')?.setValue(el.dataset.k, el.value); return; }
    if (el.dataset.grid) { // 사람이 칸을 고친 것도 setValue 로(실제 나이스와 같은 줄 상태가 되는지는 추측)
      appOf(el.dataset.app)?.lookup(el.dataset.grid)?.dataSet.setValue(Number(el.dataset.r), el.dataset.c, el.value); render();
    }
  });

  // 확장이 setValue 로 바꾸면 화면도 다시 그림(실제 그리드처럼)
  let pending = false;
  const later = () => { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; if (!document.activeElement?.matches('textarea,input')) render(); }); } };
  window.addEventListener('mock-data', later);

  window.addEventListener('mock-render', render);
  window.addEventListener('mock-log', (e) => {
    const li = document.createElement('li');
    li.className = e.detail.kind || '';
    li.textContent = `${new Date().toLocaleTimeString('ko-KR', { hour12: false })} ${e.detail.msg}`;
    $('#mk-log').prepend(li);
    if (e.detail.kind === 'danger') { $('#mk-alarm').hidden = false; $('#mk-alarm').textContent = `⚠ 저장·마감 계열 단추가 눌렸어요: ${e.detail.msg.trim()} — 확장이 스스로 눌렀다면 고장이에요`; }
  });
  // '나쁜 경우' 스위치
  $('#mk-bad').innerHTML = window.NeisMockBadCases.map(([k, t]) => `<label><input type="checkbox" data-bad="${k}"> ${esc(t)}</label>`).join('');
  $('#mk-bad').addEventListener('change', (e) => {
    const k = e.target.dataset.bad; if (!k) return;
    M.bad[k] = e.target.checked; M.log(`나쁜 경우 '${k}' ${e.target.checked ? '켬' : '끔'} — 화면을 다시 엶`); open(current);
  });
  $('#mk-clearlog').addEventListener('click', () => { $('#mk-log').innerHTML = ''; $('#mk-alarm').hidden = true; });
  open(current);
})();
