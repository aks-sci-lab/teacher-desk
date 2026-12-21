/**
 * popup-shop.js — 🧾 품의에 담기(에듀파인 품의 E1b, 2026-12-10 선생님 "지금 바로 넣어").
 * 학교에서 사는 쇼핑몰(G마켓·옥션·11번가·예스24, 네이버는 그곳에 없을 때만) 상품 페이지에서 확장 단추를 누르면
 * 그 페이지를 한 번 읽어(shop-read.js) 품명·규격·단가·배송비를 칸에 채워 보여 주고, 선생님이 고친 뒤 [품의에 담기].
 * - 쇼핑몰 API·자동 수집 없음: 선생님이 단추를 눌렀을 때 그 탭 하나만(activeTab). 쿠팡은 학교 구입처가 아니라 뺌.
 * - 품명은 광고 괄호·말을 뺀 것(shop-read.js), 쇼핑몰 제목 그대로는 칸 아래 작은 글씨로.
 * - 'Alt+클릭으로 담기' 켜고 끄기(altClickPumui, 처음엔 켬) — 실제 담기는 shop-click.js.
 * - 보내는 곳은 이 PC 업무 데스크 하나(background.js → /capture/item). 이 파일은 직접 통신하지 않음.
 */
(() => {
  if (typeof document === 'undefined') return;
  const el = (id) => document.getElementById(id);
  const SHOPS = [['gmarket.co.kr', 'G마켓'], ['auction.co.kr', '옥션'], ['11st.co.kr', '11번가'], ['yes24.com', '예스24'],
    ['smartstore.naver.com', '네이버'], ['brand.naver.com', '네이버'], ['shopping.naver.com', '네이버']];

  function shopOf(url) {
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:') return '';
      const h = u.hostname.toLowerCase();
      const hit = SHOPS.find(([d]) => h === d || h.endsWith(`.${d}`));
      return hit ? hit[1] : '';
    } catch (_) { return ''; }
  }
  const num = (v) => {
    const m = String(v ?? '').replace(/[,\s원]/g, '').match(/^\d+/);
    return m ? Number(m[0]) : 0;
  };
  const say = (t, cls = '') => { const s = el('shopState'); s.textContent = t; s.className = `muted ${cls}`.trim(); };
  let tabUrl = '';

  async function read(tab) {
    say('페이지에서 상품 정보를 읽는 중…');
    try {
      const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['shop-read.js'] });
      const it = r?.result || {};
      el('shopName').value = it.name || '';
      el('shopSpec').value = it.spec || '';
      el('shopPrice').value = it.price ? String(it.price) : '';
      el('shopShip').value = it.ship ? String(it.ship) : '0';
      tabUrl = it.url || tab.url;
      const raw = it.raw && it.raw !== it.name ? ` 쇼핑몰 제목: ${it.raw}` : '';
      say(it.ok ? `옵션·할인 전 가격·배송비가 맞는지 보고 고쳐 주세요.${raw}` : '품명을 못 읽었어요. 칸에 직접 적어 주세요.');
    } catch (_) {
      tabUrl = tab.url;
      say('이 페이지는 읽지 못했어요. 칸에 직접 적어 주세요.');
    }
    el('shopName').focus();
  }

  // popup.js 의 refreshStatus 가 나이스·에듀파인이 아닌 탭에서 부름 → 쇼핑몰이면 이름, 아니면 ''
  window.shopPanel = (tab) => {
    const shop = tab ? shopOf(tab.url) : '';
    if (shop) { el('shopWhere').textContent = shop; read(tab); }
    return shop;
  };

  const alt = el('chkAltClick');
  chrome.storage.local.get('altClickPumui').then((o) => { alt.checked = o.altClickPumui !== false; }).catch(() => { alt.checked = true; });
  alt.addEventListener('change', () => chrome.storage.local.set({ altClickPumui: alt.checked }));

  el('shopForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const item = { name: el('shopName').value.trim(), spec: el('shopSpec').value.trim(), qty: num(el('shopQty').value) || 1,
      price: num(el('shopPrice').value), ship: num(el('shopShip').value), url: tabUrl };
    if (!item.name) { el('shopName').focus(); return say('품명을 적어 주세요', 'bad'); }
    const btn = el('btnShopAdd');
    btn.disabled = true;
    const r = await chrome.runtime.sendMessage({ type: 'DESK_PUMUI_ADD', item }).catch((err) => ({ ok: false, error: String(err?.message || err) }));
    btn.disabled = false;
    if (r?.ok) say(`${r.title ? `'${r.title}' 품의에 ` : ''}담았어요. 지금 품의 물건 ${r.count}개 · 합계 ${Number(r.total || 0).toLocaleString('ko-KR')}원`, 'good');
    else say(r?.error || '담지 못했어요', 'bad');
  });
})();

// 에듀파인 🧾 품의 넣기(E3-1): 지금 탭(에듀파인)에 카드를 띄우라고만 알리고 팝업은 닫음. 넣기는 카드(edufine-card.js)에서 선생님이 누를 때만.
document.getElementById('btnEduPumui')?.addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
  if (!tab?.id || !/^https:\/\/[^/]+\.use\.go\.kr\//.test(tab.url || '')) return;
  await chrome.tabs.sendMessage(tab.id, { action: 'EDU_CARD_OPEN' }).catch(() => null);
  window.close();
});
