// 추천 파일 목록 줄 세우기 (선생님 2026-12-22 "추천 파일은 관련도 순과 최신 순 두가지를 탭으로 전환").
// 파일 올리기 추천(uploadpick.js)·AI 참고 파일 고르기(refpick.js)가 함께 씀. 새 추천 목록도 이것을 부름.
// 최신 순은 받은 목록(관련 있다고 고른 파일) 안에서만 날짜로 세움 → 관계없는 새 파일이 올라오지 않음.
import { el } from './ui.js';

const NAMES = { rel: '관련도 순', new: '최신 순', name: '이름순' };

// 내용이 이 PC 에 없는 파일(empty)은 어느 순서에서나 맨 뒤
export function sortFiles(files, by) {
    const list = [...files];
    if (by === 'new') list.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
    else if (by === 'name') list.sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));
    return [...list.filter(f => !f.empty), ...list.filter(f => f.empty)];
}

export function sortTabs(onChange, kinds = ['rel', 'new']) {
    let by = kinds[0];
    const btns = kinds.map(k => el(`button.upk-sort-b${k === by ? '.on' : ''}`, {
        type: 'button', 'aria-pressed': String(k === by),
        onclick: () => {
            by = k;
            btns.forEach((b, i) => { b.classList.toggle('on', kinds[i] === k); b.setAttribute('aria-pressed', String(kinds[i] === k)); });
            onChange(k);
        },
    }, NAMES[k]));
    const node = el('span.upk-sort', { role: 'group', 'aria-label': '줄 세우기' }, btns);
    return { node, sort: files => sortFiles(files, by) };
}
