/**
 * popup-work.js — 근무상황 대분류·소분류 목록 한 곳 (popup.js 보다 먼저 읽힘).
 * 처음 목록은 실제 나이스 [신청] 창 기록(2026-12-15·12-22)에서 글자·코드가 확인된 것만 둔다.
 * 나머지(공가·대체휴무·결근·기타의 소분류)는 지어내지 않고, 신청 창이 열렸을 때 나이스 목록을 그대로 읽어 채우고 기억한다.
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
        it('W0206', '병외출'), it('W0207', '공무상병지각'), it('W0208', '공무상병조퇴'), it('W0209', '공무상병외출'), it('W0210', '공무상반일병가')],
      W04: [it('W0401', '육아시간'), it('W0402', '모성보호시간'), it('W0403', '경조사휴가'), it('W0404', '출산휴가'), it('W0405', '난임치료시술휴가'),
        it('W0406', '여성보건휴가'), it('W0407', '교권침해교원지원휴가'), it('W0408', '수업휴가'), it('W0409', '포상휴가'),
        it('W0410', '유산휴가(사산휴가)'), it('W0411', '가족돌봄휴가(유급)'), it('W0412', '가족돌봄휴가(무급)'), it('W0414', '임신검진휴가'),
        it('W0426', '임신검진동행휴가'), it('W0417', '장기재직휴가'), it('W0418', '학습휴가'), it('W0422', '재해구호휴가'), it('W0498', '기타특별휴가')],
      W08: [it('W0801', '교육공무원법제41조연수')]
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
      // 지금 소분류 칸에 뜬 것 → 이미 아는 것 → 줄 표의 전체 목록(선생님께 안 뜨는 항목이 섞여 있을 수 있어 맨 뒤)
      sclf[value] = own(now).length ? own(now) : (base.sclf[value]?.length ? base.sclf[value] : own(all));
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

  // 하루 2시간까지인 것(국가공무원 복무규정 제20조). 막지는 않고 알리기만 함
  const isTwoHour = (sclf) => ['W0401', 'W0402', '육아시간', '모성보호시간'].includes(String(sclf || '').trim());
  function workNotes(e) {
    const notes = [];
    const min = (Number(e.endHour) * 60 + Number(e.endMin)) - (Number(e.startHour) * 60 + Number(e.startMin));
    if (!e.sclf) notes.push('소분류는 나이스 창에서 골라 주세요');
    if (isTwoHour(e.sclf) && min > 120) notes.push('육아시간·모성보호시간은 하루 2시간까지예요. 시각을 확인해 주세요');
    return notes;
  }

  root.NeisWork = { DEFAULT_WORK, mergeWork, sclfChoices, isTwoHour, workNotes };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.NeisWork;
})(typeof self !== 'undefined' ? self : this);
