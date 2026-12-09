/**
 * content.js (ISOLATED world)
 * 확장 프로그램 팝업(popup.js) <-> 페이지 MAIN world(page-bridge.js) 간 메시지 브릿지
 */
(() => {
  const SOURCE_CONTENT = 'NEIS_AUTO_CONTENT';
  const SOURCE_PAGE = 'NEIS_AUTO_PAGE';

  // MAIN world로 page-bridge.js 주입 (모든 크롬/웨일/엣지 MV3 호환)
  // seteuk-core.js(세특 계산) → page-seteuk.js(세특 넣기) 차례 지킴(async=false)
  function injectPageBridge() {
    if (document.getElementById('neis-auto-page-bridge')) return;
    for (const [id, file] of [
      ['neis-auto-page-bridge', 'page-bridge.js'],
      ['neis-auto-seteuk-core', 'seteuk-core.js'],
      ['neis-auto-page-seteuk', 'page-seteuk.js']
    ]) {
      const script = document.createElement('script');
      script.id = id;
      script.async = false;
      script.src = chrome.runtime.getURL(file);
      (document.head || document.documentElement).appendChild(script);
    }
  }

  injectPageBridge();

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

    callPageBridge(message.action, message.payload || {})
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));

    return true; // 비동기 sendResponse 유지
  });
})();
