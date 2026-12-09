/**
 * mock-screens.js — 모의 나이스 화면 셋(가짜 학생만): 세특·출결(결석자및개인별출결현황)·수행평가 점수 관리 + 파일일괄등록 팝업.
 * 앱·컨트롤·데이터셋·열 이름은 선생님이 [화면 분석]으로 준 실제 구조를 따름. '추측' 이라 적힌 것만 모름.
 */
(() => {
  'use strict';
  const { AppInstance, addApp, log } = window.NeisMock;

  // 가짜 학생(실제 학생 아님)
  const NAMES = ['김가온', '이하늘', '박다온', '최보람', '정새봄', '강하람', '윤바다', '장푸름', '임노을', '한별', '오누리', '서가람'];
  const STUDENTS = NAMES.map((name, i) => ({ ban: 1 + Math.floor(i / 6), num: (i % 6) + 1 + (i % 6 >= 2 ? 1 : 0), name, id: `S${String(1001 + i)}` }));
  STUDENTS[3].change = '전입학'; STUDENTS[3].mvin = 'Y';
  const SBJT = { ayr: '2026', sem: '2', grd: '1', etbClrmCd: '01', clrmNm: '1강의실', sbjtCd: 'SC201', sbjtNm: '과학탐구실험2(1)' };

  // ── 1) 과목별 세부능력 및 특기사항 his_scrmc50_m00 ──
  function seteuk() {
    const a = new AppInstance('edu/sw/his/scr/mc/his_scrmc50_m00', '과목별 세부능력 및 특기사항');
    a.dm('dmSearch', ['ayr', 'sem', 'grd', 'etbClrmCd', 'sbjtCd', 'sbjtNm'], SBJT);
    const fin = a.dm('dmCheckTeukDesc', ['finYn'], { finYn: 'N' });
    const ds = a.ds('dsGridMain', ['classNo', 'stuFlnm', 'genDetaAbtSpablMteCn', 'genDetaAbtSpablMteCnLength', 'totalLength',
      'stuInvlNo', 'codeNm', 'mvinYn', 'taGb', 'enableYn']);
    a.ctrl('cmbAyr', 'combobox', '학년도', { value: SBJT.ayr, items: [['2026', '2026']] });
    a.ctrl('cmbSem', 'combobox', '학기', { value: SBJT.sem, items: [['1', '1학기'], ['2', '2학기']] });
    a.ctrl('cmbClrm', 'combobox', '강의실', { value: SBJT.etbClrmCd, items: [['01', `${SBJT.sbjtNm} ${SBJT.clrmNm}`]] });
    a.button('btnSearch', '조회', { onClick: () => {
      ds.build(STUDENTS.map((s, i) => ({ classNo: `1학년 ${s.ban}반 ${s.num}번`, stuFlnm: s.name, stuInvlNo: s.id,
        genDetaAbtSpablMteCn: i === 1 ? '이미 적어 둔 세특 글(가짜).' : '', genDetaAbtSpablMteCnLength: i === 1 ? String(window.NeisMockBytes('이미 적어 둔 세특 글(가짜).')) : '', codeNm: s.change || '', mvinYn: s.mvin || 'N', taGb: '1', enableYn: 'Y' })));
      log(`세특 명단 ${ds.getRowCount()}명을 불러왔어요`);
    } });
    a.button('btnSave', '저장', { onClick: () => saveChanged(ds, 'genDetaAbtSpablMteCn') });
    a.button('btnDel', '삭제', { onClick: () => log('  └ (모의) 삭제는 흉내만 냄') });
    a.button('btnDdln', '마감', { onClick: () => { fin.setValue('finYn', 'Y'); log('  └ (모의) 마감됨: finYn=Y — 확장은 이제 넣기를 거절해야 함'); render(); } }); // 추측: 마감 단추 ID
    a.button('btnDdlnCncl', '마감취소', { onClick: () => { fin.setValue('finYn', 'N'); log('  └ (모의) 마감 풀림'); render(); } }); // 추측
    a.grid('grdMain', ds, [['반/번호', 'classNo'], ['성명', 'stuFlnm'], ['학적변동', 'codeNm'],
      ['세부능력 및 특기사항', 'genDetaAbtSpablMteCn', 'textarea'], ['바이트', 'genDetaAbtSpablMteCnLength']]);
    ds.onChange((r) => { if (r === undefined) return; const t = String(ds.rows[r].genDetaAbtSpablMteCn || ''); ds.rows[r].genDetaAbtSpablMteCnLength = String(window.NeisMockBytes(t)); });
    return addApp(a);
  }

  // ── 2) 결석자및개인별출결현황 his_srgas00_m06 ──
  function attend() {
    const a = new AppInstance('edu/sw/his/sr/ga/his_srgas00_m06', '결석자및개인별출결현황');
    const dm = a.dm('dmSearch', ['beginDd', 'endDd', 'gyulsukGb', 'gyulgwaOpt'], { beginDd: '20261119', endDd: '20261119', gyulsukGb: '', gyulgwaOpt: '' });
    const ds = a.ds('dsListAbeYmdAbeStu', ['grd', 'dddepNm', 'clsNm', 'clsNo', 'stuFlnm', 'absentDays', 'gyulsukIllIlsu', 'gyulsukSagoIlsu', 'gyulsukEtcIlsu',
      'chulsukInjungIlsu', 'lateIllIlsu', 'chotoeIllIlsu', 'chotoeSagoIlsu', 'gyulgwaIllIlsu', 'gyulgwaSagoIlsu', 'sameFlnm', 'ordScCd', 'clsCd', 'stuInvlNo', 'dddepCd', 'stuBrdt']);
    // 가짜 출결: 날짜 → [학생 번호, 종류]
    const EVENTS = { '20261119': [[0, 'gyulsukIllIlsu'], [4, 'chotoeIllIlsu'], [7, 'gyulgwaSagoIlsu']], '20261120': [[1, 'gyulsukSagoIlsu'], [9, 'chotoeSagoIlsu']] };
    a.ctrl('dtiBeginDd', 'dateinput', '시작일', { value: dm.getValue('beginDd') });
    a.ctrl('dtiEndDd', 'dateinput', '종료일', { value: dm.getValue('endDd') });
    a.button('btnSearch', '조회', { onClick: () => {
      const b = dm.getValue('beginDd'), e = dm.getValue('endDd'), sum = new Map();
      for (const [d, list] of Object.entries(EVENTS)) if (d >= b && d <= e) for (const [i, k] of list) {
        const o = sum.get(i) || {}; o[k] = (o[k] || 0) + 1; sum.set(i, o);
      }
      ds.build([...sum].map(([i, o]) => { const s = STUDENTS[i]; return { grd: '1', dddepNm: '일반', clsNm: `${s.ban}반`, clsNo: String(s.num), stuFlnm: s.name,
        absentDays: String((o.gyulsukIllIlsu || 0) + (o.gyulsukSagoIlsu || 0)), ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])), stuInvlNo: s.id }; }));
      log(`출결 ${b}~${e} 조회: ${ds.getRowCount()}명`);
    } });
    a.grid('grdMain', ds, [['반', 'clsNm'], ['번호', 'clsNo'], ['성명', 'stuFlnm'], ['결석', 'absentDays'], ['질병결석', 'gyulsukIllIlsu'], ['미인정결석', 'gyulsukSagoIlsu'],
      ['질병조퇴', 'chotoeIllIlsu'], ['미인정조퇴', 'chotoeSagoIlsu'], ['질병결과', 'gyulgwaIllIlsu'], ['미인정결과', 'gyulgwaSagoIlsu']]);
    return addApp(a);
  }

  // ── 3) 수행평가 점수 관리 his_scrfe30_m00 + 파일일괄등록 팝업 ──
  const AREAS = [['A1', '과학 실험과 발표 수업'], ['A2', '생활 속 첨단과학 과학기술 미래 등 다양한 분야의 포트폴리오 작성']];
  function scrfe() {
    const a = new AppInstance('edu/sw/his/scr/fe/his_scrfe30_m00', '수행평가 점수 관리');
    a.dm('dmSearch', ['ayr', 'sem', 'grd', 'etbClrmCd', 'sbjtCd'], SBJT);
    const cols = ['clsNm', 'clsNo', 'stuFlnm', 'stuInvlNo', ...AREAS.flatMap(([k]) => [`${k}_scr`, `${k}_absCd`])]; // 추측: A1_ 뒤 이름
    const ds = a.ds('dsFulEvlScrMngAllRelm', cols);
    a.ds('dsFulEvlRelmAllBySbjt', ['relmCd', 'relmNm', 'pfscr']).build(AREAS.map(([k, n], i) => ({ relmCd: String(i + 1), relmNm: n, pfscr: '100' })));
    a.ctrl('cmbBndeInptRelm', 'combobox', '영역', { items: AREAS.map(([, n], i) => [String(i + 1), n]) });
    a.ctrl('cmb1', 'combobox', '결시명칭', { items: [['0', ''], ['1', '인정결'], ['2', '질병결'], ['5', '미인정결'], ['6', '기타결']] });
    a.button('btnSearch', '조회', { onClick: () => {
      ds.build(STUDENTS.map((s, i) => ({ clsNm: String(s.ban), clsNo: String(s.num), stuFlnm: s.name, stuInvlNo: s.id, A1_scr: i < 3 ? '90' : '', A2_scr: i < 3 ? '100' : '' })));
      log(`수행평가 명단 ${ds.getRowCount()}명을 불러왔어요`);
    } });
    a.button('btnBndeFileUpload', '파일일괄등록', { onClick: () => openUpload(ds) });
    a.button('btnSave', '저장', { onClick: () => saveChanged(ds, 'A1_scr') });
    a.button('btnDdln', '마감', { onClick: () => log('  └ (모의) 마감은 흉내만 냄') }); // 추측: 마감 단추 ID
    a.button('btnAllRelmDdln', '전체영역마감', { onClick: () => log('  └ (모의) 전체영역마감은 흉내만 냄') });
    a.grid('grdMainAll', ds, [['반', 'clsNm'], ['번호', 'clsNo'], ['성명', 'stuFlnm'], ...AREAS.map(([k], i) => [`영역${i + 1} 점수`, `${k}_scr`, 'number'])]);
    return addApp(a);
  }

  // 팝업: 실제 그림(2026-12-09)대로 [엑셀다운로드][일괄업로드][저장] + 학생마다 변경전/변경후 두 줄 + [닫기]
  function openUpload(mainDs) {
    if (!mainDs.getRowCount()) { log('  └ 먼저 [조회] 하세요'); return; }
    const a = new AppInstance('edu/sw/his/scr/fe/his_scrfe30_p01', '수행평가 파일일괄등록'); // 추측: 팝업 앱 ID
    const ds = a.ds('dsBndeUpload', ['clsNm', 'clsNo', 'stuFlnm', 'stuInvlNo', 'gubun', 'A1_scr', 'A2_scr']); // 추측: 데이터셋·열 이름
    const rows = [];
    for (let r = 0; r < mainDs.getRowCount(); r++) {
      const g = (c) => mainDs.getValue(r, c);
      rows.push({ clsNm: g('clsNm'), clsNo: g('clsNo'), stuFlnm: g('stuFlnm'), stuInvlNo: g('stuInvlNo'), gubun: '변경전', A1_scr: g('A1_scr'), A2_scr: g('A2_scr') });
      rows.push({ stuInvlNo: g('stuInvlNo'), gubun: '변경후' });
    }
    ds.build(rows);
    a.button('btnExcelDown', '엑셀다운로드', { onClick: () => downloadTemplate(ds) });
    a.button('btnBndeUpload', '일괄업로드', { onClick: () => pickFile((text) => fillAfter(ds, text)) });
    a.button('btnSave', '저장', { onClick: () => {
      let n = 0;
      for (let r = 1; r < ds.getRowCount(); r += 2) {
        const id = ds.getValue(r, 'stuInvlNo'), mr = mainDs.rows.findIndex((x) => x.stuInvlNo === id);
        for (const [k] of AREAS) { const v = ds.getValue(r, `${k}_scr`); if (mr >= 0 && v !== '') { mainDs.setValue(mr, `${k}_scr`, v); n++; } }
      }
      mainDs.commit(); log(`  └ (모의) 팝업 저장: 점수 ${n}칸을 나이스에 저장한 셈`, 'danger'); closeApp(a);
    } });
    a.button('btnClose', '닫기', { onClick: () => closeApp(a) });
    a.grid('grdUpload', ds, [['반', 'clsNm'], ['번호', 'clsNo'], ['성명', 'stuFlnm'], ['구분', 'gubun'], ...AREAS.map(([k, n]) => [n, `${k}_scr`])], { dialog: true, title: '수행평가 파일일괄등록' });
    addApp(a); render();
  }

  function downloadTemplate(ds) { // 실제는 엑셀(.xlsx) — 모의는 CSV. 추측: 열 차례
    const head = ['반', '번호', '성명', ...AREAS.map(([, n]) => n)];
    const lines = [head.join(',')];
    for (let r = 0; r < ds.getRowCount(); r += 2) lines.push([ds.getValue(r, 'clsNm'), ds.getValue(r, 'clsNo'), ds.getValue(r, 'stuFlnm'), '', ''].join(','));
    const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }));
    const el = Object.assign(document.createElement('a'), { href: url, download: '수행평가_업로드양식_모의.csv' });
    el.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    log('  └ 업로드 양식(CSV, 모의)을 내려받았어요');
  }

  function pickFile(cb) {
    const inp = Object.assign(document.createElement('input'), { type: 'file', accept: '.csv,.txt' });
    inp.onchange = () => { const f = inp.files[0]; if (f) f.text().then(cb); };
    inp.click();
  }

  // 올린 파일 → '변경후' 줄에만 채움(저장 아님). 반·번호·이름이 모두 맞는 줄만.
  function fillAfter(ds, text) {
    const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim()).slice(1);
    let ok = 0, miss = 0;
    for (const l of lines) {
      const [ban, num, name, ...sc] = l.split(/[,\t]/).map((x) => x.trim());
      let hit = -1;
      for (let r = 0; r < ds.getRowCount(); r += 2) if (ds.getValue(r, 'clsNm') === ban && ds.getValue(r, 'clsNo') === num && ds.getValue(r, 'stuFlnm') === name) hit = r;
      if (hit < 0) { miss++; continue; }
      AREAS.forEach(([k], i) => { if (sc[i] !== undefined && sc[i] !== '') ds.setValue(hit + 1, `${k}_scr`, sc[i]); });
      ok++;
    }
    log(`  └ 일괄업로드: ${ok}명 '변경후' 줄에 채움, 못 찾은 줄 ${miss} — 아직 저장 안 됨`);
  }

  function saveChanged(ds, col) {
    const rs = window.NeisMock.RowState, idx = ds.getRowStatedIndices(rs.UPDATED);
    log(`  └ (모의) 저장: 바뀐 줄 ${idx.length}개만 서버로 보낸 셈 — ${idx.map((r) => ds.getValue(r, 'stuFlnm')).join(', ') || '없음'}`, 'danger');
    if (col) ds.commit();
  }

  function closeApp(a) { const list = window.NeisMock.apps, i = list.indexOf(a); if (i >= 0) list.splice(i, 1); render(); }
  const render = () => window.dispatchEvent(new Event('mock-render'));

  window.NeisMockBytes = (t) => { let n = 0; for (const ch of String(t).replace(/\r?\n/g, '\r\n')) n += ch.charCodeAt(0) < 128 ? 1 : 3; return n; }; // 추측: 한글 3·영문 1·줄바꿈 2
  window.NeisMockScreens = { seteuk, attend, scrfe };
})();
