// 전자칠판 수업 화면 계산(수업 진도표 R3, desk/lessonboard.py 가 올린 진도표). 화면(document)을 쓰지 않아 node 에서 시험한다.
// 학생 정보는 없음: 과목·반·차시·자료 주소·반별 진도·내 시간표 칸만.
import { createClient, makeWrite, SERVER } from '../../eval/js/cloud/fs.js';

// #p=프로젝트&k=공개키&b=칠판열쇠(24글자)
export function parseHash(hash) {
    const out = { p: '', k: '', b: '' };
    for (const part of String(hash || '').replace(/^#/, '').split('&')) {
        const i = part.indexOf('=');
        if (i < 1) continue;
        let v = '';
        try { v = decodeURIComponent(part.slice(i + 1)); } catch (e) { continue; }
        const key = part.slice(0, i);
        if (key === 'p' && /^[a-z0-9-]{4,40}$/.test(v)) out.p = v;
        else if (key === 'k' && /^[A-Za-z0-9_-]{10,80}$/.test(v)) out.k = v;
        else if (key === 'b' && /^[a-z0-9]{24}$/.test(v)) out.b = v;
    }
    return out;
}

const toMin = hm => { const [h, m] = String(hm || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };

// 지금 수업(또는 곧 할 수업): 쉬는 시간이면 다음 교시, 수업이 끝났으면 그날 마지막. 오늘 수업 목록도 같이
export function pickNow(snap, now = new Date()) {
    const d = (now.getDay() + 6) % 7;          // 월 0 … 일 6
    const today = (snap.slots || []).filter(s => s.d === d).sort((a, b) => a.p - b.p);
    const t = now.getHours() * 60 + now.getMinutes();
    const per = snap.periods || {};
    let cur = null;
    for (const s of today) {
        const p = per[String(s.p)] || {};
        const end = toMin(p.end);
        if (end == null || t <= end) { cur = s; break; }
    }
    return { today, cur: cur || today[today.length - 1] || null };
}

// 지금이 어느 수업 자리인가(날짜 + 지금·다음 교시). 이 값이 바뀌면 선생님이 고른 반을 풀고 지금 반으로 돌아감
export const slotKey = (snap, now = new Date()) => `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}|${pickNow(snap, now).cur?.p ?? ''}`;

export const courseOf = (snap, subj) => (snap.courses || []).find(c => c.subj === subj) || null;

// 다음 차시 = 안 한 차시 가운데 가장 앞 (desk/lessons.py next_step 과 같음)
export function nextStep(course, cls) {
    const done = (course.done || {})[cls] || {};
    return course.steps.find(s => !done[String(s.id)]) || null;
}

// 칠판에서 누른 체크를 화면에 바로 보이게(진짜 반영은 PC 가 2분 안에). desk/lessonboard.py apply_mark 와 같은 규칙:
// 뒤집기가 아니라 정한 상태 — upto 그 차시까지 ✓(뒤 차시 ✓ 는 그대로), on 그 줄만 ✓, off 그 줄만 뺌. 두 번 해도 결과가 같음
export function applyMark(course, cls, stepId, mode = 'upto', day = '') {
    const ids = course.steps.map(s => String(s.id));
    const before = { ...((course.done || {})[cls] || {}) };
    const after = { ...before };
    const sid = String(stepId);
    if (mode === 'off') delete after[sid];
    else for (const k of mode === 'on' ? [sid] : ids.slice(0, ids.indexOf(sid) + 1)) after[k] = before[k] || day;
    course.done = { ...(course.done || {}), [cls]: after };
    return course;
}

// before(그 반의 예전 ✓) 로 되돌리는 체크들: 새로 켜진 줄은 off, 꺼진 줄은 예전 날짜로 on
export function undoOps(before, after) {
    return [...Object.keys(after).filter(k => !before[k]).map(k => ({ s: Number(k), m: 'off' })),
        ...Object.keys(before).filter(k => !after[k]).map(k => ({ s: Number(k), m: 'on', d: before[k] }))];
}

// 클라우드에 적는 모양(규칙이 upto·toggle 만 받음): 그 줄만 켜기 = toggle, 그 줄만 빼기 = toggle + 음수 번호
export const wire = op => (op.m === 'upto' ? { s: op.s, m: 'upto' } : { s: op.m === 'off' ? -op.s : op.s, m: 'toggle' });

// 다시 읽은 진도표(at)에 아직 안 들어갔을 수 있는 체크만. t·at 모두 서버 시각이라 칠판 시계가 틀려도 됨.
// 정한 상태로 맞추므로 30초쯤 겹쳐 다시 그려도 괜찮음
export const notYet = (pending, at) => pending.filter(m => m.t > (at || 0) - 30000);

export function openBoard(h, env = {}) {
    const storage = env.storage === undefined ? (typeof localStorage !== 'undefined' ? localStorage : null) : env.storage;
    const client = createClient({ apiKey: h.k, projectId: h.p, ...(env.hosts ? { hosts: env.hosts } : {}) },
        { fetch: env.fetch, storage, now: env.now, authKey: `td-board:auth:v1:${h.p}` });
    const rel = `boards/${h.b}`;
    return {
        client,
        // → 진도표(snap) 또는 null(링크가 바뀌었거나 꺼짐)
        async load() {
            const d = await client.get(rel);
            if (!d || !d.snap) return null;
            return { ...JSON.parse(d.snap), at: d.at || d._updated || 0 };
        },
        // ops: [{s 차시, m: upto|on|off}] 를 한 번에. → 서버가 받은 시각
        async mark(courseId, cls, ops) {
            const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
            const r = await client.commit(ops.map((op, i) => makeWrite(client.docName(`${rel}/marks/${id}${String(i).padStart(3, '0')}`),
                { c: courseId, k: cls, ...wire(op), at: SERVER }, { create: true })));
            return r.at;
        },
    };
}

// ---- 짧은 주소 + 6자리 연결 번호(칠판엔 카메라가 없고 긴 주소를 치기 어려움)
const SAVED = 'td-board:link:v1';

// 이 칠판에 기억한 링크 {p,k,b} 또는 null
export function savedLink(storage) {
    try { const h = parseHash(`#${(storage && storage.getItem(SAVED)) || ''}`); return h.p && h.k && h.b ? h : null; } catch (e) { return null; }
}
export function saveLink(storage, h) {
    try { if (h) storage.setItem(SAVED, `p=${h.p}&k=${h.k}&b=${h.b}`); else storage.removeItem(SAVED); } catch (e) { /* 저장 못 해도 이번엔 열림 */ }
}
export const cleanCode = (s) => String(s || '').replace(/\D/g, '').slice(0, 6);

// 휴대폰 QR 로 열기(12-15): 칠판이 만드는 16글자 번호(약 2^95) — 선생님이 찍어 텔레그램 [시작]을 누르면 PC 가 이 자리에 열쇠를 둠
const SCAN_ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export function newScanCode(rand = (n) => crypto.getRandomValues(new Uint8Array(n))) {
    let out = '';
    while (out.length < 16) for (const x of rand(32)) if (x < 248 && out.length < 16) out += SCAN_ABC[x % 62];   // 248 = 62×4: 치우침 없이
    return out;
}
export const scanUrl = (bot, code) => `https://t.me/${bot}?start=bd${code}`;

const clientOf = (cloud, env) => createClient({ apiKey: cloud.k, projectId: cloud.p, ...(env.hosts ? { hosts: env.hosts } : {}) },
    { fetch: env.fetch, storage: env.storage, now: env.now, authKey: `td-board:auth:v1:${cloud.p}` });

// 칠판 QR 에 넣을 봇 이름(텔레그램이 연결된 선생님만 올려 둠) 또는 ''
export async function botName(cloud, env = {}) {
    try {
        const d = await clientOf(cloud, env).get('boardinfo/tg');
        return d && /^[A-Za-z0-9_]{5,32}$/.test(d.bot || '') ? d.bot : '';
    } catch (e) {
        if (e.kind === 'denied' || e.kind === 'notfound') return '';
        throw e;
    }
}

// 번호(6자리 숫자 또는 QR 16글자) → {p,k,b} 또는 null(틀렸거나 시간이 지남 — 규칙이 막으므로 둘을 가리지 않음)
export async function lookupCode(cloud, code, env = {}) {
    const c = /^[A-Za-z0-9]{16}$/.test(code || '') ? code : cleanCode(code);
    if (c.length !== 6 && c.length !== 16) return null;
    const client = clientOf(cloud, env);
    try {
        const d = await client.get(`pairs/${c}`);
        return d && /^[a-z0-9]{24}$/.test(d.b || '') ? { p: cloud.p, k: cloud.k, b: d.b } : null;
    } catch (e) {
        if (e.kind === 'denied') return null;
        throw e;
    }
}
