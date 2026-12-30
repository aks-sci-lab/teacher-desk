// 📊 엑셀 편집기 — 엑셀처럼 움직이는 데 쓰는 계산(화면 없음, node 시험 가능)
// 수식 주소 옮기기·채우기 핸들 연속 값·Ctrl+방향키 자료 끝 찾기·오늘 날짜
import { colLetter } from './xlsxcalc.js';

function colIndex(letters) {
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
}

// 수식 안의 칸 주소(A1, $B$2, 시트!C3)를 dr 줄·dc 열만큼 옮김. $ 붙은 쪽은 그대로, 따옴표 안 글은 건드리지 않음.
// 시트 밖으로 나가면 엑셀처럼 #REF!
export function shiftFormula(f, dr, dc) {
    const s = String(f ?? '');
    if (!s.startsWith('=') || (!dr && !dc)) return s;
    const parts = s.split(/("(?:[^"]|"")*")/);
    const rx = /(?<![A-Za-z0-9_.])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![A-Za-z0-9_(])/g;
    return parts.map((p, i) => (i % 2 ? p : p.replace(rx, (m, d1, col, d2, row) => {
        const c = d1 ? colIndex(col) : colIndex(col) + dc;
        const r = d2 ? Number(row) - 1 : Number(row) - 1 + dr;
        if (c < 0 || r < 0 || c > 16383) return '#REF!';
        return `${d1}${colLetter(c)}${d2}${r + 1}`;
    }))).join('');
}

const WEEK_LISTS = [
    ['월', '화', '수', '목', '금', '토', '일'],
    ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일'],
    ['일', '월', '화', '수', '목', '금', '토'],
];
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})( \d{1,2}:\d{2}\S*)?$/;
const NUM_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;   // 001 같은 앞자리 0 은 글(번호)로 봄
const TAIL_NUM_RE = /^(.*?)(\d+)(\D*)$/;

function addDays(text, n) {
    const m = DATE_RE.exec(text);
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
    return d.toISOString().slice(0, 10) + (m[4] || '');   // 시각은 그대로
}

function roundNum(n) { return String(Math.round(n * 1e10) / 1e10); }

// 채우기 핸들: 원본 줄(seed, 끄는 방향 순서) 다음 n 개 값. step 은 수식 주소를 옮길 한 칸의 [줄, 열].
// 엑셀처럼: 숫자 둘 이상이면 같은 간격으로 늘림, 숫자 하나는 그대로 복사, '1반'처럼 끝 숫자 있는 글은 1씩,
// 날짜는 하루씩(둘 이상이면 그 간격), 요일은 돌아가며, 수식은 주소를 옮기고, 그 밖 글은 되풀이.
export function fillSeries(seed, n, step = [1, 0]) {
    const k = seed.length;
    const out = [];
    if (!k) return out;
    const allNum = seed.every(v => NUM_RE.test(String(v).trim()));
    if (allNum && k >= 2) {
        const nums = seed.map(Number), d = (nums[k - 1] - nums[0]) / (k - 1);
        for (let i = 1; i <= n; i++) out.push(roundNum(nums[k - 1] + d * i));
        return out;
    }
    const allDate = seed.every(v => DATE_RE.test(String(v)));
    if (allDate) {
        const d = k >= 2 ? Math.round((Date.parse(seed[k - 1].slice(0, 10)) - Date.parse(seed[0].slice(0, 10))) / 86400000 / (k - 1)) : 1;
        for (let i = 1; i <= n; i++) out.push(addDays(seed[k - 1], d * i));
        return out;
    }
    for (const list of WEEK_LISTS) {
        const idx = seed.map(v => list.indexOf(String(v).trim()));
        if (idx.every(x => x >= 0) && (k === 1 || idx.every((x, i) => !i || x === (idx[i - 1] + 1) % list.length))) {
            for (let i = 1; i <= n; i++) out.push(list[(idx[k - 1] + i) % list.length]);
            return out;
        }
    }
    // 같은 머리·꼬리 글에 끝 숫자만 다른 것('1반','2반' / '3-1')은 숫자만 늘림
    const tails = seed.map(v => TAIL_NUM_RE.exec(String(v)));
    if (!allNum && tails.every(t => t && t[1] === tails[0][1] && t[3] === tails[0][3]) && !seed.some(v => String(v).startsWith('='))) {
        const nums = tails.map(t => Number(t[2])), d = k >= 2 ? (nums[k - 1] - nums[0]) / (k - 1) : 1;
        const width = tails[k - 1][2].length;
        for (let i = 1; i <= n; i++) {
            const v = Math.max(0, Math.round(nums[k - 1] + d * i));
            out.push(tails[0][1] + String(v).padStart(tails[k - 1][2].startsWith('0') ? width : 0, '0') + tails[0][3]);
        }
        return out;
    }
    for (let i = 1; i <= n; i++) {
        const from = (i - 1) % k, src = String(seed[from]);
        const dist = (k - 1 + i) - from;   // 원본 칸에서 몇 칸 떨어졌는지
        out.push(src.startsWith('=') ? shiftFormula(src, step[0] * dist, step[1] * dist) : src);
    }
    return out;
}

// Ctrl+방향키: 지금 칸에서 (dr, dc) 쪽으로 자료 끝 칸 찾기 (엑셀과 같은 규칙)
export function dataEdge(rows, r, c, dr, dc) {
    const nr = rows.length, nc = rows[0]?.length || 0;
    const has = (y, x) => String(rows[y]?.[x] ?? '') !== '';
    const inside = (y, x) => y >= 0 && x >= 0 && y < nr && x < nc;
    let y = r + dr, x = c + dc;
    if (!inside(y, x)) return { r, c };
    if (has(r, c) && has(y, x)) {
        while (inside(y + dr, x + dc) && has(y + dr, x + dc)) { y += dr; x += dc; }
        return { r: y, c: x };
    }
    while (inside(y, x) && !has(y, x)) { y += dr; x += dc; }
    if (!inside(y, x)) return { r: y - dr, c: x - dc };
    return { r: y, c: x };
}

// 마지막으로 쓴 칸 (Ctrl+End)
export function lastUsed(rows) {
    let lr = 0, lc = 0;
    rows.forEach((row, r) => row.forEach((v, c) => { if (v !== '' && v != null) { if (r > lr) lr = r; if (c > lc) lc = c; } }));
    return { r: lr, c: lc };
}

export function todayText(d = new Date()) {
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function nowTimeText(d = new Date()) {
    const p = n => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

// 한글·워드·웹에서 복사한 표(HTML) → 2차원 글 배열. 병합 칸은 왼쪽 위에만 글, 나머지는 빈칸.
// cellText: 칸 안의 글을 읽는 법(수업 진도표는 칸 안 문단을 나눠 읽음, tablepaste.js)
export function htmlTableToRows(doc, table = doc.querySelector('table'), cellText = td => (td.innerText ?? td.textContent ?? '').replace(/ /g, ' ').replace(/\s*\n\s*/g, ' ').trim()) {
    if (!table) return null;
    const grid = [];
    [...table.rows].forEach((tr, r) => {
        grid[r] = grid[r] || [];
        let c = 0;
        for (const td of tr.cells) {
            while (grid[r][c] !== undefined) c++;
            const text = cellText(td);
            const rs = Math.max(1, td.rowSpan || 1), cs = Math.max(1, td.colSpan || 1);
            for (let y = 0; y < rs; y++) {
                grid[r + y] = grid[r + y] || [];
                for (let x = 0; x < cs; x++) grid[r + y][c + x] = (y || x) ? '' : text;
            }
            c += cs;
        }
    });
    const width = Math.max(0, ...grid.map(row => row.length));
    return grid.map(row => Array.from({ length: width }, (_, i) => row[i] ?? ''));
}

// 엑셀·구글 시트가 복사한 글(TSV) → 2차원 배열. 큰따옴표로 묶인 칸 안의 줄 바꿈·탭은 칸 안 글로 둠.
export function parseTsv(text) {
    const t = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
    const rows = [[]];
    let cell = '', i = 0, atStart = true;
    while (i < t.length) {
        const ch = t[i];
        if (atStart && ch === '"') {
            let j = i + 1, buf = '';
            while (j < t.length) {
                if (t[j] === '"' && t[j + 1] === '"') { buf += '"'; j += 2; }
                else if (t[j] === '"') break;
                else buf += t[j++];
            }
            // 닫는 따옴표 바로 뒤가 칸 끝일 때만 묶음으로 봄 (아니면 그냥 글)
            if (j < t.length && (j + 1 === t.length || t[j + 1] === '\t' || t[j + 1] === '\n')) { cell = buf; i = j + 1; atStart = false; continue; }
        }
        atStart = false;
        if (ch === '\t') { rows[rows.length - 1].push(cell); cell = ''; atStart = true; }
        else if (ch === '\n') { rows[rows.length - 1].push(cell); rows.push([]); cell = ''; atStart = true; }
        else cell += ch;
        i++;
    }
    rows[rows.length - 1].push(cell);
    return rows;
}
