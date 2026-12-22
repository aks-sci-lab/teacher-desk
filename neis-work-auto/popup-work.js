/**
 * popup-work.js — 근무상황 대분류·소분류 목록 한 곳 (popup.js 보다 먼저 읽힘).
 * 처음 목록은 실제 나이스 [신청] 창 기록(2026-12-15·12-22)에서 글자·코드가 확인된 것만 둔다.
 * 나머지(공가·특별휴가·대체휴무·결근·연수·기타의 소분류)는 지어내지 않고, 신청 창이 열렸을 때 나이스 목록을 그대로 읽어 채우고 기억한다.
 * 출장은 근무상황 목록에 없음(나이스에서 따로 신청하는 화면).
 */
(function (root) {
  'use strict';
  const it = (value, label) => ({ value, label });
  const DEFAULT_WORK = {
    lclf: [it('W01', '연가'), it('W02', '병가'), it('W03', '공가'), it('W04', '특별휴가'), it('W05', '대체휴무'),
      it('W06', '결근'), it('W08', '연수'), it('W99', '기타')],
    sclf: {
      W01: [it('W0101', '연가'), it('W0102', '반일연가'), it('W0103', '지각'), it('W0104', '조퇴'), it('W0105', '외출')],
      W02: [it('W0201', '병가'), it('W0202', '공무상병가'), it('W0203', '반일병가'), it('W0204', '병지각'), it('W0205', '병조퇴'),
        it('W0206', '병외출'), it('W0207', '공무상병지각'), it('W0208', '공무상병조퇴'), it('W0209', '공무상병외출'), it('W0210', '공무상반일병가')]
    }
  };
  const PICK_IN_NEIS = '나이스 창에서 고르기';

  const clean = (list, re) => (Array.isArray(list) ? list : [])
    .filter((x) => x && re.test(x.value) && x.label).map((x) => it(String(x.value), String(x.label).trim()));

  /**
   * 신청 창에서 읽은 목록(options)을 지금 목록에 합침.
   * sclfAll = 줄 표 안 '근무상황' 칸(모든 소분류), sclf = 지금 고른 대분류의 소분류. 소분류 코드 앞 세 글자가 대분류 코드.
   */
  function mergeWork(prev, options) {
    const base = prev?.lclf?.length && prev.sclf ? prev : DEFAULT_WORK;
    const lclf = clean(options?.lclf, /^W\d{2}$/);
    if (!lclf.length) return base;
    const all = clean(options.sclfAll, /^W\d{4}$/);
    const now = clean(options.sclf, /^W\d{4}$/);
    const sclf = {};
    for (const { value } of lclf) {
      const own = (list) => list.filter((x) => x.value.startsWith(value));
      const found = own(now).length ? own(now) : own(all);
      sclf[value] = found.length ? found : (base.sclf[value] || []);
    }
    return { lclf, sclf };
  }

  /**
   * 소분류 칸에 보일 항목과 고를 값. 고른 값이 목록에 없으면 엉뚱한 첫 항목 대신 '나이스 창에서 고르기'(빈 값).
   */
  function sclfChoices(work, lclf, selected = '') {
    const list = work.sclf[lclf] || [];
    const hit = selected && list.find((x) => x.value === selected || x.label === selected);
    if (hit) return { list, value: hit.value };
    // 연가·병가는 예전처럼 첫 항목(연가·병가), 하나뿐이면 그것
    if (!selected && list.length && (lclf === 'W01' || lclf === 'W02' || list.length === 1)) return { list, value: list[0].value };
    return { list: [it('', PICK_IN_NEIS), ...list], value: '' };
  }

  root.NeisWork = { DEFAULT_WORK, mergeWork, sclfChoices };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.NeisWork;
})(typeof self !== 'undefined' ? self : this);
