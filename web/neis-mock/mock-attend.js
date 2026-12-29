/**
 * mock-attend.js — 모의 나이스 '교과교시별 출결 등록'(his_srgaa04_m01, 교과용, 하루 한 교시). 가짜 학생만.
 * 앱·표·열·단추 이름은 학교 PC 화면 기록(2026-12-28)에서 본 것. 출석상태 코드와 글자는 실제를 모르므로
 * 일부러 진짜처럼 보이지 않는 것(M1·M2…, '모의…')을 씀 — 실제 코드로 옮겨 적지 말 것.
 */
(() => {
  'use strict';
  const { AppInstance, addApp, log, bad } = window.NeisMock;
  const ID = 'edu/sw/his/srg/aa/his_srgaa04_m01';
  const SH = window.NeisShapes.apps[ID];
  const CODES = SH.guess.codes;
  const nameOf = (code) => (CODES.find(([c]) => c === code) || ['', ''])[1];

  function period() {
    const a = new AppInstance(ID, SH.title);
    a.dm('dmSearch', SH.known.datamaps.dmSearch, { ayr: '2026', sem: '2', grd: '1', atteYmd: '20261228', pir: '3' });
    const ds = a.ds('dsListCurrHrAtteStu', SH.known.datasets.dsListCurrHrAtteStu);
    const list = a.ds('dsListChrgeTcrPir', SH.known.datasets.dsListChrgeTcrPir);
    if (!bad.noLegend) a.ctrl('optMock', 'output', '', { text: `(모의 안내) ${CODES.map(([c, n]) => `${c}:${n}`).join(' ')}` });
    const B = (id, onClick) => a.button(id, SH.known.buttons[id], { onClick, enabled: !SH.states.기록.disabled.includes(id) });
    B('btnSearch', () => {
      list.build([{ grd: '1', sem: '2', pir: '3', etbSbjtNm: '과학탐구실험2', clsNm: '1학년 1반(과학탐구실험2)', atteDdlnNm: '미마감' }]);
      ds.build(window.NeisMockStudents().map((s, i) => {
        const code = bad.noAttend ? '' : { 1: 'M1', 3: 'M2', 5: 'M1' }[i] || '';
        return { grd: '1', dddepNm: '일반', clsNm: String(s.ban), clsNo: String(s.num), stuFlnm: s.name, stuInvlNo: s.id, stuBrdt: '',
          chulScCd: code, bfrChulScCd: code, atteScNm: nameOf(code), atteScCd: code && `S${code}`, atteDdlnYn: bad.closed ? 'Y' : 'N',
          dayAtteRmkCn: i === 1 ? '모의 사유(가짜)' : '' };
      }));
      log(`교시 출결 ${ds.getRowCount()}명을 불러왔어요`);
    });
    B('btnSave', () => { log('  └ (모의) 저장은 흉내만 냄', 'danger'); ds.commit(); });
    B('btnPirDdlnYn', () => log('  └ (모의) 출결일괄마감은 흉내만 냄', 'danger'));
    B('btnInsert', () => log('  └ (모의) 출결마감은 흉내만 냄', 'danger'));
    B('btnDelete', () => log('  └ (모의) 마감취소는 흉내만 냄', 'danger'));
    a.grid('grd1', ds, [['학년', 'grd'], ['반', 'clsNm'], ['번호', 'clsNo'], ['성명', 'stuFlnm'], ['출석상태', 'chulScCd', 'number'], ['', 'atteScNm'],
      ['마감', 'atteDdlnYn'], ['비고', 'atteRmkCn'], ['일출결사유', 'dayAtteRmkCn']]);
    a.grid('grdAtteYmd', list, [['교시', 'pir'], ['과목', 'clsNm'], ['마감', 'atteDdlnNm']]);
    ds.onChange((r) => { // 추측: 코드를 바꾸면 옆 글자가 저절로 바뀜
      if (r !== undefined) ds.rows[r].atteScNm = nameOf(ds.rows[r].chulScCd);
    });
    return addApp(a);
  }

  window.NeisMockBadCases.push(['noAttend', '출결이 적힌 학생이 없음'], ['noLegend', '화면에 코드 안내 글이 없음']);
  window.NeisMockScreens.period = period;
})();
