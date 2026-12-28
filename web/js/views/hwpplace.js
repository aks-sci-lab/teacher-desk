// 📁 만든 문서를 업무 폴더로 (F2, 선생님 2026-12-08 "문서 작성에서 저장하면 어디 저장되?", "외부에서 드래그 해서 가져온 문서야")
// - 밖에서 끌어 온 문서·빈 문서는 원래 자리를 몰라 앱의 '만든 문서'(data/documents)에 저장됩니다. 그 문서를 처음 저장하면
//   알림 줄로 '업무 폴더에도 넣을까요? [폴더 고르기]' 를 한 번 묻고(12-28: 저절로 뜬 창이 파일 단추를 가렸음), 제목 아래 [📁 업무 폴더로] 로 언제든 엽니다.
// - 칩을 누르면 그 폴더로 옮기고(판 기록은 그대로) 그 뒤 저장도 거기에 이어서 (desk/api/hwpedit.py place).
// - 추천은 쪽지 첨부 [📁 저장] 과 같은 정하는 법(desk/tidydecide.py) — 이름·글이 비슷한 파일이 있는 폴더, 전에 둔 곳. 칩은 folderpick.js dirChips.
import { api } from '../api.js';
import { el, toast, guarded } from '../ui.js';
import { icon } from '../icons.js';
import { openPopover, closePopover } from '../popover.js';
import { pickFolder, dirChips } from '../folderpick.js';
import { tabSource } from '../memoctx.js';
import { folderOn } from '../store.js';

const asked = new Set();   // 문서마다 처음 한 번만 저절로 물어봄 (그 뒤엔 [📁 업무 폴더로])

// 제목 아래 [📁 업무 폴더로] 단추 (만든 문서일 때만 보임)
export function placeButton(ed) {
    const btn = el('button.hwp-place-btn', {
        type: 'button', hidden: true, title: "지금은 앱의 '만든 문서'에 있어요. 업무 폴더의 폴더로 옮기고 그 뒤 저장도 거기에 이어서 해요",
        onclick: () => openPlace(ed),
    }, icon('folder'), '업무 폴더로');
    return btn;
}

// 저장한 뒤 부름: 만든 문서면 단추를 보이고, 사람이 저장한 첫 번에 한 번 물어봄
export function syncPlace(ed, r, ask) {
    const out = r.where === 'outputs' && !!r.doc && folderOn();
    if (ed.placeBtn) ed.placeBtn.hidden = !out;
    if (out && ask && !asked.has(r.doc)) {
        asked.add(r.doc);
        toast('업무 폴더에도 넣을까요?', 'ok', 12000, { action: { label: '폴더 고르기', onClick: () => openPlace(ed) } });
    }
}

const openPlace = guarded(async ed => {
    if (!ed.docId || !ed.placeBtn?.isConnected) return;
    const info = await api.post('/api/hwpedit/place-suggest', { doc: ed.docId, item: tabSource(ed.src.id)?.id || null });   // 쪽지에서 만든 문서면 그 쪽지 첨부를 둔 폴더부터
    const other = el('button.dirchip.other', {
        type: 'button', title: '다른 폴더 고르기 · 새 폴더 만들기',
        onclick: () => pickFolder(ed.placeBtn, info, choice => place(ed, choice), { title: '어느 폴더에 넣을까요?' }),
    }, '다른 곳…');
    const body = el('div.hwp-place',
        el('p.small.muted', "지금은 앱의 '만든 문서'에 있어요. 고른 폴더로 옮기고, 앞으로 저장도 거기에 이어서 해요."),
        el('div.hwp-place-chips', ...dirChips(info.suggest, (dir, s) => place(ed, { dir, make: !!s?.new }), { verb: '옮기기' }), other),
        el('button.hwp-place-no.small', { type: 'button', onclick: closePopover }, '만든 문서에 그대로 두기'));
    openPopover(ed.placeBtn, { title: '업무 폴더에도 넣을까요?', body, width: 380 });
});

const place = guarded(async (ed, choice) => {
    closePopover();
    if (ed.saving) await ed.saving;   // 저장 중이면 끝난 뒤 옮김
    const r = await api.post('/api/hwpedit/place', { doc: ed.docId, dir: choice.dir || '', new_name: choice.newName || '', make: !!choice.make });
    ed.applySaved(r);
    toast(`📁 업무 폴더 ${r.path.replace(/\//g, ' › ')} 로 옮겼어요. 이제부터 여기에 이어 저장돼요.`, 'ok', 6000);
});
