// 한글 문서에 들어가는 글에서 '눈에 안 보이는 글자' 거르기 (2026-12-24 점검: 붙여 넣은 뒤 저장한 hwp 가 한컴에서 안 열림).
// 까닭: hwp 파일은 글 안의 0~31번 글자를 '표·그림 자리표'로 읽어 뒤 글 7자를 함께 먹음. 워드·엑셀·웹에서 복사한 글의 부드러운 줄바꿈(U+000B)이
// 그 번호라, 엔진이 글자 그대로 저장하면 그 뒤 글이 사라지고 표 칸이면 파일이 깨짐. 화면에서는 멀쩡해 보임.
// - cleanText: 글이 들어오는 곳에서 (줄바꿈 뜻이면 \n, 나머지는 지움)
// - guardText: 엔진 문서의 글 넣는 함수를 모두 감쌈 → 어느 길로 와도 엔진에는 안전한 글만 (글자 수는 그대로 두어 커서 자리가 안 밀림)
// DOM 없음 — tests/hwp_cleantext.test.mjs
/* eslint-disable no-control-regex */
const SOFT = /[\u000b\u000c\u0085\u2028\u2029]/g;
const BAD = /[\u0000-\u0008\u000e-\u001f\u007f-\u0084\u0086-\u009f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const ANY = new RegExp(`${SOFT.source}|\\r|${BAD.source}`);
const IN_JSON = /\\[bfr]|\\u(?:00[01][0-9a-f]|00[7-9][0-9a-f]|202[89]|d[89a-f][0-9a-f]{2}|fff[ef])/i;

export function cleanText(text) {
    const s = String(text ?? '');
    return ANY.test(s) ? s.replace(/\r\n?/g, '\n').replace(SOFT, '\n').replace(BAD, '') : s;
}

// AI 답(마크다운): 표 줄 안의 부드러운 줄바꿈은 칸이 안 쪼개지게 띄어쓰기로
export const cleanMd = md => cleanText(String(md ?? '').replace(/^[ \t]*\|.*$/gm, l => l.replace(SOFT, ' ')));

// 글자 수를 그대로 두는 거르기 (부르는 쪽이 text.length 로 커서를 옮기므로)
const same = s => (ANY.test(s) ? s.replace(/\r/g, '\n').replace(SOFT, '\n').replace(BAD, ' ') : s);

const badCode = n => (n < 32 && n !== 9 && n !== 10) || (n >= 127 && n < 160) || n === 0x2028 || n === 0x2029 || n >= 0xfffe && n <= 0xffff || (n >= 0xd800 && n < 0xe000);
export function cleanHtml(html) {
    const s = String(html ?? '');
    const fix = c => (c === 11 || c === 0x85 || c === 0x2028 || c === 0x2029 ? '<br>' : c === 12 || c === 13 ? ' ' : '');
    return s.replace(/&#(?:x([0-9a-f]{1,6})|(\d{1,7}));/gi, (all, h, d) => { const n = h ? parseInt(h, 16) : +d; return badCode(n) ? fix(n) : all; })
        .replace(/[\u000b\u0085\u2028\u2029]/g, '<br>').replace(/[\u000c\r]/g, ' ').replace(BAD, '');
}

const deep = v => (typeof v === 'string' ? same(v) : Array.isArray(v) ? v.map(deep) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v);
function arg(v) {
    if (typeof v !== 'string') return v;
    if (/^\s*[{[]/.test(v) && IN_JSON.test(v)) { try { return JSON.stringify(deep(JSON.parse(v))); } catch { /* JSON 이 아니면 글로 */ } }
    return same(v);
}

const WRITES = /^(insert|replace|set|paste|update|rename|add)[A-Z]/;
export function guardText(Doc) {
    const proto = Doc?.prototype;
    if (!proto || proto.textGuarded) return Doc;
    for (const name of Object.getOwnPropertyNames(proto)) {
        if (!WRITES.test(name) || typeof Object.getOwnPropertyDescriptor(proto, name).value !== 'function') continue;
        const real = proto[name], clean = /^pasteHtml/.test(name) ? v => (typeof v === 'string' && !/^\s*[{[]/.test(v) ? cleanHtml(v) : arg(v)) : arg;
        proto[name] = function (...a) { return real.apply(this, a.map(clean)); };
    }
    Object.defineProperty(proto, 'textGuarded', { value: true });
    return Doc;
}
