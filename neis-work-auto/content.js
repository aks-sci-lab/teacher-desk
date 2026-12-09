/**
 * content.js (ISOLATED world)
 * 확장 프로그램 팝업(popup.js) <-> 페이지 MAIN world(page-bridge.js) 간 메시지 브릿지
 */
(() => {
  const SOURCE_CONTENT = 'NEIS_AUTO_CONTENT';
  const SOURCE_PAGE = 'NEIS_AUTO_PAGE';
  const IS_NEIS = location.protocol === 'https:' && location.hostname.endsWith('.neis.go.kr');
  const IS_EDU = location.protocol === 'https:' && location.hostname.endsWith('.use.go.kr'); // 에듀파인: 화면 분석만

  // MAIN world로 page-bridge.js 주입 (모든 크롬/웨일/엣지 MV3 호환)
  // seteuk-core.js(세특 계산) → page-seteuk.js(세특 넣기) 차례 지킴(async=false)
  function injectPageBridge() {
    if (document.getElementById('neis-auto-generic')) return;
    const files = IS_NEIS ? [
      ['neis-auto-page-bridge', 'page-bridge.js'],
      ['neis-auto-seteuk-core', 'seteuk-core.js'],
      ['neis-auto-page-seteuk', 'page-seteuk.js'],
      ['neis-auto-generic', 'page-inspect-generic.js']
    ] : [['neis-auto-generic', 'page-inspect-generic.js']]; // 에듀파인 등: 읽기만 하는 일반 분석기 하나
    for (const [id, file] of files) {
      const script = document.createElement('script');
      script.id = id;
      script.async = false;
      script.src = chrome.runtime.getURL(file);
      (document.head || document.documentElement).appendChild(script);
    }
  }

  // 진짜 나이스·에듀파인에서만 이렇게 넣음. 모의 나이스(시험용)는 팝업 [모의 나이스에서 켜기]가 MAIN 쪽 파일을 따로 등록함
  if (IS_NEIS || IS_EDU) injectPageBridge();

  // 실제 나이스에서 확인 안 된 쓰기는 여기서 막거나 줄임(팝업이 무엇을 보내든). 주소는 페이지가 못 바꿈
  const WRITE_GATES = { SETEUK_FILL: 'seteukFill' };
  function gatePayload(action, payload) {
    const feature = WRITE_GATES[action];
    if (!feature) return { payload };
    const mode = self.NeisVerified ? self.NeisVerified.modeOf(feature, location.href) : 'off';
    if (mode === 'off') return { error: '실제 나이스에서 아직 확인되지 않은 기능이라 꺼 두었어요(모의 나이스에서만 돼요).' };
    if (mode === 'one') return { payload: { ...payload, onlyOne: true }, limited: true };
    return { payload };
  }

  const pending = new Map();
  let reqSeq = 0;

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.source !== SOURCE_PAGE || !data.requestId) return;

    const resolver = pending.get(data.requestId);
    if (resolver) {
      pending.delete(data.requestId);
      resolver(data.payload);
    }
  });

  function callPageBridge(action, payload = {}, timeoutMs = 90000) {
    return new Promise((resolve) => {
      const requestId = `req_${Date.now()}_${++reqSeq}`;
      const timer = setTimeout(() => {
        if (pending.has(requestId)) {
          pending.delete(requestId);
          resolve({ ok: false, error: '페이지 브릿지 응답 시간이 초과되었습니다. 나이스 탭을 새로고침해 주세요.' });
        }
      }, timeoutMs);

      pending.set(requestId, (result) => {
        clearTimeout(timer);
        resolve(result);
      });

      window.postMessage(
        {
          source: SOURCE_CONTENT,
          requestId,
          action,
          payload
        },
        window.location.origin // 같은 창 안에서만(예전엔 아무 곳)
      );
    });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.action) return false;

    if (IS_EDU && message.action !== 'INSPECT_GENERIC') { sendResponse({ ok: false, error: '에듀파인에서는 화면 분석만 돼요.' }); return false; }
    const g = gatePayload(message.action, message.payload || {});
    if (g.error) { sendResponse({ ok: false, error: g.error }); return false; }
    callPageBridge(message.action, g.payload)
      .then((res) => sendResponse(g.limited && res && typeof res === 'object' ? { ...res, limitedOne: true } : res))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));

    return true; // 비동기 sendResponse 유지
  });
})();
