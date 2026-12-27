// 증 쓰기 한 장 (2026-12-09 업무 흐름 검토 '출결과 증 쓰기'): 조퇴증·외출증·결석계 칸이 같은 머리(종류 바꾸기)와
// 같은 끝 단추([저장] / [저장하고 인쇄])를 씀. 학부모 확인은 체크 칸 대신 연락처 옆 [확인함] 칩 한 번(텔레그램과 같은 규칙).
import { el, clear } from '../ui.js';
import { store } from '../store.js';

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
