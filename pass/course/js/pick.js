// 수강신청 학생 페이지(교육과정 C2-2)의 계산만 모은 곳 — 화면·인터넷과 떨어져 있어 node 로 바로 시험(tests/course-student.test.mjs).
// 규칙(desk/evalcloud.rules 의 courses)과 데스크(desk/coursecloud.py check_groups)와 같은 약속을 지킨다.

import { baseName, isCore } from './checks.js';

export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LEN = 8;
export const MAX_SEL = 40;

export function normCode(v) {
    return String(v || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 16);
}
export const codeOk = (c) => c.length === CODE_LEN && [...c].every((x) => CODE_ALPHABET.includes(x));

// 주소 # 뒤: p=프로젝트&k=공개 키&e=신청&c=코드. 모양이 틀린 값은 버림(그 값으로 아무 데나 접속하지 않게).
export function parseHash(hash) {
    const out = { p: '', k: '', e: '', c: '' };
    for (const part of String(hash || '').replace(/^#/, '').split('&')) {
        const i = part.indexOf('=');
        if (i < 1) continue;
        const key = part.slice(0, i);
        let v = '';
        try { v = decodeURIComponent(part.slice(i + 1)); } catch (e) { continue; }
        if (key === 'p' && /^[a-z0-9-]{4,40}$/.test(v)) out.p = v;
        else if (key === 'k' && /^[A-Za-z0-9_-]{10,80}$/.test(v)) out.k = v;
        else if (key === 'e' && /^[a-z0-9]{20}$/.test(v)) out.e = v;
        else if (key === 'c') out.c = normCode(v);
    }
    return out;
}

// 코드를 뺀 주소 # (들어간 뒤 주소창·방문 기록에 코드가 남지 않게)
export const hashWithoutCode = (h) => `#p=${h.p}&k=${h.k}&e=${h.e}`;

const SEM = { '': '', 0: '학기 미정', 1: '1학기', 2: '2학기' };

// 과목 정보(학점·학기·표시 이름). 교육과정 창이 보낸 meta.courses 가 없으면 이름만.
export function courseInfo(meta, grade, subject) {
    return ((meta.courses || {})[grade] || []).find((c) => c.subject === subject) || { subject };
}

// 이 학년의 고르는 묶음: 신청의 그룹 + 어느 그룹에도 없는 과목(자유 선택, 개수 제한 없음)
export function blocksFor(meta, grade) {
    const subjects = (meta.subjects || {})[grade] || [];
    const groups = (meta.groups || []).filter((g) => String(g.grade) === String(grade))
        .map((g) => ({ id: g.id, name: g.name, sem: SEM[g.semester || ''] || '', courses: g.courses.filter((c) => subjects.includes(c)), need: Number(g.count) || 0 }));
    const inGroup = new Set(groups.flatMap((g) => g.courses));
    const rest = subjects.filter((c) => !inGroup.has(c));
    if (rest.length) groups.push({ id: '_rest', name: '그 밖의 과목', sem: '', courses: rest, need: null });
    return groups;
}

// 묶음마다 고른 수·맞는지. need=null 은 몇 개든 됨.
export function check(meta, grade, sel) {
    const s = new Set(sel);
    const blocks = blocksFor(meta, grade).map((b) => {
        const have = b.courses.filter((c) => s.has(c)).length;
        return { ...b, have, ok: b.need === null || have === b.need };
    });
    const twins = new Set(sel.map(baseName)).size !== sel.length;   // 같은 과목 두 학기
    return { blocks, ok: blocks.every((b) => b.ok) && sel.length <= MAX_SEL && !twins };
}

// 과목 하나 누르기 → {sel, msg}. 남길 과목(keep)은 못 빼고, 그룹이 다 찼으면 더 못 고름(다른 것을 먼저 빼기).
export function toggle(meta, seat, sel, course) {
    const keep = seat.keep || [];
    if (sel.includes(course)) {
        if (keep.includes(course)) return { sel, msg: `${course}은(는) 지난 신청에서 정해진 과목이라 뺄 수 없어요.` };
        return { sel: sel.filter((c) => c !== course), msg: '' };
    }
    const block = blocksFor(meta, seat.grade).find((b) => b.courses.includes(course));
    if (!block) return { sel, msg: '고를 수 없는 과목이에요.' };
    const twin = sel.find((c) => c !== course && baseName(c) === baseName(course));
    if (twin) return { sel, msg: `같은 과목은 한 학기만 들어요. 이미 ${twin}을(를) 골랐어요.` };
    if (block.need !== null) {
        const have = block.courses.filter((c) => sel.includes(c)).length;
        if (have >= block.need) return { sel, msg: `${block.name}에서는 ${block.need}과목만 골라요. 다른 과목을 먼저 빼 주세요.` };
    }
    if (sel.length >= MAX_SEL) return { sel, msg: `${MAX_SEL}과목까지만 고를 수 있어요.` };
    return { sel: [...sel, course], msg: '' };
}

// 규칙이 받는 고치기 모양(prev = 옛 sel, n = 옛 n + 1, 처음 낼 때만 submittedAt)
export function choiceData(old, sel, SERVER) {
    return { sel: [...sel], prev: old.sel || [], n: (Number(old.n) || 0) + 1, by: 'student', updatedAt: SERVER, ...(old.submittedAt ? {} : { submittedAt: SERVER }) };
}

// 아래 띠에 보일 합계(옛 학생 화면과 같은 '선택 N개 · N학점 · 국·영·수 N%')
export function totals(meta, grade, sel) {
    let credits = 0;
    let core = 0;
    for (const s of sel) {
        const c = courseInfo(meta, grade, s);
        const n = Number(c.credit) || 0;
        credits += n;
        if (isCore(c)) core += n;
    }
    return { count: sel.length, credits, core, corePercent: credits ? Math.round(core / credits * 100) : 0 };
}

// 같은 과목을 다른 학기에서 이미 골라 못 고르는 칸 → 그 과목 이름
export function twinOf(sel, course) {
    return sel.includes(course) ? '' : sel.find((c) => baseName(c) === baseName(course)) || '';
}

export const sameSel = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

// 지금 고칠 수 있나 → '' 이면 됨, 아니면 까닭. now = 서버 시각(course.js now()) — 기기 시계는 틀릴 수 있어 기본값을 두지 않음
export function lockReason(meta, seat, now) {
    const never = seat.submittedAt ? '' : ' 아직 한 번도 내지 않았으니 선생님께 말해 주세요.';
    if (meta.status !== 'open') return meta.status === 'draft' ? '아직 신청이 열리지 않았어요.' : `신청이 마감됐어요.${never || ' 낸 과목은 아래에서 볼 수 있어요.'}`;
    if (meta.closesAt && now >= meta.closesAt) return `신청 마감 시각이 지났어요.${never}`;
    if (seat.canChange === false) return '이번 차수에는 다시 고를 과목이 없어요. 지난 신청 그대로예요.';
    return '';
}

export function fmtTime(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    const p = (x) => String(x).padStart(2, '0');
    return `${d.getMonth() + 1}월 ${d.getDate()}일 ${p(d.getHours())}:${p(d.getMinutes())}`;
}
