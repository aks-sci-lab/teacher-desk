/**
 * page-bridge.js (MAIN world)
 * 4세대 나이스 eXBuilder6(window.cpr) 런타임에 직접 접근하여
 * 개인근무상황관리(srv_mymmm00_m00 / srv_mymmm00_p00) 컨트롤을 제어합니다.
 */
(() => {
  const SOURCE_CONTENT = 'NEIS_AUTO_CONTENT';
  const SOURCE_PAGE = 'NEIS_AUTO_PAGE';

  const APP_MAIN_ID = 'edu/ga/srv/mym/mm/srv_mymmm00_m00';
  const APP_POPUP_ID = 'edu/ga/srv/mym/mm/srv_mymmm00_p00';
  const APP_EDCOH_STEPPER_ID = 'edu/sw/his/edc/oh/his_edcoh00_m01';
  const APP_CHC_SUG_ID = 'edu/sw/his/edc/oh/his_edcoh00_m07';
  const APP_CLASSROOM_ID = 'edu/sw/his/edc/oh/his_edcoh00_m03';
  const APP_STU_FRMTN_ID = 'edu/sw/his/edc/oh/his_edcoh00_m05';
  const APP_SETEUK_ID = 'edu/sw/his/scr/mc/his_scrmc50_m00'; // 세특 넣기는 page-seteuk.js

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function getRunningApps() {
    return window.cpr?.core?.Platform?.INSTANCE?.getAllRunningAppInstances?.() || [];
  }

  function findApp(targetId) {
    const apps = getRunningApps();
    // 동일 앱이 여러 개 떠 있으면 가장 최근(뒤쪽) 인스턴스 반환
    for (let i = apps.length - 1; i >= 0; i--) {
      if (apps[i]?.app?.id === targetId) return apps[i];
    }
    return null;
  }

  function getComboItems(ctrl) {
    if (!ctrl || typeof ctrl.getItems !== 'function') return [];
    return ctrl.getItems().map((it) => ({
      label: String(it.label ?? ''),
      value: String(it.value ?? '')
    }));
  }

  /**
   * 콤보박스 값을 코드(value) 또는 라벨(label)로 선택하고 eXBuilder6 이벤트를 발생시킵니다.
   */
  function setComboValue(app, controlId, target) {
    if (target === undefined || target === null || target === '') return { skipped: true };
    const ctrl = app.lookup(controlId);
    if (!ctrl) return { ok: false, reason: `컨트롤 없음: ${controlId}` };
    if (!ctrl.visible || !ctrl.enabled) return { skipped: true, reason: `비활성/숨김: ${controlId}` };

    const items = getComboItems(ctrl);
    const targetStr = String(target).trim();
    const matched =
      items.find((it) => it.value === targetStr) ||
      items.find((it) => it.label === targetStr) ||
      items.find((it) => it.label.includes(targetStr));

    if (!matched) {
      return { ok: false, reason: `${controlId}에서 '${targetStr}' 항목을 찾을 수 없음` };
    }

    const oldVal = ctrl.value;
    if (typeof ctrl.selectItemByValue === 'function') {
      // 두 번째 인자 true => selection-change / before-selection-change 이벤트 발생
      ctrl.selectItemByValue(matched.value, true);
    } else {
      ctrl.value = matched.value;
    }

    // 일부 버전/리스너 호환을 위해 값이 바뀌었으면 value-change도 보완
    if (oldVal !== matched.value && window.cpr?.events?.CValueChangeEvent) {
      try {
        ctrl.dispatchEvent(new window.cpr.events.CValueChangeEvent(oldVal, matched.value));
      } catch (_) {}
    }

    if (typeof ctrl.redraw === 'function') ctrl.redraw();
    return { ok: true, value: matched.value, label: matched.label };
  }

  /**
   * DateInput / InputBox / MaskEditor 값 설정 + CValueChangeEvent 발생
   */
  function setFieldValue(app, controlId, rawValue, { stripNonDigits = false } = {}) {
    if (rawValue === undefined || rawValue === null || rawValue === '') return { skipped: true };
    const ctrl = app.lookup(controlId);
    if (!ctrl) return { ok: false, reason: `컨트롤 없음: ${controlId}` };
    if (!ctrl.visible || !ctrl.enabled) return { skipped: true, reason: `비활성/숨김: ${controlId}` };

    const nextVal = stripNonDigits ? String(rawValue).replace(/\D/g, '') : String(rawValue);
    const oldVal = ctrl.value;

    ctrl.value = nextVal;
    if (oldVal !== nextVal && window.cpr?.events?.CValueChangeEvent) {
      try {
        ctrl.dispatchEvent(new window.cpr.events.CValueChangeEvent(oldVal, nextVal));
      } catch (_) {}
    }
    if (typeof ctrl.redraw === 'function') ctrl.redraw();
    return { ok: true, value: nextVal };
  }

  function setCheckboxValue(app, controlId, checked) {
    if (checked === undefined || checked === null) return { skipped: true };
    const ctrl = app.lookup(controlId);
    if (!ctrl) return { ok: false, reason: `컨트롤 없음: ${controlId}` };
    if (!ctrl.visible || !ctrl.enabled) return { ok: false, reason: `비활성/숨김: ${controlId}` };

    const nextBool = Boolean(checked);
    const oldVal = ctrl.value;
    if (ctrl.checked !== nextBool) {
      ctrl.checked = nextBool;
      const nextVal = ctrl.value;
      if (window.cpr?.events?.CValueChangeEvent) {
        try {
          ctrl.dispatchEvent(new window.cpr.events.CValueChangeEvent(oldVal, nextVal));
        } catch (_) {}
      }
      if (typeof ctrl.redraw === 'function') ctrl.redraw();
    }
    return { ok: true, checked: nextBool };
  }

  async function waitForControlEnabled(app, controlId, timeoutMs = 1000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const ctrl = app.lookup(controlId);
      if (ctrl && ctrl.visible && ctrl.enabled) return true;
      await sleep(80);
    }
    return false;
  }

  /**
   * 콤보박스 항목이 갱신될 때까지 잠시 대기
   */
  async function waitForComboOption(app, controlId, target, timeoutMs = 1500) {
    const start = Date.now();
    const targetStr = String(target || '').trim();
    while (Date.now() - start < timeoutMs) {
      const ctrl = app.lookup(controlId);
      if (ctrl && ctrl.visible && ctrl.enabled) {
        const items = getComboItems(ctrl);
        if (
          items.some(
            (it) => it.value === targetStr || it.label === targetStr || it.label.includes(targetStr)
          )
        ) {
          return true;
        }
      }
      await sleep(80);
    }
    return false;
  }

  // 신청 창 줄 표 안 '근무상황' 칸(cmb1)은 대분류와 상관없이 모든 소분류를 담고 있음(실제 화면 기록 66개) — 읽기만
  function getAllWorkItems(popupApp) {
    const inGrid = () => (popupApp.getContainer?.()?.getAllRecursiveChildren?.() || []).find((c) => c?.id === 'cmb1');
    return getComboItems(popupApp.lookup('cmb1') || inGrid());
  }

  /**
   * 근무상황 대분류·소분류: 코드나 글자가 똑같은 것, 없으면 그 글자가 든 항목이 '하나뿐일 때만' 고름.
   * 여러 개면(예: '공무상') 아무거나 고르지 않고 선생님께 알림
   */
  function setWorkCombo(app, controlId, what, target) {
    const items = getComboItems(app.lookup(controlId));
    const key = (v) => String(v).replace(/\s+/g, ''); // '41조 연수' = '교육공무원법제41조연수' 의 일부
    const t = key(target);
    const part = items.filter((it) => key(it.label).includes(t));
    const hit = items.find((it) => it.value === t) || items.find((it) => key(it.label) === t) || (part.length === 1 ? part[0] : null);
    if (hit) return setComboValue(app, controlId, hit.value);
    if (/출장/.test(t)) return { ok: false, reason: `${what} '${t}': 출장은 근무상황 목록에 없어요. 나이스 출장 화면에서 따로 신청해 주세요` };
    const why = part.length > 1 ? `맞는 것이 여러 개예요(${part.map((it) => it.label).join('·')})` : '나이스 목록에 없어요';
    return { ok: false, reason: `${what} '${t}': ${why}. 나이스 창에서 직접 골라 주세요` };
  }

  /**
   * 현재 화면 상태 및 신청 팝업 콤보박스 옵션 조회
   */
  function handleGetStatus() {
    const hasCpr = typeof window.cpr !== 'undefined';
    const mainApp = findApp(APP_MAIN_ID);
    const popupApp = findApp(APP_POPUP_ID);
    const chcSugApp = findApp(APP_CHC_SUG_ID);
    const classroomApp = findApp(APP_CLASSROOM_ID);
    const stuFrmtnApp = findApp(APP_STU_FRMTN_ID);

    let options = null;
    if (popupApp) {
      options = {
        lclf: getComboItems(popupApp.lookup('cmbWorkSittnLclfCd')),
        sclf: getComboItems(popupApp.lookup('cmbWorkSittnSclfCd')),
        sclfAll: getAllWorkItems(popupApp),
        avAplySc: getComboItems(popupApp.lookup('cmbAvAplyScCd')),
        avRsn: getComboItems(popupApp.lookup('cmbAvRsnCd'))
      };
    }

    return {
      ok: true,
      hasCpr,
      hasMainApp: Boolean(mainApp),
      hasPopupApp: Boolean(popupApp),
      hasChcSugApp: Boolean(chcSugApp),
      hasClassroomApp: Boolean(classroomApp),
      hasStuFrmtnApp: Boolean(stuFrmtnApp),
      hasSeteukApp: Boolean(findApp(APP_SETEUK_ID)),
      options
    };
  }

  /**
   * eXBuilder6 버튼을 확실하게 클릭 (DOM 클릭 우선 -> CMouseEvent -> ctrl.click)
   */
  // 안전장치(업무 데스크에 들일 때 더함): 저장·승인요청·마감·제출·삭제·결재 단추는 어떤 기능에서도 누르지 않는다.
  const NEVER_CLICK_ID_RE = /^btn(Save|Ddln|WrkAprv|AprvDmnd|Aprv|Del|Delete|Submit|Sbmt|Sanc)/i;
  const NEVER_CLICK_TEXT_RE = /(저장|승인요청|마감|제출|삭제|결재|상신)/;
  // 2·5단계 [추가]는 누르는 즉시 나이스 서버에 반영될 수 있어(실측 전) 줄 체크까지만 하고 선생님이 누른다.
  // '행추가'(빈 줄 만들기)는 막지 않도록 글자가 '추가' 하나일 때와 그 단추 ID 만 막는다.
  const NEVER_CLICK_ID_EXACT = new Set(['btnAdd2', 'btnAtteAdd']);
  const NEVER_CLICK_EXACT_TEXT_RE = /^\s*추가\s*$/;

  function isNeverClick(controlId, text, ctrl) {
    const label = `${text || ''} ${ctrl?.text || ''} ${ctrl?.fieldLabel || ''}`;
    return (
      NEVER_CLICK_ID_RE.test(String(controlId || '')) ||
      NEVER_CLICK_ID_EXACT.has(String(controlId || '')) ||
      NEVER_CLICK_TEXT_RE.test(label) ||
      NEVER_CLICK_EXACT_TEXT_RE.test(String(text || '')) ||
      NEVER_CLICK_EXACT_TEXT_RE.test(String(ctrl?.text || ''))
    );
  }

  function clickEkbButton(app, controlId, { ariaLabel = '', text = '', scopeDialog = false } = {}) {
    const ctrl = app?.lookup?.(controlId);
    if (isNeverClick(controlId, `${text} ${ariaLabel}`, ctrl)) {
      console.warn('[나이스 자동입력] 저장·승인·마감 단추는 자동으로 누르지 않습니다:', controlId, text);
      return false;
    }

    // 1) DOM에서 실제 .cl-button 요소 탐색 후 클릭 (cleopatra.js 이벤트 위임 가장 안정적)
    const root = scopeDialog
      ? [...document.querySelectorAll('.cl-dialog')].filter((d) => d.offsetParent !== null).pop() || document
      : document;

    const visibleButtons = [...root.querySelectorAll('.cl-button')].filter(
      (el) => el.offsetParent !== null && !el.classList.contains('cl-disabled')
    );

    let domBtn = null;
    if (ariaLabel) {
      domBtn = visibleButtons.find((el) => el.getAttribute('aria-label') === ariaLabel);
    }
    if (!domBtn && text) {
      domBtn = visibleButtons.find((el) => el.innerText?.trim() === text);
    }
    if (domBtn) {
      domBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      domBtn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
      domBtn.click();
      return true;
    }

    // 2) eXBuilder6 컨트롤 API fallback
    if (ctrl) {
      if (window.cpr?.events?.CMouseEvent) {
        try {
          ctrl.dispatchEvent(new window.cpr.events.CMouseEvent('click'));
          return true;
        } catch (_) {}
      }
      if (typeof ctrl.click === 'function') {
        ctrl.click();
        return true;
      }
    }
    return false;
  }

  function clickDomElement(el) {
    if (!el) return false;
    const target =
      el.closest?.('.cl-accordion-header, .cl-tree-item, .cl-button, a, button') || el;
    const rect = target.getBoundingClientRect();
    const opts = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2
    };
    try {
      target.dispatchEvent(new PointerEvent('pointerdown', opts));
    } catch (_) {}
    target.dispatchEvent(new MouseEvent('mousedown', opts));
    try {
      target.dispatchEvent(new PointerEvent('pointerup', opts));
    } catch (_) {}
    target.dispatchEvent(new MouseEvent('mouseup', opts));
    target.click();
    return true;
  }

  function findVisibleMenuElement(exactText) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const matches = [];
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue?.trim() !== exactText) continue;
      const el = node.parentElement;
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const style = window.getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      matches.push({ el, left: rect.left });
    }
    // 왼쪽 사이드바(x < 360) 영역 우선 선택
    const leftMatch = matches.find((m) => m.left < 360);
    return (leftMatch || matches[0])?.el || null;
  }

  /**
   * 초기화면/다른 메뉴에서도 왼쪽 [기본 메뉴 > 복무 > 개인근무상황관리]를 자동으로 열기
   */
  async function ensureMainAppOpen() {
    if (findApp(APP_MAIN_ID)) {
      return { ok: true, alreadyOpen: true };
    }

    // 1) '개인근무상황관리'가 이미 보이면 바로 클릭
    let menuItem = findVisibleMenuElement('개인근무상황관리');

    // 2) 안 보이면 '기본메뉴 및 승인사항' 열기 -> '복무' 클릭해 펼치기
    if (!menuItem) {
      let srvGroup = findVisibleMenuElement('복무');
      if (!srvGroup) {
        const myMenuBtn = document.querySelector('.cl-button[aria-label="기본메뉴 및 승인사항"]');
        if (myMenuBtn) {
          clickDomElement(myMenuBtn);
          await sleep(350);
        }
        srvGroup = findVisibleMenuElement('복무');
      }

      if (srvGroup) {
        clickDomElement(srvGroup);
        // '개인근무상황관리' 항목이 펼쳐질 때까지 최대 1.5초 대기
        for (let i = 0; i < 15; i++) {
          await sleep(100);
          menuItem = findVisibleMenuElement('개인근무상황관리');
          if (menuItem) break;
        }
      }
    }

    if (!menuItem) {
      return {
        ok: false,
        error: '왼쪽 메뉴에서 [복무 > 개인근무상황관리]를 찾지 못했습니다. 좌측 메뉴가 접혀 있다면 열어주세요.'
      };
    }

    clickDomElement(menuItem);

    // 개인근무상황관리 화면(srv_mymmm00_m00) 마운트 대기
    for (let i = 0; i < 40; i++) {
      await sleep(150);
      if (findApp(APP_MAIN_ID)) {
        await sleep(500);
        return { ok: true, opened: true };
      }
    }

    return {
      ok: false,
      error: '개인근무상황관리 메뉴를 클릭했지만 화면 로딩 시간이 초과되었습니다.'
    };
  }

  /**
   * 목록 화면에서 [신청] 버튼을 눌러 신청 팝업 열기 (필요 시 메뉴부터 자동 오픈)
   */
  async function handleOpenApplyPopup() {
    if (findApp(APP_POPUP_ID)) {
      return { ok: true, alreadyOpen: true };
    }

    let mainApp = findApp(APP_MAIN_ID);
    if (!mainApp) {
      const mainRes = await ensureMainAppOpen();
      if (!mainRes.ok) return mainRes;
      mainApp = findApp(APP_MAIN_ID);
    }

    const clicked = clickEkbButton(mainApp, 'btnAply', {
      ariaLabel: '신청(새 창 열림)',
      text: '신청'
    });
    if (!clicked) {
      return { ok: false, error: '신청 버튼(btnAply)을 찾을 수 없습니다.' };
    }

    // 팝업 인스턴스가 마운트될 때까지 대기
    for (let i = 0; i < 30; i++) {
      await sleep(150);
      if (findApp(APP_POPUP_ID)) {
        await sleep(300);
        return { ok: true, opened: true };
      }
    }
    return { ok: false, error: '신청 팝업이 열리지 않았습니다.' };
  }

  /**
   * 신청 팝업의 현재 선택된 행에 1건 입력
   */
  async function fillSingleEntry(popupApp, entry) {
    const warnings = [];

    // 1. 근무상황 대분류
    if (entry.lclf) {
      const r = setWorkCombo(popupApp, 'cmbWorkSittnLclfCd', '대분류', entry.lclf);
      if (r.ok === false) { warnings.push(r.reason); entry = { ...entry, sclf: '', avAplySc: '', avRsn: '' }; } // 엉뚱한 대분류 밑에서 고르지 않음
      await sleep(250);
    }

    // 2. 근무상황 소분류 (대분류 변경 후 동적 로드 대기)
    if (entry.sclf) {
      await waitForComboOption(popupApp, 'cmbWorkSittnSclfCd', entry.sclf, 1500);
      const r = setWorkCombo(popupApp, 'cmbWorkSittnSclfCd', '소분류', entry.sclf);
      if (r.ok === false) warnings.push(r.reason);
      await sleep(250);
    }

    // 2-1. 자녀명(육아시간 등에서 나옴): 자녀가 한 명뿐일 때만 고르고, 여럿이면 선생님이. 이름은 확장 밖으로 내보내지 않음
    if (/육아시간|가족돌봄|W0401|W041[12]/.test(entry.sclf || '') && (await waitForControlEnabled(popupApp, 'cmbChld', 1000))) {
      const child = popupApp.lookup('cmbChld');
      const kids = () => getComboItems(child).filter((it) => it.value && !/선택/.test(it.label));
      for (let i = 0; i < 12 && !kids().length; i++) await sleep(80);
      if (!child.value && kids().length === 1) setComboValue(popupApp, 'cmbChld', kids()[0].value);
      if (!child.value) warnings.push('자녀명은 나이스 창에서 골라 주세요');
      await sleep(150);
    }

    // 3. 연가종류 (연가 계열일 때만 표시됨)
    if (entry.avAplySc) {
      const r = setComboValue(popupApp, 'cmbAvAplyScCd', entry.avAplySc);
      if (r.ok === false) warnings.push(r.reason);
      await sleep(120);
    }

    // 4. 시작일 / 종료일 (YYYY-MM-DD -> YYYYMMDD)
    if (entry.startDate) {
      const r = setFieldValue(popupApp, 'dtiWorkYmdFrom', entry.startDate, { stripNonDigits: true });
      if (r.ok === false) warnings.push(r.reason);
      await sleep(100);
    }
    if (entry.endDate || entry.startDate) {
      const r = setFieldValue(popupApp, 'dtiWorkYmdTo', entry.endDate || entry.startDate, {
        stripNonDigits: true
      });
      if (r.ok === false) warnings.push(r.reason);
      await sleep(100);
    }

    // 5. 시작 시각 / 종료 시각
    if (entry.startHour) {
      const r = setComboValue(popupApp, 'cmbBgngH', String(entry.startHour).padStart(2, '0'));
      if (r.ok === false) warnings.push(r.reason);
    }
    if (entry.startMin) {
      const r = setComboValue(popupApp, 'cmbBgngM', String(entry.startMin).padStart(2, '0'));
      if (r.ok === false) warnings.push(r.reason);
    }
    if (entry.endHour) {
      const r = setComboValue(popupApp, 'cmbEndH', String(entry.endHour).padStart(2, '0'));
      if (r.ok === false) warnings.push(r.reason);
    }
    if (entry.endMin) {
      const r = setComboValue(popupApp, 'cmbEndM', String(entry.endMin).padStart(2, '0'));
      if (r.ok === false) warnings.push(r.reason);
    }
    await sleep(180);

    // 5-1. 일반복 / 요일반복 (날짜·시각 입력 후 활성화됨)
    if (entry.dailyRepeat) {
      await waitForControlEnabled(popupApp, 'cbxDdRpatYn', 1000);
      const r = setCheckboxValue(popupApp, 'cbxDdRpatYn', true);
      if (r.ok === false) warnings.push(`일반복 체크 실패(${r.reason})`);
      await sleep(120);
    } else if (entry.weeklyRepeat) {
      await waitForControlEnabled(popupApp, 'cbxDfkRpatYn', 1000);
      const r = setCheckboxValue(popupApp, 'cbxDfkRpatYn', true);
      if (r.ok === false) {
        warnings.push(`요일반복 체크 실패(${r.reason})`);
      } else if (Array.isArray(entry.repeatDays) && entry.repeatDays.length) {
        await sleep(150);
        for (const day of entry.repeatDays) {
          setCheckboxValue(popupApp, `cbxDfk${day}`, true);
        }
      }
      await sleep(120);
    }

    // 6. 연락처 (선택)
    if (entry.phone) {
      setFieldValue(popupApp, 'mse1', entry.phone, { stripNonDigits: true });
    }

    // 7. 연가사유 콤보박스 (연가 계열일 때만 표시됨)
    if (entry.avRsn) {
      const r = setComboValue(popupApp, 'cmbAvRsnCd', entry.avRsn);
      if (r.ok === false) warnings.push(r.reason);
    }

    // 8. 사유 또는 용무
    if (entry.reason) {
      const r = setFieldValue(popupApp, 'ipbWorkSittnRsnCn', entry.reason);
      if (r.ok === false) warnings.push(r.reason);
    }

    // 9. 목적지 (표시되는 경우)
    if (entry.destination) {
      setFieldValue(popupApp, 'ipbDestiNm', entry.destination);
    }

    // 10. 공개/비공개 체크박스 (옵션)
    if (typeof entry.hidePeriod === 'boolean') {
      setCheckboxValue(popupApp, 'cbxPrdYn', entry.hidePeriod);
    }
    if (typeof entry.hideReason === 'boolean') {
      setCheckboxValue(popupApp, 'cbxWorkSittnRsnCnYn', entry.hideReason);
    }

    return { ok: true, warnings };
  }

  /**
   * 단건 또는 다건 자동입력 실행 (btnAprvDmnd 승인요청은 절대 자동 클릭하지 않음)
   */
  async function handleFillEntries({ entries = [], autoOpen = true }) {
    if (!Array.isArray(entries) || entries.length === 0) {
      return { ok: false, error: '입력할 항목이 없습니다.' };
    }

    let popupApp = findApp(APP_POPUP_ID);
    if (!popupApp && autoOpen) {
      const openRes = await handleOpenApplyPopup();
      if (!openRes.ok) return openRes;
      popupApp = findApp(APP_POPUP_ID);
    }
    if (!popupApp) {
      return {
        ok: false,
        error: '근무상황 신청 팝업(srv_mymmm00_p00)이 열려 있지 않습니다. 먼저 [신청] 버튼을 눌러주세요.'
      };
    }

    const allWarnings = [];
    for (let i = 0; i < entries.length; i++) {
      if (i > 0) {
        const added = clickEkbButton(popupApp, 'btnRowAdd', {
          ariaLabel: '행추가',
          text: '행추가',
          scopeDialog: true
        });
        if (!added) {
          return {
            ok: false,
            error: `${i + 1}번째 행 추가 실패: 행추가 버튼(btnRowAdd)을 찾을 수 없습니다.`
          };
        }
        await sleep(400);
      }

      const res = await fillSingleEntry(popupApp, entries[i]);
      if (res.warnings?.length) {
        allWarnings.push(`[${i + 1}행] ${res.warnings.join(', ')}`);
      }
      await sleep(150);
    }

    return {
      ok: true,
      count: entries.length,
      warnings: allWarnings
    };
  }

  /**
   * 강의실관리(his_edcoh00_m03) 행추가 반복 일괄 입력 (btnSave 저장은 자동 클릭하지 않음)
   */
  async function handleFillClassrooms({ entries = [] }) {
    if (!Array.isArray(entries) || entries.length === 0) {
      return { ok: false, error: '입력할 강의실 데이터가 없습니다.' };
    }

    const app = findApp(APP_CLASSROOM_ID);
    if (!app) {
      return {
        ok: false,
        error: '강의실관리 화면(his_edcoh00_m03)이 열려 있지 않습니다. [편제 및 과목개설 관리 > 강의실관리]를 먼저 열어주세요.'
      };
    }

    const warnings = [];
    for (let i = 0; i < entries.length; i++) {
      const item = entries[i];
      const added = clickEkbButton(app, 'btnAdd', { text: '행추가' });
      if (!added) {
        return {
          ok: false,
          error: `${i + 1}번째 강의실 행추가 실패: 행추가 버튼(btnAdd)을 찾을 수 없습니다.`
        };
      }
      await sleep(320);

      if (item.name) {
        const r = setFieldValue(app, 'ipbClrmNm2', item.name);
        if (r.ok === false) warnings.push(`[${i + 1}행] ${r.reason}`);
      }
      if (item.capacity !== undefined && item.capacity !== '') {
        const r = setFieldValue(app, 'nbeClrmFxpCnt', item.capacity, { stripNonDigits: true });
        if (r.ok === false) warnings.push(`[${i + 1}행] ${r.reason}`);
      }
      if (item.order !== undefined && item.order !== '') {
        const r = setFieldValue(app, 'nbeSorSeqSn', item.order, { stripNonDigits: true });
        if (r.ok === false) warnings.push(`[${i + 1}행] ${r.reason}`);
      }
      if (item.useYn) {
        const r = setComboValue(app, 'rdbUseYn', item.useYn);
        if (r.ok === false) warnings.push(`[${i + 1}행] ${r.reason}`);
      }
      if (item.remark) {
        const r = setFieldValue(app, 'ipbClrmInfoRmkCn', item.remark);
        if (r.ok === false) warnings.push(`[${i + 1}행] ${r.reason}`);
      }

      await sleep(160);
    }

    return {
      ok: true,
      count: entries.length,
      warnings
    };
  }

  function setFirstVisibleField(app, ids, value, opts = {}) {
    for (const id of ids) {
      const ctrl = app.lookup(id);
      if (ctrl && ctrl.visible && ctrl.enabled) {
        return setFieldValue(app, id, value, opts);
      }
    }
    return { skipped: true };
  }

  function setFirstVisibleCheckbox(app, ids, checked) {
    for (const id of ids) {
      const ctrl = app.lookup(id);
      if (ctrl && ctrl.visible && ctrl.enabled) {
        return setCheckboxValue(app, id, checked);
      }
    }
    return { skipped: true };
  }

  /**
   * 2단계 선택과목군편성(his_edcoh00_m07): 과목군 일괄 행추가·입력 (btnSave 수동)
   */
  async function handleFillChcSugGroups({ entries = [] }) {
    if (!Array.isArray(entries) || entries.length === 0) {
      return { ok: false, error: '입력할 선택과목군 데이터가 없습니다.' };
    }

    const app = findApp(APP_CHC_SUG_ID);
    if (!app) {
      return {
        ok: false,
        error: '선택과목군편성 화면(his_edcoh00_m07)이 열려 있지 않습니다.'
      };
    }

    const warnings = [];
    for (let i = 0; i < entries.length; i++) {
      const item = entries[i];
      const added = clickEkbButton(app, 'btnAdd', { text: '행추가' });
      if (!added) {
        return { ok: false, error: `${i + 1}번째 과목군 행추가 실패(btnAdd)` };
      }
      await sleep(320);

      if (item.name) {
        const r = setFirstVisibleField(app, ['ipbChcSugNm2', 'ipbChcSugNm3'], item.name);
        if (r.ok === false) warnings.push(`[${i + 1}행] ${r.reason}`);
      }
      if (item.sbjtCnt !== undefined && item.sbjtCnt !== '') {
        setFieldValue(app, 'nbeChcSbjtCnt', item.sbjtCnt, { stripNonDigits: true });
      }
      if (item.unitCnt !== undefined && item.unitCnt !== '') {
        setFieldValue(app, 'nbeSbjtUnitCnt', item.unitCnt, { stripNonDigits: true });
      }
      if (item.chcPnt !== undefined && item.chcPnt !== '') {
        setFieldValue(app, 'nbeChcPnt', item.chcPnt, { stripNonDigits: true });
      }
      if (typeof item.noGrade === 'boolean') {
        setFirstVisibleCheckbox(app, ['cbxNgdStmYn', 'cbxNgdStmYn2'], item.noGrade);
      }
      await sleep(160);
    }

    return { ok: true, count: entries.length, warnings };
  }

  /**
   * 2단계 선택과목군편성(his_edcoh00_m07): 편제과목(grdOrgaSbjt)에서 과목명이 정확히 같은 줄만 체크([추가]는 선생님이)
   */
  async function handleAddChcSugSubjects({ subjectNames = [] }) {
    if (!Array.isArray(subjectNames) || subjectNames.length === 0) {
      return { ok: false, error: '추가할 과목명이 없습니다.' };
    }

    const app = findApp(APP_CHC_SUG_ID);
    if (!app) {
      return { ok: false, error: '선택과목군편성 화면(his_edcoh00_m07)이 열려 있지 않습니다.' };
    }

    const grd = app.lookup('grdOrgaSbjt');
    const ds = grd?.dataSet;
    if (!grd || !ds) {
      return { ok: false, error: '편제과목 그리드(grdOrgaSbjt)를 찾을 수 없습니다.' };
    }
    if (!grd.enabled) {
      return { ok: false, error: '먼저 상단 목록에서 과목군을 선택해 편제과목 영역을 활성화해 주세요.' };
    }

    // 띄어쓰기만 무시하고 정확히 같은 이름만(물리학Ⅰ 이 물리학Ⅱ·물리학 에 걸리지 않게)
    const key = (v) => String(v ?? '').replace(/\s+/g, '');
    const targets = subjectNames.map((s) => s.trim()).filter(Boolean);
    const matchedNames = new Set();
    let checkedCount = 0;

    if (typeof grd.clearAllCheck === 'function') grd.clearAllCheck();

    const rowCount = ds.getRowCount();
    for (let r = 0; r < rowCount; r++) {
      const sbjtNm = String(ds.getValue(r, 'sbjtNm') ?? '').trim();
      const hit = targets.find((t) => key(sbjtNm) === key(t));
      if (hit) {
        if (typeof grd.setCheckRowIndex === 'function') {
          grd.setCheckRowIndex(r, true);
        }
        matchedNames.add(hit);
        checkedCount++;
      }
    }

    if (checkedCount === 0) {
      return { ok: false, error: '편제과목 목록에서 일치하는 과목명을 찾지 못했습니다.' };
    }

    // [추가](btnAdd2)는 누르지 않음 — 체크된 줄을 확인하고 선생님이 직접 누름
    const missing = targets.filter((t) => !matchedNames.has(t));
    return {
      ok: true,
      count: checkedCount,
      warnings: missing.length ? [`미매칭 과목: ${missing.join(', ')}`] : []
    };
  }

  /**
   * 5단계 수강생편성(his_edcoh00_m05): 미편성학생 그리드에서 학번/성명 매칭 체크([추가]는 선생님이)
   */
  async function handleAddStudents({ students = [], mode = 'grade' }) {
    if (!Array.isArray(students) || students.length === 0) {
      return { ok: false, error: '편성할 학생 명단이 없습니다.' };
    }

    const app = findApp(APP_STU_FRMTN_ID);
    if (!app) {
      return { ok: false, error: '수강생편성 화면(his_edcoh00_m05)이 열려 있지 않습니다.' };
    }

    const isAtte = mode === 'attendance';
    const grdId = isAtte ? 'grdAtteNfrmtnStu' : 'grdNfrmtnStu';
    const btnId = isAtte ? 'btnAtteAdd' : 'btnAdd';

    const grd = app.lookup(grdId);
    const ds = grd?.dataSet;
    if (!grd || !ds) {
      return { ok: false, error: `미편성학생 그리드(${grdId})를 찾을 수 없습니다.` };
    }

    const btnCtrl = app.lookup(btnId);
    if (btnCtrl && !btnCtrl.enabled) {
      return {
        ok: false,
        error: '먼저 좌측 개설과목 목록에서 편성할 과목을 선택해 주세요.'
      };
    }

    if (typeof grd.clearAllCheck === 'function') grd.clearAllCheck();

    const matchedIndexes = new Set();
    const matchedInputs = new Set();
    const rowCount = ds.getRowCount();

    const norm = (v) => String(v ?? '').replace(/반|학년|번/g, '').replace(/^0+/, '').trim();

    for (let r = 0; r < rowCount; r++) {
      const rGrd = norm(ds.getValue(r, 'grd'));
      const rCls = norm(ds.getValue(r, 'clsNm'));
      const rNum = norm(ds.getValue(r, 'stuCn'));
      const rName = String(ds.getValue(r, 'stuNm') ?? '').trim();

      for (let idx = 0; idx < students.length; idx++) {
        const st = students[idx];
        let isMatch = false;

        if (st.grd && st.cls && st.num) {
          isMatch = norm(st.grd) === rGrd && norm(st.cls) === rCls && norm(st.num) === rNum;
          if (isMatch && st.name) isMatch = rName === st.name;
        } else if (st.name) {
          isMatch = rName === st.name;
        }

        if (isMatch) {
          if (typeof grd.setCheckRowIndex === 'function') {
            grd.setCheckRowIndex(r, true);
          }
          matchedIndexes.add(r);
          matchedInputs.add(idx);
          break;
        }
      }
    }

    if (matchedIndexes.size === 0) {
      return {
        ok: false,
        error: '미편성학생 목록에서 일치하는 학생을 찾지 못했습니다. (먼저 해당 반/학년을 조회했는지 확인해 주세요)'
      };
    }

    // [추가](btnAdd/btnAtteAdd)는 누르지 않음 — 체크된 학생을 확인하고 선생님이 직접 누름

    const missing = students
      .filter((_, idx) => !matchedInputs.has(idx))
      .map((s) => s.raw);

    return {
      ok: true,
      count: matchedIndexes.size,
      warnings: missing.length ? [`미매칭(${missing.length}명): ${missing.slice(0, 8).join(', ')}`] : []
    };
  }

  const PII_ID_OR_LABEL_RE =
    /(chld|자녀|emp|교원|교직원|성명|이름|stdnt|학생|dpt|기관|학교|sicle|병가상황|aprv|결재|usr|user|tel|phone|연락처|addr|주소)/i;
  const PII_ITEM_VALUE_RE = /(\d{4}-\d{2}-\d{2}|01[016789]-?\d{3,4}-?\d{4})/;
  const SHELL_APP_RE = /(^|\/)(index|login|main|header|footer|lnb|gnb|mdi|left|top|bottom|cmmcm)/i;

  function isPiiSensitiveCombo(ctrl, items) {
    const meta = `${ctrl.id || ''} ${ctrl.fieldLabel || ''}`;
    if (PII_ID_OR_LABEL_RE.test(meta)) return true;
    return items.some((it) => PII_ITEM_VALUE_RE.test(it.label));
  }

  function extractGridSchema(grd) {
    try {
      const headers = [];
      const hCount = grd.header?.cellCount || 0;
      for (let i = 0; i < hCount; i++) {
        const cell = grd.header.getColumn(i);
        headers.push({
          colIndex: cell?.colIndex ?? i,
          text: String(cell?.text ?? '').trim()
        });
      }

      const details = [];
      const dCount = grd.detail?.cellCount || 0;
      for (let i = 0; i < dCount; i++) {
        const cell = grd.detail.getColumn(i);
        details.push({
          colIndex: cell?.colIndex ?? i,
          columnName: cell?.columnName || '',
          controlType: cell?.control?.type || 'text'
        });
      }

      return {
        id: grd.id,
        fieldLabel: grd.fieldLabel || '',
        dataSetId: grd.dataSet?.id || '',
        headers,
        details
      };
    } catch (_) {
      return { id: grd.id, fieldLabel: grd.fieldLabel || '', headers: [], details: [] };
    }
  }

  function extractDataSchemas(inst) {
    const schemas = [];
    try {
      const dataControls =
        (typeof inst.getAllDataControls === 'function' ? inst.getAllDataControls() : []) || [];
      dataControls.forEach((dc) => {
        if (!dc || !dc.id) return;
        let columns = [];
        if (typeof dc.getColumnNames === 'function') {
          columns = dc.getColumnNames();
        } else if (typeof dc.getDatas === 'function') {
          const obj = dc.getDatas();
          if (obj && typeof obj === 'object') columns = Object.keys(obj);
        }
        schemas.push({
          id: dc.id,
          type: dc.type || 'data',
          columns
        });
      });
    } catch (_) {}
    return schemas;
  }

  /**
   * 현재 열려 있는 나이스 업무 화면/팝업의 eXBuilder6 구조를 자동 분석 (개인정보 마스킹 포함)
   */
  function handleInspectScreen({ includeHidden = false, maskPii = true } = {}) {
    if (typeof window.cpr === 'undefined') {
      return { ok: false, error: 'eXBuilder6(window.cpr) 런타임이 감지되지 않았습니다.' };
    }

    const instances = getRunningApps();
    const targetTypes = [
      'combobox',
      'dateinput',
      'inputbox',
      'textarea',
      'checkbox',
      'radiobutton',
      'maskeditor',
      'numbereditor',
      'button',
      'grid'
    ];

    const apps = [];
    const fallbackUdcApps = [];
    for (const inst of instances) {
      const appId = inst?.app?.id || '';
      if (!appId || SHELL_APP_RE.test(appId)) continue;

      const container = inst.getContainer?.();
      if (!container) continue;

      const isEduApp = appId.startsWith('edu/');
      const isUdcApp = appId.startsWith('udc/');

      // edu/ 업무 화면은 getActualRect()가 0이어도 포함
      if (!includeHidden && !isEduApp) {
        const rect = container.getActualRect?.();
        if (rect && rect.width === 0 && rect.height === 0) continue;
      }

      const children = container.getAllRecursiveChildren?.() || [];
      const controls = [];
      const grids = [];

      for (const c of children) {
        if (!targetTypes.includes(c.type)) continue;
        if (!includeHidden && c.visible === false) continue;

        if (c.type === 'grid') {
          grids.push(extractGridSchema(c));
        }

        const itemObj = {
          id: c.id,
          type: c.type,
          fieldLabel: c.fieldLabel || '',
          text: ['button', 'checkbox'].includes(c.type) ? String(c.text || '').trim() : '',
          visible: c.visible !== false,
          enabled: c.enabled !== false,
          readOnly: Boolean(c.readOnly)
        };

        if (c.type === 'combobox') {
          const items = getComboItems(c);
          if (maskPii && isPiiSensitiveCombo(c, items)) {
            itemObj.itemsMasked = true;
            itemObj.itemCount = items.length;
          } else {
            itemObj.items = items.slice(0, 100);
            itemObj.itemCount = items.length;
          }
        }

        controls.push(itemObj);
      }

      if (controls.length === 0 && grids.length === 0) continue;

      const appSummary = {
        appId,
        isPopup: /_p\d+$/i.test(appId) || appId.includes('pop'),
        controlCount: controls.length,
        controls,
        grids,
        dataSchemas: extractDataSchemas(inst)
      };

      if (isUdcApp) {
        fallbackUdcApps.push(appSummary);
      } else {
        apps.push(appSummary);
      }
    }

    const finalApps = apps.length > 0 ? apps : fallbackUdcApps;

    const dialogs = [...document.querySelectorAll('.cl-dialog')]
      .filter((el) => el.offsetParent !== null)
      .map((d) => d.querySelector('.cl-dialog-header')?.innerText?.trim() || '(제목 없음)');

    return {
      ok: true,
      meta: {
        runtimeVersion: window.cpr?.VERSION || 'eXBuilder6',
        hasIframe: document.querySelectorAll('iframe').length > 0,
        openDialogs: dialogs,
        analyzedAt: new Date().toISOString()
      },
      apps: finalApps
    };
  }

  /**
   * 편제 및 과목개설 관리(his_edcoh00_m01)의 1~6단계 버튼을 순서대로 클릭하며 구조 일괄 추출
   */
  async function handleInspectEdcohSteps({ includeHidden = false, maskPii = true } = {}) {
    const stepperApp = findApp(APP_EDCOH_STEPPER_ID);
    if (!stepperApp) {
      return {
        ok: false,
        error: '편제 및 과목개설 관리 화면(his_edcoh00_m01)이 열려 있지 않습니다.'
      };
    }

    const steps = [
      { btnId: 'btnStep01-1', label: '1단계: 편제및시간배당관리' },
      { btnId: 'btnStep02', label: '2단계: 선택과목군편성' },
      { btnId: 'btnStep03', label: '3단계: 강의실관리' },
      { btnId: 'btnStep04', label: '4단계: 과목개설' },
      { btnId: 'btnStep05', label: '5단계: 수강생편성' },
      { btnId: 'btnStep06', label: '6단계: 확인 및 승인' }
    ];

    const collectedApps = [];
    const seenIds = new Set([APP_EDCOH_STEPPER_ID]);

    for (const step of steps) {
      const btnCtrl = stepperApp.lookup(step.btnId);
      const btnText = btnCtrl?.text?.replace(/\s*선택됨$/, '').trim() || '';
      clickEkbButton(stepperApp, step.btnId, { text: btnText });
      await sleep(1200);

      const snapshot = handleInspectScreen({ includeHidden, maskPii });
      if (!snapshot.ok) continue;

      // his_edcoh 하위 앱 중 아직 수집하지 않은 새 단계 화면 추출
      const stepApps = snapshot.apps.filter(
        (a) => a.appId.includes('his_edcoh') && !seenIds.has(a.appId)
      );

      for (const appInfo of stepApps) {
        seenIds.add(appInfo.appId);
        collectedApps.push({ ...appInfo, stepLabel: step.label });
      }
    }

    return {
      ok: true,
      meta: {
        runtimeVersion: window.cpr?.VERSION || 'eXBuilder6',
        hasIframe: document.querySelectorAll('iframe').length > 0,
        openDialogs: [],
        analyzedAt: new Date().toISOString(),
        mode: 'edcoh-steps'
      },
      apps: collectedApps
    };
  }

  const TEMPLATE_DIRECT_RE = /(양식|서식|샘플|템플릿|예시)/;
  const EXCEL_DOWNLOAD_RE = /(엑셀내려받기|엑셀다운|excel)/i;
  const UPLOAD_POPUP_BTN_RE = /(파일올리기|파일업로드|엑셀업로드|일괄올리기)/;
  const POPUP_DOWNLOAD_RE = /(양식|서식|샘플|템플릿|내려받기|다운로드|엑셀)/;
  const POPUP_EXCLUDE_RE = /(닫기|취소|저장|등록|확인|삭제|올리기|업로드|찾아보기|파일선택)/;

  function getOpenDialogs() {
    return [...document.querySelectorAll('.cl-dialog')].filter((el) => el.offsetParent !== null);
  }

  function closeTopDialog() {
    const dialogs = getOpenDialogs();
    if (!dialogs.length) return false;
    const topDialog = dialogs[dialogs.length - 1];

    // 1) 닫기/취소 버튼 우선
    const btns = [...topDialog.querySelectorAll('.cl-button')].filter(
      (el) => el.offsetParent !== null && !el.classList.contains('cl-disabled')
    );
    const closeBtn = btns.find((el) => /^(닫기|취소)$/.test(el.innerText?.trim() || ''));
    if (closeBtn) {
      clickDomElement(closeBtn);
      return true;
    }

    // 2) 팝업 우측 상단 X 버튼
    const headerClose = topDialog.querySelector('.cl-dialog-close, [aria-label="닫기"]');
    if (headerClose) {
      clickDomElement(headerClose);
      return true;
    }
    return false;
  }

  /**
   * 특정 AppInstance 목록에서 양식 다운로드 버튼 및 파일올리기 팝업 내 양식을 모두 다운로드
   */
  async function scanAndDownloadTemplatesInApps(apps, { includeExcel = false, downloadedLog = [] }) {
    const visitedKeys = new Set();

    for (const inst of apps) {
      const appId = inst?.app?.id || '';
      if (!appId || SHELL_APP_RE.test(appId) || appId.startsWith('udc/')) continue;

      const container = inst.getContainer?.();
      if (!container) continue;
      const buttons = (container.getAllRecursiveChildren?.() || []).filter(
        (c) => c.type === 'button' && c.visible !== false && c.enabled !== false
      );

      for (const btn of buttons) {
        const label = `${btn.text || ''} ${btn.fieldLabel || ''}`.trim();
        const key = `${appId}::${btn.id}`;
        if (!label || visitedKeys.has(key)) continue;

        const isDirectTemplate = TEMPLATE_DIRECT_RE.test(label) && !POPUP_EXCLUDE_RE.test(btn.text || '');
        const isExcel = includeExcel && EXCEL_DOWNLOAD_RE.test(label);
        const isUploadPopup = UPLOAD_POPUP_BTN_RE.test(label);

        if (isDirectTemplate || isExcel) {
          visitedKeys.add(key);
          clickEkbButton(inst, btn.id, { text: String(btn.text || '').trim() });
          downloadedLog.push(`[직접] ${appId.split('/').pop()} → ${btn.text || btn.id}`);
          await sleep(1300);
          continue;
        }

        if (isUploadPopup) {
          visitedKeys.add(key);
          const beforeDialogCount = getOpenDialogs().length;
          const beforeApps = new Set(getRunningApps());

          clickEkbButton(inst, btn.id, { text: String(btn.text || '').trim() });

          // 업로드 팝업이 열릴 때까지 최대 2.5초 대기
          let openedDialog = null;
          for (let w = 0; w < 16; w++) {
            await sleep(150);
            const curDialogs = getOpenDialogs();
            if (curDialogs.length > beforeDialogCount) {
              openedDialog = curDialogs[curDialogs.length - 1];
              break;
            }
          }

          await sleep(350);

          if (openedDialog) {
            // 새로 열린 팝업 내부에서 양식/내려받기 버튼 탐색
            const newApps = getRunningApps().filter((a) => !beforeApps.has(a));
            let foundInPopup = false;

            for (const popInst of newApps) {
              const popBtns = (popInst.getContainer?.()?.getAllRecursiveChildren?.() || []).filter(
                (c) => c.type === 'button' && c.visible !== false && c.enabled !== false
              );
              for (const pb of popBtns) {
                const pText = String(pb.text || pb.fieldLabel || '').trim();
                if (POPUP_DOWNLOAD_RE.test(pText) && !POPUP_EXCLUDE_RE.test(pText)) {
                  clickEkbButton(popInst, pb.id, { text: String(pb.text || '').trim(), scopeDialog: true });
                  downloadedLog.push(
                    `[업로드팝업] ${appId.split('/').pop()} (${btn.text}) → ${pText}`
                  );
                  foundInPopup = true;
                  await sleep(1400);
                }
              }
            }

            // cpr 버튼으로 못 찾았으면 DOM에서 직접 탐색
            if (!foundInPopup) {
              const domBtns = [...openedDialog.querySelectorAll('.cl-button, a')].filter(
                (el) => el.offsetParent !== null && !el.classList.contains('cl-disabled')
              );
              for (const db of domBtns) {
                const dText = db.innerText?.trim() || db.getAttribute('aria-label') || '';
                if (POPUP_DOWNLOAD_RE.test(dText) && !POPUP_EXCLUDE_RE.test(dText) && !NEVER_CLICK_TEXT_RE.test(dText)) {
                  clickDomElement(db);
                  downloadedLog.push(
                    `[업로드팝업] ${appId.split('/').pop()} (${btn.text}) → ${dText}`
                  );
                  foundInPopup = true;
                  await sleep(1400);
                }
              }
            }

            closeTopDialog();
            await sleep(450);
          }
        }
      }
    }
  }

  /**
   * 현재 화면 또는 편제 1~6단계 전체에서 업로드 양식 일괄 다운로드
   */
  async function handleDownloadTemplates({ includeEdcohSteps = false, includeExcel = false } = {}) {
    if (typeof window.cpr === 'undefined') {
      return { ok: false, error: 'eXBuilder6(window.cpr) 런타임이 감지되지 않았습니다.' };
    }

    const downloadedLog = [];

    if (includeEdcohSteps) {
      const stepperApp = findApp(APP_EDCOH_STEPPER_ID);
      if (!stepperApp) {
        return {
          ok: false,
          error: '편제 및 과목개설 관리 화면(his_edcoh00_m01)이 열려 있지 않습니다.'
        };
      }

      const steps = ['btnStep01-1', 'btnStep02', 'btnStep03', 'btnStep04', 'btnStep05', 'btnStep06'];
      const scannedAppIds = new Set([APP_EDCOH_STEPPER_ID]);

      for (const btnId of steps) {
        const btnCtrl = stepperApp.lookup(btnId);
        const btnText = btnCtrl?.text?.replace(/\s*선택됨$/, '').trim() || '';
        clickEkbButton(stepperApp, btnId, { text: btnText });
        await sleep(1100);

        const stepApps = getRunningApps().filter((a) => {
          const id = a?.app?.id || '';
          return id.includes('his_edcoh') && !scannedAppIds.has(id);
        });
        stepApps.forEach((a) => scannedAppIds.add(a.app.id));
        await scanAndDownloadTemplatesInApps(stepApps, { includeExcel, downloadedLog });
      }
    } else {
      await scanAndDownloadTemplatesInApps(getRunningApps(), { includeExcel, downloadedLog });
    }

    return {
      ok: true,
      count: downloadedLog.length,
      downloadedLog
    };
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.source !== SOURCE_CONTENT || !data.requestId) return;
    if (String(data.action || '').startsWith('SETEUK_')) return; // page-seteuk.js 가 답함
    if (['INSPECT_GENERIC', 'SCREEN_SIGNATURE', 'REQ_COUNT'].includes(data.action)) return; // page-inspect-generic.js 가 답함

    let result;
    try {
      switch (data.action) {
        case 'GET_STATUS':
          result = handleGetStatus();
          break;
        case 'OPEN_APPLY_POPUP':
          result = await handleOpenApplyPopup();
          break;
        case 'FILL_ENTRIES':
          result = await handleFillEntries(data.payload || {});
          break;
        case 'FILL_CLASSROOMS':
          result = await handleFillClassrooms(data.payload || {});
          break;
        case 'FILL_CHC_SUG_GROUPS':
          result = await handleFillChcSugGroups(data.payload || {});
          break;
        case 'ADD_CHC_SUG_SUBJECTS':
          result = await handleAddChcSugSubjects(data.payload || {});
          break;
        case 'ADD_STUDENTS':
          result = await handleAddStudents(data.payload || {});
          break;
        case 'INSPECT_SCREEN':
          result = handleInspectScreen(data.payload || {});
          break;
        case 'INSPECT_EDCOH_STEPS':
          result = await handleInspectEdcohSteps(data.payload || {});
          break;
        case 'DOWNLOAD_TEMPLATES':
          result = await handleDownloadTemplates(data.payload || {});
          break;
        default:
          result = { ok: false, error: `알 수 없는 액션: ${data.action}` };
      }
    } catch (err) {
      result = { ok: false, error: err?.message || String(err) };
    }

    window.postMessage(
      {
        source: SOURCE_PAGE,
        requestId: data.requestId,
        payload: result
      },
      window.location.origin
    );
  });
})();
