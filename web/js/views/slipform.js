// 증 쓰기 한 장 (2026-12-09 업무 흐름 검토 '출결과 증 쓰기'): 조퇴증·외출증·결석계 칸이 같은 머리(종류 바꾸기)와
// 같은 끝 단추([저장] / [저장하고 인쇄])를 씀. 학부모 확인은 체크 칸 대신 연락처 옆 [확인함] 칩 한 번(텔레그램과 같은 규칙).
import { el, clear } from '../ui.js';
import { store } from '../store.js';
import { api } from '../api.js';

export const SLIP_KINDS = [['early', '조퇴증'], ['out', '외출증'], ['absence', '결석계']];

// 종류 바꾸기 줄. absence: false 면 결석계 칸은 빼고(이미 쓴 증을 고칠 때), 결석계 칸에서 부를 때는 now = 'absence'
export function slipKindSeg(now, onPick, { absence = true, passes = true } = {}) {
    const kinds = SLIP_KINDS.filter(([k]) => (k === 'absence' ? absence : passes));
    return el('div.seg.slip-kinds', { role: 'group', 'aria-label': '쓸 것 바꾸기' }, kinds.map(([k, label]) => el('button', {
        type: 'button', className: now === k ? 'on' : '', 'aria-pressed': String(now === k),
        onclick: () => { if (now !== k) onPick(k); },
    }, label)));
}

// 번호와 이름이 모두 맞는 학생만: 번호만 보면 떠난 학생의 증에 지금 그 번호 학생의 연락처가 보임
export const phonesOf = (number, name) => {
    const s = (store.students || []).find(x => x.number === number && x.name === name);
    return s ? [s.parent_phone, s.parent_phone2].filter(Boolean) : [];
};

// 학부모 연락처 + [확인함] 칩. p.guardian_ok 를 바꾸고 onChange() — refresh() 로 학생이 바뀐 뒤 다시 그림
export function guardianRow(p, onChange) {
    const row = el('div.field.slip-guardian');
    const draw = () => {
        const phones = phonesOf(p.student_number, p.student_name);
        clear(row,
            el('span', '학부모 확인'),
            el('div.slip-guardian-line',
                el('span', { className: phones.length ? '' : 'muted' }, phones.length ? phones.join(' · ') : '등록된 연락처 없음'),
                el('button', {
                    type: 'button', className: `chip slip-ok${p.guardian_ok ? ' on' : ''}`, 'aria-pressed': String(!!p.guardian_ok),
                    title: p.guardian_ok ? '누르면 확인을 풀어요' : '학부모와 통화·문자로 확인했으면 누르세요 (눌러야 저장돼요)',
                    onclick: () => { p.guardian_ok = !p.guardian_ok; draw(); onChange?.(); },
                }, p.guardian_ok ? '✓ 확인함' : '확인함')));
    };
    draw();
    row.refresh = draw;
    return row;
}

// ---- 그날 우리 반 수업 (12-28 업무 잇기 가9). 시간표가 없으면 빈 목록이라 화면은 전처럼 손으로 적음
const days = new Map();   // 날짜 → { at, lessons } : 체크할 때마다 다시 묻거나 칸이 깜박이지 않게 잠깐 들고 있음
const KEEP_MS = 60 * 1000;
export const dayLessonsNow = day => days.get(day)?.lessons;
export async function dayLessons(day) {
    const had = days.get(day);
    if (had && Date.now() - had.at < KEEP_MS) return had.lessons;
    const r = await api.get(`/api/timetable/class-day?date=${day}`).catch(() => null);   // 덤으로 보여 주는 것이라 못 읽어도 조용히
    if (r) days.set(day, { at: Date.now(), lessons: r.lessons || [] });
    return r?.lessons || had?.lessons || [];
}

// 나가는 시각부터(외출은 돌아오는 시각까지) 걸리는 수업. 이미 시작한 수업은 late
export function missedLessons(lessons, p) {
    if (!p.time_out) return [];
    return lessons.filter(l => l.start && l.end && l.end > p.time_out && (p.kind !== 'out' || !p.time_return || l.start < p.time_return))
        .map(l => ({ ...l, late: l.start < p.time_out }));
}

// 증 쓰기의 '빠지는 수업' 한 줄. refresh() 로 날짜·시각·종류가 바뀐 뒤 다시 셈
export function missedRow(p) {
    const row = el('div.slip-missed', { hidden: true, 'aria-live': 'polite' });
    const draw = lessons => {
        const list = missedLessons(lessons, p);
        row.hidden = !lessons.length || !p.time_out;
        clear(row, el('b', '빠지는 수업'), ' ', list.length ? list.map(l => `${l.p}교시 ${l.subj}${l.late ? '(도중)' : ''}`).join(' · ') : '없음');
    };
    row.refresh = () => {
        const day = p.date;
        if (!day) { row.hidden = true; return; }
        dayLessons(day).then(l => { if (p.date === day) draw(l); });
    };
    return row;
}

// '3,4' ↔ 교시 번호들. 숫자 말고 다른 말('조회')이 섞이면 null → 글 칸을 그대로 둠
export const periodNumbers = text => {
    const parts = String(text || '').split(/[\s,·]+/).map(x => x.replace(/교시$/, '')).filter(Boolean);
    return parts.every(x => /^\d{1,2}$/.test(x)) ? parts.map(Number) : null;
};

// 출석부 체크에 적힌 교시를 읽는 글로 (서버 desk/register.py 의 period_text 와 같은 규칙).
// 지각은 '그 교시까지', 조퇴는 '그 교시부터' 빠진 것이라 교시 하나만 적음. 옛 기록처럼 여럿이면 적힌 그대로
export function periodText(kind, periods) {
    const text = String(periods || '').trim();
    if (!text) return '';
    const has = periodNumbers(text);
    if (!has?.length) return text;
    return `${text.replace(/교시/g, '')}교시${has.length === 1 ? { late: '까지', early: '부터' }[kind] || '' : ''}`;
}

// 출석부 교시 고르기 칩: 지각·조퇴는 하나만(수업이 아닌 조회·종례만 빠진 날도 고름), 결과는 여러 개.
// 칩으로 보여 줄 수 없으면(시간표 없음·다른 말이 적힘) null → 화면은 글 칸
export function periodPicks(kind, periods, lessons) {
    if (!lessons?.length) return null;
    const one = kind !== 'result';
    const only = { late: '조회', early: '종례' }[kind];
    const text = String(periods || '').trim();
    const has = only && text === only ? [] : periodNumbers(text);
    if (!has || has.some(n => !lessons.some(l => l.p === n)) || (one && has.length > 1)) return null;
    const chips = lessons.map(l => {
        const on = has.includes(l.p);
        const next = one ? (on ? [] : [l.p]) : (on ? has.filter(n => n !== l.p) : [...has, l.p]).sort((a, b) => a - b);
        return { key: `p${l.p}`, label: `${l.p} ${l.subj}`, on, next: next.join(',') };
    });
    if (!only) return chips;
    const extra = { key: 'only', label: `${only}만`, on: text === only, next: text === only ? '' : only };
    return kind === 'late' ? [extra, ...chips] : [...chips, extra];
}
