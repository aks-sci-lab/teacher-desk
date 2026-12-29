/**
 * background.js (서비스 워커) — 나이스 자동입력 확장의 뒤쪽 일 두 가지 (2026-12-09).
 * 1) 스스로 다시 로드: 앱 업데이트로 이 폴더 파일이 바뀌면 확장을 다시 로드(선생님이 ↻ 누르지 않게).
 * 3) 🧾 품의에 담기(E1b): 팝업이 쇼핑몰 페이지에서 읽고 선생님이 확인한 물건 하나를 데스크(/capture/item)로만 보냄.
 * 2) 자동 기록: content.js 가 보낸 화면 구조(값 없음)를 이 PC 의 업무 데스크(/capture/structure)로만 보냄.
 *    주소·키는 데스크가 이 폴더에 써 두는 desk-link.json 에서 읽음. 이 PC(127.0.0.1) 말고는 보내지 않음.
 */
const WATCH = ['manifest.json', 'background.js', 'content.js', 'verified.js', 'click-allow.js', 'page-bridge.js', 'seteuk-core.js', 'page-seteuk.js', 'page-attend.js',
  'page-inspect-generic.js', 'popup.html', 'popup-work.js', 'popup.js', 'popup-seteuk.js', 'attend-core.js', 'popup-attend.js', 'popup-mock.js', 'popup-generic.js', 'popup-shell.js', 'popup-shop.js', 'shop-read.js', 'shop-click.js', 'page-edufine.js', 'edufine-card.js'];

async function codeHash() {
  let h = 2166136261;
  for (const f of WATCH) {
    let t = '';
    try { t = await (await fetch(chrome.runtime.getURL(f), { cache: 'no-store' })).text(); } catch (_) { t = `(없음 ${f})`; }
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  }
  return h.toString(16);
}

async function readDeskLink() {
  try {
    const r = await fetch(chrome.runtime.getURL('desk-link.json'), { cache: 'no-store' });
    if (!r.ok) return null;
    const j = await r.json();
    const u = new URL(String(j.base || ''));
    if (u.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(u.hostname) || !j.key) return null; // 이 PC 로만
    return { base: u.origin, key: String(j.key) };
  } catch (_) { return null; }
}

// 쇼핑몰(🧾 품의에 담기를 받는 곳) — manifest 의 shop-click.js 주소와 같게
const SHOP_HOSTS = ['gmarket.co.kr', 'auction.co.kr', '11st.co.kr', 'yes24.com', 'smartstore.naver.com', 'brand.naver.com', 'shopping.naver.com'];
function isShopUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && SHOP_HOSTS.some((d) => u.hostname === d || u.hostname.endsWith(`.${d}`));
  } catch (_) { return false; }
}

function isEduUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname.endsWith('.use.go.kr');
  } catch (_) { return false; }
}

async function postItem(it) {
  const link = await readDeskLink();
  if (!link) return { ok: false, error: '업무 데스크 연결 파일이 없어요(데스크를 켜 주세요)' };
  const r = await fetch(`${link.base}/capture/item`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Desk-Capture-Key': link.key },
    body: JSON.stringify({ name: it.name, spec: it.spec, qty: it.qty, price: it.price, ship: it.ship, url: it.url })
  });
  let j = {};
  try { j = await r.json(); } catch (_) { /* 답이 JSON 이 아님 */ }
  return r.ok ? { ok: true, ...j } : { ok: false, error: j.error || `업무 데스크가 받지 않았어요(${r.status})` };
}

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.storage.local.set({ codeHash: await codeHash() });
  chrome.alarms.create('code-check', { periodInMinutes: 2 });
});
chrome.runtime.onStartup.addListener(() => chrome.alarms.create('code-check', { periodInMinutes: 2 }));
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name !== 'code-check') return;
  const { codeHash: old } = await chrome.storage.local.get('codeHash');
  const now = await codeHash();
  if (old && old !== now) chrome.runtime.reload(); // 다시 로드되면 onInstalled 가 새 값을 적음
  else if (!old) await chrome.storage.local.set({ codeHash: now });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'DESK_LINK_STATE') {
    readDeskLink().then((l) => sendResponse({ ok: true, linked: Boolean(l), base: l?.base || '' }));
    return true;
  }
  // 🧾 품의에 담기: 팝업(탭 없음) 또는 쇼핑몰 상품 페이지의 Alt+클릭(shop-click.js, 쇼핑몰 탭에서 온 것만·켜 둔 때만)
  const fromPopup = msg?.type === 'DESK_PUMUI_ADD' && !sender.tab;
  const fromClick = msg?.type === 'DESK_PUMUI_CLICK' && sender.tab && isShopUrl(sender.tab.url);
  if (fromPopup || fromClick) {
    (async () => {
      if (fromClick) {
        const { altClickPumui } = await chrome.storage.local.get('altClickPumui');
        if (altClickPumui === false) return { ok: false, error: 'Alt+클릭 담기가 꺼져 있어요' };
      }
      return postItem(msg.item || {});
    })().then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
    return true;
  }
  // 🧾 품의 넣기 카드(edufine-card.js): 에듀파인(https *.use.go.kr) 탭에서 온 것만. 데스크 품의 읽기·'넣음' 적기 둘뿐
  if ((msg?.type === 'DESK_PUMUI_GET' || msg?.type === 'DESK_PUMUI_DONE') && sender.tab && isEduUrl(sender.tab.url)) {
    (async () => {
      const link = await readDeskLink();
      if (!link) return { ok: false, error: '업무 데스크 연결 파일이 없어요(데스크를 켜 주세요)' };
      const get = msg.type === 'DESK_PUMUI_GET';
      const r = await fetch(`${link.base}/capture/pumui${get ? '' : '/done'}`, get ? { headers: { 'X-Desk-Capture-Key': link.key } }
        : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Desk-Capture-Key': link.key }, body: JSON.stringify({ fp: String(msg.fp || '') }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return { ok: false, error: j.error || `업무 데스크가 받지 않았어요(${r.status})` };
      return get ? { ok: true, draft: j } : { ok: true, at: j.at };
    })().then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
    return true;
  }
  // 세특·출석부 가져오기: 확장 팝업에서만(웹 페이지·탭에서 온 부탁은 받지 않음). 읽기만 하고 어디에도 저장하지 않음
  const get = { DESK_SETEUK_GET: ['seteuk', ['name', 'grade', 'year', 'term', 'subject']], DESK_ATTEND_GET: ['attend', ['date', 'period']] }[msg?.type];
  if (get && !sender.tab) {
    (async () => {
      const link = await readDeskLink();
      if (!link) return { ok: false, error: '업무 데스크 연결 파일이 없어요(데스크를 켜 주세요)' };
      const u = new URL(`${link.base}/capture/${get[0]}`);
      for (const k of get[1]) if (msg[k]) u.searchParams.set(k, String(msg[k]));
      const r = await fetch(u.href, { headers: { 'X-Desk-Capture-Key': link.key }, cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      return r.ok ? { ok: true, ...j } : { ok: false, error: j.error || `업무 데스크가 답하지 않았어요(${r.status})` };
    })().then(sendResponse, () => sendResponse({ ok: false, error: '업무 데스크에 닿지 않았어요. 데스크가 켜져 있는지 봐 주세요.' }));
    return true;
  }
  if (msg?.type !== 'DESK_SEND_STRUCTURE' || !sender.tab) return false;
  (async () => {
    const { autoRecord } = await chrome.storage.local.get('autoRecord');
    if (!autoRecord) return { ok: false, error: '자동 기록이 꺼져 있어요' };
    const link = await readDeskLink();
    if (!link) return { ok: false, error: '업무 데스크 연결 파일이 없어요(데스크를 켜 주세요)' };
    const r = await fetch(`${link.base}/capture/structure`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Desk-Capture-Key': link.key },
      body: JSON.stringify({ site: msg.site, screen: msg.screen, title: msg.title, structure: msg.structure })
    });
    return r.ok ? { ok: true } : { ok: false, error: `업무 데스크가 받지 않았어요(${r.status})` };
  })().then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
  return true;
});
