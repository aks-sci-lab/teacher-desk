/**
 * seteuk-core.js — 세특(과목별 세부능력 및 특기사항) 넣기의 화면과 상관없는 계산만 모은 곳.
 * 팝업(popup-seteuk.js)·나이스 페이지(page-seteuk.js)·시험(tests/neis-seteuk.test.cjs)이 같이 쓴다.
 * 바깥으로 보내는 코드 없음.
 */
(function (root) {
  'use strict';

  // 나이스 글자 수 세기(추정): 한글 3, 영문·숫자·공백 1, 줄바꿈 2. 실제 규칙은 [읽기 진단]에서 화면 숫자와 견줘 확인한다.
  function neisBytes(text) {
    const s = String(text ?? '').replace(/\r\n/g, '\n');
    let n = 0;
    for (const ch of s) {
      if (ch === '\n') { n += 2; continue; }
      const c = ch.codePointAt(0);
      if (c <= 0x7f) n += 1;
      else if (c <= 0x7ff) n += 2;
      else if (c <= 0xffff) n += 3;
      else n += 4;
    }
    return n;
  }

  // 견줘 보기용 다른 셈법(진단에서만 씀)
  function bytesUtf8Plain(text) {
    return neisBytes(text) - (String(text ?? '').replace(/\r\n/g, '\n').match(/\n/g) || []).length;
  }
  function bytesTwoPerHangul(text) {
    let n = 0;
    for (const ch of String(text ?? '').replace(/\r\n/g, '\n')) n += ch.codePointAt(0) <= 0x7f ? 1 : 2;
    return n;
  }

  // "3/12", "03-12", "2학년 3반 12번", "3반 12" → { ban: 3, num: 12 } (숫자 묶음 끝 두 개)
  function parseClassNo(raw) {
    const nums = String(raw ?? '').match(/\d+/g);
    if (!nums || nums.length < 2) return null;
    const ban = parseInt(nums[nums.length - 2], 10);
    const num = parseInt(nums[nums.length - 1], 10);
    if (!Number.isFinite(ban) || !Number.isFinite(num)) return null;
    return { ban, num, key: `${ban}-${num}` };
  }

  function normName(raw) {
    return String(raw ?? '').replace(/\s+/g, '').trim();
  }

  // 엑셀에서 복사한 표(탭으로 나뉨, 칸 안 줄바꿈은 "…" 로 싸임)를 줄·칸으로
  function parseTsv(text) {
    const s = String(text ?? '').replace(/\r\n?/g, '\n');
    const rows = [];
    let row = [];
    let cell = '';
    let i = 0;
    let quoted = false;
    let atCellStart = true;
    while (i < s.length) {
      const ch = s[i];
      if (quoted) {
        if (ch === '"') {
          if (s[i + 1] === '"') { cell += '"'; i += 2; continue; }
          quoted = false; i++; continue;
        }
        cell += ch; i++; continue;
      }
      if (ch === '"' && atCellStart) { quoted = true; atCellStart = false; i++; continue; }
      if (ch === '\t') { row.push(cell); cell = ''; atCellStart = true; i++; continue; }
      if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; atCellStart = true; i++; continue; }
      cell += ch; atCellStart = false; i++;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((c) => c.trim() !== ''));
  }

  /**
   * 붙여 넣은 표 → [{ line, classNo, name, text }]
   * 받는 모양: [반/번호, 성명, 글] 세 칸 또는 [반, 번호, 성명, 글] 네 칸(앞에 학년이 더 있어도 됨). 머리 줄은 건너뜀.
   */
  function parseSeteukTable(text) {
    const rows = parseTsv(text);
    const out = [];
    const problems = [];
    rows.forEach((cells, idx) => {
      const line = idx + 1;
      const c = cells.map((v) => String(v ?? '').trim());
      if (idx === 0 && c.some((v) => /^(성명|이름|학생|반\/번호|번호|세부능력)/.test(v))) return;
      if (c.length < 3) { problems.push({ line, reason: '칸이 셋보다 적어요(반/번호·이름·글)' }); return; }
      const text = String(cells[cells.length - 1] ?? '').replace(/\r\n?/g, '\n').trim();
      const name = c[c.length - 2];
      const classNo = c.slice(0, c.length - 2).join('/');
      if (!parseClassNo(classNo)) { problems.push({ line, reason: `반/번호를 읽지 못했어요: ${classNo || '(빈칸)'}` }); return; }
      if (!normName(name)) { problems.push({ line, reason: '이름 칸이 비었어요' }); return; }
      out.push({ line, classNo, name, text });
    });
    return { rows: out, problems };
  }

  /**
   * 화면 줄([{ r, classNo, name, current, enable }])과 넣을 줄을 맞춰 본다. 화면은 바꾸지 않는다.
   * 결과 status: ok(넣음) · same(이미 같은 글) · exists(다른 글이 있음, 덮어쓰기 물음) · tooLong · empty
   *              · nomatch · namediff · numdiff · dup(같은 학생이 두 번) · ambiguous · locked
   */
  function planSeteuk(gridRows, inputs, { byteLimit = 1500 } = {}) {
    const byNum = new Map();
    const byName = new Map();
    for (const g of gridRows) {
      const p = parseClassNo(g.classNo);
      if (p) { if (!byNum.has(p.key)) byNum.set(p.key, []); byNum.get(p.key).push(g); }
      const nm = normName(g.name);
      if (nm) { if (!byName.has(nm)) byName.set(nm, []); byName.get(nm).push(g); }
    }
    const taken = new Set();
    return inputs.map((inp, idx) => {
      const base = { idx, line: inp.line ?? idx + 1, classNo: inp.classNo, name: inp.name, bytes: neisBytes(inp.text) };
      const p = parseClassNo(inp.classNo);
      const nm = normName(inp.name);
      const numRows = p ? byNum.get(p.key) || [] : [];
      const nameRows = byName.get(nm) || [];
      const both = numRows.filter((g) => normName(g.name) === nm);
      if (both.length > 1) return { ...base, status: 'ambiguous' };
      if (both.length === 0) {
        if (numRows.length) return { ...base, status: 'namediff', screenName: numRows[0].name };
        if (nameRows.length) return { ...base, status: 'numdiff', screenClassNo: nameRows[0].classNo };
        return { ...base, status: 'nomatch' };
      }
      const g = both[0];
      const withRow = { ...base, r: g.r, existingBytes: neisBytes(g.current), change: g.change || '', mvin: Boolean(g.mvin) };
      if (taken.has(g.r)) return { ...withRow, status: 'dup' };
      taken.add(g.r);
      if (g.enable === false) return { ...withRow, status: 'locked' };
      const text = String(inp.text ?? '').trim();
      if (!text) return { ...withRow, status: 'empty' };
      if (base.bytes > byteLimit) return { ...withRow, status: 'tooLong' };
      if (BAD_CHAR_RE.test(text)) return { ...withRow, status: 'badChar' };
      const cur = String(g.current ?? '').replace(/\r\n/g, '\n').trim();
      if (cur === text.replace(/\r\n/g, '\n')) return { ...withRow, status: 'same' };
      if (cur) return { ...withRow, status: 'exists', existingPreview: cur.slice(0, 60) };
      return { ...withRow, status: 'ok' };
    });
  }

  // 탭·제어 문자·이모지 등(나이스가 받지 않거나 글자 수가 달라질 수 있음) — 넣기 전에 알림
  const BAD_CHAR_RE = /[\t\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]|[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/u;

  const STATUS_TEXT = {
    ok: '넣을 수 있음',
    same: '이미 같은 글',
    exists: '이미 다른 글이 있음',
    tooLong: '너무 김',
    empty: '넣을 글이 비었음',
    nomatch: '화면에 없는 학생',
    namediff: '반/번호는 맞는데 이름이 다름',
    numdiff: '이름은 있는데 반/번호가 다름',
    dup: '같은 학생이 두 번',
    ambiguous: '같은 반/번호·이름이 둘 이상',
    locked: '나이스에서 입력이 막힌 줄',
    badChar: '탭·이모지 같은 글자가 있음'
  };

  // 화면 줄 목록이 바뀌었는지 알아보는 짧은 표(학생 순서·과목). 확인한 뒤 화면이 바뀌면 넣지 않는다.
  function fingerprint(gridRows, subject) {
    let h = 2166136261;
    const s = `${subject || ''}|${gridRows.map((g) => `${g.r}:${g.classNo}:${normName(g.name)}`).join(',')}`;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(16);
  }

  const api = { neisBytes, bytesUtf8Plain, bytesTwoPerHangul, parseClassNo, normName, parseTsv, parseSeteukTable, planSeteuk, fingerprint, STATUS_TEXT };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NeisSeteukCore = api;
})(typeof self !== 'undefined' ? self : this);
