/**
 * popup-attend.js — [출결 견주기] 칸: 우리 반 출석부와 나이스 교과교시별 출결을 나란히(읽기만). 학생 이름은 이 팝업에만 보이고 남기지 않음.
 * ⚙ '출결 읽기 진단': 교과교시별 출결 화면에 적혀 있는 출석상태 코드와 글자를 보여 줌(읽기만, 이름·사유 글 없음).
 * '화면 기록'이 켜져 있으면 content.js 가 같은 것을 업무 데스크에도 남긴다.
 */
function attendDiagText(d) {
  const L = ['## 교과교시별 출결 읽기 진단', `- 학생 줄 ${d.rowCount}`];
  L.push(d.pairs.length ? '- 화면에 적혀 있는 출석상태(넣는 코드 → 보이는 글자):' : '- 출석상태가 적힌 학생이 없어요. 결석·지각이 있던 날을 [조회]한 뒤 다시 눌러 주세요.');
  d.pairs.forEach((p) => L.push(`  - '${p.code || '빈칸'}' → ${p.text || '(글자 없음)'} · 안쪽 코드 '${p.atteScCd}' · ${p.rows}줄`));
  d.legends.texts.forEach((t) => L.push(`- 화면 안내 글: ${t}`));
  d.legends.lists.forEach((l) => L.push(`- 코드 목록 ${l.id}: ${JSON.stringify(l.rows)}`));
  L.push(`- 마감 표시: ${JSON.stringify(d.closed)} · 비고 있는 줄 ${d.remarkRows}`);
  L.push(`- 일출결사유 있는 줄 ${d.dayReasonRows}, 그중 출석상태도 있는 줄 ${d.dayReasonWithCode}`);
  L.push(`- 없는 열: ${d.missingCols === null ? '열 이름을 못 읽음' : d.missingCols.join(', ') || '없음'} · 표 함수: ${d.dsFunctions.join(', ')} · 저장 요청: ${JSON.stringify(d.saveSends)}`);
  return L.join('\n');
}

(() => {
  if (typeof document === 'undefined') return;
  const el = (id) => document.getElementById(id);
  if (!el('attDiag')) return;
  el('attDiag').addEventListener('click', async () => {
    const res = await sendToActiveTab('ATTEND_DIAGNOSE');
    el('attDiagOut').hidden = false;
    el('attDiagOut').value = res?.ok ? attendDiagText(res) : (res?.error || '진단하지 못했어요.');
    el('attDiagCopy').disabled = !res?.ok;
  });
  el('attDiagCopy').addEventListener('click', () => navigator.clipboard.writeText(el('attDiagOut').value).then(() => { el('attDiagCopy').textContent = '복사했어요'; }));
})();

// 출석부 ↔ 나이스 견주기: 단추 하나. 나이스 화면은 읽기만 하고 아무것도 바꾸지 않음
(() => {
  if (typeof document === 'undefined') return;
  const el = (id) => document.getElementById(id);
  if (!el('attCompare')) return;
  const C = window.NeisAttendCore;
  const GROUPS = [
    { key: 'empty', title: '출석부에는 있는데 나이스는 비어 있음', tone: 'warn', text: (x) => x.check ? `${x.app} · ${x.check}` : x.app },
    { key: 'lost', title: '나이스 이 수업 명단에서 찾지 못함', tone: 'err', text: (x) => x.app },
    { key: 'only', title: '나이스에만 적혀 있음', tone: 'warn', text: (x) => `나이스 ${x.screen}` },
    { key: 'written', title: '둘 다 적혀 있음 — 같은 뜻인지 봐 주세요', tone: '', text: (x) => `출석부 ${x.app}${x.check ? ` · ${x.check}` : ''} / 나이스 ${x.screen}` }
  ];
  const node = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls; n.textContent = text; return n; };

  function render(desk, scr, date, period) {
    const r = C.compare(desk, scr.rows);
    const day = '일월화수목금토'[new Date(`${date}T00:00:00`).getDay()];
    const open = scr.periods.filter((p) => /미마감/.test(p.closed.replace(/\s/g, ''))).map((p) => `${p.pir}교시`);
    el('attScreen').textContent = `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일(${day}) ${period}교시 · ${desk.grade}학년 ${desk.cls}반 ${r.ours}명`
      + (desk.lessons.length ? ` · 앱 시간표 ${desk.lessons.join('·')}` : '');
    const box = el('attGroups');
    box.replaceChildren();
    for (const g of GROUPS) {
      if (!r[g.key].length) continue;
      const wrap = node('div', `stk-group ${g.tone}`, '');
      const ul = document.createElement('ul');
      for (const x of r[g.key]) {
        const li = document.createElement('li');
        li.append(node('b', '', `${x.no === null ? '' : `${x.no}번 `}${x.name}`), ' ', node('span', 'stk-muted', g.text(x)));
        li.title = li.textContent;
        ul.append(li);
      }
      wrap.append(node('div', 'stk-gtitle', `${g.title} ${r[g.key].length}명`), ul);
      box.append(wrap);
    }
    if (!r.ours) box.append(node('p', 'hint', `이 수업에는 우리 반(${desk.grade}학년 ${desk.cls}반) 학생이 없어요. 다른 반은 아직 견줄 수 없어요.`));
    else if (!box.childElementCount) box.append(node('p', 'hint', '출석부에도 나이스에도 이 교시에 적힌 출결이 없어요.'));
    const notes = [];
    if (!desk.school_day) notes.push('앱에는 수업이 없는 날로 되어 있어요.');
    if (r.common) notes.push(`절반 넘는 학생이 '${r.common}'이라 출석 표시로 보고 빈칸처럼 셌어요.`);
    if (open.length) notes.push(`아직 마감 안 한 교시: ${open.join(', ')}`);
    el('attNote').textContent = notes.join(' ');
    el('attResult').hidden = false;
    setLog('견줘 봤어요. 나이스 화면은 바뀌지 않았어요.', 'ok');
  }

  async function compare() {
    el('attResult').hidden = true;
    const scr = await sendToActiveTab('ATTEND_ROWS');
    if (!scr?.ok) { setLog(scr?.error || '나이스 화면을 읽지 못했어요.', 'err'); return; }
    const date = C.isoDate(scr.date);
    const period = C.num(scr.period);
    if (!date || !period) { setLog('나이스에서 날짜와 교시를 읽지 못했어요. 하루와 교시 하나를 골라 [조회]해 주세요.', 'err'); return; }
    const desk = await chrome.runtime.sendMessage({ type: 'DESK_ATTEND_GET', date, period });
    if (!desk?.ok) { setLog(desk?.error || '업무 데스크에서 읽지 못했어요.', 'err'); return; }
    render(desk, scr, date, period);
  }
  el('attCompare').addEventListener('click', async () => {
    el('attCompare').disabled = true;
    try { await compare(); } catch (_) { setLog('견주지 못했어요. 나이스 탭을 새로고침(F5)하고 다시 해 주세요.', 'err'); } finally { el('attCompare').disabled = false; }
  });
})();
