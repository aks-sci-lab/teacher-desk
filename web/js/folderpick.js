// 📁 업무 폴더 고르기 작은 창 (0.6.181, 선생님 2026-12-07 안 B "추천 폴더에 한 번")
// - 쪽지 첨부 옆 [📁 ○○에 저장] 은 추천 폴더에 바로 저장하고, 옆 [▾] 를 누르면 이 창이 떠서 다른 폴더를 고릅니다.
// - 추천 · 최근 저장한 곳 · 이름으로 찾기 · 새 폴더 만들기 순서. 고르면 onPick({ dir }) 또는 onPick({ newName }) 을 부르고 닫힙니다.
// - dirChips: 추천 폴더를 작은 칩으로 (F2 12-08). 쪽지 첨부 저장·한글 편집기 '업무 폴더로'가 같이 씀 (모양은 desk.css .dirchip)
import { el, clear } from './ui.js';
import { openPopover, closePopover } from './popover.js';

const label = d => (d ? d.replace(/\//g, ' › ') : '업무 폴더 맨 위');
const MAX_LIST = 8;

// 칩 이름은 폴더 끝 이름. 끝이 '2026학년도' 처럼 해만 있으면 앞 폴더까지 (선생님 "너무 이질적인대" 뒤 칩으로, 잘리지 않게 짧게)
const YEAR_ONLY = /^\s*20\d\d\s*(학년도|년)?\s*$/;
export function chipLabel(dir) {
    const parts = (dir || '').split('/').filter(Boolean);
    if (!parts.length) return '업무 폴더 맨 위';
    const leaf = parts[parts.length - 1];
    return YEAR_ONLY.test(leaf) && parts.length > 1 ? parts.slice(-2).join(' › ') : leaf;
}

// 추천 폴더 칩 [폴더][폴더][폴더]: 누르면 onPick(dir). 마우스를 올리면 까닭·전체 경로 (verb: '저장'·'옮기기', now: 지금 있는 폴더)
export function dirChips(suggest, onPick, { max = 3, verb = '저장', now = '' } = {}) {
    return (suggest || []).slice(0, max).map(s => el('button.dirchip', {
        type: 'button',
        title: `${s.why}\n→ 📁 ${label(s.dir)} 에 바로 ${verb}${now ? ` (지금은 '${now}')` : ''}`,
        onclick: () => onPick(s.dir),
    }, chipLabel(s.dir)));
}

// anchor 옆에 폴더 고르기 창. info = { suggest: [{dir, why}], recent: [dir], dirs: [dir] }
export function pickFolder(anchor, info, onPick, { title = '📁 어디에 저장할까요?' } = {}) {
    const choose = choice => { closePopover(); onPick(typeof choice === 'string' ? { dir: choice } : choice); };
    const row = (dir, why) => el('button.fp-row', { type: 'button', title: `📁 ${label(dir)}${why ? `\n${why}` : ''}`, onclick: () => choose(dir) },
        el('span.fp-name', '📁 ', el('b', label(dir))),
        why ? el('span.fp-why.small.muted', why) : null);

    const found = el('div.fp-list');
    const search = el('input.fp-find', { type: 'search', placeholder: '폴더 이름으로 찾기 (예: 교무)', 'aria-label': '폴더 이름으로 찾기' });
    const draw = () => {
        const q = search.value.trim().toLowerCase();
        const shown = new Set([...(info.suggest || []).map(s => s.dir), ...(q ? [] : info.recent || [])]);
        const list = (info.dirs || []).filter(d => (q ? d.toLowerCase().includes(q) : !shown.has(d)));
        clear(found, list.length
            ? list.slice(0, MAX_LIST).map(d => row(d, ''))
            : el('p.small.muted.fp-none', q ? '그런 이름의 폴더가 없어요. 아래에서 새로 만들 수 있어요.' : '업무 폴더에 하위 폴더가 아직 없어요.'));
    };
    search.addEventListener('input', draw);
    draw();

    const newName = el('input.fp-find', { type: 'text', placeholder: '새 폴더 이름 (예: 겨울방학)', 'aria-label': '새 폴더 이름' });
    const newBox = el('div.fp-new', { hidden: true }, newName,
        el('button.btn.small.primary', { type: 'button', onclick: () => {
            const n = newName.value.trim();
            if (n) choose({ newName: n });
        } }, '여기에 저장'));
    newName.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (newName.value.trim()) choose({ newName: newName.value.trim() }); } });

    const body = el('div.fp-body',
        info.suggest?.length ? el('div.fp-sec.small.muted', '추천') : null,
        ...(info.suggest || []).map(s => row(s.dir, s.why)),
        info.recent?.length ? el('div.fp-sec.small.muted', '최근 저장한 곳') : null,
        ...(info.recent || []).filter(d => !(info.suggest || []).some(s => s.dir === d)).map(d => row(d, '')),
        el('div.fp-sec.small.muted', '다른 폴더'),
        search, found,
        el('button.fp-newbtn', { type: 'button', onclick: () => { newBox.hidden = false; newName.focus(); } }, '＋ 새 폴더 만들어 저장'),
        newBox);
    return openPopover(anchor, { title, body, width: 360 });
}
