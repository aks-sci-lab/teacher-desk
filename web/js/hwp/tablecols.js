// 표의 '열'이 무엇인지 알려 주고, 넣을 글이 엉뚱한 열에 들어가는지 살피기 (2026-12-24 2차 점검 B1·B2). DOM 없음 — tests/hwp_tablecols.test.mjs
// 까닭: [할 일 | 담당 | 기한] 표의 첫 칸에 '1.' 만 적혀 있으면 AI 가 그 칸을 이름 칸으로 보고 할 일을 '담당' 칸부터 넣어 한 칸씩 밀림(10번 가운데 6번).
const flat = t => String(t || '').replace(/\s+/g, ' ').trim();
const NUM = /^(?:[([]?\d{1,2}[.)\]]?|[①-⑳]|[가-하][.)])$/;
const LABEL = /^[^:：\n]{1,20}[:：]$/;
const NUM_HEAD = /번호|순번|연번|^순$|^no\.?$/i;
const DATE_HEAD = /기한|날짜|일시|일자|시기|기간|마감|일정/;
const WHO_HEAD = /담당|성명|이름|^교사|작성자|참석자|위원/;
const DATE = String.raw`(?:\d{2,4}\s*[.년/-]\s*)?\d{1,2}\s*[./월-]\s*\d{1,2}\s*[.일]?\s*(?:\([월화수목금토일]\))?`;
const ONLY_DATE = new RegExp(`^${DATE}(?:\\s*[~∼-]\\s*${DATE})?(?:\\s*까지)?$`);
const NOT_DATE = /^[^\d]+$/;
const DATE_WORD = /확인 필요|수시|매주|매월|매일|상시|미정|없음|즉시|당일|까지|이내|학기|주$|주간|초$|중순|말$|방학|연중|^[-–—]$|이후|이전|〃/;
const TASK_END = /(?:요청|접수|작성|제출|구입|확정|정리|입력|안내|점검|준비|실시|배부|공유|보고|등록|신청|수정|완료|마감)$/;

export const isNumber = t => NUM.test(flat(t));

// 표 머리 줄 [열마다 이름] — 첫 줄이 칸마다 짧은 이름으로 꽉 차고, 아래에 빈칸이나 번호 칸이 있는 표만. 아니면 null
export function heads(t) {
    if (!t || t.cols < 2 || t.rows < 2) return null;
    const top = t.cells.filter(k => k.row === 0);
    if (top.length < 2 || !top.every(k => { const s = flat(k.text); return k.rowSpan === 1 && s && s.length <= 15 && !LABEL.test(s) && !isNumber(s) && !/\d{3}/.test(s); })) return null;
    const under = t.cells.filter(k => k.row > 0);
    const first = under.filter(k => k.col === 0);
    const numbered = first.length > 0 && first.some(k => isNumber(k.text));
    if (!numbered && (t.cols < 3 || !under.every(k => k.col === 0 || !flat(k.text) || k.colSpan > 1))) return null;   // '성명 | 값 | 소속 | 값' 같은 양식은 아님
    const out = [];
    for (const k of top) for (let c = k.col; c < k.col + k.colSpan; c++) out[c] = flat(k.text);
    return out;
}

// 지도에 보일 글: 빈칸이면 그 열 이름, 번호만 든 칸이면 '이 칸에 그 열 값을'
export function cellHint(names, k) {
    const name = names?.[k.col];
    if (!name || k.row === 0) return '';
    if (!flat(k.text)) return `(빈칸: ${name})`;
    return isNumber(k.text) && !NUM_HEAD.test(name) ? `${flat(k.text)} (번호만 있음: '${name}' 값을 이 칸에 '${flat(k.text)} …'로)` : '';
}

// 그 열에 안 맞는 글이면 까닭, 맞으면 ''
export function misfit(names, col, text) {
    const name = names?.[col], s = flat(text).replace(/^(?:\d{1,2}[.)]|[①-⑳])\s+(?=\D)/, '');
    if (!name || !s) return '';
    if (DATE_HEAD.test(name)) return NOT_DATE.test(s) && !DATE_WORD.test(s) ? `'${name}' 칸에 날짜가 아닌 글` : '';
    if (WHO_HEAD.test(name)) return ONLY_DATE.test(s) ? `'${name}' 칸에 날짜` : TASK_END.test(s) ? `'${name}' 칸에 할 일` : '';
    return ONLY_DATE.test(s) && names.some(n => DATE_HEAD.test(n)) ? `'${name}' 칸에 날짜` : '';
}

const keeps = (old, now) => flat(now).replace(/\s/g, '').includes(flat(old).replace(/[\s:：]/g, ''));

// 이름 칸을 통째로 덮어쓰는지: '작성자:' 를 날짜로, 표 머리 칸을 다른 글로
export function overLabel(names, x) {
    const old = flat(x.cell.text), now = flat(x.text);
    const said = x.said || x.kind;   // AI 가 붙인 종류 (화면의 kind 는 글이 있으면 '고칠 글'로 바뀌어 있음)
    if (!old || !now || keeps(old, now) || said === 'remove' || said === 'edit') return '';
    if (LABEL.test(old)) return `'${old}' 이름이 없어짐`;
    if (names && x.cell.row === 0) return `표 머리 칸 '${old}' 을 덮어씀`;
    return said === 'blank' && old.length <= 12 && !isNumber(old) && !/[\d_○◯〇()（）.]|확인|예시/.test(old) ? `글이 있는 칸 '${old}' 을 덮어씀` : '';
}

// AI 가 스스로 '배치가 맞지 않는다'고 적었는지
export const doubtNote = note => /사용하지 (?:마|않)|배치[^.\n]{0,25}(?:맞지 않|문제|어긋)|(?:칸|id|번호)[^.\n]{0,20}(?:맞지 않|어긋|밀려|밀렸)|일부만 정확/i.test(String(note || ''));

// 카드 줄(rows)과 새 줄에 쓰기(ops write)를 살펴 꺼 둠: 한 칸이라도 열에 안 맞으면 그 줄을 모두 (밀린 줄은 옆 칸도 밀려 있음)
export function checkColumns(dm, rows, ops, note = '') {
    const names = new Map(dm.tables.map(t => [t.name, heads(t)])), bad = new Map(), gone = new Map();
    const mark = (k, why) => { if (why && !bad.has(k)) bad.set(k, why); };
    for (const x of rows) {
        const h = names.get(x.cell.table);
        const label = overLabel(h, x);
        if (label) gone.set(x, label);
        if (x.cell.table && x.cell.row > 0) mark(`${x.cell.table}|${x.cell.row}`, misfit(h, x.cell.col, x.text) || (label && h ? label : ''));
    }
    const writes = ops.filter(o => o.op === 'write' && o.on !== false);
    for (const o of writes) mark(`${o.table}|w${o.row}`, misfit(names.get(o.table), o.col - 1, o.text));
    const all = doubtNote(note) ? 'AI 가 칸 자리가 맞지 않을 수 있다고 적음' : '';
    for (const x of rows) {
        const why = gone.get(x) || (x.cell.table && bad.get(`${x.cell.table}|${x.cell.row}`)) || (x.cell.table ? all : '');
        if (why) { x.on = false; x.why = why; }
    }
    for (const o of writes) {
        const why = bad.get(`${o.table}|w${o.row}`) || all;
        if (why) { o.on = false; o.why = `칸이 밀린 것 같아 꺼 뒀어요 (${why}). 맞으면 켜세요.`; }
    }
    return rows.filter(x => x.why).length + writes.filter(o => o.on === false).length;
}
