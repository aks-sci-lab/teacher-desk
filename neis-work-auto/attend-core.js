/**
 * attend-core.js — 앱 출석부와 나이스 '교과교시별 출결' 줄 견주기(셈만, 화면·통신 없음).
 * 출석상태 코드의 뜻을 아직 모르므로 '같음/다름'은 말하지 않는다. 적혀 있는지·비어 있는지와 화면 글자를 그대로 보여 줄 뿐.
 */
(function (root) {
  'use strict';
  const num = (v) => { const m = /^\s*(\d{1,2})\s*(?:반|번|학년|교시)?\s*$/.exec(String(v ?? '')); return m ? Number(m[1]) : null; };
  const nameKey = (v) => String(v ?? '').normalize('NFC').replace(/\s+/g, '');

  // '20261228'·'2026-12-28' → '2026-12-28'
  function isoDate(v) {
    const m = /^(\d{4})[-.]?(\d{2})[-.]?(\d{2})$/.exec(String(v ?? '').trim());
    return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
  }
  const shown = (r) => (r.text && r.code && r.text !== r.code ? `${r.text}(${r.code})` : r.text || r.code);

  // 절반 넘는 학생에게 똑같이 적힌 값: '출석' 표시일 수 있어 따로 셈(뜻은 단정하지 않음)
  function commonValue(rows) {
    const n = {};
    for (const r of rows) if (r.code || r.text) n[shown(r)] = (n[shown(r)] || 0) + 1;
    const top = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
    return rows.length >= 5 && top && top[1] > rows.length / 2 ? top[0] : '';
  }

  /**
   * desk: GET /capture/attend 답 { grade, cls, rows: [{ no, name, kind, type, state, why }] }
   * → { ours, common, empty, written, only, lost } — empty 출석부에만 있음, written 둘 다 있음, only 나이스에만, lost 화면에서 못 찾음
   */
  function compare(desk, screen) {
    const mine = screen.filter((r) => num(r.grade) === desk.grade && num(r.cls) === desk.cls);
    const common = commonValue(screen);
    const out = { ours: mine.length, common, empty: [], written: [], only: [], lost: [] };
    const used = new Set();
    for (const d of desk.rows) {
      const same = mine.filter((r) => nameKey(r.name) === nameKey(d.name) && (d.no === null || num(r.no) === d.no));
      const item = { no: d.no, name: d.name, app: d.type ? `${d.kind}(${d.type})` : d.kind, check: d.state === 'check' ? d.why : '' };
      if (same.length !== 1) { out.lost.push(item); continue; }
      const v = shown(same[0]);
      used.add(same[0]);
      if (!v || v === common) out.empty.push(item);
      else out.written.push({ ...item, screen: v });
    }
    for (const r of mine) {
      const v = shown(r);
      if (v && v !== common && !used.has(r)) out.only.push({ no: num(r.no), name: r.name, screen: v });
    }
    return out;
  }

  root.NeisAttendCore = { compare, isoDate, num };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.NeisAttendCore;
})(typeof self !== 'undefined' ? self : this);
