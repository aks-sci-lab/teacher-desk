/**
 * popup-attend.js — ⚙ '출결 읽기 진단': 교과교시별 출결 화면에 적혀 있는 출석상태 코드와 글자를 보여 줌(읽기만, 이름·사유 글 없음).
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
