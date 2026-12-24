// 저장하지 않은 문서의 탭을 닫을 때 묻는 창 — 한글·엑셀 편집기 공통 (2026-12-24, 한글 쪽은 Enter 한 번에 '저장 안 하고 닫기'가 됐음).
// 처음 초점은 [저장하고 닫기] → 무심코 Enter 를 쳐도 고친 글이 남음.
// save 는 '다 저장됨'일 때만 true 를 돌려줌 (저장이 안 됐거나 그 사이 파일이 바뀌어 멈췄으면 탭을 닫지 않음)
import { el, modal, guarded } from '../ui.js';

export function askUnsaved(name, { save, shut }) {
    const btn = (label, cls, onclick) => el(`button.btn${cls}`, { type: 'button', onclick }, label);
    const keep = btn('저장하고 닫기', '.primary', guarded(async () => { close(); if (await save()) shut(); }));
    const { close } = modal({
        title: '저장하지 않은 고침이 있어요', size: 'small',
        body: el('div.modal-pad.confirm-body', el('p', `'${name}' 에 저장하지 않은 고침이 있습니다.`), el('p', '저장하지 않고 닫으면 고친 내용이 사라집니다.')),
        foot: [btn('계속 고치기', '', () => close()), btn('저장 안 하고 닫기', '', () => { close(); shut(); }), keep],
    });
    keep.focus();
}
