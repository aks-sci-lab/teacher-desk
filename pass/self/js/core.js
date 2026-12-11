// 학기 자기 평가서(독립 웹 페이지) — 화면·인터넷 없이 시험할 수 있는 부분만 모음.
// 학생은 물리·화학·생명·지구 가운데 두 영역을 고르고, 영역마다 다섯 항목을 쓴다(선생님 12-09).
// 클라우드에는 반·번호만(이름 없음). 이름은 선생님 브라우저에 붙여 넣은 명렬로만 맞춘다.

export const AREAS = ['물리', '화학', '생명', '지구'];
// 차례(선생님 12-09 예시): 영역 고르기 → 네 칸 → 두 번째 영역 고르기 → 네 칸 → 마지막에 소감 한 번. 빈칸으로 넘어갈 수 있음.
// 칸 이름(k)은 저장 모양의 일부라 바꾸지 않는다(desk/evalcloud.rules selfOk 와 같음). 영역 i(1·2)의 항목 k → a{i}{k}, 소감 → a0
export const ITEMS = [
    { k: 2, name: '새로 알게 된 내용', hint: '이 영역에서 새로 알게 된 개념·원리, 생각이 바뀐 점' },
    { k: 3, name: '발전시킨 나의 능력', hint: '탐구·자료 해석·표현·문제 해결 등 나아진 능력과 그렇게 생각한 까닭' },
    { k: 4, name: '협업 경험', hint: '모둠 활동에서 맡은 일, 친구와 함께 해결한 과정' },
    { k: 5, name: '의미 있었던 경험', hint: '가장 기억에 남는 활동과 그 까닭' },
];
export const FEEL = { name: '한 학기 수업 소감', hint: '한 학기 동안 통합과학 수업을 들으며 느낀 점, 나에게 남은 것' };
export const FEEL_KEY = 'a0';
export const MAX_LEN = 1500;   // 한 칸 글자 수(규칙은 3000 까지 받음)
export const key = (i, k) => `a${i}${k}`;
// 단계: area(영역 고르기)·item(칸)·feel(소감). 학생 문서의 st = 마친 단계 수(0~11), 11 이면 다 냄
export const STEPS = [
    { t: 'area', i: 1 }, ...ITEMS.map((it) => ({ t: 'item', i: 1, it })),
    { t: 'area', i: 2 }, ...ITEMS.map((it) => ({ t: 'item', i: 2, it })),
    { t: 'feel' },
];
export const stepKey = (s) => (s.t === 'item' ? key(s.i, s.it.k) : s.t === 'feel' ? FEEL_KEY : `ar${s.i}`);
// 내려받기·데스크가 읽을 칸 이름(영역 한 줄에 네 칸 + 학생마다 소감)
export const COLS = [...ITEMS.map((it) => ({ k: it.k, name: it.name }))];

// 학생 주소 …/self/#f=서식&k=학생 열쇠(개인 QR, 선생님 12-09 "개인별 큐알로") → {f, k}(맞지 않으면 '')
const ID = /^[A-Za-z0-9]{16,40}$/;
export function parseHash(hash) {
    const p = new URLSearchParams(String(hash || '').replace(/^#/, ''));
    const f = (p.get('f') || '').trim();
    const k = (p.get('k') || '').trim();
    return { f: ID.test(f) ? f : '', k: ID.test(k) ? k : '' };
}
export const studentHash = (f, k) => `#f=${f}&k=${k}`;
// 명렬(키 '반|번호' → 이름) 가운데 이 서식 반에 들고 아직 자리가 없는 학생 → [{cls,no}]
export function seatsToMake(roster, classes, have) {
    const out = [];
    for (const k of Object.keys(roster)) {
        const [cls, no] = k.split('|');
        if ((classes || []).includes(cls) && !have.has(k)) out.push({ cls, no: Number(no) });
    }
    return out.sort((a, b) => clsSort(a.cls, b.cls) || a.no - b.no);
}

export function randomId(n = 20) {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    const b = new Uint8Array(n);
    globalThis.crypto.getRandomValues(b);
    return Array.from(b, (x) => abc[x % abc.length]).join('');
}

// '1-3' → '1학년 3반'
export const clsLabel = (c) => { const m = /^(\d+)-(\d+)$/.exec(c || ''); return m ? `${m[1]}학년 ${m[2]}반` : String(c || ''); };
export const clsSort = (a, b) => { const x = a.split('-').map(Number), y = b.split('-').map(Number); return (x[0] - y[0]) || (x[1] - y[1]); };

// 다음 영역 고르기: 이미 고른 첫 영역은 못 고름
export const areaChoices = (d, i) => AREAS.filter((a) => i === 1 || a !== d.ar1);

// ---- 붙여넣기 검사(선생님 12-09: 의심되면 경고하고 그 칸은 저장 안 함, 검사는 '단어(띄어쓰기) 단위') ----
// 한 번의 입력으로 띄어쓰기를 사이에 둔 단어가 두 개 넘게 한꺼번에 들어오면 붙여넣기로 본다.
// 자판으로 치는 글·한글 조합·자동 완성(한 단어 + 띄어쓰기)은 한 번에 한 단어라 걸리지 않는다.
// 붙여넣기·끌어 놓기 자체는 화면에서 먼저 막고, 그래도 들어오면 여기서 센다.
export function inserted(before, after) {
    const a = String(before || ''), b = String(after || '');
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    let j = 0;
    while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    return b.slice(i, b.length - j);
}
export const wordCount = (s) => String(s || '').split(/\s+/).filter(Boolean).length;

export function newMeter() { return { bad: 0, words: 0, ms: 0, last: 0 }; }

// 글이 바뀔 때마다 부름 → 이번 입력이 의심스러우면 true
export function meterInput(m, now, before, after, inputType = '') {
    if (m.last) m.ms += Math.min(Math.max(now - m.last, 0), 4000);   // 칸에 쓴 시간(손 놓은 시간은 4초까지만) — 선생님 참고용
    m.last = now;
    const chunk = inserted(before, after);
    const n = wordCount(chunk);
    m.words = Math.max(m.words, n);
    const bad = /^insertFrom(Paste|Drop|PasteAsQuotation|YankRing)/.test(inputType) || n >= 2;
    if (bad) m.bad += 1;
    return bad;
}

// → 의심 까닭(글) 또는 ''
export function suspicious(m) {
    return m.bad ? `여러 단어가 한꺼번에 들어왔어요(붙여넣기로 보여요).` : '';
}

// 같은 학생(반·번호·이름)이 여러 번 냈으면 마지막 것만(n = 횟수). 같은 반·번호에 다른 이름이 있으면 dup = 이름 수(선생님 화면 표시)
export function latest(subs) {
    const m = new Map();
    // 같은 반·번호·이름이 여럿이면(비밀 낱말을 잊고 다시 시작 등) 더 많이 쓴 것, 같으면 나중 것을 보여 줌
    for (const s of [...subs].sort((a, b) => (a.at || 0) - (b.at || 0))) {
        const k = `${s.cls}|${s.no}|${s.name || ''}`;
        const prev = m.get(k);
        const keep = prev && (prev.st || 0) > (s.st || 0) ? prev : s;
        m.set(k, { ...keep, n: prev ? prev.n + 1 : 1 });
    }
    const names = new Map();
    for (const s of m.values()) { const k = `${s.cls}|${s.no}`; names.set(k, (names.get(k) || 0) + (s.name ? 1 : 0)); }
    return [...m.values()].map((s) => ({ ...s, dup: names.get(`${s.cls}|${s.no}`) || 0 }))
        .sort((a, b) => clsSort(a.cls, b.cls) || a.no - b.no || String(a.name || '').localeCompare(String(b.name || '')));
}

// 공통 QR(선생님 12-09 "공통 큐알 코드로 주고 학번 이름 입력하게"): 학번 5자리 → {cls:'1-3', no:15}
export function parseHakbun(v) {
    const s = String(v || '').replace(/\D/g, '');
    if (!/^[1-3]\d{4}$/.test(s)) return null;
    const c = Number(s.slice(1, 3)), no = Number(s.slice(3));
    return c >= 1 && no >= 1 ? { cls: `${s[0]}-${c}`, no } : null;
}
export const cleanName = (v) => String(v || '').replace(/\s+/g, '').slice(0, 20);
// 학생 문서 이름 = 서식·학번·이름·비밀 낱말의 SHA-256 앞 24자(같은 넷이면 어느 기기에서든 이어 씀).
// 비밀 낱말이 없으면 친구 학번·이름만으로 남의 문서를 읽고 덮어쓸 수 있어 넣음(보안 점검 12-11). 'v2|' 는 옛 이름(셋만)과 섞이지 않게.
export const cleanSecret = (v) => String(v || '').replace(/\s+/g, '').toLowerCase().slice(0, 40);
// 비밀 낱말 검사: 6글자 이상, 서로 다른 글자 3개 이상, 학번·이름을 그대로 쓰지 않기. 문제 없으면 ''
export function secretProblem(secret, hakbun, name) {
    const s = cleanSecret(secret);
    if (s.length < 6) return '비밀 낱말은 6글자 이상으로 정해 주세요.';
    if (new Set(s).size < 3) return '같은 글자만 되풀이하지 말고 정해 주세요(예: 111111 은 안 돼요).';
    const hb = String(hakbun || '').replace(/\D/g, ''), nm = cleanName(name).toLowerCase();
    if ((hb && s.includes(hb)) || (nm && s.includes(nm))) return '학번이나 이름은 친구도 알아요. 다른 낱말로 정해 주세요.';
    if (/^(0?123456|1234567?8?9?0?|abcdef|qwerty|asdfgh|password)/.test(s)) return '너무 쉬운 낱말이에요. 나만 아는 낱말로 정해 주세요.';
    return '';
}
export async function studentId(fid, hakbun, name, secret) {
    const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(`v2|${fid}|${hakbun}|${cleanName(name)}|${cleanSecret(secret)}`));
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
}

// 명렬 붙여 넣기: 한 줄에 '학번 이름'(10315 김가온) 또는 '반 번호 이름'(1-3 15 김가온 / 1 3 15 김가온). 엑셀에서 복사한 탭도 됨
export function parseRoster(text) {
    const out = {};
    for (const raw of String(text || '').split(/\r?\n/)) {
        const t = raw.trim().split(/[\t ,]+/).filter(Boolean);
        if (t.length < 2) continue;
        let cls = '', no = 0, name = '';
        if (/^\d{5}$/.test(t[0])) { cls = `${+t[0][0]}-${+t[0].slice(1, 3)}`; no = +t[0].slice(3); name = t.slice(1).join(' '); }
        else if (/^\d+-\d+$/.test(t[0]) && /^\d+$/.test(t[1] || '')) { cls = t[0].split('-').map(Number).join('-'); no = +t[1]; name = t.slice(2).join(' '); }
        else if (/^\d+$/.test(t[0]) && /^\d+$/.test(t[1] || '') && /^\d+$/.test(t[2] || '')) { cls = `${+t[0]}-${+t[1]}`; no = +t[2]; name = t.slice(3).join(' '); }
        else continue;
        name = name.replace(/^[\d\s]+/, '').trim();
        if (cls && no && name) out[`${cls}|${no}`] = name;
    }
    return out;
}

// 내려받기 표: 학생 한 명 영역 하나가 한 줄(영역으로 걸러 보기 쉽게), 소감은 두 줄에 똑같이. 칸 이름은 데스크가 읽어 갈 수 있게 고정
export const CSV_HEAD = ['반', '번호', '이름', '영역', ...ITEMS.map((it) => it.name), FEEL.name, '다 냄', '마지막 저장', '같은 번호로 쓴 횟수', '붙여넣기 막힘'];
export function rows(list, roster = {}, areaFilter = '') {
    const out = [];
    for (const s of list) {
        for (const i of [1, 2]) {
            const ar = s[`ar${i}`];
            if (!ar || (areaFilter && ar !== areaFilter)) continue;
            out.push([s.cls, s.no, s.name || roster[`${s.cls}|${s.no}`] || '', ar, ...ITEMS.map((it) => (s.a || {})[key(i, it.k)] || ''), (s.a || {})[FEEL_KEY] || '',
                s.fin ? '예' : '쓰는 중', s.at ? fmtTime(s.at) : '', s.n || 1, s.pc || 0]);
        }
    }
    return out;
}
export function toCsv(head, body) {
    const q = (v) => { const x = String(v ?? ''); return /[",\r\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
    return '﻿' + [head, ...body].map((r) => r.map(q).join(',')).join('\r\n');
}

export function fmtTime(ms) {
    const d = new Date(ms);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// 글을 쓴 칸 수(0~9)
export const filledCount = (s) => Object.values(s.a || {}).filter((v) => String(v || '').trim()).length;
