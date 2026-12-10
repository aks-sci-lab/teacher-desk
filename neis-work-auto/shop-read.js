/**
 * shop-read.js — 🧾 품의에 담기(에듀파인 품의 E1b, 2026-12-10 선생님 "지금 바로 넣어").
 * 선생님이 확장 단추를 누른 쇼핑몰 상품 페이지에 한 번만 심겨(chrome.scripting, activeTab) 상품 정보만 읽고 끝.
 * - 읽는 것: 페이지 속 상품 정보(JSON-LD Product) → og·itemprop 태그 → 창 제목. 품명·규격(모델)·단가·배송비뿐.
 * - 읽지 않는 것: 장바구니·주문·배송지·연락처·로그인 이름 등 다른 칸. 누르기·입력·요청 없음.
 * - 남이 쓴 글이라 글자로만 돌려주고(줄바꿈·제어 글자 빼고 길이 자름), 데스크도 한 번 더 걸러 담음.
 * 마지막 식의 값이 executeScript 결과로 돌아감.
 */
(() => {
  const clean = (v, n = 120) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const won = (v) => {
    const m = String(v ?? '').replace(/[,\s원₩]/g, '').match(/^\d+(\.\d+)?/);
    return m ? Math.round(Number(m[0])) : 0;
  };
  const meta = (...names) => {
    for (const n of names) {
      const m = document.querySelector(`meta[property="${n}"], meta[name="${n}"], meta[itemprop="${n}"]`);
      if (m?.content) return m.content;
    }
    return '';
  };

  // 1) JSON-LD Product (@graph·배열 안까지)
  function ldProducts() {
    const out = [];
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(walk); return; }
      const t = o['@type'];
      if (t === 'Product' || (Array.isArray(t) && t.includes('Product'))) out.push(o);
      if (o['@graph']) walk(o['@graph']);
    };
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try { walk(JSON.parse(s.textContent || '')); } catch (_) { /* 깨진 JSON 은 건너뜀 */ }
    }
    return out;
  }
  function offerOf(p) {
    let o = p.offers;
    if (Array.isArray(o)) o = o[0];
    if (!o || typeof o !== 'object') return { price: 0, ship: 0 };
    const price = won(o.price ?? o.lowPrice ?? o.priceSpecification?.price);
    let sd = o.shippingDetails;
    if (Array.isArray(sd)) sd = sd[0];
    const ship = won(sd?.shippingRate?.value);
    return { price, ship };
  }

  // 3) 창 제목에서 쇼핑몰 이름 꼬리 떼기 ("비커 500mL - G마켓" → "비커 500mL")
  const titleOnly = () => clean(document.title.replace(/\s*[-|:]\s*(G마켓|지마켓|옥션|11번가|예스24|YES24|네이버.*|스마트스토어.*|쇼핑.*)$/i, ''));

  const p = ldProducts()[0];
  const ld = p ? offerOf(p) : { price: 0, ship: 0 };
  const name = clean(p?.name) || clean(meta('og:title')) || titleOnly();
  const model = clean(p?.model?.name ?? p?.model ?? p?.mpn ?? '');
  const price = ld.price || won(meta('product:price:amount', 'og:price:amount', 'price'));
  const u = new URL(location.href);
  u.hash = '';
  return { ok: Boolean(name), name, spec: model, price, ship: ld.ship, url: u.href.slice(0, 500), from: p ? '상품 정보' : (meta('og:title') ? '페이지 태그' : '창 제목') };
})();
