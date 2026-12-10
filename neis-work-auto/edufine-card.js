/**
 * edufine-card.js (ISOLATED world, 에듀파인 *.use.go.kr 에서만) — 🧾 품의 넣기 카드 (E3-1).
 * 확장 단추 → [🧾 품의 넣기] 를 누르면 에듀파인 화면 안에 떠 있는 카드(끌어 옮김, 그림자 DOM)를 띄움.
 * 차례: ⓪ 위치 보기 ✓/✗ → ① [예산선택 열기](선생님이 한 줄 고르고 확인) → ② [넣기](제목·개요·요구일자·완료요구일자)
 *   → ③ 선생님이 품목 [파일]을 눌러 데스크가 만든 .xls 를 고름(반짝이는 테두리) → ④ [올린 뒤 확인] → 맞으면 데스크에 '넣음' 기록.
 * 저장은 늘 선생님. 데스크 품의는 background 가 연결 키로 받아 줌(/capture/pumui). 카드는 선생님이 누를 때만 움직임(폴링 없음).
 */
(() => {
  if (window.__eduCard || !(location.protocol === 'https:' && location.hostname.endsWith('.use.go.kr'))) return;
  window.__eduCard = true;
  const won = (n) => `${Number(n || 0).toLocaleString('ko-KR')}원`;
  const LABEL = { edtCnsulNo: '품의번호 칸', edtCnsulSj: '제목 칸', txtareaCnsulSumrCn: '개요 칸', calDmndDte: '요구일자', calComptDmndDte: '완료요구일자',
    btnBgtDtl: '[예산선택]', btnExceUpload: '품목 [파일]', mskBgtBlce: '예산잔액', mskDmndAmt: '요구금액', dsBgtDtlList: '예산 표', dsPrdlstDtlList: '품목 표', dsCnsulRegist: '품의 자료' };
  let host = null;
  let ui = null;
  let draft = null;
  let glow = null;

  const page = (action, payload = {}) => (self.__neisCallPage ? self.__neisCallPage(action, payload, 15000) : Promise.resolve({ ok: false, error: '확장을 다시 로드해 주세요' }));
  const desk = (type, extra = {}) => chrome.runtime.sendMessage({ type, ...extra }).catch(() => ({ ok: false, error: '확장이 새로 바뀌었어요. 에듀파인을 새로 고쳐 주세요' }));

  function mk(tag, attrs = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) if (k === 'on') Object.entries(v).forEach(([n, f]) => e.addEventListener(n, f)); else e.setAttribute(k, v);
    for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : String(k));
    return e;
  }

  const CSS = `
    .card{position:fixed;right:24px;top:96px;width:340px;z-index:2147483646;background:#fff;color:#1f2937;border:1px solid #d6dbe3;border-radius:14px;
      box-shadow:0 10px 30px rgba(15,23,42,.18);font:14px/1.5 'Pretendard','Malgun Gothic',sans-serif;overflow:hidden}
    .hd{display:flex;align-items:center;gap:8px;padding:10px 12px;background:#f3f6fb;cursor:move;user-select:none}
    .hd b{flex:1}.tag{font-size:13px;color:#8a5a00;background:#fff4d6;border-radius:999px;padding:0 8px}
    .x{border:0;background:none;font-size:16px;cursor:pointer;color:#6b7280;width:28px;height:28px;border-radius:999px}.x:hover{background:#e5e7eb}
    .bd{padding:10px 12px 12px;display:flex;flex-direction:column;gap:8px}
    .sum{color:#374151}.muted{color:#6b7280;font-size:13px}
    .step{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border:1px solid #e5e7eb;border-radius:10px}
    .step.now{border-color:#1767db;background:#f5f9ff}
    .step b{font-size:14px}
    button.go{align-self:flex-start;border:0;border-radius:999px;padding:5px 14px;background:#1767db;color:#fff;font:inherit;cursor:pointer}
    button.go:disabled{background:#cbd5e1;cursor:default}
    .ok{color:#15803d}.bad{color:#b91c1c}.warn{color:#8a5a00}
    ul{margin:0;padding-left:18px}li{font-size:13px}
    .file{font-weight:700;word-break:break-all}`;

  function build() {
    host = document.createElement('div');
    const root = host.attachShadow({ mode: 'closed' });
    const st = (id) => mk('div', { class: 'muted', id });
    ui = {
      sum: mk('div', { class: 'sum' }, '데스크 품의를 불러오는 중…'),
      look: st('look'),
      s1: mk('div', { class: 'step' }), s2: mk('div', { class: 'step' }), s3: mk('div', { class: 'step' }), s4: mk('div', { class: 'step' }),
      foot: mk('div', { class: 'muted' }, '확인한 뒤 에듀파인 [저장]은 직접 눌러 주세요.')
    };
    const card = mk('div', { class: 'card', role: 'dialog', 'aria-label': '품의 넣기' },
      mk('div', { class: 'hd' }, mk('b', {}, '🧾 품의 넣기'), mk('span', { class: 'tag', title: '학교 PC 에서 아직 확인 중인 기능' }, '시험 중'),
        mk('button', { class: 'x', title: '닫기', on: { click: close } }, '✕')),
      mk('div', { class: 'bd' }, ui.sum, ui.look, ui.s1, ui.s2, ui.s3, ui.s4, ui.foot));
    root.append(mk('style', {}, CSS), card);
    drag(card, card.firstChild);
    document.documentElement.appendChild(host);
  }

  function drag(card, handle) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      const r = card.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      const move = (m) => { card.style.left = `${Math.max(0, m.clientX - dx)}px`; card.style.top = `${Math.max(0, m.clientY - dy)}px`; card.style.right = 'auto'; };
      const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
      addEventListener('pointermove', move); addEventListener('pointerup', up);
    });
  }

  function close() { unglow(); host?.remove(); host = null; ui = null; }

  function step(box, title, text, btn, now) {
    box.replaceChildren(...[mk('b', {}, title), text ? mk('div', { class: 'muted' }, text) : null, btn].filter(Boolean));
    box.classList.toggle('now', Boolean(now));
  }
  const say = (box, text, cls) => { box.querySelector('.say')?.remove(); box.append(mk('div', { class: `say ${cls || 'muted'}` }, text)); };

  // 품목 [파일] 단추 둘레를 반짝임(누르지는 않음). 넥사크로 단추는 화면에 id 끝이 '.btnExceUpload' 인 요소로 그려짐
  function glowFile() {
    unglow();
    const el = [...document.querySelectorAll('[id$=".btnExceUpload"]')].find((x) => x.getBoundingClientRect().width > 0);
    if (!el) return;
    const r = el.getBoundingClientRect();
    glow = document.createElement('div');
    glow.style.cssText = `position:fixed;left:${r.left - 4}px;top:${r.top - 4}px;width:${r.width + 8}px;height:${r.height + 8}px;`
      + 'border:3px solid #f59e0b;border-radius:8px;pointer-events:none;z-index:2147483645;animation:eduglow 1s ease-in-out infinite alternate';
    const kf = document.createElement('style');
    kf.textContent = '@keyframes eduglow{from{opacity:1}to{opacity:.25}}';
    glow.append(kf);
    document.documentElement.appendChild(glow);
    setTimeout(unglow, 20000);
  }
  function unglow() { glow?.remove(); glow = null; }

  async function open() {
    if (!host) build();
    const r = await desk('DESK_PUMUI_GET');
    if (!r?.ok) { ui.sum.textContent = r?.error || '업무 데스크에서 품의를 받지 못했어요(데스크를 켜 주세요).'; ui.sum.className = 'bad'; return; }
    draft = r.draft;
    ui.sum.replaceChildren(mk('b', {}, draft.title || '(제목 없음)'), mk('br'), `물건 ${draft.rows.length}줄 · 합계 ${won(draft.total)}`);
    const block = !draft.rows.length ? '데스크 품의 창에 물건을 먼저 담아 주세요.'
      : !draft.title || !draft.summary ? '데스크 품의 창에 제목과 개요를 먼저 적어 주세요.'
      : !draft.xlsx_name ? '데스크 품의 창에서 [📤 에듀파인 엑셀]을 먼저 받아 주세요.'
      : draft.xlsx_stale ? '엑셀을 받은 뒤 품의를 고쳤어요. [📤 에듀파인 엑셀]을 다시 받아 주세요.'
      : draft.edufine_fp === draft.fp ? `이 품의는 이미 넣었어요(${String(draft.edufine_at || '').slice(5, 16)}). 같은 품의를 두 번 넣지 않아요.` : '';
    if (block) { step(ui.s1, '넣기 전에', block, null, true); [ui.s2, ui.s3, ui.s4].forEach((b) => b.replaceChildren()); ui.look.textContent = ''; return; }
    await lookNow();
    step(ui.s1, '① 예산 고르기', '에듀파인 [예산선택] 창에서 쓸 예산 한 줄을 고르고 [확인]을 눌러 주세요.',
      mk('button', { class: 'go', on: { click: openBudget } }, '예산선택 열기'), true);
    step(ui.s2, '② 제목·개요·날짜 넣기', `예산을 고른 뒤 눌러 주세요. 완료요구일자 ${draft.due || '-'}`,
      mk('button', { class: 'go', on: { click: () => fill(false) } }, '넣기'));
    step(ui.s3, '③ 품목 엑셀 올리기', '', null);
    step(ui.s4, '④ 올린 뒤 확인', '', null);
  }

  async function lookNow() {
    const l = await page('EDU_LOCATE');
    if (!l?.ok) { ui.look.textContent = l?.error || '품의등록 화면을 찾지 못했어요.'; ui.look.className = 'bad'; return null; }
    const bad = l.checks.filter((c) => !c.ok);
    ui.look.className = bad.length ? 'bad' : 'ok';
    ui.look.textContent = bad.length ? `화면에서 못 찾은 것: ${bad.map((c) => LABEL[c.key] || c.key).join(', ')} — 넣지 않아요` : '✓ 품의등록 화면의 칸을 모두 찾았어요';
    return l;
  }

  async function openBudget() {
    const r = await page('EDU_OPEN_BUDGET');
    say(ui.s1, r?.ok ? '예산선택 창을 열었어요. 한 줄 고르고 [확인]을 눌러 주세요.' : r?.error, r?.ok ? 'muted' : 'bad');
  }

  async function fill(overwrite) {
    const r = await page('EDU_FILL', { title: draft.title, summary: draft.summary, due: draft.due, total: draft.total, overwrite });
    if (r?.needOverwrite) {
      say(ui.s2, '에듀파인 제목 칸에 이미 글이 있어요.', 'warn');
      ui.s2.append(mk('button', { class: 'go', on: { click: () => fill(true) } }, '덮어쓰고 넣기'));
      return;
    }
    if (!r?.ok) { say(ui.s2, r?.error || (r?.done ? `못 넣은 칸: ${Object.entries(r.done).filter(([, v]) => !v).map(([k]) => LABEL[k]).join(', ')}` : '넣지 못했어요'), 'bad'); return; }
    step(ui.s2, '② 제목·개요·날짜 넣기', `✓ ${Object.keys(r.done).map((k) => LABEL[k]).join(' · ')}${r.skippedDates ? ' (날짜 꼴을 몰라 날짜는 직접 골라 주세요)' : ''}`);
    ui.s2.firstChild.className = 'ok';
    step(ui.s3, '③ 품목 엑셀 올리기', '반짝이는 품목 [파일]을 눌러 다운로드 폴더의 이 파일을 골라 주세요.',
      mk('div', { class: 'file' }, draft.xlsx_name), true);
    step(ui.s4, '④ 올린 뒤 확인', '파일을 올린 뒤 눌러 주세요. 품목 줄과 금액을 데스크와 견줘요.',
      mk('button', { class: 'go', on: { click: check } }, '올린 뒤 확인'));
    ui.s1.classList.remove('now');
    glowFile();
  }

  async function check() {
    unglow();
    const r = await page('EDU_READ_ITEMS');
    if (!r?.ok) { say(ui.s4, r?.error || '다시 읽지 못했어요', 'bad'); return; }
    const want = draft.rows;
    const diff = [];
    if (r.items.length !== want.length) diff.push(`품목 ${r.items.length}줄 (데스크 ${want.length}줄)`);
    want.forEach((w, i) => {
      const g = r.items[i];
      if (g && (g.name !== String(w.name).trim() || g.qty !== Number(w.qty) || g.price !== Number(w.price))) diff.push(`${i + 1}번 줄 '${g.name}'`);
    });
    const sum = r.items.reduce((a, x) => a + (x.amount || x.qty * x.price), 0);
    if (sum !== Number(draft.total)) diff.push(`예상금액 합계 ${won(sum)} (데스크 ${won(draft.total)})`);
    if (r.dmnd && r.left && r.dmnd > r.left) diff.push(`요구금액 ${won(r.dmnd)}이 예산잔액 ${won(r.left)}보다 많아요`);
    const box = mk('div', { class: diff.length ? 'bad' : 'ok' });
    if (diff.length) box.append('다른 곳이 있어요. [저장]하지 마세요.', mk('ul', {}, diff.slice(0, 6).map((d) => mk('li', {}, d))));
    else box.append(`✓ 품목 ${r.items.length}줄 · 합계 ${won(sum)} 이 데스크와 같아요.`);
    if (!diff.length && !r.dmnd) box.append(mk('div', { class: 'warn' }, `요구금액이 비어 있으면 예산 표 요구금액에 ${won(draft.total)}을 직접 넣어 주세요.`));
    ui.s4.querySelector('.say')?.remove();
    box.classList.add('say');
    ui.s4.append(box);
    if (!diff.length) {
      const d = await desk('DESK_PUMUI_DONE', { fp: draft.fp });
      say(ui.s3, d?.ok ? '데스크 품의 창에 "에듀파인에 넣음"으로 적었어요.' : (d?.error || ''), d?.ok ? 'ok' : 'warn');
    }
  }

  chrome.runtime.onMessage.addListener((m, _s, reply) => {
    if (m?.action !== 'EDU_CARD_OPEN') return false;
    open().then(() => reply({ ok: true }), (e) => reply({ ok: false, error: String(e) }));
    return true;
  });
})();
