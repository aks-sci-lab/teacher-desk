/**
 * popup-generic.js — 일반 화면 분석(INSPECT_GENERIC, 에듀파인 넥사크로·HTML) 결과를 AI 에 붙여 넣기 좋은 Markdown 으로.
 * 값은 들어 있지 않음(이름·종류·머리글·줄 수만).
 */
function genericMarkdown(res) {
  const L = ['# 화면 구조 (일반 분석기)', `- 분석 시각: ${res.analyzedAt}`];
  const code = (s) => `\`${s}\``;
  function form(f, ind) {
    if (!f) return;
    L.push(`${ind}- 폼 ${code(f.id)}${f.url ? ` (${f.url.split('/').slice(-2).join('/')})` : ''}`);
    for (const d of f.datasets) L.push(`${ind}  - 데이터셋 ${code(d.id)} 줄 ${d.rowCount ?? '?'}: ${d.columns.map(code).join(', ')}`);
    for (const c of f.components) {
      let line = `${ind}  - ${code(c.id)} [${c.type}]`;
      if (c.text) line += ` "${c.text}"`;
      if (c.visible === false) line += ' (숨김)';
      if (c.enable === false) line += ' (꺼짐)';
      if (c.readonly) line += ' (읽기만)';
      if (c.bind) line += ` 묶음=${code(c.bind)}`;
      if (c.innerdataset) line += ` 목록=${code(c.innerdataset)}`;
      if (c.type === 'Grid') line += ` 묶음=${code(c.binddataset)} 머리글: ${c.headers.join(' | ')} · 칸: ${c.bodyBinds.join(', ')}`;
      L.push(line);
    }
    for (const ch of f.children) form(ch, ind + '  ');
  }
  function frame(fr, ind) {
    if (!fr) return;
    L.push(`${ind}- 틀 ${code(fr.id)} [${fr.type}]`);
    if (fr.form) form(fr.form, ind + '  ');
    for (const k of fr.frames) frame(k, ind + '  ');
  }
  function win(w, title) {
    L.push('', `## ${title}`, `- 주소: ${w.url}`, `- 틀: ${Object.entries(w.frameworks).filter(([, v]) => v).map(([k, v]) => (v === true ? k : `${k} ${v}`)).join(', ') || '보통 HTML'}`);
    if (w.nexacro) {
      L.push(`- 넥사크로 ${w.nexacro.version || ''}${w.nexacro.truncated ? ' (컨트롤이 많아 일부만)' : ''}`);
      frame(w.nexacro.mainframe, '');
      if (w.nexacro.popups?.length) { L.push('', '### 떠 있는 창'); w.nexacro.popups.forEach((p) => frame(p, '')); }
    }
    const d = w.dom;
    if (d && !d.error && (!w.nexacro || d.tables.length)) {
      L.push('', '### HTML');
      d.tables.forEach((t) => L.push(`- 표 ${code(t.id || t.className || '(이름 없음)')} 줄 ${t.rows}: ${t.headers.join(' | ')}`));
      const vis = (x) => x.filter((i) => i.visible);
      vis(d.inputs).slice(0, 60).forEach((i) => L.push(`- 입력 ${i.tag}/${i.type} ${code(i.id || i.name)}`));
      vis(d.buttons).slice(0, 60).forEach((b) => L.push(`- 단추 ${code(b.id || b.onclick || b.tag)} "${b.text}"`));
    }
    (w.iframes || []).forEach((f, i) => {
      L.push(`- iframe ${i + 1}: ${f.src || '(src 없음)'} ${f.sameOrigin ? '같은 주소' : '다른 주소(못 읽음)'}${f.visible ? '' : ' (숨김)'}`);
      if (f.inside) win(f.inside, `iframe ${i + 1} 안`);
    });
  }
  win(res.page, '이 화면');
  return L.join('\n');
}

// 자동 기록 켜기·끄기(chrome.storage.local.autoRecord) + 업무 데스크 연결 상태
(() => {
  if (typeof document === 'undefined') return;
  const box = document.getElementById('chkAutoRecord');
  const state = document.getElementById('autoRecordState');
  if (!box || !chrome.storage) return;
  const show = async () => {
    const { autoRecord } = await chrome.storage.local.get('autoRecord');
    box.checked = Boolean(autoRecord);
    const link = await chrome.runtime.sendMessage({ type: 'DESK_LINK_STATE' }).catch(() => null);
    state.textContent = !link?.linked ? '업무 데스크 연결 파일이 없어요. 앱 폴더(teacher-desk\\neis-work-auto)에서 로드했는지, 데스크가 켜져 있는지 봐 주세요.'
      : box.checked ? `켜짐 — 저장 위치: 업무 데스크 data/structures (${link.base})` : '꺼짐';
  };
  box.addEventListener('change', async () => { await chrome.storage.local.set({ autoRecord: box.checked }); show(); });
  show();
})();
