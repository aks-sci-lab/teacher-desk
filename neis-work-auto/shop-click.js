/**
 * shop-click.js — Alt+클릭으로 🧾 품의에 담기 (2026-12-10 선생님 "단축키 조합 해서 클릭하면 담기도록").
 * 장바구니에는 개인 물건도 담기니 장바구니를 지켜보지 않고, 선생님이 Alt 를 누른 채 상품 페이지를 클릭할 때만 담음.
 * - 그냥 클릭은 평소대로. Alt+클릭은 쇼핑몰 동작(크롬의 링크 내려받기 포함)을 막고 품의에만 담음.
 * - 상품 페이지가 아니면(검색 목록 등) 담지 않고 안내만. 같은 물건을 3초 안에 다시 누르면 한 번만.
 * - 읽기는 shop-read.js 의 pumuiShopRead(먼저 심김), 보내기는 background.js → 이 PC 업무 데스크(/capture/item)만.
 * - 끄기: 확장 단추 → 🧾 품의에 담기 칸의 'Alt+클릭으로 담기'.
 */
(() => {
  if (window.__pumuiClick) return;
  window.__pumuiClick = true;
  let on = true;
  let last = { url: '', at: 0 };
  chrome.storage.local.get('altClickPumui').then((o) => { on = o.altClickPumui !== false; }).catch(() => {});
  chrome.storage.onChanged?.addListener((c) => { if (c.altClickPumui) on = c.altClickPumui.newValue !== false; });

  // 상품 페이지 주소 모양(목록·장바구니·주문 화면은 아님)
  const PRODUCT = [/gmarket\.co\.kr\/(n\/)?item/i, /auction\.co\.kr\/(n\/)?item|itempage/i, /11st\.co\.kr\/products\//i,
    /yes24\.com\/(product|24)\/goods\//i, /(smartstore|brand)\.naver\.com\/[^/]+\/products\//i, /shopping\.naver\.com\/.*\/products\//i];
  const isProductPage = () => PRODUCT.some((re) => re.test(location.href));

  function toast(text, good) {
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647';
    const root = host.attachShadow({ mode: 'closed' });
    const box = document.createElement('div');
    box.textContent = text;
    box.style.cssText = `font:14px/1.5 'Pretendard','Malgun Gothic',sans-serif;max-width:340px;padding:10px 14px;border-radius:12px;`
      + `background:${good ? '#1767db' : '#374151'};color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.18)`;
    root.appendChild(box);
    document.documentElement.appendChild(host);
    setTimeout(() => host.remove(), 3200);
  }

  function pageQty() {
    for (const q of ['input[name*="qty" i]', 'input[id*="qty" i]', 'input[name*="quantity" i]', 'input[class*="quantity" i]', 'input[name*="count" i]']) {
      const n = Number(String(document.querySelector(q)?.value || '').replace(/\D/g, ''));
      if (n >= 1 && n <= 9999) return n;
    }
    return 1;
  }

  document.addEventListener('click', (e) => {
    if (!on || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0 || !e.isTrusted) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!isProductPage()) { toast('상품 페이지에서 Alt+클릭하면 품의에 담겨요', false); return; }
    const it = pumuiShopRead();
    if (!it.ok) { toast('품명을 읽지 못했어요. 확장 단추를 눌러 직접 적어 주세요', false); return; }
    if (last.url === it.url && Date.now() - last.at < 3000) return;
    last = { url: it.url, at: Date.now() };
    const item = { name: it.name, spec: it.spec, qty: pageQty(), price: it.price, ship: it.ship, url: it.url };
    chrome.runtime.sendMessage({ type: 'DESK_PUMUI_CLICK', item }).then((r) => {
      toast(r?.ok ? `🧾 ${r.title ? `'${r.title}' ` : ''}품의에 담았어요: ${item.name} (지금 ${r.count}개 · ${Number(r.total || 0).toLocaleString('ko-KR')}원)`
        : (r?.error || '담지 못했어요'), Boolean(r?.ok));
    }).catch(() => toast('확장이 새로 바뀌었어요. 페이지를 새로 고친 뒤 다시 눌러 주세요', false));
  }, true);
})();
