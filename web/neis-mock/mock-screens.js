/**
 * mock-screens.js — 모의 나이스 화면 셋(가짜 학생만): 세특·출결(결석자및개인별출결현황)·수행평가 점수 관리 + 파일일괄등록 팝업.
 * 앱·표·열 이름은 모양 파일(neis-shapes.js)에서 읽음 — known(실제에서 본 것) + guess(추측, 모의가 움직이려고 지어냄).
 * '나쁜 경우' 스위치(NeisMock.bad)로 실제가 짐작과 다를 때 확장이 멈추는지 시험.
 */
(() => {
  'use strict';
  const { AppInstance, addApp, log, bad } = window.NeisMock;
  const SH = window.NeisShapes.apps;
  const colsOf = (appId, ds) => [...new Set([...(SH[appId].known.datasets[ds] || []), ...(SH[appId].guess?.datasets?.[ds] || [])])];
  const btnText = (appId, id) => SH[appId].known.buttons[id] || SH[appId].guess?.buttons?.[id] || id;

  // 가짜 학생(실제 학생 아님). 번호는 실제처럼 빈 번호가 있음.
  const NAMES = ['김가온', '이하늘', '박다온', '최보람', '정새봄', '강하람', '윤바다', '장푸름', '임노을', '한별', '오누리', '서가람'];
  function students() {
    const list = NAMES.map((name, i) => ({ ban: 1 + Math.floor(i / 6), num: (i % 6) + 1 + (i % 6 >= 2 ? 1 : 0), name, id: `S${1001 + i}` }));
    list[3].change = '전입학'; list[3].mvin = 'Y';
    if (bad.sameName) list[7].name = list[1].name;                       // 동명이인(다른 반 같은 이름)
    if (bad.transfer) { list[5].change = '전출'; list[5].enable = 'N'; }  // 전출 줄(잠김)
    if (bad.locked) list[2].enable = 'N';                                // 잠긴 줄
    return list;
  }
  const SBJT = { ayr: '2026', sem: '2', grd: '1', etbClrmCd: '01', sbjtCd: 'SC201', sbjtNm: '과학탐구실험2(1)' };
  const bytes = (t) => { let n = 0; for (const ch of String(t).replace(/\r?\n/g, '\r\n')) n += ch.charCodeAt(0) < 128 ? 1 : 3; return n; }; // 추측: 한글 3·영문 1·줄바꿈 2
  window.NeisMockBytes = bytes;

  // ── 1) 과목별 세부능력 및 특기사항 ──
  function seteuk() {
    const ID = 'edu/sw/his/scr/mc/his_scrmc50_m00';
    const a = new AppInstance(ID, SH[ID].title);
    a.dm('dmSearch', SH[ID].known.datamaps.dmSearch, SBJT);
    const fin = a.dm('dmCheckTeukDesc', ['finYn'], { finYn: bad.closed ? 'Y' : 'N' });
    const ds = a.ds('dsGridMain', colsOf(ID, 'dsGridMain'));
    a.ctrl('cmbSem', 'combobox', '학기', { value: SBJT.sem, items: [['1', '1학기'], ['2', '2학기']] });
    const B = (id, onClick) => a.button(id, btnText(ID, id), { onClick });
    B('btnSearch', () => {
      const nl = bad.crlf ? '\r\n' : '\n', old = `이미 적어 둔 세특 글(가짜).${nl}둘째 줄.`;
      ds.build(students().map((s, i) => ({ classNo: `1학년 ${s.ban}반 ${s.num}번`, stuFlnm: s.name, stuInvlNo: s.id,
        genDetaAbtSpablMteCn: i === 1 ? old : '', genDetaAbtSpablMteCnLength: i === 1 ? String(bytes(old)) : '',
        codeNm: s.change || '', mvinYn: s.mvin || 'N', taGb: '1', enableYn: s.enable || 'Y' })));
      log(`세특 명단 ${ds.getRowCount()}명을 불러왔어요`);
    });
    B('btnSave', () => saveChanged(ds));
    B('btnDel', () => log('  └ (모의) 삭제는 흉내만 냄'));
    B('btnDdln', () => { fin.setValue('finYn', 'Y'); log('  └ (모의) 마감됨: finYn=Y — 확장은 이제 넣기를 거절해야 함'); render(); });
    B('btnDdlnCncl', () => { fin.setValue('finYn', 'N'); log('  └ (모의) 마감 풀림'); render(); });
    a.grid('grdMain', ds, [['반/번호', 'classNo'], ['성명', 'stuFlnm'], ['학적변동', 'codeNm'],
      ['세부능력 및 특기사항', 'genDetaAbtSpablMteCn', 'textarea'], ['바이트', 'genDetaAbtSpablMteCnLength']]);
    ds.onChange((r) => { // 바이트 칸은 나이스가 저절로 바꾼다고 짐작(나쁜 경우 noByteAuto 면 안 바뀜)
      if (r === undefined || bad.noByteAuto) return;
      ds.rows[r].genDetaAbtSpablMteCnLength = String(bytes(ds.rows[r].genDetaAbtSpablMteCn || ''));
    });
    return addApp(a);
  }

  // ── 2) 결석자및개인별출결현황 ──
  function attend() {
    const ID = 'edu/sw/his/sr/ga/his_srgas00_m06';
    const a = new AppInstance(ID, SH[ID].title);
    const dm = a.dm('dmSearch', SH[ID].known.datamaps.dmSearch, { beginDd: '20261119', endDd: '20261119' });
    const ds = a.ds('dsListAbeYmdAbeStu', colsOf(ID, 'dsListAbeYmdAbeStu'));
    // 가짜 출결: 날짜 → [학생 차례, 열]
    const EVENTS = { '20261119': [[0, 'gyulsukIllIlsu'], [4, 'chotoeIllIlsu'], [7, 'gyulgwaSagoIlsu']], '20261120': [[1, 'gyulsukSagoIlsu'], [9, 'chotoeSagoIlsu']] };
    a.button('btnSearch', btnText(ID, 'btnSearch'), { onClick: () => {
      const b = dm.getValue('beginDd'), e = dm.getValue('endDd'), sum = new Map(), st = students();
      for (const [d, list] of Object.entries(EVENTS)) if (d >= b && d <= e) for (const [i, k] of list) {
        const o = sum.get(i) || {}; o[k] = (o[k] || 0) + 1; sum.set(i, o);
      }
      ds.build([...sum].map(([i, o]) => ({ grd: '1', dddepNm: '일반', clsNm: `${st[i].ban}반`, clsNo: String(st[i].num), stuFlnm: st[i].name, stuInvlNo: st[i].id,
        absentDays: String((o.gyulsukIllIlsu || 0) + (o.gyulsukSagoIlsu || 0)), ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])) })));
      log(`출결 ${b}~${e} 조회: ${ds.getRowCount()}명`);
    } });
    a.grid('grdMain', ds, [['반', 'clsNm'], ['번호', 'clsNo'], ['성명', 'stuFlnm'], ['결석', 'absentDays'], ['질병결석', 'gyulsukIllIlsu'], ['미인정결석', 'gyulsukSagoIlsu'],
      ['질병조퇴', 'chotoeIllIlsu'], ['미인정조퇴', 'chotoeSagoIlsu'], ['질병결과', 'gyulgwaIllIlsu'], ['미인정결과', 'gyulgwaSagoIlsu']]);
    return addApp(a);
  }

  // ── 3) 수행평가 점수 관리 + 파일일괄등록 팝업 ──
  const SCR = 'edu/sw/his/scr/fe/his_scrfe30_m00', POP = 'edu/sw/his/scr/fe/his_scrfe30_p01';
  function areas() {
    const list = SH[SCR].known.combos.cmbBndeInptRelm.map(([cd, nm], i) => ({ a: `A${i + 1}`, cd, nm }));
    if (bad.threeAreas) list.push({ a: 'A3', cd: '3', nm: '탐구 보고서(가짜 영역)' });
    if (bad.areaOrder) { const nms = list.map((x) => x.nm).reverse(); list.forEach((x, i) => { x.nm = nms[i]; }); } // A 번호와 영역 목록 차례가 다름
    return list;
  }
  function scrfe() {
    const a = new AppInstance(SCR, SH[SCR].title), AR = areas();
    a.dm('dmSearch', ['ayr', 'sem', 'grd', 'etbClrmCd', 'sbjtCd'], SBJT); // 추측: 이 화면의 검색 칸
    const ds = a.ds('dsFulEvlScrMngAllRelm', [...new Set([...colsOf(SCR, 'dsFulEvlScrMngAllRelm'), ...window.NeisShapes.relmCols(AR.length)])]);
    a.ds('dsFulEvlRelmAllBySbjt', colsOf(SCR, 'dsFulEvlRelmAllBySbjt')).build(AR.map((x) => ({ relmCd: x.cd, relmNm: x.nm, pfscr: '100' })));
    a.ctrl('cmbBndeInptRelm', 'combobox', '영역', { items: SH[SCR].known.combos.cmbBndeInptRelm.concat(bad.threeAreas ? [['3', '탐구 보고서(가짜 영역)']] : []) });
    a.ctrl('cmb1', 'combobox', '결시명칭', { items: SH[SCR].known.combos.cmb1 });
    a.ctrl('cmb2', 'combobox', '학적변동', { items: SH[SCR].known.combos.cmb2 });
    const closed = bad.closed;
    const B = (id, onClick) => a.button(id, btnText(SCR, id), { onClick, visible: !(closed && SH[SCR].states.마감.hidden.includes(id)) });
    B('btnSearch', () => {
      ds.build(students().map((s, i) => {
        const row = { clsNm: String(s.ban), clsNo: String(s.num), stuFlnm: s.name, stuInvlNo: s.id };
        AR.forEach((x) => { const v = i < 3 ? '90' : ''; row[`${x.a}_fulEvlScr`] = v; row[`${x.a}_fulEvlScr_stu`] = v; row[`_${x.a}_fulEvlScr`] = v;
          row[`${x.a}_ddlnYn`] = closed ? 'Y' : 'N'; row[`${x.a}_afeCd`] = i === 4 ? '2' : '0'; });
        return row;
      }));
      log(`수행평가 명단 ${ds.getRowCount()}명을 불러왔어요${closed ? ' (마감 상태: 올리기·저장 단추 숨김)' : ''}`);
    });
    B('btnBndeFileUpload', () => openUpload(ds, AR));
    B('btnSave', () => saveChanged(ds));
    B('btnDdln', () => log('  └ (모의) 마감은 흉내만 냄'));
    B('btnAllRelmDdln', () => log('  └ (모의) 전체영역마감은 흉내만 냄'));
    a.grid('grdMainAll', ds, [['반', 'clsNm'], ['번호', 'clsNo'], ['성명', 'stuFlnm'], ...AR.map((x) => [`${x.nm.slice(0, 10)}… 합계`, `${x.a}_fulEvlScr`, 'number'])]);
    return addApp(a);
  }

  // 팝업: 선생님 그림대로 [엑셀다운로드][일괄업로드][저장] + 학생마다 변경전/변경후 두 줄 + [닫기]
  function openUpload(mainDs, AR) {
    if (!mainDs.getRowCount()) { log('  └ 먼저 [조회] 하세요'); return; }
    const a = new AppInstance(POP, SH[POP].title);
    const ds = a.ds('dsBndeUpload', [...colsOf(POP, 'dsBndeUpload'), ...AR.map((x) => `${x.a}_scr`)]); // 추측
    const rows = [];
    for (let r = 0; r < mainDs.getRowCount(); r++) {
      const g = (c) => mainDs.getValue(r, c), before = { clsNm: g('clsNm'), clsNo: g('clsNo'), stuFlnm: g('stuFlnm'), stuInvlNo: g('stuInvlNo'), gubun: '변경전' };
      AR.forEach((x) => { before[`${x.a}_scr`] = g(`${x.a}_fulEvlScr`); });
      rows.push(before, { stuInvlNo: g('stuInvlNo'), gubun: '변경후' });
    }
    ds.build(rows);
    const B = (id, onClick) => a.button(id, btnText(POP, id), { onClick });
    B('btnExcelDown', () => downloadTemplate(ds, AR));
    B('btnBndeUpload', () => pickFile((text) => fillAfter(ds, AR, text)));
    B('btnSave', () => {
      let n = 0;
      for (let r = 1; r < ds.getRowCount(); r += 2) {
        const mr = mainDs.rows.findIndex((x) => x.stuInvlNo === ds.getValue(r, 'stuInvlNo'));
        for (const x of AR) { const v = ds.getValue(r, `${x.a}_scr`); if (mr >= 0 && v !== '') { mainDs.setValue(mr, `${x.a}_fulEvlScr`, v); n++; } }
      }
      mainDs.commit(); log(`  └ (모의) 팝업 저장: 점수 ${n}칸을 나이스에 저장한 셈`, 'danger'); closeApp(a);
    });
    B('btnClose', () => closeApp(a));
    a.grid('grdUpload', ds, [['반', 'clsNm'], ['번호', 'clsNo'], ['성명', 'stuFlnm'], ['구분', 'gubun'], ...AR.map((x) => [x.nm, `${x.a}_scr`])], { dialog: true });
    addApp(a); render();
  }

  function downloadTemplate(ds, AR) { // 실제는 엑셀 — 모의는 CSV. 추측: 열 차례
    const lines = [['반', '번호', '성명', ...AR.map((x) => x.nm)].join(',')];
    for (let r = 0; r < ds.getRowCount(); r += 2) lines.push([ds.getValue(r, 'clsNm'), ds.getValue(r, 'clsNo'), ds.getValue(r, 'stuFlnm'), ...AR.map(() => '')].join(','));
    const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: '수행평가_업로드양식_모의.csv' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    log('  └ 업로드 양식(CSV, 모의)을 내려받았어요');
  }

  function pickFile(cb) {
    const inp = Object.assign(document.createElement('input'), { type: 'file', accept: '.csv,.txt' });
    inp.onchange = () => { const f = inp.files[0]; if (f) f.text().then(cb); };
    inp.click();
  }

  // 올린 파일 → '변경후' 줄에만 채움(저장 아님). 반·번호·이름이 모두 맞는 줄만.
  function fillAfter(ds, AR, text) {
    const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim()).slice(1);
    let ok = 0, miss = 0;
    for (const l of lines) {
      const [ban, num, name, ...sc] = l.split(/[,\t]/).map((x) => x.trim());
      let hit = -1;
      for (let r = 0; r < ds.getRowCount(); r += 2) if (ds.getValue(r, 'clsNm') === ban && ds.getValue(r, 'clsNo') === num && ds.getValue(r, 'stuFlnm') === name) hit = r;
      if (hit < 0) { miss++; continue; }
      AR.forEach((x, i) => { if (sc[i] !== undefined && sc[i] !== '') ds.setValue(hit + 1, `${x.a}_scr`, sc[i]); });
      ok++;
    }
    log(`  └ 일괄업로드: ${ok}명 '변경후' 줄에 채움, 못 찾은 줄 ${miss} — 아직 저장 안 됨`);
  }

  function saveChanged(ds) { // 추측: [저장]은 바뀐 줄만 보냄
    const idx = ds.getRowStatedIndices(window.NeisMock.RowState.UPDATED);
    log(`  └ (모의) 저장: 바뀐 줄 ${idx.length}개만 서버로 보낸 셈 — ${idx.map((r) => ds.getValue(r, 'stuFlnm')).join(', ') || '없음'}`, 'danger');
    ds.commit();
  }

  function closeApp(a) { const list = window.NeisMock.apps, i = list.indexOf(a); if (i >= 0) list.splice(i, 1); render(); }
  const render = () => window.dispatchEvent(new Event('mock-render'));

  // '나쁜 경우' 스위치(화면 왼쪽 체크 칸). 바꾸면 화면을 다시 엶. 업로드 창이 iframe 안인 경우는 아직 못 흉내 냄.
  window.NeisMockBadCases = [
    ['noDirty', 'setValue 해도 바뀐 줄이 안 됨'], ['noByteAuto', '바이트 칸이 저절로 안 바뀜'], ['sameName', '동명이인'],
    ['transfer', '전출 줄(잠김)'], ['locked', '잠긴 줄'], ['crlf', '기존 글 줄바꿈 CRLF'], ['closed', '마감 상태로 열기'],
    ['threeAreas', '영역 3개'], ['areaOrder', 'A 번호와 영역 목록 차례 다름'], ['sorted', '화면 줄 차례 ≠ 자료 줄 차례']
  ];
  window.NeisMockStudents = students;
  window.NeisMockScreens = { seteuk, attend, scrfe };
})();
