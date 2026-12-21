(() => {
  // 2번째 시안 배치: 브리핑 맨 위 '오늘 띠'(날짜·지금 수업·오늘까지 할 일·단추) + 아래 칸을 화면 높이에 맞게 넓게
  const board = document.querySelector('.pane.on .wg-board');
  if (board && !document.querySelector('.rd-today')) {
    const pane = board.parentElement;
    const head = pane.querySelector('.brief-head');
    const now = board.querySelector('[data-wg="now"]'), must = board.querySelector('[data-wg="must"]');
    const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
    const band = mk('section', 'rd-today');
    const main = mk('div', 'rd-t-main'), lessons = mk('div', 'rd-t-lessons'), mustBox = mk('div', 'rd-t-must'), acts = mk('div', 'rd-t-actions');
    // 날짜: '12월 4일 (금)' → '12월 4일' + '금요일'
    const dt = (head?.querySelector('h1')?.textContent || '').trim();
    const m = dt.match(/^(.*?)\s*\((.)\)$/);
    const h1 = mk('h1', 'rd-t-date', m ? m[1] + ' ' : dt);
    if (m) h1.append(mk('span', '', m[2] + '요일'));
    // 한 줄 요약: 지금 수업 · 다음 수업 · 남은 수업
    const cards = now ? [...now.querySelectorAll('.tl-card')] : [];
    const name = c => (c?.title || '').split(' — ')[0];
    const cur = cards.find(c => c.classList.contains('cur')), next = cards.find(c => c.classList.contains('next'));
    const left = ((now?.querySelector('.card-side')?.textContent || '').split('·')[1] || '').trim();
    const sub = mk('p', 'rd-t-sub');
    if (cur) { sub.append('지금 '); sub.append(mk('b', '', name(cur))); }
    if (next) sub.append(` · 다음 ${name(next)} (${next.querySelector('.tl-card-p small')?.textContent || ''})`);
    if (left) sub.append(` · ${left}`);
    main.append(h1, sub);
    for (const c of cards) lessons.append(c);
    mustBox.append(mk('div', 'rd-t-lbl', '오늘까지 할 일'));
    const ml = must?.querySelector('.must-list'); if (ml) mustBox.append(ml);
    const ba = head?.querySelector('.brief-actions'); if (ba) acts.append(...ba.children);
    band.append(main, acts, lessons, mustBox);
    pane.insertBefore(band, head || board);
    if (head) head.style.display = 'none';
    if (now) now.style.display = 'none';
    if (must) must.style.display = 'none';
    board.style.gridAutoFlow = 'row dense';
    // 줄 높이: 남은 화면을 세 줄로 나눔
    const fit = () => {
      const gap = parseFloat(getComputedStyle(board).rowGap) || 12;
      const sb = document.getElementById('statusbar')?.offsetHeight || 26;
      const avail = innerHeight - board.getBoundingClientRect().top - sb - 14;
      const h = Math.max(120, Math.floor((avail - gap * 2) / 3));
      let st = document.getElementById('rd-fit'); if (!st) { st = document.createElement('style'); st.id = 'rd-fit'; document.head.append(st); }
      st.textContent = `.wg-board { --wg-row: ${h}px !important; grid-auto-rows: ${h}px !important; }`;
    };
    fit();
    // 수집 상태는 요약 줄 끝에 작은 글씨로
    const chip = acts.querySelector('.status-chip'); if (chip) { chip.classList.add('rd-t-status'); main.append(chip); }
  }
  // 제목 줄 한 모양: 설정·에듀파인처럼 제목이 있는 화면의 머리에 같은 이름표
  for (const h of document.querySelectorAll('.set-head, .brief-head')) h.classList.add('rd-pagehead');
  return !!document.querySelector('.rd-today');
})()
