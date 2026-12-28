/**
 * mock-press.js — 모의 나이스 화면 둘: 개인근무상황관리(+신청 창)·편제 3단계 강의실관리. '확장이 누르는 단추'를 시험하는 곳(2026-12-28).
 * 확장이 [신청]·[행추가] 를 정확히 그 단추만 누르는지, [승인요청]·[저장] 은 안 누르는지 봄. 칸 이름은 확장이 실제로 쓰는 것(neis-shapes.js known).
 */
(() => {
  'use strict';
  const { AppInstance, addApp, log, bad } = window.NeisMock;
  const SH = window.NeisShapes.apps, S = window.NeisMockScreens;
  const MAIN = 'edu/ga/srv/mym/mm/srv_mymmm00_m00', POP = 'edu/ga/srv/mym/mm/srv_mymmm00_p00', ROOM = 'edu/sw/his/edc/oh/his_edcoh00_m03';
  const render = () => window.dispatchEvent(new Event('mock-render'));
  const text = (id, b) => SH[id].known.buttons[b] || SH[id].guess?.buttons?.[b] || b;

  // 나쁜 경우 twin: 같은 글자 단추가 있는 다른 화면이 함께 열려 있음 → 확장이 이것을 누르면 고장
  function twin(label) {
    if (!bad.twin) return;
    const a = new AppInstance('edu/sw/mock/other_m00', '함께 열린 다른 화면(가짜)');
    a.button('btnOther', label, { onClick: () => log(`  └ 고장: 다른 화면의 [${label}] 을 눌렀어요`, 'danger') });
    addApp(a);
  }

  function work() {
    const a = new AppInstance(MAIN, SH[MAIN].title);
    a.button('btnAply', text(MAIN, 'btnAply'), { onClick: openApply });
    a.button('btnWrkAprv', text(MAIN, 'btnWrkAprv'), { onClick: () => log('  └ (모의) 승인요청은 흉내만 냄', 'danger') });
    addApp(a); twin('신청');
    return a;
  }

  function openApply() {
    if (window.NeisMock.apps.some((x) => x.app.id === POP)) return;
    const a = new AppInstance(POP, SH[POP].title);
    const ds = a.ds('dsWork', ['lclf', 'sclf', 'from', 'to', 'time', 'reason']);
    const cur = () => ds.getRowCount() - 1, put = (k, v) => { if (cur() >= 0) ds.setValue(cur(), k, v); };
    const combo = (id, label, items, onPick, opts) => a.ctrl(id, 'combobox', label, { items, ...opts,
      selectItemByValue(v) { this.value = v; onPick?.(v, (this.items.find((x) => x[0] === v) || [])[1] || ''); } });
    const W = { W01: [['W0101', '연가'], ['W0104', '조퇴'], ['W0105', '외출']], W02: [['W0201', '병가'], ['W0205', '병조퇴']] };
    let sclf;
    combo('cmbWorkSittnLclfCd', '대분류', [['W01', '연가'], ['W02', '병가']], (v, t) => { sclf.items = W[v]; sclf.value = ''; put('lclf', t); });
    sclf = combo('cmbWorkSittnSclfCd', '소분류', W.W01, (_v, t) => put('sclf', t));
    const nn = (n, step = 1) => Array.from({ length: n }, (_, i) => String(i * step).padStart(2, '0')).map((x) => [x, x]);
    const time = () => put('time', `${bh.value || '--'}:${bm.value || '--'}~${eh.value || '--'}:${em.value || '--'}`);
    const bh = combo('cmbBgngH', '시작 시', nn(24), time), bm = combo('cmbBgngM', '시작 분', nn(12, 5), time);
    const eh = combo('cmbEndH', '끝 시', nn(24), time), em = combo('cmbEndM', '끝 분', nn(12, 5), time);
    const field = (id, label, key) => { let v = ''; const c = a.ctrl(id, 'inputbox', label); Object.defineProperty(c, 'value', { get: () => v, set: (x) => { v = x; put(key, x); } }); };
    field('dtiWorkYmdFrom', '시작일', 'from'); field('dtiWorkYmdTo', '종료일', 'to'); field('ipbWorkSittnRsnCn', '사유', 'reason');
    const addRow = () => { ds.build([...ds.getDatas(), {}]); };
    a.button('btnRowAdd', text(POP, 'btnRowAdd'), { onClick: () => { addRow(); render(); } });
    a.button('btnAprvDmnd', text(POP, 'btnAprvDmnd'), { onClick: () => log('  └ (모의) 승인요청은 흉내만 냄', 'danger') });
    a.button('btnClose', '닫기', { onClick: () => { const l = window.NeisMock.apps, i = l.indexOf(a); if (i >= 0) l.splice(i, 1); render(); } });
    a.grid('grdWork', ds, [['대분류', 'lclf'], ['소분류', 'sclf'], ['시작일', 'from'], ['종료일', 'to'], ['시각', 'time'], ['사유', 'reason']], { dialog: true });
    addRow();
    addApp(a); twin('행추가'); render();
  }

  function classroom() {
    const a = new AppInstance(ROOM, SH[ROOM].title);
    const ds = a.ds('dsRoom', ['name', 'cnt', 'seq', 'rmk']);
    a.button('btnAdd', text(ROOM, 'btnAdd'), { onClick: () => { ds.build([...ds.getDatas(), {}]); render(); } });
    a.button('btnSave', text(ROOM, 'btnSave'), { onClick: () => log('  └ (모의) 저장은 흉내만 냄', 'danger') });
    for (const [id, key, label] of [['ipbClrmNm2', 'name', '강의실명'], ['nbeClrmFxpCnt', 'cnt', '정원'], ['nbeSorSeqSn', 'seq', '정렬순서'], ['ipbClrmInfoRmkCn', 'rmk', '비고']]) {
      const c = a.ctrl(id, 'inputbox', label);
      Object.defineProperty(c, 'value', { get: () => ds.getValue(ds.getRowCount() - 1, key) ?? '', set: (v) => ds.setValue(ds.getRowCount() - 1, key, v) });
    }
    a.grid('grdMain', ds, [['강의실명', 'name'], ['정원', 'cnt'], ['정렬순서', 'seq'], ['비고', 'rmk']]);
    addApp(a); twin('행추가');
    return a;
  }

  window.NeisMockBadCases.push(['twin', '같은 글자 단추가 다른 화면에도 있음']);
  Object.assign(S, { work, classroom });
})();
