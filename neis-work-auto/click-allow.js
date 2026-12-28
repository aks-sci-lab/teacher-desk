/**
 * click-allow.js (MAIN world) — 나이스에서 확장이 '누를 수 있는 단추' 허용 목록과, 단추를 누르는 단 한 곳 (2026-12-28).
 *
 * 지키는 것(점수·출결 연동 검토 고칠 것 9)
 * - 목록에 적힌 것만 누른다. 화면(앱 ID)과 단추 ID 로 적고, 나이스가 다른 글자를 달고 있으면 누르지 않는다.
 * - '그 단추의 자리'만 누른다. 화면 전체에서 글자가 같은 다른 단추를 누르지 않고, 자리를 못 찾으면 누르지 않는다.
 * - 메뉴 열기·양식 받기·창 닫기도 이 파일을 거친다. 다른 파일에는 누르는 코드가 없다(시험이 지킴).
 * - 저장·마감·승인요청·제출·삭제·결재·[적용]·[일괄…] 은 목록에 잘못 적혀도 한 번 더 막는다.
 * 새 단추를 더할 때는 여기 SCREENS 에 한 줄 적는다. 에듀파인은 page-edufine.js 의 ALLOW_PRESS 가 따로 지킨다.
 */
(function (root) {
  'use strict';

  const OH = 'edu/sw/his/edc/oh/his_edcoh00_';
  // 앱 ID → { 단추 ID: 단추 글자 } — 글자를 모르는 단계 이동 단추는 ANY(ID 로만 맞춤)
  const ANY = null;
  const SCREENS = {
    'edu/ga/srv/mym/mm/srv_mymmm00_m00': { btnAply: '신청' },        // 개인근무상황관리: 신청 창 열기
    'edu/ga/srv/mym/mm/srv_mymmm00_p00': { btnRowAdd: '행추가' },    // 신청 창: 빈 줄 더하기
    [`${OH}m03`]: { btnAdd: '행추가' },                               // 편제 3단계 강의실: 빈 줄 더하기
    [`${OH}m07`]: { btnAdd: '행추가' },                               // 편제 2단계 과목군: 빈 줄 더하기
    [`${OH}m01`]: { 'btnStep01-1': ANY, btnStep02: ANY, btnStep03: ANY, btnStep04: ANY, btnStep05: ANY, btnStep06: ANY } // 1~6단계 화면 이동
  };
  // 왼쪽 메뉴: 글자가 똑같은 것만
  const MENUS = ['기본메뉴 및 승인사항', '복무', '개인근무상황관리'];

  // 양식 받기: 화면마다 단추 ID 를 다 알 수 없어 '…양식', '…양식 다운로드', '엑셀내려받기' 로 끝나는 글자만(올리기·등록으로 끝나면 안 됨)
  const TEMPLATE_RE = /(양식|서식|샘플|템플릿|예시)(파일)?(다운로드|내려받기|받기|다운)?$/;
  const EXCEL_RE = /(엑셀|excel)(파일)?(다운로드|내려받기|받기|다운)$/i;
  const PLAIN_RE = /^(다운로드|내려받기)$/; // 글자가 이것뿐이면 열린 창(_p00 …) 안에서만
  // 양식이 든 '파일올리기' 창을 여는 것은 편제 1~6단계 화면에서만(수행평가 [일괄파일업로드]는 선생님이 엶)
  const OPENER_APP_RE = /^edu\/sw\/his\/edc\/oh\/his_edcoh\d\d_m\d\d$/;
  const OPENER_RE = /^(엑셀)?(파일올리기|파일업로드|엑셀업로드|일괄올리기)$/;
  const CLOSE_RE = /^(닫기|취소)$/;

  // 두 번째 그물: 위 목록에 잘못 적어도 이 단추들은 누르지 않는다
  const NEVER_ID_RE = /^btn(Save|Ddln|AllRelmDdln|WrkAprv|AprvDmnd|Aprv|Del|Delete|Submit|Sbmt|Sanc)/i;
  const NEVER_ID = new Set(['btnAdd2', 'btnAtteAdd']); // 편제 2·5단계 [추가]: 누르는 즉시 반영될 수 있음
  const NEVER_TEXT_RE = /(저장|승인요청|마감|제출|삭제|결재|상신|적용|일괄등록|일괄업로드|일괄파일업로드|산출)/;

  const trim = (v) => String(v ?? '').replace(/\s*선택됨$/, '').replace(/\s+/g, '');
  const textOf = (ctrl) => trim(ctrl?.text);
  function isNever(id, text) {
    const t = trim(text);
    return NEVER_ID_RE.test(String(id || '')) || NEVER_ID.has(String(id || '')) || NEVER_TEXT_RE.test(t) || t === '추가';
  }

  /** 이 화면에서 이 단추를 눌러도 되나. why: 'fixed'(기본) · 'template' · 'opener' */
  function isAllowed(appId, controlId, text, why = 'fixed') {
    if (isNever(controlId, text)) return false;
    const t = trim(text);
    if (why === 'template') return TEMPLATE_RE.test(t) || EXCEL_RE.test(t) || (/_p\d+$/.test(String(appId || '')) && PLAIN_RE.test(t));
    if (why === 'opener') return OPENER_APP_RE.test(String(appId || '')) && OPENER_RE.test(t);
    const list = Object.prototype.hasOwnProperty.call(SCREENS, appId) ? SCREENS[appId] : null;
    if (!list || !Object.prototype.hasOwnProperty.call(list, controlId)) return false;
    return list[controlId] === ANY || !t || t === trim(list[controlId]);
  }

  const shown = (el) => el.offsetParent !== null && !el.classList.contains('cl-disabled');
  // 나이스 단추의 aria-label 은 '신청(새 창 열림)' 처럼 뒤에 설명이 붙음 → 괄호 앞까지
  const sameLabel = (el, text) => trim(el.innerText) === text || trim(el.getAttribute('aria-label')).replace(/\(.*$/, '') === text;

  function runningApps() {
    return root.cpr?.core?.Platform?.INSTANCE?.getAllRunningAppInstances?.() || [];
  }
  function countSameText(text) {
    let n = 0;
    for (const inst of runningApps()) {
      const all = inst?.getContainer?.()?.getAllRecursiveChildren?.() || [];
      n += all.filter((c) => c?.type === 'button' && textOf(c) === text).length;
    }
    return n;
  }

  /**
   * 그 단추의 화면 자리 찾기. 확실할 때만 돌려준다.
   * ① 나이스가 알려 준 단추 자리(getActualRect)와 겹치는 것 ② 열린 모든 화면을 통틀어 그 글자 단추가 하나뿐일 때
   */
  function locate(ctrl) {
    const text = textOf(ctrl);
    if (!text) return null;
    const same = [...root.document.querySelectorAll('.cl-button')].filter((el) => shown(el) && sameLabel(el, text));
    let rect = null;
    try { rect = ctrl.getActualRect?.() || null; } catch (_) { /* 자리를 못 알려 주는 판 */ }
    if (rect && rect.width > 0 && rect.height > 0) {
      const near = same.filter((el) => {
        const b = el.getBoundingClientRect();
        return Math.abs(b.left - rect.left) <= 3 && Math.abs(b.top - rect.top) <= 3;
      });
      if (near.length === 1) return near[0];
    }
    return same.length === 1 && countSameText(text) === 1 ? same[0] : null;
  }

  function clickEl(target) {
    const r = target.getBoundingClientRect();
    const opts = { bubbles: true, cancelable: true, view: root, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    const fire = (Type, name) => { try { target.dispatchEvent(new Type(name, opts)); } catch (_) { /* 없는 이벤트 종류 */ } };
    fire(root.PointerEvent, 'pointerdown');
    fire(root.MouseEvent, 'mousedown');
    fire(root.PointerEvent, 'pointerup');
    fire(root.MouseEvent, 'mouseup');
    target.click();
    return true;
  }

  /** 나이스 단추 누르기: 목록에 있고, 켜져 있고, 그 단추를 정확히 가리킬 수 있을 때만 */
  function press(app, controlId, { why = 'fixed' } = {}) {
    const ctrl = app?.lookup?.(controlId);
    if (!ctrl || ctrl.enabled === false || ctrl.visible === false) return false;
    // 글자 없이 이름표(fieldLabel)만 있는 단추도 있음
    if (isNever(controlId, ctrl.fieldLabel) || !isAllowed(app?.app?.id, controlId, ctrl.text || ctrl.fieldLabel, why)) {
      root.console?.warn('[나이스 자동입력] 허용 목록에 없는 단추라 누르지 않았어요:', controlId, ctrl.text || '');
      return false;
    }
    const el = locate(ctrl);
    if (el) return clickEl(el);
    // 화면 자리가 확실하지 않으면(같은 글자 단추가 여럿) 나이스의 그 단추 자체에 누르기를 보냄 — 다른 단추로 갈 수 없는 길
    if (typeof ctrl.click === 'function') { ctrl.click(); return true; }
    if (root.cpr?.events?.CMouseEvent && typeof ctrl.dispatchEvent === 'function') {
      try { ctrl.dispatchEvent(new root.cpr.events.CMouseEvent('click')); return true; } catch (_) { /* 못 보내면 안 누름 */ }
    }
    return false;
  }

  /** 왼쪽 메뉴 한 칸 누르기: 글자가 MENUS 와 똑같은 요소만 */
  function pressMenu(el) {
    if (!el || el.closest?.('.cl-grid, .cl-dialog')) return false; // 업무 표·창 안의 같은 글자는 메뉴가 아님
    const names = [trim(el.innerText || el.textContent), trim(el.getAttribute?.('aria-label'))];
    if (!MENUS.some((m) => names.includes(trim(m)))) return false;
    return clickEl(el.closest?.('.cl-accordion-header, .cl-tree-item, .cl-button, a, button') || el);
  }

  /** 열린 창(.cl-dialog) 안의 '양식 받기' 단추 요소 누르기(나이스 단추로 못 찾은 창에서만 씀) */
  function pressTemplateEl(el) {
    const label = trim(el?.innerText) || trim(el?.getAttribute?.('aria-label'));
    return Boolean(el) && isAllowed('_p00', '', label, 'template') && clickEl(el);
  }

  /** 양식을 받으려고 확장이 연 창 닫기: [닫기]·[취소] 또는 오른쪽 위 ✕ */
  function closeDialog(dialog) {
    if (!dialog) return false;
    const btn = [...dialog.querySelectorAll('.cl-button')].find((el) => shown(el) && CLOSE_RE.test(trim(el.innerText)))
      || dialog.querySelector('.cl-dialog-close, [aria-label="닫기"]');
    return btn ? clickEl(btn) : false;
  }

  root.NeisClick = { SCREENS, MENUS, isNever, isAllowed, locate, press, pressMenu, pressTemplateEl, closeDialog };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.NeisClick;
})(typeof window !== 'undefined' ? window : globalThis);
