(async () => {
  // 디자인 개편 시안 덧입히기: 이모지 → 선 아이콘(단추), 칸 이름·제목은 글자만, 메신저 걸러 보기 칩·얼굴 동그라미
  const { icon } = await import('/js/icons.js');
  const ns = 'http://www.w3.org/2000/svg';
  const EXTRA = {   // icons.js 에 아직 없는 것 (P3 때 더할 후보)
    stack: 'M4 7.5l8-4 8 4-8 4z M4 12l8 4 8-4 M4 16.5l8 4 8-4',
    chevl: 'M15 6l-6 6 6 6',
    expand: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5',
    clip: 'M20 11.5l-7.8 7.8a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8',
    grid4: 'M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z',
  };
  const mk = name => {
    let svg = icon(name);
    if (!svg) {
      svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 24 24');
      const p = document.createElementNS(ns, 'path'); p.setAttribute('d', EXTRA[name] || 'M4 12h16'); svg.append(p);
    }
    svg.setAttribute('class', 'rd-ic'); svg.setAttribute('aria-hidden', 'true');
    return svg;
  };
  const isTab = e => e.matches('.seg button, .md-tab, [role=tab], #tabs .t, .tp-tabs button, .rd-chip');
  const keep = (e, txt) => (e.closest('#mpop') && /^(✉ 새 쪽지|📝|✓ 끝냄)/.test(txt)) || e.closest('.mc-chip');
  const pick = (g, e, rest) => {
    if (isTab(e) && g !== '▦' && g !== '☰') return null;
    switch (g) {
      case '💬': case '👥': case '🔗': case '●': return null;
      case '🧹': return 'archive';
      case '📚': return 'stack'; case '📁': return 'folder'; case '📂': return 'open';
      case '📌': return 'pin'; case '«': return 'chevl'; case '⤢': return 'expand'; case '✕': return 'x';
      case '📎': return 'clip'; case '▦': return 'grid4'; case '☰': return 'justify'; case '✎': return 'memo';
      case '📄': return 'doc'; case '🕘': return 'history'; case '⚙': return 'settings';
      case '✉': return /쪽지로 보기/.test(rest) ? 'doc' : /전체/.test(rest) ? 'send' : 'edit';
      case '✓': return /정리/.test(rest) ? 'archive' : undefined;
      case '↩': return e.closest('.mm-due') ? null : undefined;
      default: return undefined;   // 모르는 글자는 그대로
    }
  };
  const GLYPH = /^(\p{Extended_Pictographic}\uFE0F?|[«⤢✕▦☰✎✓↩●✉⚙])\s*/u;
  const roots = ['#mdock', '#mpop', '.brief-head', '.todo-list', '.dw-folder', '#tabs', '.seg.tp-tabs', '.mcompose', '#side'];
  let n = 0;
  for (const r of roots) for (const root of document.querySelectorAll(r)) {
    for (const e of [root, ...root.querySelectorAll('*')]) {
      if (e.closest('svg') || e.dataset.rdDone) continue;
      for (const t of [...e.childNodes]) {
        if (t.nodeType !== 3) continue;
        const v = t.nodeValue, m = v.trimStart().match(GLYPH);
        if (!m) continue;
        const rest = v.trimStart().slice(m[0].length);
        if (keep(e, v.trim())) continue;
        const name = pick(m[1].replace('\uFE0F', ''), e, rest);
        if (name === undefined) continue;
        t.nodeValue = rest;
        if (name) { const s = mk(name); if (rest.trim()) s.style.marginRight = '5px'; e.insertBefore(s, t); }
        e.dataset.rdDone = '1'; n++;
        break;
      }
    }
  }
  // 메신저: 걸러 보기를 칩 한 줄로 (칸 바꾸기 seg 는 받은/보낸 하나만)
  for (const head of document.querySelectorAll('.msgr .mcol-list > .mcol-head')) {
    if (head.dataset.rd) continue; head.dataset.rd = '1';
    const segs = head.querySelectorAll(':scope > .seg');
    const unread = head.querySelector('.mm-unread');
    if (segs[1]) {
      const row = document.createElement('div'); row.className = 'rd-chips';
      for (const b of [...segs[1].children]) { b.classList.add('rd-chip'); row.append(b); }
      if (unread) { const g = document.createElement('span'); g.className = 'rd-gap'; row.append(g); unread.classList.add('rd-chip'); row.append(unread); }
      segs[1].replaceWith(row);
    }
  }
  // 숫자는 작은 알약으로 (안 끝낸 쪽지 8)
  for (const b of document.querySelectorAll('.msgr .mcol-stack > .seg > button')) {
    if (b.querySelector('.rd-n')) continue;
    const t = [...b.childNodes].find(x => x.nodeType === 3 && /\s\d+\s*$/.test(x.nodeValue));
    if (t) { const m = t.nodeValue.match(/^(.*?)\s(\d+)\s*$/); t.nodeValue = m[1]; const s = document.createElement('span'); s.className = 'rd-n'; s.textContent = m[2]; b.append(s); }
  }
  // 메신저 목록: 브리핑 받은 자료처럼 얼굴 동그라미(이름 두 글자)
  for (const row of document.querySelectorAll('.msgr .mm-row')) {
    if (row.querySelector('.rd-av')) continue;
    const who = (row.querySelector('.mm-who')?.textContent || '').trim();
    const av = document.createElement('span'); av.className = 'rd-av'; av.setAttribute('aria-hidden', 'true');
    av.textContent = who.length >= 3 ? who.slice(1, 3) : who;
    row.prepend(av);
  }
  for (const t of document.querySelectorAll('#mpop .md-tabs')) {
    if (t.classList.contains('rd-seg')) continue;
    const v = t.querySelector('.md-view');
    const row = document.createElement('div'); row.className = 'rd-tabrow';
    t.replaceWith(row); row.append(t); if (v) row.append(v);
    t.classList.add('rd-seg');
  }
  return n;
})()
