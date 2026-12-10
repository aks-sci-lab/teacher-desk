/**
 * shop-read.js — 🧾 품의에 담기(에듀파인 품의 E1b, 2026-12-10 선생님 "지금 바로 넣어").
 * 쇼핑몰 상품 페이지에서 상품 정보만 읽음. 두 길로 쓰임:
 *  - 팝업: 선생님이 확장 단추를 누른 탭 하나에 한 번 심겨(chrome.scripting, activeTab) 마지막 식의 값을 돌려줌.
 *  - Alt+클릭 담기(shop-click.js 보다 먼저 심김): pumuiShopRead() 를 불러 씀.
 * - 읽는 것: 페이지 속 상품 정보(JSON-LD Product) → og·itemprop 태그 → 창 제목. 품명·규격·단가·배송비뿐.
 * - 읽지 않는 것: 장바구니 목록·주문·배송지·연락처·로그인 이름. 누르기·입력·요청 없음.
 * - 품명 다듬기(12-10 선생님 "품목 명이 바로 들어가서 아쉬워"): [12/10, 단하루 적립5%] [단독혜택] 같은 광고 괄호·말을 빼고,
 *   용량·개수·크기(500mL, 30매, 10개입, 20x30cm)는 규격으로 옮김. 규칙으로만(바깥 AI 로 보내지 않음).
 */
var PUMUI_AD_WORDS = ['단하루', '하루특가', '오늘특가', '특가', '타임딜', '적립', '혜택', '단독', '무료배송', '무배', '쿠폰', '할인', '최대',
  '오늘출발', '당일발송', '당일출고', '빠른배송', '로켓', '이벤트', '사은품', '증정', '행사', '세일', 'SALE', 'BEST', 'HOT', 'NEW', '신상', '인기', '추천', '한정', '품절임박', '정품'];
var PUMUI_SPEC_RE = /(\d+(?:\.\d+)?(?:\s*[x×*]\s*\d+(?:\.\d+)?)*\s*(?:mL|ml|ML|L|ℓ|g|kg|KG|mg|매|개입|개|입|EA|ea|P|p|팩|롤|권|장|병|봉|박스|세트|자루|패드|정|cm|mm|m|인치|W|V|mAh|GB|TB)(?![A-Za-z가-힣]))/g;

function pumuiTidyName(raw, spec0) {
  let s = String(raw ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/[!★☆♥♡◆◇■□▶▷※✔✨]+/g, ' ').replace(/\s+/g, ' ').trim();
  const adRe = new RegExp(PUMUI_AD_WORDS.join('|'), 'i');
  // 괄호 묶음: 날짜·%·광고 말이 들었으면 통째로 뺌
  s = s.replace(/[\[【<〔(（]([^\]】>〕)）]{0,40})[\]】>〕)）]/g, (m, inner) =>
    (/\d{1,2}\s*[/.]\s*\d{1,2}|%|\d+\s*원/.test(inner) || adRe.test(inner)) ? ' ' : m);
  // 괄호 밖 광고 말·퍼센트
  s = s.replace(new RegExp(`(?:^|\\s)(?:${PUMUI_AD_WORDS.join('|')})(?=\\s|$|[!,/])`, 'gi'), ' ').replace(/\d+\s*%\s*(?:할인|적립)?/g, ' ');
  s = s.replace(/[!★☆♥♡◆◇■□▶▷※✔✨]+/g, ' ').replace(/\s*[/,|]\s*$/, '').replace(/\s+/g, ' ').trim();
  // 규격: 용량·개수·크기 → 규격 칸(이미 있으면 그대로)
  let spec = String(spec0 ?? '').trim();
  const found = s.match(PUMUI_SPEC_RE) || [];
  if (found.length && (!spec || spec === '옵션')) {
    spec = [...new Set(found.map((x) => x.replace(/\s+/g, '')))].slice(0, 3).join(', ');
    for (const f of found) s = s.replace(f, ' ');
    s = s.replace(/\s*[,/]\s*(?=[,/]|$)/g, '').replace(/\s+/g, ' ').trim();
  }
  if (spec === '옵션') spec = '';
  return { name: s.slice(0, 60) || String(raw ?? '').trim().slice(0, 60), spec: spec.slice(0, 120) };
}

function pumuiShopRead() {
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
  const products = [];
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { o.forEach(walk); return; }
    const t = o['@type'];
    if (t === 'Product' || (Array.isArray(t) && t.includes('Product'))) products.push(o);
    if (o['@graph']) walk(o['@graph']);
  };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { walk(JSON.parse(s.textContent || '')); } catch (_) { /* 깨진 JSON 은 건너뜀 */ }
  }
  const p = products[0];
  let price = 0;
  let ship = 0;
  if (p) {
    let o = Array.isArray(p.offers) ? p.offers[0] : p.offers;
    if (o && typeof o === 'object') {
      price = won(o.price ?? o.lowPrice ?? o.priceSpecification?.price);
      const sd = Array.isArray(o.shippingDetails) ? o.shippingDetails[0] : o.shippingDetails;
      ship = won(sd?.shippingRate?.value);
    }
  }
  const titleOnly = clean(document.title.replace(/\s*[-|:]\s*(G마켓|지마켓|옥션|11번가|예스24|YES24|네이버.*|스마트스토어.*|쇼핑.*)$/i, ''));
  const rawName = clean(p?.name) || clean(meta('og:title')) || titleOnly;
  const model = clean(p?.model?.name ?? p?.model ?? p?.mpn ?? '');
  const t = pumuiTidyName(rawName, model);
  price = price || won(meta('product:price:amount', 'og:price:amount', 'price'));
  const u = new URL(location.href);
  u.hash = '';
  return { ok: Boolean(t.name), name: t.name, spec: t.spec, raw: rawName.slice(0, 120), price, ship, url: u.href.slice(0, 500),
    from: p ? '상품 정보' : (meta('og:title') ? '페이지 태그' : '창 제목') };
}

pumuiShopRead();
