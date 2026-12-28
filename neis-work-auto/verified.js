/**
 * verified.js — '실제 나이스에서 확인됨' 표(한 곳). 검토 고칠 것 24.
 * 모의 나이스에서 다 된 기능도, 실제 나이스에서는 학교 PC 확인(관문)을 넘기 전까지 막거나 줄여서만 켠다.
 * 모의인지 실제인지는 페이지가 바꿀 수 없는 탭 주소(origin)로만 가린다.
 * 확인되면 ok: true 와 날짜·관문을 적는다(선생님 확인 결과를 받은 PR 에서만).
 */
(function (root) {
  'use strict';
  const VERIFIED = {
    // 세특 칸 채우기: G1(한 학생 실제 최종 글로 채우고 [저장] 뒤 다시 조회) 전에는 실제 나이스에서 '한 명만'
    seteukFill: { ok: false, gate: 'G1', before: 'one', what: 'setValue 로 넣은 줄이 [저장]에 실리는지' },
    // 데스크 세특 가져오기: G1 이 확인되면 같이 켬. 그전에는 모의 나이스에서만
    seteukFromDesk: { ok: false, gate: 'G1', before: 'off', what: '확장으로 넣은 글이 저장 뒤 다시 조회해도 남는지' },
    // 점수 파일 올리기: G2 와 여쭐 것 '가'(올리기가 곧 저장인지) 전에는 실제 나이스에서 꺼 둠
    scoreUpload: { ok: false, gate: 'G2·가', before: 'off', what: '[일괄업로드]가 저장 없이 화면에만 채우는지' }
  };

  function kindOf(url) {
    try {
      const u = new URL(url);
      if (u.protocol === 'https:' && u.hostname.endsWith('.neis.go.kr')) return 'real';
      if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost') && u.pathname.startsWith('/neis-mock/')) return 'mock';
    } catch (_) { /* 주소가 아니면 아님 */ }
    return 'other';
  }

  // 'full' 다 됨 · 'one' 한 명만 · 'off' 안 됨
  function modeOf(feature, url) {
    const k = kindOf(url);
    if (k === 'mock') return 'full';
    if (k !== 'real') return 'off';
    const v = VERIFIED[feature];
    if (!v) return 'off';
    return v.ok ? 'full' : v.before;
  }

  root.NeisVerified = { VERIFIED, kindOf, modeOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.NeisVerified;
})(typeof self !== 'undefined' ? self : this);
