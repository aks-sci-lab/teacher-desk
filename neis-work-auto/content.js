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
      ['neis-auto-click-allow', 'click-allow.js'],
      ['neis-auto-page-bridge', 'page-bridge.js'],
      ['neis-auto-seteuk-core', 'seteuk-core.js'],
      ['neis-auto-page-seteuk', 'page-seteuk.js'],
      ['neis-auto-page-attend', 'page-attend.js'],
      ['neis-auto-generic', 'page-inspect-generic.js']
    ] : [['neis-auto-generic', 'page-inspect-generic.js'], ['neis-auto-edufine', 'page-edufine.js']]; // 에듀파인: 읽기만 하는 분석기 + 🧾 품의 넣기(page-edufine.js, 카드에서 누를 때만)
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

  if (IS_EDU) self.__neisCallPage = callPageBridge;   // 🧾 품의 넣기 카드(edufine-card.js, 같은 ISOLATED 쪽)가 씀

  // 자동 기록(팝업 [화면 분석] 탭에서 켬): 새 화면이 열리면 그 구조(값 없음)를 업무 데스크로. 5초마다 열린 화면 목록만 가볍게 봄
  const SITE = IS_NEIS ? 'neis' : IS_EDU ? 'edufine' : 'other';
  const seen = new Set();
  let recording = false;
  // 교과교시별 출결: 화면에 적힌 출석상태 '코드 → 글자' 짝이 새로 보이면 그것만 모아 같이 남김(이름·사유 글 없음, page-attend.js)
  const ATTEND_APP = 'edu/sw/his/srg/aa/his_srgaa04_m01';
  async function recordAttendCodes() {
    const d = await callPageBridge('ATTEND_DIAGNOSE', {}, 5000);
    // '사유는 있는데 출석상태는 빈칸'도 남김: 담임이 넣은 하루 출결이 이 화면에 저절로 오는지 알려고
    if (!d?.ok || !(d.pairs.length || d.legends.texts.length || d.legends.lists.length || d.dayReasonRows)) return;
    const { attendPairs = {} } = await chrome.storage.local.get('attendPairs');
    const add = Object.fromEntries(d.pairs.map((p) => [`${p.code}|${p.text}|${p.atteScCd}`, { code: p.code, text: p.text, atteScCd: p.atteScCd }]));
    const key = `attend:${Object.keys(add).filter((k) => !attendPairs[k]).length ? Object.keys(add).join() : 'same'}:${d.dayReasonRows || 0}/${d.dayReasonWithCode || 0}`;
    if (seen.has(key)) return;
    const all = { ...attendPairs, ...add };
    const res = await chrome.runtime.sendMessage({ type: 'DESK_SEND_STRUCTURE', site: SITE, screen: 'attend-codes',
      title: '교과교시별 출석상태 코드', structure: { ...d, pairs: Object.values(all) } }).catch(() => null);
    if (!res?.ok) return;   // 못 보냈으면 다음에 다시
    seen.add(key);
    await chrome.storage.local.set({ attendPairs: all });
  }
  async function recordTick() {
    if (!recording || document.hidden) return;
    const sig = await callPageBridge('SCREEN_SIGNATURE', {}, 5000);
    if (!sig?.ok) return;
    if (sig.keys.includes(ATTEND_APP)) await recordAttendCodes();
    const fresh = sig.keys.filter((k) => !seen.has(k));
    if (!fresh.length) return;
    const structure = sig.cpr ? await callPageBridge('INSPECT_SCREEN', { includeHidden: false, maskPii: true }, 20000)
      : await callPageBridge('INSPECT_GENERIC', { maskPii: true }, 20000);
    if (!structure?.ok) return;
    const res = await chrome.runtime.sendMessage({ type: 'DESK_SEND_STRUCTURE', site: SITE, screen: fresh[fresh.length - 1],
      title: document.title.slice(0, 60), structure }).catch(() => null);
    if (res?.ok) fresh.forEach((k) => seen.add(k)); // 못 보냈으면 다음에 다시
  }
  if (IS_NEIS || IS_EDU) {
    chrome.storage.local.get('autoRecord').then((o) => { recording = Boolean(o?.autoRecord); }).catch(() => {});
    chrome.storage.onChanged.addListener((ch) => { if (ch.autoRecord) recording = Boolean(ch.autoRecord.newValue); });
    setInterval(() => { recordTick().catch(() => {}); }, 5000);
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.action) return false;
    if (message.action === 'EDU_CARD_OPEN') return false;   // 카드(edufine-card.js)가 받음

    if (IS_EDU && !['INSPECT_GENERIC', 'SCREEN_SIGNATURE', 'REQ_COUNT'].includes(message.action)) { sendResponse({ ok: false, edufine: true, error: '에듀파인에서는 화면 분석만 돼요.' }); return false; }
    const g = gatePayload(message.action, message.payload || {});
    if (g.error) { sendResponse({ ok: false, error: g.error }); return false; }
    callPageBridge(message.action, g.payload)
      .then((res) => sendResponse(g.limited && res && typeof res === 'object' ? { ...res, limitedOne: true } : res))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));

    return true; // 비동기 sendResponse 유지
  });
})();
